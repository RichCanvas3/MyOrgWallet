import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Chip, Paper, Stack, Typography } from "@mui/material";
import { BadgePanel } from "./BadgePanel";
import OrgLookup from "./OrgLookup";
import { DomainDialog } from "./DomainDialog";
import { OrgEmailDialog, WebsiteDialog } from "./OrgBadgeDialogs";
import { OnboardingGuide } from "./OnboardingGuide";
import { useOnboarding, type OnboardingAction } from "../service/onboarding";
import type { Address } from "viem";
import { WalletRecordSubject } from "./WalletRecordSubject";
import type { VerifiableCredential } from "@agenticprimitives/verifiable-credentials";
import { Link, useNavigate } from "react-router-dom";
import {
  walletRequest,
  useFaithnetSession,
  type SmartAccount,
} from "../context/faithnetSession";
import { Role, MessageType, type ChatMessage } from "../models/ChatCompletion";
import {
  prepareRecord,
  walletIssuer,
  personalDraft,
  draftCredentialHash,
  openRecordAtHome,
  useAccountBadge,
  useRegistrationBadge,
  useDomainBadge,
  useWebsiteBadge,
  useOrgEmailBadge,
  type AccountRole,
  type RecordKind,
} from "../service/faithnetRecords";
import { useCredentialRefs } from "../service/walletRecordIndex";
import ChatBlock from "./ChatBlock";
import MessageBox, { type MessageBoxHandles } from "./MessageBox";

type RecordItem = {
  id: string;
  kind: RecordKind;
  holderOrg?: Address;
  issuer: AccountRole;
  document: VerifiableCredential;
};
type Thread = {
  messages: ChatMessage[];
  records: RecordItem[];
  kind?: RecordKind;
};
const emptyThread: Thread = { messages: [], records: [] };
const message = (role: Role, content: string): ChatMessage => ({
  role,
  content,
  args: "",
  messageType: MessageType.Normal,
});
const nameOf = (account: SmartAccount) => account.name || account.address;
const labelOf = (kind: RecordKind) =>
  kind === "credential" ? "Credential" : "Attestation";

function readThread(key: string): Thread {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw) as Thread;
      if (Array.isArray(data.messages) && Array.isArray(data.records))
        return data;
    }
  } catch {
    /* A new thread also works when browser storage is unavailable. */
  }
  return emptyThread;
}

function download(record: RecordItem) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(record.document, null, 2)], {
      type: "application/json",
    })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${record.kind}-${
    record.document.proof ? "signed" : "draft"
  }-${record.id}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Props = {
  person: SmartAccount;
  organization?: (SmartAccount & { relationship: string }) | null;
};
export function FaithnetWalletChat({ person, organization }: Props) {
  const navigate = useNavigate();
  const key = `mow.chat.34348.${person.address.toLowerCase()}.${
    organization?.address.toLowerCase() ?? "personal"
  }`;
  const [thread, setThread] = useState(() => readThread(key));
  const [useOrganization, setUseOrganization] = useState(false);
  const holderOrg =
    useOrganization && organization?.relationship === "steward"
      ? organization.address
      : undefined;
  const saved = useCredentialRefs(person.address);
  const { account } = useFaithnetSession();
  const badge = useAccountBadge("linkedin", account?.issuer, person.address);
  const googleBadge = useAccountBadge("google", account?.issuer, person.address);
  const [emailOpen, setEmailOpen] = useState(false);
  // The organization lookup dialog, opened with a name to search (or "" to type one).
  const [lookup, setLookup] = useState<string | null>(null);
  const guide = useOnboarding(saved.index?.refs, organization);
  const registration = useRegistrationBadge(account?.issuer, person.address, organization);
  const domainBadge = useDomainBadge(account?.issuer, person.address, organization);
  // The domain dialog, opened with the domain the guide found (or "" to type one).
  const [domainOpen, setDomainOpen] = useState<string | null>(null);
  const websiteBadge = useWebsiteBadge(account?.issuer, person.address, organization);
  const [websiteOpen, setWebsiteOpen] = useState<string | null>(null);
  const orgEmailBadge = useOrgEmailBadge(account?.issuer, person.address, organization);
  const [orgEmailOpen, setOrgEmailOpen] = useState<string | null>(null);
  // The guide asked for a website or name: the next typed message answers it.
  const [answering, setAnswering] = useState<"website" | "name" | null>(null);
  const [error, setError] = useState("");
  const [askError, setAskError] = useState("");
  const [asking, setAsking] = useState(false);
  const pending = useRef(false);
  const input = useRef<MessageBoxHandles>(null);
  const transcript = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(thread));
    } catch {
      setError(
        "This browser could not save this chat. Download any records you want to keep."
      );
    }
    const element = transcript.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [key, thread]);

  function begin(kind: RecordKind) {
    setError("");
    setAskError("");
    setThread((prev) => ({
      ...prev,
      kind,
      messages: [
        ...prev.messages,
        message(
          Role.User,
          "Create " +
            (kind === "credential" ? "a credential." : "an attestation.")
        ),
        message(Role.Assistant, "What statement would you like to record?"),
      ],
    }));
    input.current?.focusTextarea();
  }

  async function send(raw: string) {
    const content = raw.trim();
    if (!content || pending.current) return;
    if (content.length > 2000) {
      setError("Use up to 2,000 characters.");
      return;
    }
    input.current?.reset();
    // An answer to the guide: when it was asked for, or a website while the guide is waiting for one.
    const field =
      answering ??
      (guide.awaiting === "website" && !thread.kind && /^\S+\.[a-z]{2,24}(?:\/\S*)?$/i.test(content) ? "website" : null);
    if (field && !thread.kind) {
      setAnswering(null);
      setThread((prev) => ({ ...prev, messages: [...prev.messages, message(Role.User, content)] }));
      await guide.ask({ [field]: content });
      return;
    }
    if (
      /^(?:please\s+)?(?:(?:connect|verify|link|add|get) (?:my |a )?linkedin(?: account)?|(?:create|issue|request|add|get) (?:a |my )?(?:linkedin (?:social account )?(?:vc|credential)|social account (?:vc|credential) for linkedin))[.!]?$/i.test(
        content
      )
    ) {
      await badge.start();
      return;
    }
    const find = /^(?:please\s+)?(?:find|look ?up|search(?: for)?)\s+(?:(?:the|my|our)\s+)?(?:(?:ein|state id|sos id|registration|organization|org|company|nonprofit|charity)s?\s*(?:for|of)?\s*)*(.*?)[.?!]?$/i.exec(
      content
    );
    if (find && /\b(?:ein|state id|sos|registration|organization|org|company|nonprofit|charity)\b/i.test(content)) {
      setLookup(find[1].trim() || organization?.name || "");
      return;
    }
    const verify = /^(?:please\s+)?(?:(?:connect|verify|link|add|get) (?:my |a )?(google|email)(?: account| address| badge)?|(?:create|issue|request|add|get) (?:a |my )?(google|email) (?:social account )?(?:vc|credential|badge))[.!]?$/i.exec(
      content
    );
    if (verify) {
      if ((verify[1] ?? verify[2]).toLowerCase() === "google") await googleBadge.start();
      else setEmailOpen(true);
      return;
    }
    const command =
      /^(?:please\s+)?(?:create|draft|prepare|start|make)\s+(?:a\s+|an\s+)?(?:verifiable\s+)?(credential|attestation)\b(?:\s*[:–-]\s*|\s+(?:that says|stating|that|for)\s+)?([\s\S]*)$/i.exec(
        content
      );
    const kind = command
      ? (command[1].toLowerCase() as RecordKind)
      : thread.kind;
    if (kind === "attestation") {
      setThread((prev) => ({ ...prev, kind: undefined }));
      navigate("/records#saved-credentials");
      return;
    }
    if (command && !command[2].trim().replace(/[.!]$/, "")) return begin(kind!);
    const statement = command ? command[2].trim() : content;
    if (statement.length > 2000) {
      setError("Use up to 2,000 characters for a statement.");
      return;
    }
    setError("");
    setAskError("");
    if (!kind) {
      pending.current = true;
      setAsking(true);
      setThread((prev) => ({
        ...prev,
        messages: [...prev.messages, message(Role.User, content)],
      }));
      try {
        const reply = await walletRequest("ask", {
          question: content,
          organization: organization?.address,
        });
        const answer = reply.sourceName
          ? reply.sourceName + " replied · " + reply.answer
          : reply.answer;
        setThread((prev) => ({
          ...prev,
          messages: [...prev.messages, message(Role.Assistant, answer)],
        }));
      } catch (err) {
        setAskError(
          err instanceof Error
            ? err.message
            : "The workspace could not answer this question."
        );
      } finally {
        pending.current = false;
        setAsking(false);
      }
      return;
    }
    const record: RecordItem = {
      id: crypto.randomUUID(),
      kind,
      issuer: "myorgwallet",
      holderOrg,
      document: prepareRecord(statement, holderOrg ?? person.address),
    };
    setThread((prev) => ({
      messages: [
        ...prev.messages,
        message(Role.User, content),
        message(Role.Assistant, labelOf(kind) + " draft ready for review."),
      ],
      records: [record, ...prev.records],
    }));
  }

  function save(record: RecordItem) {
    if (!account) return;
    try {
      if (
        record.holderOrg &&
        (record.holderOrg !== organization?.address ||
          organization.relationship !== "steward")
      )
        throw Error("Select the organization that owns this draft.");
      openRecordAtHome(
        account.issuer,
        person.address,
        {
          action: "issue",
          document: record.document,
        },
        record.holderOrg
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const drafts = thread.records.map((original) => {
    const record = original.document.proof
      ? original
      : {
          ...original,
          document: personalDraft(
            original.document,
            original.holderOrg ?? person.address
          ),
        };
    const ref = saved.index?.refs.find(
      (r) =>
        r.org === (record.holderOrg ?? "personal") &&
        (r.draftHash ?? r.hash) === draftCredentialHash(record.document)
    );
    return (
      <Paper key={record.id} variant="outlined" sx={{ p: 2, overflowWrap: "anywhere" }}>
        <Typography fontWeight={600}>
          {labelOf(record.kind)}{" "}
          {ref
            ? record.holderOrg
              ? "· Saved in organization vault"
              : "· Saved in personal vault"
            : record.document.proof
            ? "· Signed"
            : "draft"}
        </Typography>
        <Typography sx={{ my: 1, whiteSpace: "pre-wrap" }}>
          {String(record.document.credentialSubject.statement)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Subject ·{" "}
          {record.document.proof
            ? String(record.document.credentialSubject.id)
            : record.holderOrg
            ? organization?.name || record.holderOrg
            : nameOf(person)}
        </Typography>
        <Stack direction="row" gap={1} flexWrap="wrap" mt={1}>
          {ref ? (
            <Button component={Link} to="/records">
              View saved credential
            </Button>
          ) : (
            !record.document.proof && (
              <Button variant="contained" size="small" onClick={() => save(record)}>
                Save to {record.holderOrg ? "organization" : "personal"} vault
              </Button>
            )
          )}
          <Button size="small" onClick={() => download(record)}>
            Download
          </Button>
        </Stack>
      </Paper>
    );
  });
  function act(a: OnboardingAction) {
    setError("");
    if (a.kind === "badge") {
      if (a.badge === "email") setEmailOpen(true);
      else void (a.badge === "linkedin" ? badge : googleBadge).start();
    } else if (a.kind === "ask") {
      setAnswering(a.field);
      setThread((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          message(Role.Assistant, a.field === "website" ? "What is your organization's website?" : "What is the organization's legal name?"),
        ],
      }));
      input.current?.focusTextarea();
    } else if (a.kind === "registration") void registration.start(a.ref);
    else if (a.kind === "lookup") setLookup(a.name);
    else if (a.kind === "domain") setDomainOpen(a.domain ?? "");
    else if (a.kind === "org-website") setWebsiteOpen(a.url ?? "");
    else if (a.kind === "org-email") setOrgEmailOpen(a.email ?? "");
    else
      setThread((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          message(Role.Assistant, "Choose the organization you steward from the organization menu in the top bar, then pick its registration here."),
        ],
      }));
  }

  // Shortcuts only for what is still missing: badges already in the vault drop out.
  const refs = saved.index?.refs ?? [];
  const personalRefs = refs.filter((r) => r.issuer === "myorgwallet" && r.org === "personal");
  const holds = (type: string, platform?: string) =>
    personalRefs.some((r) => r.type === type && (!platform || r.platform === platform));
  const orgHolds = (type: string) =>
    !!organization && refs.some((r) => r.org === organization.address.toLowerCase() && r.type === type);
  const registered = orgHolds("StateRegistrationCredential");
  const quick = [
    !holds("SocialAccountCredential", "LinkedIn") && { label: "Add LinkedIn badge", run: () => void badge.start() },
    !holds("SocialAccountCredential", "Google") && { label: "Add Google badge", run: () => void googleBadge.start() },
    !holds("EmailCredential") && { label: "Add email badge", run: () => setEmailOpen(true) },
    !registered && { label: "Find an organization", run: () => setLookup(organization?.name ?? "") },
    organization?.relationship === "steward" &&
      !orgHolds("DomainRegistrationCredential") && {
        label: "Add domain badge",
        run: () => setDomainOpen(guide.step?.facts.domain ?? ""),
      },
    organization?.relationship === "steward" &&
      orgHolds("DomainRegistrationCredential") &&
      !orgHolds("WebsiteCredential") && { label: "Add website badge", run: () => setWebsiteOpen(guide.step?.facts.domain ?? "") },
    organization?.relationship === "steward" &&
      orgHolds("DomainRegistrationCredential") &&
      !orgHolds("EmailCredential") && {
        label: "Add organization email badge",
        run: () => setOrgEmailOpen(guide.step?.facts.domain ? "info@" + guide.step.facts.domain : ""),
      },
    { label: "Create credential", run: () => begin("credential") },
  ].filter((q): q is { label: string; run: () => void } => !!q);
  return (
    <Box
      component="main"
      sx={{
        flex: 1,
        minHeight: 0,
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(0, 5fr) minmax(360px, 7fr)" },
        height: { md: "calc(100vh - 64px)" },
      }}
    >
      <Box
        sx={{
          bgcolor: "#181818",
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          minHeight: { xs: "60vh", md: 0 },
        }}
      >
        <Box
          ref={transcript}
          role="log"
          aria-label="Conversation"
          aria-live="polite"
          sx={{ flex: 1, overflowY: "auto", overflowWrap: "anywhere" }}
        >
          <ChatBlock
            block={message(
              Role.Assistant,
              "Hello, " +
                (person.name?.split(/[ .]/)[0] || "there") +
                "! Ask me about " +
                nameOf(organization ?? person) +
                ", or add a badge to your wallet."
            )}
            loading={false}
            isLastBlock={false}
          />
          {thread.messages.map((block, index) => (
            <ChatBlock
              key={index}
              block={{ ...block, id: index + 1 }}
              loading={false}
              isLastBlock={index === thread.messages.length - 1}
            />
          ))}
          <OnboardingGuide
            step={guide.step}
            loading={guide.loading}
            error={guide.error || registration.error}
            busy={registration.pending}
            onAction={act}
            onRetry={() => void guide.ask()}
          />
          {asking && (
            <Typography role="status" sx={{ p: 2, color: "grey.400" }}>
              Thinking…
            </Typography>
          )}
        </Box>
        <Box sx={{ p: 1.5 }}>
          <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mb: 1 }}>
            {thread.kind ? (
              <Chip
                label="Cancel draft"
                variant="outlined"
                sx={{ color: "grey.300", borderColor: "grey.700" }}
                onClick={() => setThread((prev) => ({ ...prev, kind: undefined }))}
              />
            ) : (
              quick.map((q) => (
                <Chip
                  key={q.label}
                  label={q.label}
                  variant="outlined"
                  disabled={asking}
                  onClick={q.run}
                  sx={{ color: "grey.300", borderColor: "grey.700" }}
                />
              ))
            )}
          </Stack>
          {askError && (
            <Alert
              severity="warning"
              sx={{ mb: 1 }}
              action={
                /custodian|permission|authorization|playbook|setup|configuration/i.test(
                  askError
                ) ? (
                  <Button component={Link} to="/workspace" size="small">
                    Workspace setup
                  </Button>
                ) : undefined
              }
            >
              {askError}
            </Alert>
          )}
          {error && (
            <Alert severity="error" sx={{ mb: 1 }}>
              {error}
            </Alert>
          )}
          <MessageBox
            placeholder={
              thread.kind
                ? "Enter the statement for your credential"
                : answering === "website"
                ? "Your organization's website, e.g. example.org"
                : answering === "name"
                ? "The organization's legal name"
                : "Ask MyOrgWallet…"
            }
            ref={input}
            callApp={send}
            loading={false}
            setLoading={() => {}}
            allowImageAttachment="no"
            isLangGraphTaskRunning={asking}
          />
        </Box>
      </Box>
      <Box sx={{ bgcolor: "grey.100", p: { xs: 2, md: 3 }, overflowY: "auto" }}>
        <Stack spacing={3}>
          <BadgePanel
            home={account?.issuer}
            person={person}
            organization={organization}
            refs={saved.index?.refs ?? []}
            linkedin={badge}
            google={googleBadge}
            emailOpen={emailOpen}
            onEmailOpen={setEmailOpen}
            onFindOrganization={(name) => setLookup(name)}
            onAddDomain={() => setDomainOpen(guide.step?.facts.domain ?? "")}
            onAddWebsite={() => setWebsiteOpen(guide.step?.facts.domain ?? "")}
            onAddOrgEmail={() => setOrgEmailOpen(guide.step?.facts.domain ? "info@" + guide.step.facts.domain : "")}
          />
          <WebsiteDialog
            verifiedDomains={refs
              .filter((r) => organization && r.org === organization.address.toLowerCase() && r.type === "DomainRegistrationCredential")
              .map((r) => (r.display ?? "").split(" · ")[0])
              .filter(Boolean)}
            open={websiteOpen !== null}
            initialUrl={websiteOpen ?? ""}
            onClose={() => setWebsiteOpen(null)}
            organizationName={organization?.name}
            badge={websiteBadge}
          />
          <OrgEmailDialog
            open={orgEmailOpen !== null}
            initialEmail={orgEmailOpen ?? ""}
            onClose={() => setOrgEmailOpen(null)}
            organizationName={organization?.name}
            badge={orgEmailBadge}
          />
          <DomainDialog
            open={domainOpen !== null}
            initialDomain={domainOpen ?? ""}
            onClose={() => setDomainOpen(null)}
            organizationName={organization?.name}
            badge={domainBadge}
          />
          <OrgLookup
            open={lookup !== null}
            initialName={lookup ?? ""}
            onClose={() => setLookup(null)}
            badgeFor={registration.ready ? organization?.name || "this organization" : undefined}
            onAddBadge={(ref) => void registration.start(ref).then((opened) => opened && setLookup(null))}
            badgeBusy={registration.pending}
          />
          {(thread.kind || drafts.length > 0) && (
            <Stack spacing={1.5}>
              <Typography variant="h6">Credential drafts</Typography>
              <Typography variant="body2" color="text.secondary">
                Issued by {walletIssuer.name}
              </Typography>
              <WalletRecordSubject
                person={person}
                organization={organization}
                useOrganization={useOrganization}
                onChange={setUseOrganization}
              />
              {drafts}
            </Stack>
          )}
        </Stack>
      </Box>
    </Box>
  );
}
