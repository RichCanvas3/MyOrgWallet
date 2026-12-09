import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import type { useOrgEmailBadge, useWebsiteBadge } from "../service/faithnetRecords";

function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Stack direction="row" alignItems="center" gap={1}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 56 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all", flex: 1 }}>
        {value}
      </Typography>
      <Tooltip title={copied ? "Copied" : "Copy"}>
        <IconButton size="small" aria-label={"Copy " + label} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}>
          <ContentCopyIcon fontSize="inherit" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

/** The organization's website: proven by the Domain badge's DNS record or a meta tag on its home page. */
export function WebsiteDialog({
  open,
  onClose,
  initialUrl,
  organizationName,
  badge,
  verifiedDomains = [],
}: {
  open: boolean;
  onClose: () => void;
  initialUrl?: string;
  organizationName?: string;
  badge: ReturnType<typeof useWebsiteBadge>;
  /** Domains the organization's Domain badges prove: a site on one of them needs no other proof. */
  verifiedDomains?: string[];
}) {
  const [url, setUrl] = useState(initialUrl ?? "");
  const host = url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  const proven = !badge.proof && verifiedDomains.includes(host);
  const [how, setHow] = useState<"dns" | "meta">("dns");
  useEffect(() => {
    if (open && !badge.proof) setUrl(initialUrl ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialUrl]);
  const { proof } = badge;
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Add {organizationName ? organizationName + "'s" : "the"} website badge</DialogTitle>
      <DialogContent dividers>
        {!badge.ready ? (
          <Alert severity="info">Choose an organization you steward in the top bar.</Alert>
        ) : !proof ? (
          <Stack
            component="form"
            spacing={2}
            onSubmit={(e) => {
              e.preventDefault();
              void badge.getProof(url);
            }}
          >
            <TextField autoFocus label="Website" placeholder="example.org" value={url} onChange={(e) => setUrl(e.target.value)} />
            {proven && (
              <Alert severity="success">
                Your Domain badge already proves {host}. Adding the website loads https://{host}/ and records the
                name the site gives itself.
              </Alert>
            )}
            {badge.notYet && <Alert severity="warning">{badge.notYet}</Alert>}
          </Stack>
        ) : (
          <Stack spacing={2}>
            <Typography variant="body2">
              Show that the organization controls <b>{proof.url}</b> in either way:
            </Typography>
            <Tabs value={how} onChange={(_, v) => setHow(v)} sx={{ minHeight: 0 }}>
              <Tab value="dns" label="DNS record" />
              <Tab value="meta" label="Meta tag" />
            </Tabs>
            {how === "dns" ? (
              <>
                <Typography variant="body2" color="text.secondary">
                  If you added the Domain badge for {proof.host}, this record is already published: just check.
                </Typography>
                <Box sx={{ p: 1.5, bgcolor: "grey.100", borderRadius: 1 }}>
                  <Copyable label="Type" value={proof.dns.recordType} />
                  <Copyable label="Name" value={proof.dns.recordName} />
                  <Copyable label="Value" value={proof.dns.recordValue} />
                </Box>
              </>
            ) : (
              <>
                <Typography variant="body2" color="text.secondary">
                  Add this tag inside the <code>&lt;head&gt;</code> of the home page:
                </Typography>
                <Box sx={{ p: 1.5, bgcolor: "grey.100", borderRadius: 1 }}>
                  <Copyable label="Tag" value={proof.meta} />
                </Box>
              </>
            )}
            {badge.notYet && <Alert severity="warning">{badge.notYet}</Alert>}
          </Stack>
        )}
        {badge.error && <Alert severity="error" sx={{ mt: 2 }}>{badge.error}</Alert>}
      </DialogContent>
      <DialogActions>
        {proof && <Button onClick={badge.reset}>Use a different website</Button>}
        <Button onClick={onClose}>Close</Button>
        {badge.ready &&
          (proof ? (
            <Button variant="contained" disabled={badge.pending} onClick={() => void badge.checkAndAdd().then((ok) => ok && onClose())}>
              {badge.pending ? "Checking…" : "Check and add badge"}
            </Button>
          ) : proven ? (
            <Button variant="contained" disabled={badge.pending} onClick={() => void badge.checkAndAdd(host).then((ok) => ok && onClose())}>
              {badge.pending ? "Checking…" : "Add website badge"}
            </Button>
          ) : (
            <Button variant="contained" disabled={badge.pending || url.trim().length < 3} onClick={() => void badge.getProof(url)}>
              {badge.pending ? "Preparing…" : "Continue"}
            </Button>
          ))}
      </DialogActions>
    </Dialog>
  );
}

/** The organization's contact address: a code to the address, then approval at Home into the organization's vault. */
export function OrgEmailDialog({
  open,
  onClose,
  initialEmail,
  organizationName,
  badge,
}: {
  open: boolean;
  onClose: () => void;
  initialEmail?: string;
  organizationName?: string;
  badge: ReturnType<typeof useOrgEmailBadge>;
}) {
  const [email, setEmail] = useState(initialEmail ?? "");
  const [code, setCode] = useState("");
  useEffect(() => {
    if (open && !badge.state) setEmail(initialEmail ?? "");
    if (open) setCode("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialEmail]);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Add {organizationName ? organizationName + "'s" : "the organization's"} email badge</DialogTitle>
      <DialogContent dividers>
        {!badge.ready ? (
          <Alert severity="info">Choose an organization you steward in the top bar.</Alert>
        ) : !badge.state ? (
          <Stack
            component="form"
            spacing={2}
            onSubmit={(e) => {
              e.preventDefault();
              void badge.sendCode(email);
            }}
          >
            <Typography variant="body2" color="text.secondary">
              A contact address for the organization, such as info@ or office@ at its domain.
            </Typography>
            <TextField autoFocus type="email" label="Organization email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Stack>
        ) : (
          <Stack
            component="form"
            spacing={2}
            onSubmit={(e) => {
              e.preventDefault();
              void badge.verify(code).then((ok) => ok && onClose());
            }}
          >
            <Typography variant="body2">We sent a 6-digit code to {email}.</Typography>
            {badge.devCode && <Alert severity="info">Test code: {badge.devCode}</Alert>}
            <TextField
              autoFocus
              label="Code"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </Stack>
        )}
        {badge.error && <Alert severity="error" sx={{ mt: 2 }}>{badge.error}</Alert>}
      </DialogContent>
      <DialogActions>
        {badge.state && <Button onClick={badge.reset}>Use a different address</Button>}
        <Button onClick={onClose}>Close</Button>
        {badge.ready &&
          (badge.state ? (
            <Button variant="contained" disabled={badge.pending || code.length !== 6} onClick={() => void badge.verify(code).then((ok) => ok && onClose())}>
              {badge.pending ? "Checking…" : "Continue"}
            </Button>
          ) : (
            <Button variant="contained" disabled={badge.pending || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())} onClick={() => void badge.sendCode(email)}>
              {badge.pending ? "Sending…" : "Send code"}
            </Button>
          ))}
      </DialogActions>
    </Dialog>
  );
}
