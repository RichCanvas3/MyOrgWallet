import { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Link as MuiLink, Paper, Stack, TextField, Typography } from "@mui/material";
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
            <Typography fontWeight={600}>{p.organizations[0] ? <MuiLink component={Link} underline="hover" to={"/admin?" + new URLSearchParams({ organization: p.organizations[0].id, person: p.organizations[0].key })}>{p.name}</MuiLink> : p.name}</Typography>
            {p.organizations.map((o) => (
              <Stack key={o.id} direction="row" flexWrap="wrap" alignItems="center" columnGap={1}>
                <Typography variant="body2">{o.role && o.role + " · "}<MuiLink component={Link} underline="hover" to={"/admin?organization=" + encodeURIComponent(o.id)}>{o.name}</MuiLink></Typography>
                {o.board && <Chip size="small" variant="outlined" label="Board" />}
                {!o.confirmed && <Typography variant="caption" color="text.secondary">From {o.source ?? "a report"}, not confirmed</Typography>}
              </Stack>
            ))}
            <Stack direction="row" flexWrap="wrap" columnGap={2}>
              {p.email && <MuiLink variant="body2" href={"mailto:" + p.email}>{p.email}</MuiLink>}
              {p.phone && <MuiLink variant="body2" href={"tel:" + p.phone.replace(/[^+\d]/g, "")}>{p.phone}</MuiLink>}
              {p.linkedin && <MuiLink variant="body2" href={p.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</MuiLink>}
            </Stack>
            <Typography variant="caption" color="text.secondary">ID {p.id}</Typography>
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
