import { useState } from "react";
import { Alert, Avatar, Box, Button, Chip, LinearProgress, Link as MuiLink, Paper, Stack, TextField, Typography } from "@mui/material";
import { Link, useSearchParams } from "react-router-dom";
import type { DirectoryPerson } from "../../sos-lookup-mcp/src/profile/directory";
import { useDirectory } from "./useDirectory";

/** Everyone named on a profile, once, with each organization they belong to. Contact details are for stewards and go to no other system. */
export function DirectoryPeople() {
  const [at, setAt] = useSearchParams(), asked = at.get("name") ?? "", [name, setName] = useState(asked), [previous, setPrevious] = useState<string[]>([]), [cursor, setCursor] = useState("");
  const { data, error, loading, retry } = useDirectory<{ people: DirectoryPerson[]; next: string | null }>({ action: "people", name: asked, cursor });
  return (
    <Paper variant="outlined" sx={{ mt: 2, borderRadius: 2, overflow: "hidden" }}>
      <Stack component="form" direction="row" gap={1.5} sx={{ p: { xs: 2, sm: 3 } }} onSubmit={(e) => {
        e.preventDefault(); setPrevious([]); setCursor("");
        setAt(new URLSearchParams({ view: "people", ...(name.trim() && { name: name.trim() }) }));
      }}>
        <TextField label="Person’s name" size="small" type="search" fullWidth value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
        <Button type="submit" variant="contained" disableElevation sx={{ textTransform: "none" }}>Search</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>Other systems that copy an organization receive each person’s name and directory ID only.</Typography>
      {loading && <LinearProgress aria-label="Loading people" />}
      {error && <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>{error}</Alert>}
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
        {data?.people.map((p) => (
          <Box component="li" key={p.id} sx={{ px: { xs: 2, md: 3 }, py: 1.5, borderTop: 1, borderColor: "divider", overflowWrap: "anywhere" }}>
            <Stack direction="row" gap={1.5} alignItems="flex-start">
            {/* Opened from the organization's own page, without saying who asks. Initials stand when it does not load. */}
            <Avatar src={p.organizations.find((o) => o.photo)?.photo} alt="" slotProps={{ img: { referrerPolicy: "no-referrer", loading: "lazy" } }} sx={{ width: 48, height: 48, bgcolor: "#0f766e", fontSize: "1rem" }}>{p.name.replace(/^(?:(?:the|very|rev|reverend|dr|fr|father|pastor|bishop|deacon|sister|rabbi)\b\.?\s*)+/i, "").split(/\s+/).filter((_, i, all) => !i || i === all.length - 1).map((w) => w[0]).join("").toUpperCase()}</Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography fontWeight={600}>{p.organizations[0] ? <MuiLink component={Link} underline="hover" to={"/admin?" + new URLSearchParams({ organization: p.organizations[0].id, person: p.organizations[0].key })}>{p.name}</MuiLink> : p.name}</Typography>
            {p.organizations.map((o) => (
              <Box key={o.id}>
              <Stack direction="row" flexWrap="wrap" alignItems="center" columnGap={1}>
                <Typography variant="body2">{o.role && o.role + " · "}<MuiLink component={Link} underline="hover" to={"/admin?organization=" + encodeURIComponent(o.id)}>{o.name}</MuiLink></Typography>
                {o.board && <Chip size="small" variant="outlined" label="Board" />}
                {!o.confirmed && <Typography variant="caption" color="text.secondary">Not confirmed</Typography>}
              </Stack>
              {o.duties && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: "75ch", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{o.duties}</Typography>}
              <Stack direction="row" flexWrap="wrap" columnGap={1.5}>
                {(o.found ?? [{ source: o.source ?? "A report", url: o.url }]).map((f, i) => f.url
                  ? <MuiLink key={i} variant="caption" href={f.url} target="_blank" rel="noopener noreferrer">{f.source}</MuiLink>
                  : <Typography key={i} variant="caption" color="text.secondary">{f.source}</Typography>)}
              </Stack>
              </Box>
            ))}
            <Stack direction="row" flexWrap="wrap" columnGap={2}>
              {p.email && <MuiLink variant="body2" href={"mailto:" + p.email}>{p.email}</MuiLink>}
              {p.office && <Typography variant="body2" component="span" color="text.secondary">Church office <MuiLink href={"mailto:" + p.office}>{p.office}</MuiLink></Typography>}
              {p.phone && <MuiLink variant="body2" href={"tel:" + p.phone.replace(/[^+\d]/g, "")}>{p.phone}</MuiLink>}
              {p.linkedin && <MuiLink variant="body2" href={p.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</MuiLink>}
              {(["facebook", "instagram", "x"] as const).map((k) => /^https:\/\//.test(p[k] ?? "") && <MuiLink key={k} variant="body2" href={p[k]} target="_blank" rel="noopener noreferrer">{{ facebook: "Facebook", instagram: "Instagram", x: "X" }[k]}</MuiLink>)}
              {p.from && Object.keys(p.from).length > 0 && <Typography variant="caption" color="text.secondary">Found at: {Object.entries(p.from).filter(([, u]) => /^https:\/\//.test(u)).map(([k, u], i) => <span key={k}>{i ? ", " : ""}<MuiLink href={u} target="_blank" rel="noopener noreferrer">{k}</MuiLink></span>)}</Typography>}
            </Stack>
            <Typography variant="caption" color="text.secondary">ID {p.id}</Typography>
            </Box>
            </Stack>
          </Box>
        ))}
      </Box>
      {data && !data.people.length && <Typography role="status" variant="body2" color="text.secondary" sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>{asked ? "Nobody by that name is in the directory." : "Nobody yet. People are added when the assistant researches an organization or a steward saves a contact."}</Typography>}
      {(previous.length > 0 || data?.next) && (
        <Stack direction="row" justifyContent="space-between" sx={{ p: 1.5, borderTop: 1, borderColor: "divider" }}>
          <Button disabled={loading || !previous.length} onClick={() => { setCursor(previous.at(-1)!); setPrevious(previous.slice(0, -1)); }}>Previous</Button>
          <Button disabled={loading || !data?.next} onClick={() => { setPrevious([...previous, cursor]); setCursor(data!.next!); }}>Next</Button>
        </Stack>
      )}
    </Paper>
  );
}
