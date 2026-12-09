import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { callSkill } from "../service/workspaceAgent";

type Candidate = {
  ref: string;
  name: string;
  status: string | null;
  entityType: string | null;
  formed: string | null;
  address: string | null;
  ein: string | null;
  einSource: string | null;
  source: string;
};
type SearchResult = { candidates: Candidate[]; sources: { source: string; status: string }[] };
type Identifier = { scheme: string; value: string; authorityName: string; evidence: string };
type Evidence = { id: string; claim: string; source: string; method: string; confidence: string; "prov:wasDerivedFrom": string };
type Organization = {
  ref: string;
  legalName: string;
  entityType: string | null;
  jurisdictionOfFormation: string | null;
  formed: string | null;
  legalStatus: { status: string | null; goodStanding: boolean; legallyExists: boolean };
  principalAddress: string | null;
  registeredAgent: string | null;
  website: string | null;
  identifiers: Identifier[];
  registrations: { kind: string; authorityName: string; localId: string; status: string | null; url: string }[];
  evidence: Evidence[];
};
type Details = {
  people: { people: { name: string; role: string; source: string }[]; charitablePurpose: string | null };
  history: { filings: { id: string; filing: string; comment: string | null; received: string | null }[]; tradeNames: { name: string }[] };
};

const schemeLabel: Record<string, string> = {
  sos: "State ID",
  ein: "EIN",
  lei: "LEI",
  charity: "Charity ID",
  uei: "UEI",
  cik: "SEC CIK",
  registration: "Registration",
};
const statusColor = (s: string | null) =>
  !s ? "default" : /good|active|exempt|exists/i.test(s) ? "success" : /delinquent|noncompliant/i.test(s) ? "warning" : "default";

function Copy({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip title={copied ? "Copied" : "Copy"}>
      <IconButton
        size="small"
        aria-label={"Copy " + value}
        onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
      >
        <ContentCopyIcon fontSize="inherit" />
      </IconButton>
    </Tooltip>
  );
}

/** Find an organization's state ID and EIN in public registries, then see everything linked to it. */
export default function OrgLookup({
  open,
  onClose,
  initialName,
  badgeFor,
  onAddBadge,
  badgeBusy,
}: {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  /** The stewarded organization a registration can be added to as a badge. */
  badgeFor?: string;
  onAddBadge?: (ref: string) => void;
  badgeBusy?: boolean;
}) {
  const [name, setName] = useState(initialName ?? "");
  const [results, setResults] = useState<SearchResult | null>(null);
  const [org, setOrg] = useState<Organization | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  useEffect(() => {
    if (!open) return;
    setName(initialName ?? "");
    setResults(null);
    setOrg(null);
    setError(null);
    if (initialName && initialName.trim().length >= 2) void search(initialName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialName]);

  async function search(query = name) {
    const id = ++run.current;
    setBusy(true);
    setError(null);
    setOrg(null);
    try {
      const r = await callSkill<SearchResult>("myorgwallet.org.search", { name: query.trim() });
      if (id === run.current) setResults(r);
    } catch (e) {
      if (id === run.current) setError(e instanceof Error ? e.message : "The search failed.");
    } finally {
      if (id === run.current) setBusy(false);
    }
  }

  async function choose(ref: string) {
    const id = ++run.current;
    setBusy(true);
    setError(null);
    setDetails(null);
    try {
      const { organization } = await callSkill<{ organization: Organization }>("myorgwallet.org.resolve", { ref });
      if (id !== run.current) return;
      setOrg(organization);
      setBusy(false);
      const d = await callSkill<Details>("myorgwallet.org.details", { ref: organization.ref });
      if (id === run.current) setDetails(d);
    } catch (e) {
      if (id === run.current) {
        setError(e instanceof Error ? e.message : "The lookup failed.");
        setBusy(false);
      }
    }
  }

  const missing = results?.sources.filter((s) => s.status === "unavailable").map((s) => s.source) ?? [];
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        {org && (
          <IconButton size="small" aria-label="Back to results" onClick={() => ((run.current += 1), setOrg(null))}>
            <ArrowBackIcon fontSize="small" />
          </IconButton>
        )}
        {org ? org.legalName : "Find an organization"}
      </DialogTitle>
      <DialogContent dividers>
        {!org && (
          <Stack
            component="form"
            direction="row"
            gap={1}
            sx={{ mb: 2 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim().length >= 2) void search();
            }}
          >
            <TextField
              autoFocus
              fullWidth
              size="small"
              label="Organization name (Colorado)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" variant="contained" disabled={busy || name.trim().length < 2}>
              Search
            </Button>
          </Stack>
        )}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {busy && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
            <CircularProgress size={28} />
          </Box>
        )}
        {!org && !busy && results && (
          <>
            {missing.length > 0 && (
              <Alert severity="info" sx={{ mb: 1 }}>
                {missing.join(", ")} could not be reached; results may be incomplete.
              </Alert>
            )}
            {results.candidates.length ? (
              <List dense disablePadding>
                {results.candidates.map((c) => (
                  <ListItemButton key={c.ref} onClick={() => void choose(c.ref)} divider>
                    <ListItemText
                      primary={
                        <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                          <span>{c.name}</span>
                          {c.status && <Chip size="small" label={c.status} color={statusColor(c.status)} variant="outlined" />}
                        </Stack>
                      }
                      secondary={[
                        c.ref.startsWith("RA000599:") ? "State ID " + c.ref.slice(9) : c.source,
                        c.ein && "EIN " + c.ein,
                        c.entityType,
                        c.formed && "formed " + c.formed,
                        c.address,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  </ListItemButton>
                ))}
              </List>
            ) : (
              <Typography color="text.secondary">No registered organization matches that name.</Typography>
            )}
          </>
        )}
        {org && !busy && (
          <Stack spacing={2}>
            <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
              <Chip
                label={org.legalStatus.status ?? "Status unknown"}
                color={statusColor(org.legalStatus.status)}
              />
              {org.entityType && <Typography variant="body2">{org.entityType}</Typography>}
              {org.formed && <Typography variant="body2" color="text.secondary">formed {org.formed}</Typography>}
            </Stack>
            <Box>
              <Typography variant="subtitle2" gutterBottom>Identifiers</Typography>
              {org.identifiers.map((i) => {
                const ev = org.evidence.find((e) => e.id === i.evidence);
                return (
                  <Stack key={i.scheme + i.value} direction="row" alignItems="center" gap={1}>
                    <Typography variant="body2" sx={{ minWidth: 90, color: "text.secondary" }}>
                      {schemeLabel[i.scheme] ?? i.scheme}
                    </Typography>
                    <Typography variant="body2" sx={{ fontFamily: "monospace" }}>{i.value}</Typography>
                    <Copy value={i.value} />
                    {ev?.confidence === "probable" && (
                      <Tooltip title={"Linked by name from " + ev.source + ". Confirm it before relying on it."}>
                        <Chip size="small" variant="outlined" color="warning" label="name match" />
                      </Tooltip>
                    )}
                  </Stack>
                );
              })}
              {!org.identifiers.some((i) => i.scheme === "ein") && (
                <Typography variant="caption" color="text.secondary">
                  No public EIN: the IRS publishes EINs only for tax-exempt organizations.
                </Typography>
              )}
            </Box>
            {(org.principalAddress || org.registeredAgent || org.website) && (
              <Box>
                {org.principalAddress && <Typography variant="body2">{org.principalAddress}</Typography>}
                {org.registeredAgent && (
                  <Typography variant="body2" color="text.secondary">Registered agent: {org.registeredAgent}</Typography>
                )}
                {org.website && (
                  <Link variant="body2" href={org.website} target="_blank" rel="noreferrer">{org.website}</Link>
                )}
              </Box>
            )}
            <Divider />
            <Box>
              <Typography variant="subtitle2" gutterBottom>Registrations</Typography>
              {org.registrations.map((r) => (
                <Typography key={r.kind + r.localId} variant="body2">
                  <Link href={r.url} target="_blank" rel="noreferrer">{r.authorityName}</Link> · {r.localId}
                  {r.status ? " · " + r.status : ""}
                </Typography>
              ))}
            </Box>
            {!details ? (
              <CircularProgress size={20} />
            ) : (
              <>
                {details.people.people.length > 0 && (
                  <Box>
                    <Typography variant="subtitle2" gutterBottom>People listed</Typography>
                    {details.people.people.slice(0, 12).map((p) => (
                      <Typography key={p.name + p.role} variant="body2">
                        {p.name} <Typography component="span" variant="body2" color="text.secondary">· {p.role}</Typography>
                      </Typography>
                    ))}
                    <Typography variant="caption" color="text.secondary">
                      A registry listing shows association, not authority to act for the organization.
                    </Typography>
                  </Box>
                )}
                {details.people.charitablePurpose && (
                  <Typography variant="body2" color="text.secondary">{details.people.charitablePurpose}</Typography>
                )}
                {details.history.tradeNames.length > 0 && (
                  <Typography variant="body2">
                    Trade names: {details.history.tradeNames.map((t) => t.name).join(", ")}
                  </Typography>
                )}
                {details.history.filings.length > 0 && (
                  <Box>
                    <Typography variant="subtitle2" gutterBottom>Recent filings</Typography>
                    {details.history.filings.slice(0, 5).map((f) => (
                      <Typography key={f.id} variant="body2">
                        {f.received} · {f.filing}
                        {f.comment ? <Typography component="span" variant="body2" color="text.secondary"> · {f.comment}</Typography> : null}
                      </Typography>
                    ))}
                  </Box>
                )}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {org && badgeFor && onAddBadge && org.registrations.some((r) => r.kind === "business") && (
          <Button variant="contained" disabled={badgeBusy} onClick={() => onAddBadge(org.ref)}>
            {badgeBusy ? "Opening FaithNet…" : "Add as " + badgeFor + "'s State registration badge"}
          </Button>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, pl: 1 }}>
          Colorado Secretary of State, IRS and GLEIF public records
        </Typography>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
