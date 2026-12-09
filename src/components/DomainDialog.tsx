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
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import type { useDomainBadge } from "../service/faithnetRecords";

function Field({ label, value }: { label: string; value: string }) {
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

/** Prove the organization controls its domain: one DNS TXT record, checked here, approved at Home. */
export function DomainDialog({
  open,
  onClose,
  initialDomain,
  organizationName,
  badge,
}: {
  open: boolean;
  onClose: () => void;
  initialDomain?: string;
  organizationName?: string;
  badge: ReturnType<typeof useDomainBadge>;
}) {
  const [domain, setDomain] = useState(initialDomain ?? "");
  useEffect(() => {
    if (open && !badge.record) setDomain(initialDomain ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialDomain]);
  const { record } = badge;
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Add {organizationName ? organizationName + "'s" : "the"} domain & website badge</DialogTitle>
      <DialogContent dividers>
        {!badge.ready ? (
          <Alert severity="info">Choose an organization you steward in the top bar.</Alert>
        ) : !record ? (
          <Stack
            component="form"
            spacing={2}
            onSubmit={(e) => {
              e.preventDefault();
              void badge.getRecord(domain);
            }}
          >
            <Typography variant="body2" color="text.secondary">
              You'll publish one DNS record to show the organization controls its domain. If its website loads there,
              the badge also records the site's address and name.
            </Typography>
            <TextField autoFocus label="Domain" placeholder="example.org" value={domain} onChange={(e) => setDomain(e.target.value)} />
          </Stack>
        ) : (
          <Stack spacing={2}>
            <Typography variant="body2">
              In your DNS provider for <b>{record.domain}</b> (for example Cloudflare, GoDaddy or Google Domains), add this record:
            </Typography>
            <Box sx={{ p: 1.5, bgcolor: "grey.100", borderRadius: 1 }}>
              <Field label="Type" value={record.recordType} />
              <Field label="Name" value={record.recordName} />
              <Field label="Value" value={record.recordValue} />
            </Box>
            <Typography variant="caption" color="text.secondary">
              Some providers add the domain for you: then enter only <code>_myorgwallet</code> as the name. New records
              usually appear within a few minutes.
            </Typography>
            {badge.notYet && (
              <Alert severity="warning">
                The record isn't visible yet
                {badge.notYet.length ? ` (${badge.notYet.length} other TXT value${badge.notYet.length > 1 ? "s" : ""} found at that name)` : ""}.
                Check the name and value, wait a few minutes, then check again.
              </Alert>
            )}
          </Stack>
        )}
        {badge.error && <Alert severity="error" sx={{ mt: 2 }}>{badge.error}</Alert>}
      </DialogContent>
      <DialogActions>
        {record && <Button onClick={badge.reset}>Use a different domain</Button>}
        <Button onClick={onClose}>Close</Button>
        {badge.ready &&
          (record ? (
            <Button
              variant="contained"
              disabled={badge.pending}
              onClick={() => void badge.checkAndAdd().then((opened) => opened && onClose())}
            >
              {badge.pending ? "Checking…" : "Check and add badge"}
            </Button>
          ) : (
            <Button variant="contained" disabled={badge.pending || domain.trim().length < 3} onClick={() => void badge.getRecord(domain)}>
              {badge.pending ? "Preparing…" : "Get DNS record"}
            </Button>
          ))}
      </DialogActions>
    </Dialog>
  );
}
