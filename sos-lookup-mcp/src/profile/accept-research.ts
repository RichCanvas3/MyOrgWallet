// Only the workspace agent attaches a research report, over the private binding. A steward names an organization and a purpose.
import { validWork } from './organization-work';
import { researchKeys } from './research-keys';
import { validResearchSites } from './research-sites';
import { linkedinProfile, workEmail } from './contact-options';
import { organizationSiteUrl, researchMemory, researchPurposes, type Dossier, type Seed } from './organization-research';
import { isPublicSource, Refusal, type ProfileRow } from './fields';

export function researchSeed(lead: ProfileRow, args: Record<string, unknown>): Seed {
  if (lead.status === 'Closed')
    throw new Refusal('This organization is marked closed. Bring it back first.', 409);
  if (args.refresh !== undefined && typeof args.refresh !== 'boolean')
    throw new Refusal('Choose whether to refresh the saved research.');
  const purpose = researchPurposes.find(s => s === args.purpose);
  if (!purpose) throw new Refusal('Choose a research purpose.');
  // Older imports put labeled identifiers inside notes. Extract only those two typed strings.
  // Even an untrusted seed must be checked against the named legal entity by its adapter.
  const {id,name,state:region,city,registration,topics,website} = lead;
  // A concurrent report must win over a later response to an older lookup.
  // A steward may save a contact or a topic while research runs. Only who the
  // organization is, and the newest report, decide whether a result still applies.
  const {ein, documentId} = researchKeys(lead);
  const version = JSON.stringify([lead.research?.[0]?.id ?? '', name, ein ?? '',
    registration ? registration.authority + ':' + registration.number : '', documentId ?? '']);
  const memory = researchMemory({ein:ein ?? null, registration, research:lead.research});
  return {id, name, state:region, city, registration, topics, website, version, purpose, ein, documentId, ...(memory && {memory})};
}

/** The identity may be completed during a run, never replaced: each change must be one this report found for itself. */
function sameSubject(started: unknown, now: string, dossier?: Dossier) {
  if (started === now) return true;
  let before: unknown;
  try { before = JSON.parse(String(started)); } catch { return false; }
  const after = JSON.parse(now) as string[];
  if (!Array.isArray(before) || before.length !== after.length || before[0] !== after[0] || !dossier?.resolved) return false;
  const digits = (v?: string) => v?.replace('-', '') ?? '';
  const ids = dossier.identifiers ?? {};
  const name = Array.isArray(dossier.profile) ? dossier.profile.find(p => p?.field === 'name')?.value : undefined;
  return after.every((value, i) => value === (before as string[])[i] || (i === 1 ? value === name
    : !(before as string[])[i] && !!value && (i === 2 ? digits(value) === digits(ids.ein)
      : i === 3 ? !!ids.corporate && value === 'RA000599:' + ids.corporate || value === ids.register : value === ids.document)));
}

export function acceptResearch(seed: Seed, result: unknown) {
  const artifact = result as {id:string; version:string; dossier:Dossier};
  if (artifact?.id !== seed.id || !sameSubject(artifact.version, seed.version, artifact.dossier) || artifact.dossier?.purpose !== seed.purpose)
    throw new Refusal('The selected record changed during research. Run it again.', 409);
  const d = artifact.dossier;
  const reject = () => { throw new Refusal('Research returned incomplete or unsafe evidence.', 422); };
  if (JSON.stringify(d).length > 60000 || !Array.isArray(d.sources) || (d.resolved && !d.sources.length) ||
      !Array.isArray(d.people) || !Array.isArray(d.channels) || !Array.isArray(d.questions) ||
      !Array.isArray(d.findings) || !Array.isArray(d.coverage) || !Array.isArray(d.related) ||
      typeof d.resolved !== 'boolean' || !d.summary || !d.identifiers || (!d.resolved && d.recommendation)) reject();
  const refs = new Set(d.sources.map(s=>s.id));
  if (refs.size !== d.sources.length || d.sources.some(s=>!s.id || !s.label || !isPublicSource(s.url) || !Number.isFinite(Date.parse(s.observedAt)))) reject();
  // The private adapter attests to source observations. Neither a URL alone
  // nor a failed check can support a reusable field or financial figure.
  const financials = d.financials ?? [], grants = d.funding ?? [], fields = d.profile ?? [];
  const known = new Set(d.sources.filter(s => ['ok','partial'].includes(s.outcome)).map(s => s.id));
  const period = (s:string) => typeof s === 'string' && /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(s);
  const safe = (s:unknown, n:number) => typeof s === 'string' && !!s.trim() && s.length <= n && !/[<>@\u0000-\u001f]/.test(s);
  if (!Array.isArray(financials) || !Array.isArray(grants) || !Array.isArray(fields) ||
      financials.length>25 || grants.length>100 || fields.length>6 ||
      (!d.resolved && (financials.length || grants.length || fields.length))) reject();
  for (const row of [...financials,...grants,...fields]) {
    if (!row || !Array.isArray(row.refs) || !row.refs.length || !row.refs.every(id => known.has(id))) reject();
  }
  const numeric = new Set(['revenue','expenses','assets','liabilities','netAssets','programExpenses','employees','grantsPaid']);
  for (const {period:when,refs:_,...values} of financials) {
    if (!period(when) || !Object.keys(values).length || Object.entries(values).some(([key,value])=>
      !numeric.has(key) || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
      key === 'employees' && (!Number.isInteger(value) || value < 0))) reject();
  }
  for (const g of grants) {
    if ((!period(g.period) && g.period !== 'Undated') || !safe(g.funder,200) || !safe(g.basis,300) ||
        !Number.isFinite(g.amount) || g.amount < 0 || g.amount > Number.MAX_SAFE_INTEGER) reject();
  }
  if (new Set(fields.map(f=>f.field)).size !== fields.length) reject();
  for (const row of fields) {
    const {field,value} = row;
    if (field === 'topics') {
      if (!Array.isArray(value) || !value.length || value.length > 8 || value.some(t=>!safe(t,40) || t.includes('|'))) reject();
    } else if (!['name','city','state','website','mission'].includes(field) ||
      !safe(value, {name:160,city:80,state:2,website:200,mission:1200}[field]) ||
      (field === 'website' && !organizationSiteUrl('Website',value)) ||
      (field === 'state' && !/^[A-Z]{2}$/.test(value)) || (field === 'city' && /\d/.test(value))) reject();
  }
  for (const claim of [...d.people,...d.findings,...d.channels,...(d.recommendation ? [d.recommendation] : [])]) {
    if (!claim.refs?.length || !claim.refs.every(id=>refs.has(id))) reject();
  }
  if (!validResearchSites(seed, d)) reject();
  if (d.work !== undefined && (!d.resolved || !validWork(d.work))) reject();
  for (const channel of [...d.channels, ...(d.recommendation ? [d.recommendation] : [])]) {
    if ((channel.linkedin && (!channel.name || !linkedinProfile(channel.linkedin))) ||
        (channel.email && !workEmail(channel.email))) reject();
    if (channel.name && !d.people.some(p => p.name === channel.name && p.organization === channel.organization &&
        p.refs.some(id => channel.refs.includes(id)))) reject();
  }
  if (d.recommendation && (!d.recommendation.name || !d.channels.some(c =>
    c.name === d.recommendation!.name && c.organization === d.recommendation!.organization &&
    (['linkedin','email','phone'] as const).every(k => !d.recommendation![k] || c[k] === d.recommendation![k])))) reject();
  if (d.resolved && ((seed.ein && d.identifiers.ein && seed.ein.replace('-', '') !== d.identifiers.ein.replace('-', ''))
    || (seed.registration?.authority === 'RA000599' && d.identifiers.corporate && d.identifiers.corporate !== seed.registration.number))) reject();
  return d;
}
