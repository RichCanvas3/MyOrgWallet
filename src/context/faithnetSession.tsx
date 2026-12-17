import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Address } from 'viem';
import { captureWalletReturn } from '../service/walletRecordIndex';
import { clearSession, currentSession, saveSession } from '../service/homeSession';
import { completeConnect, startConnect, type Template } from '../service/homeConnect';
import { AgentError, askWorkspace, callSkill } from '../service/workspaceAgent';

export type SmartAccount = { address: Address; name?: string };
type Organization = SmartAccount & { relationship: 'member' | 'steward' };
type Account = SmartAccount & {
  kind: 'person';
  issuer: string;
  expires: number;
  organization: Organization | null;
  organizations: Organization[];
  organizationError: string;
};
type ConnectState = {
  account: Account | null;
  adminAccess: 'checking' | 'granted' | 'denied' | 'unavailable';
  busy: boolean;
  error: string;
  start: (template: Template, newName?: string) => Promise<void>;
  chooseOrganization: (address: string) => Promise<void>;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};
const Context = createContext<ConnectState | null>(null);
const signedOutKey = 'mow.signed-out';
const publishSkill = 'myorgwallet.attestation.publish';

/** Builds the account from the Home session and the organizations the workspace agent reads from Home. */
async function loadAccount(): Promise<Account | null> {
  const session = currentSession();
  if (!session) return null;
  const account: Account = {
    address: session.address,
    kind: 'person',
    name: session.name,
    issuer: session.issuer,
    expires: session.expires,
    organization: null,
    organizations: [],
    organizationError: '',
  };
  try {
    const { organizations } = await callSkill<{ organizations: Organization[] }>('myorgwallet.account.organizations');
    account.organizations = organizations;
    // Home uses the first stewarded organization in its own ordering as the default.
    // A membership alone does not establish which of several organizations to use.
    const fallback = organizations.find((o) => o.relationship === 'steward') ??
      (organizations.length === 1 ? organizations[0] : null);
    account.organization = session.preferredOrg
      ? organizations.find((o) => o.address === session.preferredOrg) ?? null
      : fallback;
  } catch (err) {
    // Home refuses the token after a FaithNet sign-out or expiry: this tab is signed out too.
    if (err instanceof AgentError && err.status === 401) {
      clearSession();
      return null;
    }
    account.organizationError = 'FaithNet Home could not load your organizations. Try again.';
  }
  return account;
}

/** The wallet's requests, each answered by the MyOrgWallet workspace agent over A2A (or this tab's session). */
export async function walletRequest(path: string, body?: Record<string, any>, signal?: AbortSignal): Promise<any> {
  const [route, query] = path.split('?');
  const org = new URLSearchParams(query).get('org') ?? undefined;
  switch (route) {
    case 'session':
      return { account: await loadAccount() };
    case 'ask': {
      const question = typeof body?.question === 'string' ? body.question.trim() : '';
      if (!question || question.length > 2000) throw Error('Enter a question of up to 2,000 characters.');
      return askWorkspace(question, body?.organization);
    }
    case 'records/public':
      return { records: (await callSkill<{ records: unknown[] }>('myorgwallet.attestations.list', {}, org, signal)).records };
    case 'records/publish': {
      const account = await loadAccount();
      const target = body?.organization as string | undefined;
      if (target !== undefined && (account?.organization?.address !== target || account.organization.relationship !== 'steward'))
        throw Error('Choose an organization you steward before publishing.');
      return callSkill(publishSkill, { hash: body?.hash, type: body?.type }, target, signal);
    }
    case 'records/linkedin':
      return callSkill('myorgwallet.badge.prepare', { provider: 'linkedin' }, undefined, signal);
    case 'records/badge':
      return callSkill('myorgwallet.badge.prepare', { provider: body?.provider }, undefined, signal);
    case 'workspace': {
      const account = await loadAccount();
      return callSkill('myorgwallet.workspace.status', { target: account?.organization?.address }, undefined, signal);
    }
    case 'playbook':
      return callSkill('myorgwallet.workspace.playbook', {}, undefined, signal);
    default:
      throw Error('Unknown wallet request.');
  }
}

function message(err: unknown) {
  return err instanceof Error ? err.message : 'Could not reach FaithNet Connect.';
}

/** MyOrgWallet is coming soon: the workspace lets in only the accounts it names. Anyone else is signed out and sees the coming-soon page. */
async function turnedAway(): Promise<boolean> {
  if (!currentSession()) return false;
  try {
    await callSkill('myorgwallet.access');
    return false;
  } catch (err) {
    if (!(err instanceof AgentError && err.status === 403)) return false;
    clearSession();
    window.location.replace('/coming-soon');
    return true;
  }
}

async function restore(): Promise<{ account: Account | null; error?: string }> {
  if (window.location.pathname === '/records') captureWalletReturn();
  const params = new URLSearchParams(window.location.search);
  if (window.location.pathname === '/' && (params.has('code') || params.has('error') || params.has('state'))) {
    const setupState = sessionStorage.getItem('mow.workspace-login');
    const returnToSetup = !!setupState && params.get('state') === setupState;
    const adminState = sessionStorage.getItem('mow.admin-login');
    sessionStorage.removeItem('mow.admin-login');
    const recordsState = sessionStorage.getItem('mow.records-login');
    sessionStorage.removeItem('mow.records-login');
    const claimState = sessionStorage.getItem('mow.claim-login'), claimAt = sessionStorage.getItem('mow.claim-at') ?? '';
    sessionStorage.removeItem('mow.claim-login');
    sessionStorage.removeItem('mow.claim-at');
    sessionStorage.removeItem('mow.workspace-login');
    window.history.replaceState({}, '', '/');
    try {
      const result = await completeConnect(params);
      if (await turnedAway()) return { account: null };
      if (result.preferredOrg) {
        const session = currentSession();
        if (session) saveSession({ ...session, preferredOrg: result.preferredOrg });
      }
      if (result.returnTo === '/workspace' || returnToSetup) window.location.replace('/workspace');
      else if (adminState && params.get('state') === adminState) window.location.replace('/admin');
      else if (recordsState && params.get('state') === recordsState) window.location.replace('/records');
      else if (claimState && params.get('state') === claimState) window.location.replace('/claim' + claimAt);
      return { account: await loadAccount() };
    } catch (err) {
      if (returnToSetup) {
        sessionStorage.setItem('mow.workspace-error', message(err));
        window.location.replace('/workspace');
      }
      // Cancelling organization setup must keep the established personal wallet accessible.
      return { account: await loadAccount(), error: message(err) };
    }
  }
  if (window.location.pathname !== '/coming-soon' && (await turnedAway())) return { account: null };
  const account = await loadAccount();
  if (window.location.pathname === '/workspace') {
    const error = sessionStorage.getItem('mow.workspace-error');
    sessionStorage.removeItem('mow.workspace-error');
    if (error) return { account, error };
  }
  return { account };
}

// React Strict Mode can remount while a single-use authorization code is being exchanged.
let initialSession: ReturnType<typeof restore> | undefined;
export function FaithnetConnectProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [access, setAccess] = useState<{ person: string; status: ConnectState['adminAccess'] }>();
  const adminAccess = access && access.person === account?.address ? access.status : 'checking';
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    initialSession ??= restore();
    const pending = initialSession;
    pending.then((value) => {
      if (active) { setAccount(value.account); setError(value.error || ''); }
    }).catch((err) => {
      if (active) setError(message(err));
    }).finally(() => {
      if (initialSession === pending) initialSession = undefined;
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!account) { setAccess(undefined); return; }
    let active = true;
    let checking = false;
    const checkAdmin = async () => {
      if (checking || !active) return;
      checking = true;
      let status: ConnectState['adminAccess'] = 'unavailable';
      try {
        const result = await callSkill<{ admin: boolean }>('myorgwallet.admin.status');
        status = result.admin === true ? 'granted' : 'denied';
      } catch { /* Never grant access if the workspace cannot verify the role. */ }
      if (active) setAccess({ person: account.address, status });
      checking = false;
    };
    void checkAdmin();
    const leave = () => { if (active) window.location.replace('/'); };
    // A FaithNet sign-out elsewhere makes Home refuse this tab's token; loadAccount then clears the session.
    const check = () => {
      if (document.visibilityState === 'visible') void loadAccount()
        .then((value) => { if (!value) leave(); else void checkAdmin(); }).catch(() => {});
    };
    const changed = (event: StorageEvent) => { if (event.key === signedOutKey) { clearSession(); leave(); } };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) check(); };
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', restored);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 60000);
    const expire = window.setTimeout(() => { clearSession(); setAccount(null); }, Math.max(0, account.expires - Date.now()));
    return () => {
      active = false;
      window.clearTimeout(expire);
      window.clearInterval(timer);
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [account]);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const start = (template: Template, newName?: string) => run(async () => {
    const url = await startConnect(template, account?.organization?.address, newName);
    const page = window.location.pathname.replace(/\/$/, '').slice(1);
    if (['workspace', 'records', 'admin', 'claim'].includes(page)) {
      const state = new URL(url).searchParams.get('state');
      if (state) sessionStorage.setItem('mow.' + page + '-login', state);
      if (page === 'claim') sessionStorage.setItem('mow.claim-at', window.location.search);
    }
    window.location.assign(url);
  });
  const chooseOrganization = (address: string) => run(async () => {
    const session = currentSession();
    if (!session) throw Error('Sign in with your personal FaithNet account first.');
    if (!/^0x[0-9a-f]{40}$/i.test(address)) throw Error('Choose an organization from your FaithNet Home.');
    const choice = (await loadAccount())?.organizations.find((o) => o.address === address.toLowerCase());
    if (!choice) throw Error('This organization is unavailable for your FaithNet account.');
    saveSession({ ...session, preferredOrg: choice.address });
    setAccount(await loadAccount());
  });
  const refresh = () => run(async () => setAccount(await loadAccount()));
  const logout = () => run(async () => {
    clearSession();
    sessionStorage.removeItem('mow.connect-flow');
    setAccount(null);
    try { localStorage.setItem(signedOutKey, crypto.randomUUID()); } catch { /* storage is optional */ }
    const target = new URL('/logout', 'https://www.faithnet.me');
    target.searchParams.set('return', new URL('/', window.location.origin).href);
    window.location.replace(target.href);
  });
  return <Context.Provider value={{ account, adminAccess, busy, error, start, chooseOrganization, refresh, logout }}>{children}</Context.Provider>;
}

export function useFaithnetSession() {
  const session = useContext(Context);
  if (!session) throw new Error('FaithNet session provider is missing.');
  return session;
}
