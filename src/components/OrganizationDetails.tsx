import { useState, type ReactNode } from "react";
import {
  Alert, Box, Chip, CircularProgress, Divider, IconButton, Link, Stack, Tooltip, Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import type { Organization, Profile } from "../../sos-lookup-mcp/src/records";

const labels: Record<string, string> = {
  sos: "State ID", ein: "EIN", lei: "LEI", charity: "Charity ID", uei: "UEI", cik: "SEC CIK", registration: "Registration",
};

export function statusColor(status: string | null) {
  if (!status) return "default";
  if (/\b(inactive|delinquent|noncompliant|revoked|dissolved|expired|suspended|withdrawn|forfeited|merged|consolidat\w+|cancell?ed|terminated|not in good standing)\b/i.test(status)) return "warning";
  return /^(active|good standing|exempt|exists|tax-exempt)\b/i.test(status) ? "success" : "default";
}

export function RegistryLink({ url, children }: { url?: string | null; children: ReactNode }) {
  if (!url || !/^https?:\/\//i.test(url)) return <>{children}</>;
  return (
    <Link href={url} target="_blank" rel="noreferrer" underline="hover">
      {children} <OpenInNewIcon sx={{ fontSize: "1em", verticalAlign: "middle" }} />
    </Link>
  );
}

function Copy({ value }: { value: string }) {
  const [feedback, setFeedback] = useState("Copy");
  return (
    <Tooltip title={feedback}>
      <IconButton size="small" aria-label={"Copy " + value}
        onClick={async () => {
          try { await navigator.clipboard.writeText(value); setFeedback("Copied"); }
          catch { setFeedback("Select the value to copy it"); }
        }}>
        <ContentCopyIcon fontSize="inherit" />
      </IconButton>
    </Tooltip>
  );
}

type Props = {
  org: Organization;
  details: Pick<Profile, "people" | "history"> | null;
  loading?: boolean;
  showEvidence?: boolean;
};

export function OrganizationDetails({ org, details, loading, showEvidence }: Props) {
  const { people, history } = details ?? {};
  const status = org.legalStatus.status;
  const business = org.registrations.some((r) => r.kind === "business");
  const evidence = (id: string) => org.evidence.find((e) => e.id === id);
  const unavailable = org.sources.filter((s) => /unavailable|failed|rate_limited/.test(s.status));
  return (
    <Stack spacing={2} sx={{ overflowWrap: "anywhere" }}>
      <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
        {status && <Chip size="small" label={status} color={statusColor(status)} />}
        <Typography variant="body2">
          {[org.entityType, org.formed && "Formed " + org.formed, org.jurisdictionOfFormation].filter(Boolean).join(" · ")}
        </Typography>
      </Stack>
      {business && !status && <Typography variant="body2">The business register gives no standing.</Typography>}
      {org.identifiers.length > 0 && (
        <Box>
          <Typography variant="subtitle2" gutterBottom>Identifiers</Typography>
          {org.identifiers.map((i) => (
            <Stack key={i.scheme + i.value} direction="row" alignItems="center" flexWrap="wrap" gap={0.75}>
              <Typography variant="body2" sx={{ minWidth: 84, color: "text.secondary" }}>
                {labels[i.scheme] ?? i.scheme}
              </Typography>
              <Typography variant="body2" sx={{ fontFamily: "monospace" }}>{i.value}</Typography>
              <Copy value={i.value} />
              {evidence(i.evidence)?.confidence === "probable" && (
                <Tooltip title={"Linked by name from " + evidence(i.evidence)?.source + ". Confirm before relying on it."}>
                  <Chip size="small" variant="outlined" color="warning" label="Name match" />
                </Tooltip>
              )}
            </Stack>
          ))}
        </Box>
      )}
      {(org.principalAddress || org.registeredAgent || org.website) && (
        <Box>
          {org.principalAddress && <Typography variant="body2">{org.principalAddress}</Typography>}
          {org.registeredAgent && <Typography variant="body2">Registered agent · {org.registeredAgent}</Typography>}
          {org.website && <Typography variant="body2"><RegistryLink url={org.website}>{org.website}</RegistryLink></Typography>}
        </Box>
      )}
      {org.registrations.length > 0 && (
        <Stack spacing={0.75}>
          <Divider />
          <Typography variant="subtitle2">Registrations</Typography>
          {org.registrations.map((r) => (
            <Typography key={r.authority + r.localId} variant="body2">
              <RegistryLink url={r.url}>{r.authorityName}</RegistryLink>
              {" · "}{[r.localId, r.legalName !== org.legalName && r.legalName, r.status,
                evidence(r.evidence)?.confidence === "probable" && "Name match"].filter(Boolean).join(" · ")}
            </Typography>
          ))}
        </Stack>
      )}
      {loading && <CircularProgress aria-label="Loading people and filings" size={20} />}
      {details && !people && <Alert severity="warning">The list of officers is unavailable.</Alert>}
      {people && people.people.length > 0 && (
        <Box>
          <Typography variant="subtitle2" gutterBottom>People listed</Typography>
          {people.people.map((p, i) => (
            <Typography key={i} variant="body2">
              {p.name} <Typography component="span" variant="body2" color="text.secondary">· {p.role}</Typography>
            </Typography>
          ))}
          <Typography variant="caption" color="text.secondary">
            A registry listing alone does not establish authority to act for the organization.
          </Typography>
        </Box>
      )}
      {people?.charitablePurpose && <Typography variant="body2">{people.charitablePurpose}</Typography>}
      {details && !history && <Alert severity="warning">Trade names and recent filings are unavailable.</Alert>}
      {history && history.tradeNames.length > 0 && (
        <Box>
          <Typography variant="subtitle2" gutterBottom>Trade names</Typography>
          {history.tradeNames.map((t, i) => <Typography key={i} variant="body2">{[t.name, t.status, t.effective].filter(Boolean).join(" · ")}</Typography>)}
        </Box>
      )}
      {history && history.filings.length > 0 && (
        <Box>
          <Typography variant="subtitle2" gutterBottom>Recent filings</Typography>
          {history.filings.map((f, i) => (
            <Typography key={i} variant="body2">{[f.received, f.filing, f.comment, showEvidence && f.id].filter(Boolean).join(" · ")}</Typography>
          ))}
        </Box>
      )}
      {unavailable.length > 0 && (
        <Alert severity="info">Some sources were unavailable. Results may be incomplete for {unavailable.map((s) => s.source).join(", ")}.</Alert>
      )}
      {showEvidence && org.evidence.length > 0 && (
        <Box component="details">
          <Typography component="summary" variant="subtitle2" sx={{ cursor: "pointer" }}>Sources and evidence</Typography>
          {org.evidence.map((e) => (
            <Box key={e.id} sx={{ mt: 1.5 }}>
              <Typography variant="body2"><RegistryLink url={e["prov:wasDerivedFrom"]}>{e.source}</RegistryLink></Typography>
              <Typography variant="body2">{e.value}</Typography>
              <Typography variant="caption" color="text.secondary">
                {e.method} · {e.confidence}{e.sourceUpdated && " · Updated " + e.sourceUpdated}
                {" · Retrieved " + e["prov:generatedAtTime"].slice(0, 10)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
    </Stack>
  );
}
