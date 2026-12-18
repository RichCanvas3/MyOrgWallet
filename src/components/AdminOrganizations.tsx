import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton,
  InputAdornment, LinearProgress, ListItemButton, ListSubheader, MenuItem, Paper, Stack, Tab, Tabs,
  TextField, Typography,
} from "@mui/material";
import { useMediaQuery, useTheme } from "@mui/material";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ArrowForward from "@mui/icons-material/ArrowForward";
import ChevronRight from "@mui/icons-material/ChevronRight";
import Close from "@mui/icons-material/Close";
import Public from "@mui/icons-material/Public";
import Search from "@mui/icons-material/Search";
import { countries, usAreas } from "../../sos-lookup-mcp/src/countries";
import { registers } from "../../sos-lookup-mcp/src/states/registers";
import { entryKey, type DirectoryEntry, type DirectoryFilters, type DirectoryPage, type DirectorySource, type FilterList, type Profile, type Research } from "../../sos-lookup-mcp/src/records";
import { useFaithnetSession } from "../context/faithnetSession";
import { askDirectory } from "../service/directory";
import { AgentError, callSkill } from "../service/workspaceAgent";
import { useNavigate } from "react-router-dom";
import { AddButton, AddDialog, type Addition } from "./AddOrganization";
import { OrganizationResearch } from "./OrganizationResearch";
import { OrganizationDetails, RegistryLink, statusColor } from "./OrganizationDetails";

type Query = {
  action: "browse" | "search";
  state?: string;
  country?: string;
  source?: DirectorySource;
  name?: string;
  website?: string;
  cursor?: string;
  filters?: DirectoryFilters;
};
type Results = Partial<Pick<DirectoryPage, "next">> & {
  candidates: DirectoryEntry[];
  stateCharities?: DirectoryEntry[];
  sources?: { source: string; status: string }[];
  otherRegistries?: { name: string; url: string; source?: string; scheme?: string; value?: string; registrationNumber?: string }[];
};
const sourceNames: Record<DirectorySource, string> = { business: "Business registers", state: "State nonprofits", nonprofit: "IRS nonprofits", charity: "Charity registries", faith: "Churches and faith places", revoked: "Revoked tax exemptions", added: "Added organizations" };
/** How a listing's directory profile belongs to a larger organization. */
const PART_LABEL: Record<string, string> = { "site-of": "Campus of", parent: "Part of", chapter: "Chapter of", subsidiary: "Subsidiary of" };
const nameKeyOf = (n: string) => n.toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9]+/g, " ").trim();
const websiteMatches = { same: "Website match", similar: "Similar website", likely: "Name fits the website" };
/** Says when a cause or kind is only a reading of the name. */
const readAs = (value?: string | null, from?: string | null) => value && value + (from === "name" ? " (read from the name)" : from === "irs" ? " (IRS)" : "");
const shortAddress = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
type Found = { candidates: DirectoryEntry[]; searched: { web: boolean; note?: string } };
/** One value for the location select: "US-CO" for a state, "CH" for a country, "" for everywhere. */
const inPlace = (place: string) => place.startsWith("US-") ? { state: place.slice(3) } : { country: place || undefined };
const placeLabel = (place: string) => place.startsWith("US-") ? usAreas[place.slice(3)] : countries[place] ?? "All locations";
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
  if (row.record?.kind === "faith") return row.ein ? "EIN " + row.ein : "";
  if (row.ref?.startsWith("RA")) return "State ID " + row.ref.split(":")[1];
  if (row.ein) return "EIN " + row.ein;
  if (row.ref?.startsWith("lei:")) return "LEI " + row.ref.slice(4);
  return row.ref?.replace("US-CO-SOS-CHARITIES:", "Charity ID ");
}

function RegistryDialog({ row, close, add, remove }: { row: DirectoryEntry; close: () => void; add: (row: Addition) => void; remove: (row: DirectoryEntry) => Promise<void> }) {
  const mobile = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [request] = useState(() => row.ref ? { action: "profile", ref: row.ref, name: row.name } : null);
  const { data, loading, error, retry } = useAdminRequest<Profile>(request);
  // The agent reads its filings and website the first time someone opens it, and saves what it finds.
  const key = row.held || row.added ? entryKey(row) : row.ref;
  const [collect, setCollect] = useState(() => key ? { action: "research", key, again: false } : null);
  const research = useAdminRequest<{ research: Research }>(collect), [collected, setCollected] = useState<Research>();
  useEffect(() => { if (research.data) setCollected(research.data.research); }, [research.data]);
  const stored = row.record;
  // Its profile is made the first time a steward opens the full report. The directory keeps one for each organization.
  const navigate = useNavigate(), [opening, setOpening] = useState<"" | "busy" | string>("");
  const openProfile = () => {
    setOpening("busy");
    askDirectory<{ profile: { id: string } }>({ action: "open", key }).then(
      ({ profile }) => navigate("/admin?organization=" + encodeURIComponent(profile.id)),
      (e) => setOpening(e instanceof Error ? e.message : "The profile could not be opened."));
  };
  const [removing, setRemoving] = useState<"" | "busy" | "failed">("");
  const extra = [
    stored?.dba && "Also listed as " + stored.dba,
    stored?.nature && "Kind: " + readAs(stored.nature, stored.natureFrom),
    stored?.cause && "Cause: " + readAs(stored.cause, stored.causeFrom),
    stored?.faith && "Faith: " + stored.faith,
    stored?.ntee && "NTEE " + stored.ntee,
    stored?.revoked && "The IRS ended its tax exemption on " + stored.revoked + ". It may have closed, or may still be active.",
    stored?.ruling && "IRS ruling " + stored.ruling.replace(/^(\d{4})(\d{2})$/, "$1-$2"),
    stored?.maySolicit != null && (stored.maySolicit ? "May solicit donations" : "May not solicit donations"),
  ].filter(Boolean);
  return (
    <Dialog open onClose={close} fullWidth fullScreen={mobile} maxWidth="sm" aria-labelledby="organization-name">
      <DialogTitle component="div" sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
          <Typography component="h2" id="organization-name" variant="h6" fontWeight={600}>{row.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            <RegistryLink url={stored?.url}>{row.source}</RegistryLink>
            {stored && " · " + stored.state}
          </Typography>
        </Box>
        <IconButton aria-label="Close details" onClick={close}><Close /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} sx={{ overflowWrap: "anywhere" }}>
          {key && (
            <Box>
              <Button variant="contained" disableElevation disabled={opening === "busy"} onClick={openProfile} sx={{ textTransform: "none" }}>{opening === "busy" ? "Opening…" : "Full report and assistant"}</Button>
              {opening && opening !== "busy" && <Alert severity="error" sx={{ mt: 1 }}>{opening}</Alert>}
            </Box>
          )}
          {(!data || (stored && stored.kind !== "business") || data.organization.legalName !== row.name) && (
            <Box>
              <Typography variant="body2">
                {[identifier(row), row.status, row.entityType, row.formed && (row.formed.length === 4 ? "Founded " + row.formed : row.formed), stored?.jurisdiction, row.address].filter(Boolean).join(" · ")}
              </Typography>
              {stored?.agent && <Typography variant="body2">Registered agent · {stored.agent}</Typography>}
              {row.ein && identifier(row) !== "EIN " + row.ein && (
                <Typography variant="body2">EIN {row.ein}{row.einSource && " · " + row.einSource}</Typography>
              )}
            </Box>
          )}
          {row.why && <Typography variant="body2">{row.why}</Typography>}
          {row.website && !collected?.website && (
            <Box>
              <Typography variant="subtitle2">Website</Typography>
              <Typography variant="body2"><RegistryLink url={row.website}>{shortAddress(row.website)}</RegistryLink></Typography>
              {(row.websiteMatch || row.websiteSource) && <Typography variant="caption" color="text.secondary">{[row.websiteMatch && websiteMatches[row.websiteMatch], row.websiteSource && "From " + row.websiteSource].filter(Boolean).join(" · ")}</Typography>}
            </Box>
          )}
          {!!row.sources?.length && (
            <Box>
              <Typography variant="subtitle2">Sources</Typography>
              {row.sources.map((s) => <Typography key={s.url} variant="body2"><RegistryLink url={s.url}>{s.title}</RegistryLink></Typography>)}
            </Box>
          )}
          {stored && (
            <Box>
              {extra.length > 0 && <Typography variant="body2">{extra.join(" · ")}</Typography>}
              <Typography variant="caption" color="text.secondary">Source updated {stored.updated}</Typography>
            </Box>
          )}
          {key && <OrganizationResearch data={collected} loading={research.loading} error={research.error} again={() => setCollect({ action: "research", key, again: true })} />}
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
      {(row.added || !row.held) && <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: "wrap" }}>
        {removing === "failed" && <Typography role="alert" variant="body2" color="error">It was not removed. Try again.</Typography>}
        {row.added && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mr: "auto" }}>Added {new Date(row.added.at).toLocaleDateString()}</Typography>
            <Button color="error" disabled={removing === "busy"} sx={{ textTransform: "none" }} onClick={() => {
              setRemoving("busy");
              remove(row).catch(() => setRemoving("failed"));
            }}>Remove from directory</Button>
          </>
        )}
        {!row.added && <AddButton row={row} open={add} size="medium" />}
      </DialogActions>}
    </Dialog>
  );
}

const columns = { xs: "minmax(0, 1fr) auto", md: "minmax(0, 2.1fr) minmax(0, 1.3fr) minmax(0, 1fr) 24px" };
const minimumLength = (action: Query["action"], state: string) => action === "browse" || state === "CO" ? 2 : 3;
function ResultsList({ results, choose, add, empty }: { results: Results; choose: (row: DirectoryEntry) => void; add: (row: Addition) => void; empty: string }) {
  const addable = results.candidates.some((c) => !c.held);
  const missing = results.sources?.filter((s) => unavailable.test(s.status)).map((s) => s.source);
  return (
    <>
      {!!missing?.length && <Alert severity="info">Results may be incomplete. Could not read {missing.join(", ")}.</Alert>}
      {!results.candidates.length ? (
        <Typography sx={{ p: 4, textAlign: "center" }} color="text.secondary">
          {empty}
        </Typography>
      ) : (
        <>
          <Box sx={{ display: { xs: "none", md: "grid" }, gridTemplateColumns: columns, gap: 2, pl: 3, pr: addable ? "132px" : "32px", py: 1.25, bgcolor: "grey.50", color: "text.secondary" }}>
            {["Organization", "Registry", "Status"].map((label) => <Typography key={label} variant="subtitle2">{label}</Typography>)}
          </Box>
          {results.candidates.map((row, i) => {
            const registry = [row.record?.state, row.source].filter(Boolean).join(" · ");
            return (
              <Box key={entryKey(row) ?? i} sx={{ display: "flex", alignItems: "center", borderBottom: 1, borderColor: "divider", pr: addable ? 2 : 0 }}>
              <ListItemButton component="button" onClick={() => choose(row)}
                sx={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: columns, gap: { xs: 1, md: 2 },
                  pl: { xs: 2, md: 3 }, pr: 2, py: 1.75, overflowWrap: "anywhere", "&:hover": { bgcolor: "#f4f9ff" } }}>
                <Box component="span">
                  <Typography component="span" display="block" fontWeight={600} color="text.primary">{row.name}</Typography>
                  {row.directory && (row.directory.partOf || row.directory.parts || nameKeyOf(row.directory.name) !== nameKeyOf(row.name)) && (
                    <Typography component="span" display="block" variant="body2" color="primary.dark">
                      {[nameKeyOf(row.directory.name) !== nameKeyOf(row.name) && "In the directory as " + row.directory.name,
                        row.directory.partOf && (PART_LABEL[row.directory.partOf.kind] ?? "Part of") + " " + row.directory.partOf.name,
                        row.directory.parts && "Made up of " + row.directory.parts + (row.record?.kind === "faith" || /church|parish|ministr/i.test(row.directory.name) ? " campuses" : " parts")].filter(Boolean).join(" · ")}
                    </Typography>
                  )}
                  {row.similar === "spacing" && <Typography component="span" display="block" variant="caption" color="text.secondary">Similar name</Typography>}
                  <Typography component="span" display="block" variant="body2" color="text.secondary">
                    {[identifier(row), row.entityType, row.record?.cause, row.record?.faith, row.address].filter(Boolean).join(" · ")}
                  </Typography>
                  {(row.website || row.websiteMatch) && (
                    <Typography component="span" variant="body2" color="text.secondary" sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
                      {row.website && shortAddress(row.website)}
                      {row.websiteMatch && <Chip component="span" size="small" color={row.websiteMatch === "same" ? "success" : "info"} variant="outlined" label={websiteMatches[row.websiteMatch]} sx={{ height: 20 }} />}
                    </Typography>
                  )}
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
              {addable && <Box sx={{ flex: "0 0 100px", textAlign: "center" }}><AddButton row={row} open={add} /></Box>}
              </Box>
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
function Filters({ list, filters, choose }: { list?: FilterList; filters: DirectoryFilters; choose: (id: keyof DirectoryFilters, value: string, source?: DirectorySource) => void }) {
  if (!list?.groups.length) return null;
  return (
    <Box role="group" aria-label="Filters" sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: `repeat(${Math.min(4, Math.max(3, list.groups.length))}, minmax(0, 1fr))` } }}>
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
  const [website, setWebsite] = useState("");
  const [place, setPlace] = useState("");
  const [source, setSource] = useState<DirectorySource | "">("");
  const [filters, setFilters] = useState<DirectoryFilters>({});
  const [query, setQuery] = useState<Query | null>({ action: "browse" });
  const [previous, setPrevious] = useState<Query[]>([]);
  const [selected, setSelected] = useState<DirectoryEntry | null>(null);
  const [adding, setAdding] = useState<Addition | null>(null);
  const [notice, setNotice] = useState("");
  // What was added or removed since the rows were read.
  const [marks, setMarks] = useState<Record<string, DirectoryEntry["added"]>>({});
  const mark = (row: DirectoryEntry) => { const key = entryKey(row) ?? ""; return Object.hasOwn(marks, key) ? { ...row, added: marks[key] } : row; };
  const [widened, setWidened] = useState<Query | null>(null);
  const start = useRef<HTMLDivElement>(null);
  const { data: result, error, loading, retry } = useAdminRequest<Results>(query);
  const data = result && { ...result, candidates: [...result.candidates, ...(result.stateCharities ?? [])].map(mark) };
  const browse = mode === "browse";
  const { state = "", country = "" } = inPlace(place);
  // The filters count US records only.
  const registries = !country && source !== "added";
  const asked = useMemo(() => browse && registries ? { action: "filters", state: state || undefined, source: source || undefined, filters } : null, [browse, registries, state, source, filters]);
  const options = useAdminRequest<FilterList>(asked);
  // Keep the last lists on screen while the next counts load, so the selects do not jump.
  const lastList = useRef<FilterList>(undefined);
  if (options.data) lastList.current = options.data;
  const list = options.data ?? lastList.current;
  const filtered = Object.values(filters).some(Boolean);
  // A name no register has is looked for worldwide. With rows, filters or a source chosen, the steward asks for that.
  const nothing = !!result && !data?.candidates.length;
  const canWiden = !!result && !!query?.name && query.name.length >= 3 && !query.cursor;
  const wider = canWiden && (widened === query || (nothing && !query.source && !query.filters));
  const wide = useMemo(() => wider && query ? { action: "find", name: query.name, state: query.state, country: query.country } : null, [wider, query]);
  const found = useAdminRequest<Found>(wide);
  const register = state && registers[state];
  const min = minimumLength(mode, state);
  const siteValid = !website.trim() || website.trim().length >= 3;
  const valid = (name.trim().length >= min || (browse && !name.trim())) && (!browse || siteValid);
  const submit = (action: Query["action"], where: string, filter: DirectorySource | "", term: string, chosen: DirectoryFilters = filters, site = website) => {
    setPrevious([]); setNotice("");
    // An address pasted into the name box is a website search.
    if (action === "browse" && !site.trim() && /^(https?:\/\/\S+|(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(org|com|net|church|edu|gov|us|info|foundation|ngo|io|co))(\/\S*)?$/i.test(term.trim())) { site = term.trim(); term = ""; setWebsite(site); setName(""); }
    const trimmed = term.trim(), region = inPlace(where);
    setQuery((action === "search" || trimmed) && trimmed.length < minimumLength(action, region.state ?? "") ? null : {
      action, ...region, name: trimmed || undefined, source: filter || undefined,
      ...(action === "browse" && site.trim() && { website: site.trim() }),
      ...(action === "browse" && Object.values(chosen).some(Boolean) && { filters: chosen }),
    });
  };
  // A filter only one kind of record has also chooses that source. One that several have, such as cause or faith, reads them all.
  const filterBy = (id: keyof DirectoryFilters, value: string, from?: DirectorySource) => {
    const { [id]: _was, ...rest } = filters, next = value ? { ...rest, [id]: value } : rest;
    const kind = (value && from) || source;
    setFilters(next); setSource(kind);
    submit("browse", place, kind, name, next);
  };
  const page = (next?: string) => {
    if (!query) return;
    setPrevious(next ? [...previous, query] : previous.slice(0, -1));
    setQuery(next ? { ...query, cursor: next } : previous.at(-1)!);
    start.current?.scrollIntoView({ block: "start" });
  };

  return (
    <>
      <Typography color="text.secondary" sx={{ mt: 2 }}>Every organization in the public registers: state business and nonprofit registers, the IRS list of tax-exempt organizations, charity registries and places of worship. One row per registration, as the register has it. Open one to start a MyOrgWallet record of it.</Typography>
      <Paper ref={start} variant="outlined" sx={{ mt: 3, borderRadius: 2, overflow: "hidden" }}>
        <Tabs aria-label="Organization search" value={mode} sx={{ px: 1 }}
          onChange={(_, action: Query["action"]) => {
            const region = action === "search" && !registers[state] ? "US-CO" : place;
            setMode(action);
            setPlace(region);
            setSource(""); setFilters({});
            submit(action, region, "", name, {});
          }}>
          <Tab label="Directory" value="browse" />
          <Tab label="State lookup" value="search" />
        </Tabs>
        <Divider />
        <Stack component="form" spacing={2} sx={{ p: { xs: 2, sm: 3 } }}
          onSubmit={(e) => { e.preventDefault(); if (valid) submit(mode, place, source, name); }}>
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: {
            xs: "minmax(0, 1fr) minmax(0, 1fr)",
            md: browse ? "minmax(0, 1.3fr) minmax(0, 1fr) 180px 195px auto" : "minmax(0, 1fr) 220px auto",
          } }}>
            <TextField label="Organization name" size="small" type="search" value={name}
              onChange={(e) => setName(e.target.value)} sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}
              slotProps={{ htmlInput: { maxLength: 200 }, input: { startAdornment: <InputAdornment position="start"><Search /></InputAdornment> } }} />
            {browse && <TextField label="Website" size="small" type="search" value={website} onChange={(e) => setWebsite(e.target.value)} sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}
              placeholder="example.org" slotProps={{ htmlInput: { maxLength: 200, inputMode: "url", autoCapitalize: "none" } }} />}
            <TextField select label={browse ? "State or country" : "State"} size="small" value={place || "all"}
              slotProps={{ select: { renderValue: (value) => placeLabel(value === "all" ? "" : value as string), MenuProps: { slotProps: { paper: { sx: { maxHeight: 480 } } } } } }} onChange={(e) => {
              const where = e.target.value === "all" ? "" : e.target.value, abroad = !!inPlace(where).country;
              setPlace(where);
              if (abroad) { setSource(""); setFilters({}); }
              submit(mode, where, abroad ? "" : source, name, abroad ? {} : filters);
            }}>
              {browse && <MenuItem value="all">All locations</MenuItem>}
              {browse && <ListSubheader>United States</ListSubheader>}
              {(browse ? Object.entries(usAreas) : states.map((r) => [r.state, r.name])).map(([code, label]) => (
                <MenuItem key={code} value={"US-" + code} sx={{ gap: 2, justifyContent: "space-between" }}>
                  <span>{label}</span>
                  {browse && list && <Typography component="span" variant="body2" color="text.secondary">{amount(list.states[code!] ?? 0)}</Typography>}
                </MenuItem>
              ))}
              {browse && <ListSubheader>Other countries</ListSubheader>}
              {browse && Object.entries(countries).filter(([code]) => code !== "US").map(([code, label]) => <MenuItem key={code} value={code}>{label}</MenuItem>)}
            </TextField>
            {browse && (
              <TextField select size="small" label="Source" value={source || "all"} onChange={(e) => {
                const filter = e.target.value === "all" ? "" : e.target.value as DirectorySource;
                setSource(filter); setFilters({});
                submit(mode, place, filter, name, {});
              }}>
                <MenuItem value="all">All sources</MenuItem>
                {Object.entries(sourceNames).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
              </TextField>
            )}
            <Button type="submit" variant="contained" disableElevation disabled={!valid || loading}
              sx={{ gridColumn: { xs: browse ? "1 / -1" : "auto", md: "auto" }, textTransform: "none", px: 3 }}>Search</Button>
          </Box>
          {browse && registries && <Filters list={list} filters={filters} choose={filterBy} />}
          {browse && options.error && <Alert severity="info" action={<Button onClick={options.retry}>Retry</Button>}>The filter lists could not be loaded.</Alert>}
          <Typography variant="body2" color="text.secondary">
            {country ? "Outside the United States, this lists organizations the IRS exempts from tax and ones that have been added. Search by name to look worldwide." : browse ? "Search by the start of a name, or leave it blank and narrow with the filters. Each registration is listed separately."
              : register && <>
                {register.access === "by hand" ? "This state requires a manual search. SOS checks other available sources. " : register.covers && register.covers + " "}
                <RegistryLink url={register.page}>Open the {register.name} register</RegistryLink>
              </>}
          </Typography>
          {!valid && <Typography variant="body2" color="text.secondary">{browse && !siteValid ? "Enter at least 3 characters of the website." : `Enter at least ${min} characters to search.`}</Typography>}
        </Stack>
        {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}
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
              {(query?.name || query?.website || (browse && (source || place || filtered))) && (
                <Button size="small" onClick={() => {
                  setName(""); setWebsite(""); setSource(""); setFilters({});
                  if (browse) setPlace("");
                  submit(mode, browse ? "" : place, "", "", {}, "");
                }}>Clear</Button>
              )}
            </Stack>
            {query?.website && !query.cursor && <Typography variant="body2" color="text.secondary" sx={{ px: { xs: 2, md: 3 }, pb: 1.25 }}>
              {data.candidates.some((c) => c.websiteMatch) ? "Organizations that match the website come first, then names that fit it. The rest of the list follows." : "No organization here has this website. The list is as it would be without it."}
            </Typography>}
            <ResultsList results={data} choose={setSelected} add={setAdding}
              empty={wider ? "Not in the registries searched." : "No matching records. Try a shorter name, another place or fewer filters."} />
            {canWiden && !wider && (
              <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1} sx={{ px: { xs: 2, md: 3 }, py: 1.5 }}>
                <Typography variant="body2" color="text.secondary">Not the one you want?</Typography>
                <Button size="small" startIcon={<Public />} sx={{ textTransform: "none" }} onClick={() => setWidened(query)}>Search worldwide</Button>
              </Stack>
            )}
            {wider && (
              <Box component="section" aria-labelledby="worldwide">
                <Divider />
                <Box sx={{ px: { xs: 2, md: 3 }, py: 1.5 }}>
                  <Typography id="worldwide" variant="subtitle2">Worldwide matches</Typography>
                  <Typography role="status" variant="body2" color="text.secondary">
                    {found.loading ? "Searching Wikidata, GLEIF and the web for “" + query?.name + "”. This can take up to a minute."
                      : found.data ? [found.data.searched.web && "Found by Claude Haiku on the web and in Wikidata and GLEIF. Check the sources before adding one.", found.data.searched.note].filter(Boolean).join(" ") : ""}
                  </Typography>
                </Box>
                {found.loading && <LinearProgress aria-label="Searching worldwide" />}
                {found.error && <Alert severity="error" action={<Button onClick={found.retry}>Retry</Button>}>{found.error}</Alert>}
                {found.data && <ResultsList results={{ candidates: found.data.candidates.map(mark) }} choose={setSelected} add={setAdding} empty="No organization with this name was found." />}
                {!found.loading && (
                  <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1} sx={{ px: { xs: 2, md: 3 }, py: 1.5 }}>
                    <Typography variant="body2" color="text.secondary">Not listed?</Typography>
                    <Button size="small" sx={{ textTransform: "none" }} onClick={() => setAdding({ name: query?.name ?? "" })}>Add it yourself</Button>
                  </Stack>
                )}
              </Box>
            )}
          </>
        )}
        {browse && (previous.length > 0 || data?.next) && (
          <Stack direction="row" justifyContent="space-between" sx={{ p: 1.5 }}>
            <Button disabled={loading || !previous.length} startIcon={<ArrowBack />} onClick={() => page()}>Previous</Button>
            <Button disabled={loading || !data?.next} endIcon={<ArrowForward />} onClick={() => page(data?.next ?? undefined)}>Next</Button>
          </Stack>
        )}
      </Paper>
      {selected && !adding && (
        <RegistryDialog row={mark(selected)} close={() => setSelected(null)} add={setAdding} remove={async (row) => {
          await callSkill("myorgwallet.admin.organizations", { action: "remove", id: row.added!.id });
          setMarks((was) => ({ ...was, [entryKey(row) ?? ""]: undefined }));
          setNotice(row.name + " was removed from the directory.");
          setSelected(null);
        }} />
      )}
      {adding && <AddDialog row={adding} close={() => setAdding(null)} saved={(key, { organization, existed }) => {
        if (key) setMarks((was) => ({ ...was, [key]: organization.added }));
        setNotice(organization.name + (existed ? " was already in the directory" : " was added to the directory") + (organization.address ? ", in " + organization.address + "." : "."));
        setAdding(null); setSelected(null);
      }} />}
    </>
  );
}
