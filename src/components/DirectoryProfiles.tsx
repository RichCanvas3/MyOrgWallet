import { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Link as MuiLink, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { Link, useSearchParams } from "react-router-dom";
import { usAreas } from "../../sos-lookup-mcp/src/countries";
import type { ProfileSummary } from "../../sos-lookup-mcp/src/profile/directory";
import { workPhases, workTopics } from "../../sos-lookup-mcp/src/work-concepts";
import { useDirectory } from "./useDirectory";

type Page = { profiles: ProfileSummary[]; total: number; next: string | null; collections: string[] };
const fields = ["name", "state", "phase", "topic", "collection", "relation"] as const;
const bare = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
/** The directory's researched organizations: one list, narrowed by place, by the work they do and by the list they came from. */
export function DirectoryProfiles() {
  const [at, setAt] = useSearchParams(), [name, setName] = useState(at.get("name") ?? ""), [previous, setPrevious] = useState<string[]>([]), [cursor, setCursor] = useState("");
  const query = Object.fromEntries(fields.map((f) => [f, at.get(f) ?? ""]));
  const { data, error, loading, retry } = useDirectory<Page>({ action: "list", ...query, ...(cursor && { cursor }) });
  const choose = (change: Record<string, string>) => {
    setPrevious([]); setCursor("");
    const next = { ...query, ...change };
    setAt(new URLSearchParams(Object.entries({ view: "profiles", ...next, about: next.relation && (at.get("about") ?? "") }).filter(([, v]) => v)));
  };
  const label = (id: string) => workPhases.find((p) => p.id === id)?.label ?? workTopics.find((t) => t.id === id || t.label.toLowerCase() === id)?.label ?? id;
  const topics = workTopics.filter((t) => !query.phase || t.phase === query.phase);
  return (
    <Paper variant="outlined" sx={{ mt: 2, borderRadius: 2, overflow: "hidden" }}>
      <Box component="form" sx={{ p: { xs: 2, sm: 3 }, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", md: "minmax(0, 1.4fr) 150px 170px 1fr auto" } }}
        onSubmit={(e) => { e.preventDefault(); choose({ name: name.trim() }); }}>
        <TextField label="Organization name" size="small" type="search" value={name} onChange={(e) => setName(e.target.value)} sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }} slotProps={{ htmlInput: { maxLength: 200 } }} />
        <TextField select label="State" size="small" value={query.state} onChange={(e) => choose({ state: e.target.value })}>
          <MenuItem value="">All states</MenuItem>
          {Object.entries(usAreas).map(([code, text]) => <MenuItem key={code} value={code}>{text}</MenuItem>)}
        </TextField>
        <TextField select label="Phase of work" size="small" value={query.phase} onChange={(e) => choose({ phase: e.target.value, topic: "" })}>
          <MenuItem value="">All phases</MenuItem>
          {workPhases.map((p) => <MenuItem key={p.id} value={p.id} title={p.meaning}>{p.label}</MenuItem>)}
        </TextField>
        <TextField select label="Topic" size="small" value={query.topic} onChange={(e) => choose({ topic: e.target.value })}>
          <MenuItem value="">All topics</MenuItem>
          {topics.map((t) => <MenuItem key={t.id} value={t.label.toLowerCase()}>{t.label}</MenuItem>)}
        </TextField>
        <Button type="submit" variant="contained" disableElevation sx={{ textTransform: "none" }}>Search</Button>
        {!!data?.collections.length && (
          <TextField select label="From the list" size="small" value={query.collection} onChange={(e) => choose({ collection: e.target.value })} sx={{ gridColumn: "1 / -1", maxWidth: { md: 360 } }}>
            <MenuItem value="">Any list</MenuItem>
            {data.collections.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
        )}
      </Box>
      {query.relation && <Chip sx={{ ml: { xs: 2, sm: 3 }, mb: 2 }} label={"Belongs with: " + (at.get("about") ?? query.relation)} onDelete={() => choose({ relation: "" })} />}
      {loading && <LinearProgress aria-label="Loading organizations" />}
      {error && <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>{error}</Alert>}
      {data && <>
        <Typography role="status" variant="subtitle2" sx={{ px: { xs: 2, md: 3 }, py: 1.25, borderTop: 1, borderColor: "divider" }}>
          {data.total.toLocaleString("en-US")} {data.total === 1 ? "organization" : "organizations"}{previous.length > 0 && " · Page " + (previous.length + 1)}
        </Typography>
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {data.profiles.map((p) => (
            <Box component="li" key={p.id} sx={{ px: { xs: 2, md: 3 }, py: 1.5, borderTop: 1, borderColor: "divider", overflowWrap: "anywhere" }}>
              <Stack direction="row" flexWrap="wrap" alignItems="baseline" columnGap={1.5}>
                <MuiLink component={Link} to={"/admin?organization=" + encodeURIComponent(p.id)} underline="hover" fontWeight={600}>{p.name}</MuiLink>
                <Typography component="span" variant="body2" color="text.secondary">{[p.city, p.state].filter(Boolean).join(", ")}</Typography>
                {p.status === "Closed" && <Chip size="small" label="Closed" />}
              </Stack>
              {p.mission && <Typography variant="body2" sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.mission}</Typography>}
              <Typography variant="caption" color="text.secondary">
                {[p.ein && "EIN " + p.ein, p.website && bare(p.website), p.topics.map(label).join(", "), p.researchedAt && "Researched " + p.researchedAt.slice(0, 10), p.people > 0 && p.people + (p.people === 1 ? " person" : " people"), "ID " + p.id].filter(Boolean).join(" · ")}
              </Typography>
            </Box>
          ))}
        </Box>
        {!data.profiles.length && <Typography variant="body2" color="text.secondary" sx={{ px: { xs: 2, md: 3 }, pb: 2 }}>No organization here matches. Search all organizations, open one and choose “Full report and assistant” to start its profile.</Typography>}
        {(previous.length > 0 || data.next) && (
          <Stack direction="row" justifyContent="space-between" sx={{ p: 1.5, borderTop: 1, borderColor: "divider" }}>
            <Button disabled={loading || !previous.length} onClick={() => { setCursor(previous.at(-1)!); setPrevious(previous.slice(0, -1)); }}>Previous</Button>
            <Button disabled={loading || !data.next} onClick={() => { setPrevious([...previous, cursor]); setCursor(data.next!); }}>Next</Button>
          </Stack>
        )}
      </>}
    </Paper>
  );
}
