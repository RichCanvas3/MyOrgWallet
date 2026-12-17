import { useEffect, useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Link as MuiLink, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import { useSearchParams } from "react-router-dom";
import type { Claim, Claimable } from "../../sos-lookup-mcp/src/profile/claims";
import { useFaithnetSession } from "../context/faithnetSession";
import { callSkill } from "../service/workspaceAgent";

type Proof = { domain: string; recordName: string; recordType: string; recordValue: string };
const place = (o: Claimable) => [o.city, o.state].filter(Boolean).join(", ");
const problem = (e: unknown) => (e instanceof Error ? e.message : "The directory is unavailable. Try again.");

/** Somebody finds their organization in the directory, and asks for it to be linked to the organization agent they steward at Home. */
export function ClaimPage() {
  const [at, setAt] = useSearchParams(), id = at.get("organization") ?? "", website = at.get("website") ?? "", named = at.get("name") ?? "";
  const [typed, setTyped] = useState(named || website), [found, setFound] = useState<{ for: string; organizations: Claimable[]; error?: string }>();
  const key = id ? "id:" + id : website ? "w:" + website : named ? "n:" + named : "";
  useEffect(() => {
    if (!key) return;
    const stop = new AbortController();
    callSkill<{ organizations: Claimable[] }>("myorgwallet.directory.find", id ? { id } : website ? { domain: website } : { name: named }, undefined, stop.signal).then(
      ({ organizations }) => { if (!stop.signal.aborted) setFound({ for: key, organizations }); },
      (e) => { if (!stop.signal.aborted) setFound({ for: key, organizations: [], error: problem(e) }); });
    return () => stop.abort();
    // The key is all three.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const here = found?.for === key ? found : undefined, chosen = id ? here?.organizations[0] : undefined;
  return (
    <Box component="main" sx={{ maxWidth: 760, mx: "auto", px: { xs: 2, sm: 3 }, py: { xs: 3, sm: 5 }, overflowWrap: "anywhere" }}>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>Claim an organization</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>The MyOrgWallet directory holds what public sources say about an organization. Claim yours to link it to its own organization agent.</Typography>
      {!id && (
        <Stack component="form" direction={{ xs: "column", sm: "row" }} gap={1} sx={{ mb: 3 }} onSubmit={(e) => {
          e.preventDefault();
          const words = typed.trim();
          if (words) setAt(/^\S+\.[a-z]{2,}(?:\/\S*)?$/i.test(words) ? { website: words } : { name: words });
        }}>
          <TextField fullWidth size="small" label="Organization name or website" value={typed} onChange={(e) => setTyped(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
          <Button type="submit" variant="contained" disableElevation>Find</Button>
        </Stack>
      )}
      {key && !here && <LinearProgress aria-label="Looking in the directory" />}
      {here?.error && <Alert severity="error">{here.error}</Alert>}
      {here && !here.error && !here.organizations.length && <Alert severity="info">{id ? "This organization is no longer in the directory." : "The directory has no organization by that " + (website ? "website" : "name") + " yet."}</Alert>}
      {id ? chosen && <ClaimOne organization={chosen} back={() => setAt({})} /> : !!here?.organizations.length && (
        <Paper variant="outlined" component="ul" sx={{ listStyle: "none", m: 0, p: 0, borderRadius: 2 }}>
          {here.organizations.map((o) => (
            <Stack component="li" key={o.id} direction="row" alignItems="center" gap={2} sx={{ p: 2, "& + &": { borderTop: 1, borderColor: "divider" } }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography fontWeight={600}>{o.name}</Typography>
                <Typography variant="body2" color="text.secondary">{[place(o), o.domain].filter(Boolean).join(" · ")}</Typography>
              </Box>
              {o.claimed ? <Chip size="small" label="Already linked" /> : <Button aria-label={"Choose " + o.name} onClick={() => setAt({ organization: o.id })}>Choose</Button>}
            </Stack>
          ))}
        </Paper>
      )}
    </Box>
  );
}

function ClaimOne({ organization: o, back }: { organization: Claimable; back: () => void }) {
  const { account, busy, error: homeError, start, chooseOrganization } = useFaithnetSession();
  const stewarded = account?.organizations.filter((a) => a.relationship === "steward") ?? [], agent = account?.organization?.relationship === "steward" ? account.organization : undefined;
  const [answer, setAnswer] = useState<{ agent: string; claim?: Claim; proof?: Proof; checked?: boolean }>(), [pending, setPending] = useState(false), [error, setError] = useState("");
  const address = agent?.address ?? "", mine = answer?.agent === address ? answer : undefined, claim = mine?.claim;
  useEffect(() => {
    if (!address) return;
    const stop = new AbortController();
    callSkill<{ claims: Claim[] }>("myorgwallet.directory.claims", { organization: address }, undefined, stop.signal).then(
      ({ claims }) => { if (!stop.signal.aborted) setAnswer((was) => (was?.agent === address ? was : { agent: address, claim: claims.find((c) => c.organization === o.id) })); },
      (e) => { if (!stop.signal.aborted) setError(problem(e)); });
    return () => stop.abort();
  }, [address, o.id]);
  async function ask() {
    setPending(true); setError("");
    try { setAnswer({ agent: address, checked: !!claim, ...(await callSkill<{ claim: Claim; proof?: Proof }>("myorgwallet.directory.claim", { id: o.id, organization: address })) }); }
    catch (e) { setError(problem(e)); }
    finally { setPending(false); }
  }
  const name = agent?.name || address;
  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Typography variant="h6" component="h2">{o.name}</Typography>
        <Typography variant="body2" color="text.secondary">{place(o)}</Typography>
        {o.mission && <Typography sx={{ mt: 1 }}>{o.mission}</Typography>}
        {o.website && <MuiLink href={o.website} target="_blank" rel="noopener noreferrer">{o.domain ?? o.website}</MuiLink>}
      </Paper>
      {(error || homeError) && <Alert severity="error">{error || homeError}</Alert>}
      {claim?.state === "accepted" ? <Alert severity="success">This record is linked to {name}.</Alert>
        : o.claimed ? <Alert severity="info">This organization is already linked to its own agent. If that is wrong, write to the MyOrgWallet stewards.</Alert>
        : !agent ? (
          <>
            <Typography>{stewarded.length ? "Which of the organizations you steward is this?" : "First create the organization’s own agent at FaithNet Home. You come back here to finish."}</Typography>
          </>
        ) : !claim ? <Typography>Ask for this record to be linked to <strong>{name}</strong>, the organization agent you steward.</Typography>
        : claim.state === "matched" ? <Alert severity="success">You proved that {name} controls {claim.domain}. A directory steward now decides.</Alert>
        : (
          <Alert severity={claim.state === "refused" ? "warning" : "info"}>
            {claim.state === "refused" ? "A directory steward refused this claim." : "A directory steward has your claim."}
            {o.domain ? " Prove that you control " + o.domain + " and it is checked right away." : " This record has no website to check, so the steward decides."}
          </Alert>
        )}
      {mine?.proof && (
        <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
          <Typography gutterBottom>Add this record where {mine.proof.domain}’s DNS is managed, then check again.</Typography>
          <Typography variant="body2">Type: {mine.proof.recordType}</Typography>
          <Typography variant="body2">Name: <code>{mine.proof.recordName}</code></Typography>
          <Typography variant="body2">Value: <code>{mine.proof.recordValue}</code></Typography>
          {mine.checked && !pending && <Typography role="status" variant="body2" color="text.secondary" sx={{ mt: 1 }}>The record is not there yet. DNS can take a few minutes.</Typography>}
        </Paper>
      )}
      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
        {agent && !o.claimed && mine && claim?.state !== "matched" && claim?.state !== "accepted" && (!claim || o.domain) && <Button variant="contained" disableElevation disabled={pending || busy} onClick={() => void ask()}>{pending ? "Checking…" : claim ? (mine.proof ? "Check again" : "Prove the website") : "Claim it"}</Button>}
        {!o.claimed && !claim && stewarded.length > (agent ? 1 : 0) && (
          <TextField select size="small" label="Organization agent" value={address} disabled={busy || pending} onChange={(e) => void chooseOrganization(e.target.value)} sx={{ minWidth: 220 }}>
            {stewarded.map((a) => <MenuItem key={a.address} value={a.address}>{a.name || a.address}</MenuItem>)}
          </TextField>
        )}
        {!o.claimed && !claim && <Button variant={stewarded.length ? "text" : "contained"} disableElevation disabled={busy || pending} onClick={() => void start("org-create", o.name)}>Create its agent at Home</Button>}
        <Button disabled={pending} onClick={back}>Find another</Button>
      </Stack>
    </Stack>
  );
}
