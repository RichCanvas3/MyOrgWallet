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
import type { useOrgEmailBadge } from "../service/faithnetRecords";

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
