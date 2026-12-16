import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Chip, Dialog, DialogContent, DialogTitle, Divider, IconButton,
  InputAdornment, LinearProgress, ListItemButton, MenuItem, Paper, Stack, Tab, Tabs,
  TextField, Typography,
} from "@mui/material";
import { useMediaQuery, useTheme } from "@mui/material";
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ArrowForward from "@mui/icons-material/ArrowForward";
import ChevronRight from "@mui/icons-material/ChevronRight";
import Close from "@mui/icons-material/Close";
import Search from "@mui/icons-material/Search";
import { registers } from "../../sos-lookup-mcp/src/states/registers";
import type { DirectoryEntry, DirectoryFilters, DirectoryPage, DirectorySource, FilterList, Profile } from "../../sos-lookup-mcp/src/records";
import { useFaithnetSession } from "../context/faithnetSession";
import { AgentError, callSkill } from "../service/workspaceAgent";
import { OrganizationDetails, RegistryLink, statusColor } from "./OrganizationDetails";

type Query = {
  action: "browse" | "search";
  state?: string;
  source?: DirectorySource;
  name?: string;
  cursor?: string;
  filters?: DirectoryFilters;
};
type Results = Partial<Pick<DirectoryPage, "next">> & {
  candidates: DirectoryEntry[];
  stateCharities?: DirectoryEntry[];
  sources?: { source: string; status: string }[];
  otherRegistries?: { name: string; url: string; source?: string; scheme?: string; value?: string; registrationNumber?: string }[];
};
const sourceNames = { business: "Business registers", nonprofit: "IRS nonprofits", charity: "Charity registries" };
const states = Object.values(registers);
const amount = (n: number) => n.toLocaleString("en-US");
const unavailable = /unavailable|rate_limited|parse_failed|access_required|not asked/i;

function useAdminRequest<T extends Record<string, unknown>>(input: Record<string, unknown> | null) {
  const { refresh } = useFaithnetSession();
  const [result, setResult] = useState<{ input: typeof input; data?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!input) return;
    const controller = new AbortController();
    const { signal } = controller;
    setResult(undefined);
    callSkill<T>("myorgwallet.admin.organizations", input, undefined, signal)
      .then((data) => { if (!signal.aborted) setResult({ input, data }); })
      .catch((e) => {
        if (signal.aborted) return;
        if (e instanceof AgentError && (e.status === 401 || e.status === 403)) void refresh();
        setResult({ input, error: e instanceof Error ? e.message : "The lookup failed." });
      });
    return () => controller.abort();
  }, [input, attempt]);
  const current = result?.input === input ? result : undefined;
  return { ...current, loading: !!input && !current, retry: () => setAttempt((n) => n + 1) };
}

function identifier(row: DirectoryEntry) {
  if (row.record?.kind === "charity" && row.record.id && !row.record.id.includes(":")) return "Charity ID " + row.record.id;
  if (row.ref?.startsWith("RA")) return "State ID " + row.ref.split(":")[1];
  if (row.ein) return "EIN " + row.ein;
  if (row.ref?.startsWith("lei:")) return "LEI " + row.ref.slice(4);
  return row.ref?.replace("US-CO-SOS-CHARITIES:", "Charity ID ");
}

function RegistryDialog({ row, close }: { row: DirectoryEntry; close: () => void }) {
  const mobile = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [request] = useState(() => row.ref ? { action: "profile", ref: row.ref, name: row.name } : null);
  const { data, loading, error, retry } = useAdminRequest<Profile>(request);
  const stored = row.record;
  const extra = [
    stored?.dba && "Also listed as " + stored.dba,
    stored?.cause && "Cause: " + stored.cause,
    stored?.ntee && "NTEE " + stored.ntee,
    stored?.ruling && "IRS ruling " + stored.ruling.replace(/^(\d{4})(\d{2})$/, "$1-$2"),
    stored?.maySolicit != null && (stored.maySolicit ? "May solicit donations" : "May not solicit donations"),
  ].filter(Boolean);
  return (
    <Dialog open onClose={close} fullWidth fullScreen={mobile} maxWidth="sm" aria-labelledby="company-name">
      <DialogTitle component="div" sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
          <Typography component="h2" id="company-name" variant="h6" fontWeight={600}>{row.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            <RegistryLink url={stored?.url}>{row.source}</RegistryLink>
            {stored && " · " + stored.state}
          </Typography>
        </Box>
        <IconButton aria-label="Close details" onClick={close}><Close /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} sx={{ overflowWrap: "anywhere" }}>
          {(!data || stored?.kind === "charity" || stored?.kind === "nonprofit" || data.organization.legalName !== row.name) && (
            <Box>
              <Typography variant="body2">
                {[identifier(row), row.status, row.entityType, row.formed, stored?.jurisdiction, row.address].filter(Boolean).join(" · ")}
              </Typography>
              {stored?.agent && <Typography variant="body2">Registered agent · {stored.agent}</Typography>}
              {row.ein && !row.ref?.startsWith("ein:") && (
                <Typography variant="body2">EIN {row.ein}{row.einSource && " · " + row.einSource}</Typography>
              )}
            </Box>
          )}
          {stored && (
            <Box>
              {extra.length > 0 && <Typography variant="body2">{extra.join(" · ")}</Typography>}
              <Typography variant="caption" color="text.secondary">Source updated {stored.updated}</Typography>
            </Box>
          )}
          {loading && <LinearProgress aria-label="Loading registration details" />}
          {error && <Alert severity="warning" action={<Button onClick={retry}>Retry</Button>}>{error}</Alert>}
          {data && (
            <>
              {data.organization.legalName !== row.name && (
                <Alert severity="info">The linked registration uses the name {data.organization.legalName}.</Alert>
              )}
              <OrganizationDetails org={data.organization} details={data} showEvidence />
            </>
          )}
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

const columns = { xs: "minmax(0, 1fr) auto", md: "minmax(0, 2.1fr) minmax(0, 1.3fr) minmax(0, 1fr) 24px" };
const minimumLength = (action: Query["action"], state: string) => action === "browse" || state === "CO" ? 2 : 3;
function ResultsList({ results, choose }: { results: Results; choose: (row: DirectoryEntry) => void }) {
  const missing = results.sources?.filter((s) => unavailable.test(s.status)).map((s) => s.source);
  return (
    <>
      {!!missing?.length && <Alert severity="info">Results may be incomplete. Could not read {missing.join(", ")}.</Alert>}
      {!results.candidates.length ? (
        <Typography sx={{ p: 4, textAlign: "center" }} color="text.secondary">
          No matching records in the available sources. Try a shorter name, another state or fewer filters.
        </Typography>
      ) : (
        <>
          <Box sx={{ display: { xs: "none", md: "grid" }, gridTemplateColumns: columns, gap: 2, px: 3, py: 1.25, bgcolor: "grey.50", color: "text.secondary" }}>
            {["Organization", "Registry", "Status"].map((label) => <Typography key={label} variant="subtitle2">{label}</Typography>)}
          </Box>
          {results.candidates.map((row, i) => {
            const registry = [row.record?.state, row.source].filter(Boolean).join(" · ");
            return (
              <ListItemButton component="button" key={i} divider onClick={() => choose(row)}
                sx={{ width: "100%", display: "grid", gridTemplateColumns: columns, gap: { xs: 1, md: 2 },
                  px: { xs: 2, md: 3 }, py: 1.75, overflowWrap: "anywhere", "&:hover": { bgcolor: "#f4f9ff" } }}>
                <Box component="span">
                  <Typography component="span" display="block" fontWeight={600} color="text.primary">{row.name}</Typography>
                  <Typography component="span" display="block" variant="body2" color="text.secondary">
                    {[identifier(row), row.entityType, row.record?.cause, row.address].filter(Boolean).join(" · ")}
                  </Typography>
                  <Typography component="span" variant="body2" color="text.secondary" sx={{ display: { md: "none" } }}>
                    {[registry, row.status].filter(Boolean).join(" · ")}
                  </Typography>
                </Box>
                <Typography component="span" variant="body2" sx={{ display: { xs: "none", md: "block" } }}>{registry}</Typography>
                <Box component="span" sx={{ display: { xs: "none", md: "block" } }}>
                  {row.status ? <Chip label={row.status} color={statusColor(row.status)} variant="outlined" size="small"
                    sx={{ height: "auto", "& .MuiChip-label": { whiteSpace: "normal", py: 0.35 } }} /> :
                    <Typography component="span" variant="body2" color="text.secondary">Unreported</Typography>}
                </Box>
                <ChevronRight color="action" />
              </ListItemButton>
            );
          })}
        </>
      )}
      {!!results.otherRegistries?.length && (
        <Stack spacing={1} sx={{ p: 2 }}>
          <Typography variant="subtitle2">Other registry matches</Typography>
          {results.otherRegistries.map((r, i) => (
            <Typography variant="body2" key={i}>
              <RegistryLink url={r.url}>{r.name}</RegistryLink> · {r.source ?? r.scheme?.toUpperCase()} {r.value ?? r.registrationNumber}
            </Typography>
          ))}
        </Stack>
      )}
    </>
  );
}

/** One select for each concept scheme in the MyOrgWallet ontology. Counts are what each choice would leave. */
function Filters({ list, filters, choose }: { list?: FilterList; filters: DirectoryFilters; choose: (id: keyof DirectoryFilters, value: string, source: DirectorySource) => void }) {
  if (!list?.groups.length) return null;
  return (
    <Box role="group" aria-label="Filters" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: `repeat(${Math.max(3, list.groups.length)}, minmax(0, 1fr))` } }}>
      {list.groups.map((group) => (
        <TextField key={group.id} select size="small" label={group.label} value={filters[group.id] ?? "any"} title={group.note}
          slotProps={{ inputLabel: { shrink: true }, select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 420 } } } },
            renderValue: (value) => value === "any" ? "Any" : group.options.find((o) => o.id === value)?.label ?? "Any" } }}
          onChange={(e) => choose(group.id, e.target.value === "any" ? "" : e.target.value, group.source)}>
          <MenuItem value="any">Any</MenuItem>
          {group.options.map((o) => (
            <MenuItem key={o.id} value={o.id} title={o.note} sx={{ pl: o.narrower ? 4 : 2, gap: 2, justifyContent: "space-between", whiteSpace: "normal" }}>
              <span>{o.label}</span>
              <Typography component="span" variant="body2" color="text.secondary">{amount(o.count)}</Typography>
            </MenuItem>
          ))}
        </TextField>
      ))}
    </Box>
  );
}

export function AdminOrganizations() {
  const [mode, setMode] = useState<Query["action"]>("browse");
  const [name, setName] = useState("");
  const [state, setState] = useState("");
  const [source, setSource] = useState<DirectorySource | "">("");
  const [filters, setFilters] = useState<DirectoryFilters>({});
  const [query, setQuery] = useState<Query | null>({ action: "browse" });
  const [previous, setPrevious] = useState<Query[]>([]);
  const [selected, setSelected] = useState<DirectoryEntry | null>(null);
  const start = useRef<HTMLDivElement>(null);
  const { data: result, error, loading, retry } = useAdminRequest<Results>(query);
  const data = result?.stateCharities ? { ...result, candidates: [...result.candidates, ...result.stateCharities] } : result;
  const browse = mode === "browse";
  const asked = useMemo(() => browse ? { action: "filters", state: state || undefined, source: source || undefined, filters } : null, [browse, state, source, filters]);
  const options = useAdminRequest<FilterList>(asked);
  // Keep the last lists on screen while the next counts load, so the selects do not jump.
  const lastList = useRef<FilterList>(undefined);
  if (options.data) lastList.current = options.data;
  const list = options.data ?? lastList.current;
  const filtered = Object.values(filters).some(Boolean);
  const register = state && registers[state];
  const min = minimumLength(mode, state);
  const valid = name.trim().length >= min || (browse && !name.trim());
  const submit = (action: Query["action"], region: string, filter: DirectorySource | "", term: string, chosen: DirectoryFilters = filters) => {
    setPrevious([]);
    const trimmed = term.trim();
    setQuery((action === "search" || trimmed) && trimmed.length < minimumLength(action, region) ? null : {
      action, state: region || undefined, name: trimmed || undefined, source: filter || undefined,
      ...(action === "browse" && Object.values(chosen).some(Boolean) && { filters: chosen }),
    });
  };
  // A filter belongs to one kind of record, so choosing one also chooses that source.
  const filterBy = (id: keyof DirectoryFilters, value: string, from: DirectorySource) => {
    const { [id]: _was, ...rest } = filters, next = value ? { ...rest, [id]: value } : rest;
    const kind = value ? from : source;
    setFilters(next); setSource(kind);
    submit("browse", state, kind, name, next);
  };
  const page = (next?: string) => {
    if (!query) return;
    setPrevious(next ? [...previous, query] : previous.slice(0, -1));
    setQuery(next ? { ...query, cursor: next } : previous.at(-1)!);
    start.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Box component="main" sx={{ maxWidth: 1140, mx: "auto", px: { xs: 1.5, sm: 3 }, py: { xs: 3, sm: 5 }, color: "text.primary" }}>
      <Stack direction="row" gap={0.75} alignItems="center" color="primary.main">
        <AdminPanelSettingsOutlined fontSize="small" />
        <Typography variant="overline" fontWeight={600}>Admin</Typography>
      </Stack>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>Companies and organizations</Typography>
      <Typography color="text.secondary">Browse records held by SOS Lookup MCP or search a state register by name.</Typography>
      <Paper ref={start} variant="outlined" sx={{ mt: 3, borderRadius: 2, overflow: "hidden" }}>
        <Tabs aria-label="Organization search" value={mode} sx={{ px: 1 }}
          onChange={(_, action: Query["action"]) => {
            const region = action === "search" ? state || "CO" : state;
            setMode(action);
            setState(region);
            setSource(""); setFilters({});
            submit(action, region, "", name, {});
          }}>
          <Tab label="Directory" value="browse" />
          <Tab label="State lookup" value="search" />
        </Tabs>
        <Divider />
        <Stack component="form" spacing={2} sx={{ p: { xs: 2, sm: 3 } }}
          onSubmit={(e) => { e.preventDefault(); if (valid) submit(mode, state, source, name); }}>
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: {
            xs: "minmax(0, 1fr) minmax(0, 1fr)",
            md: browse ? "minmax(0, 1fr) 185px 195px auto" : "minmax(0, 1fr) 220px auto",
          } }}>
            <TextField label="Company or organization name" size="small" type="search" value={name}
              onChange={(e) => setName(e.target.value)} sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}
              slotProps={{ htmlInput: { maxLength: 200 }, input: { startAdornment: <InputAdornment position="start"><Search /></InputAdornment> } }} />
            <TextField select label="State" size="small" value={state || "all"}
              slotProps={{ select: { renderValue: (value) => value === "all" ? "All states" : registers[value as string]?.name } }} onChange={(e) => {
              const region = e.target.value === "all" ? "" : e.target.value;
              setState(region);
              submit(mode, region, source, name);
            }}>
              {browse && <MenuItem value="all">All states</MenuItem>}
              {states.map((r) => (
                <MenuItem key={r.state} value={r.state} sx={{ gap: 2, justifyContent: "space-between" }}>
                  <span>{r.name}</span>
                  {browse && list && <Typography component="span" variant="body2" color="text.secondary">{amount(list.states[r.state] ?? 0)}</Typography>}
                </MenuItem>
              ))}
            </TextField>
            {browse && (
              <TextField select size="small" label="Source" value={source || "all"} onChange={(e) => {
                const filter = e.target.value === "all" ? "" : e.target.value as DirectorySource;
                setSource(filter); setFilters({});
                submit(mode, state, filter, name, {});
              }}>
                <MenuItem value="all">All sources</MenuItem>
                {Object.entries(sourceNames).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
              </TextField>
            )}
            <Button type="submit" variant="contained" disableElevation disabled={!valid || loading}
              sx={{ gridColumn: { xs: browse ? "1 / -1" : "auto", md: "auto" }, textTransform: "none", px: 3 }}>Search</Button>
          </Box>
          {browse && <Filters list={list} filters={filters} choose={filterBy} />}
          {browse && options.error && <Alert severity="info" action={<Button onClick={options.retry}>Retry</Button>}>The filter lists could not be loaded.</Alert>}
          <Typography variant="body2" color="text.secondary">
            {browse ? "Search by the start of a name, or leave it blank and narrow with the filters. Each registration is listed separately."
              : register && <>
                {register.access === "by hand" ? "This state requires a manual search. SOS checks other available sources. " : register.covers && register.covers + " "}
                <RegistryLink url={register.page}>Open the {register.name} register</RegistryLink>
              </>}
          </Typography>
          {!valid && <Typography variant="body2" color="text.secondary">Enter at least {min} characters to search.</Typography>}
        </Stack>
        {loading && <LinearProgress aria-label="Loading organizations" />}
        {error && <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>{error}</Alert>}
        {data && (
          <>
            <Divider />
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ px: { xs: 2, md: 3 }, py: 1.25 }}>
              <Typography role="status" variant="subtitle2">
                {data.candidates.length} {data.candidates.length === 1 ? "record" : "records"}{query?.name && " for “" + query.name + "”"}
                {browse && !query?.name && options.data && " of " + amount(options.data.total)}
                {browse && " · Page " + (previous.length + 1)}
              </Typography>
              {(query?.name || (browse && (source || state || filtered))) && (
                <Button size="small" onClick={() => {
                  setName(""); setSource(""); setFilters({});
                  if (browse) setState("");
                  submit(mode, browse ? "" : state, "", "", {});
                }}>Clear</Button>
              )}
            </Stack>
            <ResultsList results={data} choose={setSelected} />
          </>
        )}
        {browse && (previous.length > 0 || data?.next) && (
          <Stack direction="row" justifyContent="space-between" sx={{ p: 1.5 }}>
            <Button disabled={loading || !previous.length} startIcon={<ArrowBack />} onClick={() => page()}>Previous</Button>
            <Button disabled={loading || !data?.next} endIcon={<ArrowForward />} onClick={() => page(data?.next ?? undefined)}>Next</Button>
          </Stack>
        )}
      </Paper>
      {selected && <RegistryDialog row={selected} close={() => setSelected(null)} />}
    </Box>
  );
}
