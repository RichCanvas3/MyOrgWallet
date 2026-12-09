import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { Address } from "viem";
import { WalletRecordSubject } from "./WalletRecordSubject";
import { Link } from "react-router-dom";
import { useFaithnetSession, walletRequest } from "../context/faithnetSession";
import {
  credentialFields,
  credentialTypes,
  publicAttestationLabel,
  openRecordAtHome,
  useAccountBadge,
  badgeLabel,
  reserveRecordWindow,
  prepareRecord,
  walletIssuer,
  personalDraft,
  type RecordRequest,
  draftCredentialHash,
  readChatDrafts,
} from "../service/faithnetRecords";

import {
  acceptWalletReturn,
  useCredentialRefs,
  type RecordReturn,
} from "../service/walletRecordIndex";

type PublicRecord = {
  uid: string;
  hash: string;
  subject: string;
  issuer: string;
  party2: string;
  valid: boolean;
  type: string;
  schema: string;
  block: number;
};
type RecordList = { rows?: PublicRecord[]; error?: string };
function usePublicRecords(
  person: string,
  org: string | undefined,
  revision: number
) {
  const [state, setState] = useState<{
    individual: RecordList;
    organization: RecordList;
  }>({
    individual: {},
    organization: {},
  });
  useEffect(() => {
    let active = true;
    setState({ individual: {}, organization: {} });
    async function read(path: string): Promise<RecordList> {
      try {
        const { records } = await walletRequest(path);
        if (!Array.isArray(records))
          throw Error("FaithNet returned an incomplete attestation list.");
        return { rows: records };
      } catch (error) {
        return {
          error:
            error instanceof Error
              ? error.message
              : "The public registry is unavailable.",
        };
      }
    }
    async function load() {
      // The organization endpoint includes both of the selected wallet accounts in one registry snapshot.
      const combined = await read(
        org ? "records/public?org=" + encodeURIComponent(org) : "records/public"
      );
      if (!active) return;
      if (org && combined.error) {
        setState({ individual: {}, organization: combined });
        const individual = await read("records/public");
        if (active) setState({ individual, organization: combined });
        return;
      }
      const address = person.toLowerCase();
      const individual = combined.rows
        ? {
            rows: combined.rows.filter((r) =>
              [r.subject, r.issuer, r.party2].includes(address)
            ),
          }
        : combined;
      setState({ individual, organization: combined });
    }
    void load();
    return () => {
      active = false;
    };
  }, [person, org, revision]);
  return state;
}
function PublicAccountRecords({
  title,
  address,
  name,
  data,
}: {
  title: string;
  address: string;
  name?: string;
  data: RecordList;
}) {
  const addr = address.toLowerCase();
  const rows = data.rows?.filter((r) =>
    [r.subject, r.issuer, r.party2].includes(addr)
  );
  return (
    <Paper variant="outlined" sx={{ p: 2, overflowWrap: "anywhere" }}>
      <Typography variant="h6">
        {title} · {name || address}
      </Typography>
      <Typography variant="body2">{address}</Typography>
      {data.error ? (
        <Alert severity="warning">{data.error}</Alert>
      ) : !rows ? (
        <Typography role="status">Reading the FaithNet registry…</Typography>
      ) : !rows.length ? (
        <Typography>
          No public attestations found for this smart account.
        </Typography>
      ) : (
        rows.map((r) => (
          <Box
            id={"attestation-" + addr + "-" + r.uid}
            key={r.uid}
            sx={{ borderTop: 1, borderColor: "divider", pt: 1, mt: 1 }}
          >
            <Typography>
              {publicAttestationLabel(r.type, r.schema)} ·{" "}
              {r.valid ? "Valid" : "Revoked"} · Block {r.block}
            </Typography>
            <Typography variant="body2">
              Attestor ·{" "}
              {r.issuer === walletIssuer.address.toLowerCase()
                ? walletIssuer.name + " · "
                : ""}
              {r.issuer}
            </Typography>
            <Typography variant="body2">Subject · {r.subject}</Typography>
            {!/^0x0{40}$/.test(r.party2) && (
              <Typography variant="body2">Second party · {r.party2}</Typography>
            )}
            <Typography variant="body2">Credential hash · {r.hash}</Typography>
            <Typography variant="body2">Attestation UID · {r.uid}</Typography>
          </Box>
        ))
      )}
    </Paper>
  );
}
export function WalletRecords() {
  const { account } = useFaithnetSession();
  const person = account!;
  const org = person.organization;
  const [revision, refresh] = useState(0);
  const [useOrganization, setUseOrganization] = useState(false);
  const holderOrg =
    useOrganization && org?.relationship === "steward"
      ? org.address
      : undefined;
  const [type, setType] = useState("Evidence");
  const [socialProvider, setSocialProvider] = useState("LinkedIn");
  const [verifyEmail, setVerifyEmail] = useState(true);
  // LinkedIn, Google and email credentials are verified at FaithNet Home and saved in the personal vault.
  const badgeAction =
    type === "SocialAccount" && socialProvider === "LinkedIn"
      ? "linkedin"
      : type === "SocialAccount" && socialProvider === "Google"
      ? "google"
      : type === "Email" && verifyEmail
      ? "email"
      : undefined;
  const badge = useAccountBadge(
    badgeAction ?? "linkedin",
    person.issuer,
    person.address,
    badgeAction !== undefined
  );
  const [claims, setClaims] = useState<Record<string, string>>({});
  const [statement, setStatement] = useState("");
  const [receipt, setReceipt] = useState<RecordReturn>();
  const [error, setError] = useState("");
  const { individual, organization } = usePublicRecords(
    person.address,
    org?.address,
    revision
  );
  const saved = useCredentialRefs(person.address);
  const visibleRefs = saved.index?.refs.filter(
    (ref) => ref.org === "personal" || ref.org === org?.address.toLowerCase()
  );
  const orgs = person.organizations;
  const drafts = [...orgs, { address: "personal" }].flatMap((o) =>
    readChatDrafts(person.address, o.address).map((draft) => ({
      draft,
      org: o,
    }))
  );
  const linked = orgs.map((o) => o.address).join(",");
  useEffect(() => {
    let active = true;
    acceptWalletReturn(person.address, linked.split(","))
      .then((result) => {
        if (active && result) {
          setReceipt(result);
          refresh((n) => n + 1);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [person.address, linked]);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") refresh((n) => n + 1);
    };
    const timer = window.setInterval(check, 30000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  const uid = receipt?.kind === "receipt" ? receipt.ref.uid : undefined;
  const observed =
    !!uid &&
    [individual, organization].some((group) =>
      group.rows?.some((row) => row.uid === uid)
    );
  useEffect(() => {
    if (!uid || observed) return;
    const timer = window.setTimeout(() => refresh((n) => n + 1), 6500);
    return () => window.clearTimeout(timer);
  }, [uid, observed]);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("mow.record-receipts");
    channel.onmessage = ({ data }) => {
      if (
        !data ||
        data.state !== sessionStorage.getItem("mow.waiting-for-approval") ||
        data.person !== person.address ||
        (data.org !== "personal" && data.org !== org?.address)
      )
        return;
      sessionStorage.removeItem("mow.waiting-for-approval");
      setReceipt(data.result);
      refresh((n) => n + 1);
    };
    return () => channel.close();
  }, [person.address, org?.address]);
  const [publishing, setPublishing] = useState(false);
  async function publish(hash: string, type?: string, targetOrg?: Address) {
    if (publishing) return;
    setPublishing(true);
    setError("");
    let popup: Window | null = null;
    try {
      if (!type)
        throw Error(
          "Sync the credential’s vault to load the credential type before publishing."
        );
      popup = reserveRecordWindow();
      const proposal = await walletRequest("records/publish", {
        hash,
        type,
        organization: targetOrg,
      });
      if (
        proposal.person !== person.address.toLowerCase() ||
        proposal.hash !== hash ||
        !/^[a-f0-9]{64}$/.test(proposal.ticket) ||
        proposal.organization !== targetOrg ||
        !/^[a-z0-9-]+\.(me|org)$/.test(proposal.handle) ||
        !proposal.handle.endsWith(targetOrg ? ".org" : ".me")
      )
        throw Error(
          "The selected agent returned an invalid publication request."
        );
      review(
        {
          action: "publish",
          hash,
          type,
          ticket: proposal.ticket,
          handle: proposal.handle,
        },
        targetOrg,
        popup
      );
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
    } finally {
      setPublishing(false);
    }
  }
  function review(
    request: RecordRequest,
    targetOrg?: Address,
    popup?: Window | null
  ) {
    try {
      if (
        targetOrg &&
        (org?.address !== targetOrg || org.relationship !== "steward")
      )
        throw Error("Select an organization you steward.");
      openRecordAtHome(
        person.issuer,
        person.address,
        request,
        targetOrg,
        popup
      );
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
    }
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 50000)
        throw Error(
          "Choose the signed credential file downloaded at FaithNet Home."
        );
      const bundle = JSON.parse(await file.text());
      if (
        !bundle?.document?.proof ||
        !Array.isArray(bundle.document.type) ||
        !/^0x(?:[0-9a-f]{2})+$/i.test(bundle.issuerSignature) ||
        bundle.document.issuer?.toLowerCase() !==
          "eip155:34348:" + walletIssuer.address.toLowerCase() ||
        String(bundle.document.credentialSubject?.id).toLowerCase() !==
          "did:pkh:eip155:34348:" + person.address.toLowerCase()
      )
        throw Error(
          "Choose a credential signed by myorgwallet-app.org for your connected individual."
        );
      review({
        action: "import",
        document: bundle.document,
        issuerSignature: bundle.issuerSignature,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function issue() {
    if (!statement.trim()) return;
    const platform = claims.platform?.trim().toLowerCase();
    if (
      type === "SocialAccount" &&
      (platform === "linkedin" || platform === "google")
    ) {
      setSocialProvider(platform === "google" ? "Google" : "LinkedIn");
      return;
    }
    const details = Object.fromEntries(
      Object.entries(claims).filter(([, v]) => v.trim())
    );
    const document = prepareRecord(
      statement.trim(),
      holderOrg ?? person.address,
      type,
      details
    );
    review({ action: "issue", document }, holderOrg);
  }
  return (
    <Box
      component="main"
      sx={{ maxWidth: 960, mx: "auto", p: 3, overflowWrap: "anywhere" }}
    >
      <Stack spacing={3}>
        <Typography variant="h4">Credentials and attestations</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {receipt && (
          <Alert severity="success">
            {receipt.kind === "sync"
              ? "The wallet refreshed its credential references from FaithNet Home."
              : receipt.ref.uid
              ? "FaithNet Home returned the public attestation UID " +
                receipt.ref.uid +
                "."
              : receipt.ref.issuer === "myorgwallet"
              ? "FaithNet Home verified the signed credential in the selected vault."
              : "FaithNet Home returned the earlier organization credential."}
          </Alert>
        )}
        <Typography variant="h5" id="saved-credentials">
          Saved credentials
        </Typography>
        <Typography>Individual · {person.name || person.address}</Typography>
        {saved.error && <Alert severity="warning">{saved.error}</Alert>}
        {!saved.index && !saved.error && (
          <Typography role="status">Loading saved credentials…</Typography>
        )}
        {visibleRefs?.length === 0 && (
          <Typography>
            No saved credential references on this device. Sync a vault to load
            credentials issued earlier.
          </Typography>
        )}
        {visibleRefs?.map((ref) => {
          const owner = orgs.find((o) => o.address.toLowerCase() === ref.org);
          const issued = ref.issuer === "myorgwallet";
          const targetOrg = ref.org === "personal" ? undefined : owner?.address;
          const subject = (targetOrg ?? person.address).toLowerCase();
          const pub = (targetOrg ? organization : individual).rows?.find(
            (r) =>
              r.hash.toLowerCase() === ref.hash &&
              (issued
                ? r.subject === subject && r.issuer === subject
                : [r.subject, r.issuer, r.party2].includes(ref.org))
          );
          return (
            <Paper
              id={"credential-" + subject + "-" + ref.hash}
              key={ref.wallet + ref.hash}
              variant="outlined"
              sx={{ p: 2 }}
            >
              <Typography variant="h6">
                {ref.platform && ref.platform + " · "}
                {(ref.type || "VerifiableCredential").replace(
                  /([a-z])([A-Z])/g,
                  "$1 $2"
                )}
              </Typography>
              <Typography variant="body2">
                Credential issuer ·{" "}
                {issued
                  ? walletIssuer.name
                  : ref.issuer === "personal"
                  ? person.name || person.address
                  : owner?.name || ref.org}
              </Typography>
              <Typography variant="body2">
                {issued
                  ? targetOrg
                    ? "Organization vault · " + (owner?.name || targetOrg)
                    : "Personal vault · " + (person.name || person.address)
                  : "Earlier organization vault · " + (owner?.name || ref.org)}
              </Typography>
              <Typography variant="body2">
                Credential hash · {ref.hash}
              </Typography>
              {issued && (
                <Button
                  component="a"
                  href={
                    new URL(
                      (targetOrg ? "/org/" + targetOrg : "") +
                        "/library?open=" +
                        ref.hash.slice(2),
                      person.issuer
                    ).href
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  View signed credential at Home
                </Button>
              )}
              {pub ? (
                <Button href={"#attestation-" + subject + "-" + pub.uid}>
                  View {pub.valid ? "public" : "revoked"} attestation
                </Button>
              ) : ref.uid ? (
                <Typography variant="body2">
                  Public attestation UID from Home · {ref.uid}
                </Typography>
              ) : issued ? (
                <Button
                  disabled={
                    publishing ||
                    (!!targetOrg && owner?.relationship !== "steward")
                  }
                  onClick={() => publish(ref.hash, ref.type, targetOrg)}
                >
                  Publish public attestation
                </Button>
              ) : (
                owner?.relationship === "steward" && (
                  <Button
                    onClick={() =>
                      review({ action: "browse", org: owner.address })
                    }
                  >
                    Recover earlier credential
                  </Button>
                )
              )}
            </Paper>
          );
        })}
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button
            variant="outlined"
            onClick={() => review({ action: "personal" })}
          >
            Sync my personal vault
          </Button>
          {org?.relationship === "steward" && (
            <Button
              variant="outlined"
              onClick={() => review({ action: "personal" }, org.address)}
            >
              Sync organization vault
            </Button>
          )}
          <Button component="label">
            Import issuer-signed credential
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                void importFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </Button>
          {org?.relationship === "steward" && (
            <Button
              onClick={() => review({ action: "browse", org: org.address })}
            >
              Find earlier credentials in {org.name || org.address}
            </Button>
          )}
        </Stack>
        {drafts
          .filter(
            ({ draft }) =>
              (!draft.holderOrg || draft.holderOrg === org?.address) &&
              !draft.document.proof &&
              !saved.index?.refs.some(
                (r) =>
                  (r.draftHash || r.hash) ===
                  draftCredentialHash(
                    personalDraft(
                      draft.document,
                      draft.holderOrg ?? person.address
                    )
                  )
              )
          )
          .map(({ draft }) => (
            <Paper key={draft.id} variant="outlined" sx={{ p: 2 }}>
              <Typography variant="h6">
                {draft.kind === "attestation"
                  ? "Attestation draft"
                  : "Credential draft"}
              </Typography>
              <Typography>
                {String(draft.document.credentialSubject.statement)}
              </Typography>
              <Button
                onClick={() =>
                  review(
                    {
                      action: "issue",
                      document: personalDraft(
                        draft.document,
                        draft.holderOrg ?? person.address
                      ),
                    },
                    draft.holderOrg
                  )
                }
              >
                Create credential
              </Button>
            </Paper>
          ))}
        <Typography variant="h5">Public attestations on FaithNet</Typography>
        <PublicAccountRecords
          title="Individual"
          address={person.address}
          name={person.name}
          data={individual}
        />
        {org && (
          <PublicAccountRecords
            title="Organization"
            address={org.address}
            name={org.name}
            data={organization}
          />
        )}
        <Stack direction="row" flexWrap="wrap">
          <Button onClick={() => refresh((n) => n + 1)}>
            Refresh public attestations
          </Button>
        </Stack>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={2}>
            <Typography variant="h6">Create a verifiable credential</Typography>
            <Typography>Issuer · {walletIssuer.name}</Typography>
            <WalletRecordSubject
              person={person}
              organization={badgeAction ? undefined : org}
              useOrganization={useOrganization}
              onChange={setUseOrganization}
            />
            <TextField
              select
              label="Credential type"
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setClaims({});
              }}
            >
              {credentialTypes.map((t) => (
                <MenuItem key={t} value={t}>
                  {t.replace(/([a-z])([A-Z])/g, "$1 $2")}
                </MenuItem>
              ))}
            </TextField>
            {type === "SocialAccount" && (
              <TextField
                select
                size="small"
                label="Social account provider"
                value={socialProvider}
                onChange={(e) => setSocialProvider(e.target.value)}
              >
                <MenuItem value="LinkedIn">LinkedIn</MenuItem>
                <MenuItem value="Google">Google</MenuItem>
                <MenuItem value="Other">Other platform</MenuItem>
              </TextField>
            )}
            {type === "Email" && (
              <TextField
                select
                size="small"
                label="Email verification"
                value={verifyEmail ? "verify" : "statement"}
                onChange={(e) => setVerifyEmail(e.target.value === "verify")}
              >
                <MenuItem value="verify">Verify with a code from FaithNet Home</MenuItem>
                <MenuItem value="statement">Unverified statement</MenuItem>
              </TextField>
            )}
            {badgeAction ? (
              <>
                <Button variant="contained" disabled={badge.pending} onClick={badge.start}>
                  {badge.pending
                    ? "Connecting to FaithNet Home…"
                    : badgeAction === "email"
                    ? "Verify my email and create my personal credential"
                    : "Connect " +
                      badgeLabel[badgeAction] +
                      " and create my personal badge"}
                </Button>
                {badge.error && <Alert severity="error">{badge.error}</Alert>}
              </>
            ) : (
              <>
                {credentialFields[type].map((field) => (
                  <TextField
                    key={field}
                    label={field
                      .replace(/([A-Z])/g, " $1")
                      .replace(/^./, (s) => s.toUpperCase())}
                    value={claims[field] || ""}
                    inputProps={{ maxLength: 300 }}
                    onChange={(e) =>
                      setClaims((old) => ({ ...old, [field]: e.target.value }))
                    }
                  />
                ))}
                <TextField
                  label="Statement"
                  multiline
                  inputProps={{ maxLength: 2000 }}
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                />
                <Button
                  variant="contained"
                  disabled={!statement.trim()}
                  onClick={issue}
                >
                  Create credential
                </Button>
              </>
            )}
          </Stack>
        </Paper>

        <Stack direction="row">
          <Button component={Link} to="/chat/">
            Back to chat
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
