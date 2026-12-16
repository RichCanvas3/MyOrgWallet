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
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { callSkill } from "../service/workspaceAgent";

import type { Candidate, Organization, Profile } from "../../sos-lookup-mcp/src/records";
import { OrganizationDetails, statusColor } from "./OrganizationDetails";

type SearchResult = { candidates: Candidate[]; sources: { source: string; status: string }[] };
type Details = Pick<Profile, "people" | "history">;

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
        {org && !busy && <OrganizationDetails org={org} details={details} loading={!details && !error} />}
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
