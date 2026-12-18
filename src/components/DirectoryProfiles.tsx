import { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Link as MuiLink, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { Link, useSearchParams } from "react-router-dom";
import { usAreas } from "../../sos-lookup-mcp/src/countries";
import type { ProfileSummary } from "../../sos-lookup-mcp/src/profile/directory";
import { workPhases, workTopics } from "../../sos-lookup-mcp/src/work-concepts";
import { useDirectory } from "./useDirectory";

type Page = { profiles: ProfileSummary[]; total: number; next: string | null; collections: string[]; traditions: { id: string; name: string; n: number }[] };
/** The languages read from a congregation's own pages (sos-lookup-mcp/scripts/church-join). */
const languages = ["American Sign Language", "Amharic", "Arabic", "Burmese", "Chinese", "Hebrew", "Karen", "Korean", "Latin", "Nepali", "Polish", "Portuguese", "Russian", "Spanish", "Swahili", "Tagalog", "Vietnamese"];
const fields = ["name", "state", "phase", "topic", "collection", "relation", "tradition", "city", "language", "people", "standing"] as const;
const bare = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
/** The directory's researched organizations: one list, narrowed by place, by the work they do and by the list they came from. */
export function DirectoryProfiles() {
  const [at, setAt] = useSearchParams(), [name, setName] = useState(at.get("name") ?? ""), [city, setCity] = useState(at.get("city") ?? ""), [previous, setPrevious] = useState<string[]>([]), [cursor, setCursor] = useState("");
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
    <>
    <Typography color="text.secondary" sx={{ mt: 2 }}>The organizations MyOrgWallet keeps a record of: one per organization, with its registrations joined, its people and contacts, its campuses and the assistant’s research.</Typography>
    <Paper variant="outlined" sx={{ mt: 2, borderRadius: 2, overflow: "hidden" }}>
      <Box component="form" sx={{ p: { xs: 2, sm: 3 }, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", md: "minmax(0, 1.4fr) 150px 170px 1fr auto" } }}
        onSubmit={(e) => { e.preventDefault(); choose({ name: name.trim(), city: city.trim() }); }}>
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
        <Box sx={{ gridColumn: "1 / -1", display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(6, minmax(0, 1fr))" } }}>
          <TextField label="City or town" size="small" value={city} onChange={(e) => setCity(e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
          <TextField select label="Faith tradition" size="small" value={data?.traditions || !query.tradition ? query.tradition : ""} onChange={(e) => choose({ tradition: e.target.value })}>
            <MenuItem value="">Any tradition</MenuItem>
            {data?.traditions.map((t) => <MenuItem key={t.id} value={t.id}>{t.name} ({t.n.toLocaleString("en-US")})</MenuItem>)}
          </TextField>
          <TextField select label="Language" size="small" value={query.language} onChange={(e) => choose({ language: e.target.value })}>
            <MenuItem value="">Any language</MenuItem>
            {languages.map((l) => <MenuItem key={l} value={l}>{l}</MenuItem>)}
          </TextField>
          <TextField select label="People" size="small" value={query.people} onChange={(e) => choose({ people: e.target.value })}>
            <MenuItem value="">With or without</MenuItem>
            <MenuItem value="yes">With people on record</MenuItem>
          </TextField>
          <TextField select label="Standing" size="small" value={query.standing} onChange={(e) => choose({ standing: e.target.value })}>
            <MenuItem value="">Listed or closed</MenuItem>
            <MenuItem value="Listed">Listed</MenuItem>
            <MenuItem value="Closed">Closed</MenuItem>
            <MenuItem value="Merged">Merged duplicates</MenuItem>
          </TextField>
          <TextField select label="From the list" size="small" value={data?.collections || !query.collection ? query.collection : ""} onChange={(e) => choose({ collection: e.target.value })}>
            <MenuItem value="">Any list</MenuItem>
            {data?.collections.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
        </Box>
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
                {(p.status === "Closed" || p.status === "Merged") && <Chip size="small" label={p.status} />}
              </Stack>
              {p.mission && <Typography variant="body2" sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.mission}</Typography>}
              <Typography variant="caption" color="text.secondary">
                {[p.ein && "EIN " + p.ein, p.website && bare(p.website), p.topics.map(label).join(", "), p.researchedAt && "Researched " + p.researchedAt.slice(0, 10), p.people > 0 && p.people + (p.people === 1 ? " person" : " people"), "ID " + p.id].filter(Boolean).join(" · ")}
              </Typography>
            </Box>
          ))}
        </Box>
        {!data.profiles.length && <Typography variant="body2" color="text.secondary" sx={{ px: { xs: 2, md: 3 }, pb: 2 }}>No organization here matches. Search the public registers, open one and choose “Full report and assistant” to start its record.</Typography>}
        {(previous.length > 0 || data.next) && (
          <Stack direction="row" justifyContent="space-between" sx={{ p: 1.5, borderTop: 1, borderColor: "divider" }}>
            <Button disabled={loading || !previous.length} onClick={() => { setCursor(previous.at(-1)!); setPrevious(previous.slice(0, -1)); }}>Previous</Button>
            <Button disabled={loading || !data.next} onClick={() => { setPrevious([...previous, cursor]); setCursor(data.next!); }}>Next</Button>
          </Stack>
        )}
      </>}
    </Paper>
    </>
  );
}
