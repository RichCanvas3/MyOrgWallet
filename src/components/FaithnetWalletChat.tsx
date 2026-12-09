import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Chip, Paper, Stack, Typography } from "@mui/material";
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
  useLinkedInBadge,
  useAccountBadge,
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
  const badge = useLinkedInBadge(account?.issuer, person.address);
  const googleBadge = useAccountBadge("google", account?.issuer, person.address);
  const emailBadge = useAccountBadge("email", account?.issuer, person.address);
  const badges = [
    { action: "linkedin", hook: badge, label: "Connect LinkedIn and create my personal badge" },
    { action: "google", hook: googleBadge, label: "Connect Google and create my personal badge" },
    { action: "email", hook: emailBadge, label: "Verify my email and create my personal credential" },
  ] as const;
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

  const personalRef = (match: (ref: { platform?: string; type?: string }) => boolean) =>
    saved.index?.refs.find(
      (ref) => ref.issuer === "myorgwallet" && ref.org === "personal" && match(ref)
    );
  const connected = [
    {
      label: "LinkedIn connected",
      ref: personalRef((r) => r.platform === "LinkedIn" && r.type === "SocialAccountCredential"),
    },
    {
      label: "Google connected",
      ref: personalRef((r) => r.platform === "Google" && r.type === "SocialAccountCredential"),
    },
    { label: "Email verified", ref: personalRef((r) => r.type === "EmailCredential") },
  ];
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
    if (
      /^(?:please\s+)?(?:(?:connect|verify|link) (?:my )?linkedin(?: account)?|(?:create|issue|request) (?:a |my )?(?:linkedin (?:social account )?(?:vc|credential)|social account (?:vc|credential) for linkedin))[.!]?$/i.test(
        content
      )
    ) {
      await badge.start();
      return;
    }
    const verify = /^(?:please\s+)?(?:(?:connect|verify|link) (?:my )?(google|email)(?: account| address)?|(?:create|issue|request) (?:a |my )?(google|email) (?:social account )?(?:vc|credential|badge))[.!]?$/i.exec(
      content
    );
    if (verify) {
      await ((verify[1] ?? verify[2]).toLowerCase() === "google" ? googleBadge : emailBadge).start();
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

  return (
    <Box
      component="main"
      sx={{ maxWidth: 1200, mx: "auto", p: { xs: 2, md: 3 }, width: "100%" }}
    >
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        mb={2}
      >
        <Box>
          <Typography variant="h4">Wallet chat</Typography>
          <Typography color="text.secondary">
            {nameOf(organization ?? person)}
          </Typography>
        </Box>
        <Button component={Link} to="/records">
          Credentials and attestations
        </Button>
        <Button component={Link} to="/wallet">
          Connected accounts
        </Button>
      </Stack>
      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: {
            xs: "1fr",
            md: "minmax(0, 3fr) minmax(280px, 2fr)",
          },
        }}
      >
        <Paper
          variant="outlined"
          sx={{ p: 2, minWidth: 0, display: "flex", flexDirection: "column" }}
        >
          <Box
            ref={transcript}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            sx={{
              flex: 1,
              minHeight: 150,
              maxHeight: "48vh",
              overflowY: "auto",
              overflowWrap: "anywhere",
            }}
          >
            <ChatBlock
              block={message(
                Role.Assistant,
                "Ask the MyOrgWallet workspace a question about " +
                  nameOf(organization ?? person) +
                  ", or start a credential or attestation."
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
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap" sx={{ py: 1 }}>
            <Button
              variant="outlined"
              disabled={asking}
              onClick={() => begin("credential")}
            >
              Create credential
            </Button>
            <Button
              variant="outlined"
              disabled={asking}
              component={Link}
              to="/records#saved-credentials"
            >
              Publish an attestation
            </Button>
          </Stack>
          {thread.kind && (
            <Button
              onClick={() =>
                setThread((prev) => ({ ...prev, kind: undefined }))
              }
            >
              Cancel draft
            </Button>
          )}
          {asking && (
            <Typography role="status">
              Asking the MyOrgWallet workspace…
            </Typography>
          )}
          {askError && (
            <Alert
              severity="warning"
              action={
                /custodian|permission|authorization|playbook|setup|configuration/i.test(
                  askError
                ) ? (
                  <Button component={Link} to="/workspace" size="small">
                    Open workspace setup
                  </Button>
                ) : undefined
              }
            >
              {askError}
            </Alert>
          )}
          <MessageBox
            placeholder={
              thread.kind
                ? "Enter the statement for your draft"
                : "Ask the MyOrgWallet workspace…"
            }
            ref={input}
            callApp={send}
            loading={false}
            setLoading={() => {}}
            allowImageAttachment="no"
            isLangGraphTaskRunning={asking}
          />
        </Paper>
        <Stack spacing={2}>
          <Typography>Credential issuer · {walletIssuer.name}</Typography>
          <WalletRecordSubject
            person={person}
            organization={organization}
            useOrganization={useOrganization}
            onChange={setUseOrganization}
          />
          {badges.map(({ action, hook, label }) => (
            <Stack key={action} spacing={1}>
              <Button variant="outlined" disabled={hook.pending} onClick={hook.start}>
                {hook.pending ? "Connecting to FaithNet Home…" : label}
              </Button>
              {hook.error && <Alert severity="error">{hook.error}</Alert>}
            </Stack>
          ))}
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {connected.map(
              ({ label, ref }) =>
                ref && (
                  <Chip
                    key={label}
                    component={Link}
                    clickable
                    variant="outlined"
                    label={label}
                    aria-label={"View saved credential: " + label}
                    to={
                      "/records#credential-" +
                      person.address.toLowerCase() +
                      "-" +
                      ref.hash
                    }
                  />
                )
            )}
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
          {thread.records.map((original) => {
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
              <Paper
                key={record.id}
                variant="outlined"
                sx={{ p: 2, overflowWrap: "anywhere" }}
              >
                <Typography variant="h6">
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
                <Typography variant="body2">
                  Issuer ·{" "}
                  {record.document.proof
                    ? record.document.issuer
                    : walletIssuer.name}
                </Typography>
                <Typography variant="body2">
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
                      <Button onClick={() => save(record)}>
                        Create credential in{" "}
                        {record.holderOrg ? "organization" : "personal"} vault
                      </Button>
                    )
                  )}
                  <Button onClick={() => download(record)}>
                    Download {record.document.proof ? "signed record" : "draft"}
                  </Button>
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      </Box>
    </Box>
  );
}
