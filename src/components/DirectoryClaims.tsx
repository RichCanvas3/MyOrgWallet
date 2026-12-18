import { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Link as MuiLink, Paper, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import type { Claim } from "../../sos-lookup-mcp/src/profile/claims";
import { askDirectory } from "../service/directory";
import { useDirectory } from "./useDirectory";

const standing = { open: "Not proved", matched: "Website proved", accepted: "Linked", refused: "Refused" } as const;
/** Who asks to be linked to an organization in the directory, for a steward to decide. */
export function DirectoryClaims() {
  const { data, error, loading, retry } = useDirectory<{ claims: Claim[] }>({ action: "claims" });
  const [pending, setPending] = useState(""), [failed, setFailed] = useState("");
  async function decide(c: Claim, accept: boolean) {
    setPending(c.organization + c.account); setFailed("");
    try { await askDirectory({ action: "decide", organization: c.organization, account: c.account, accept }); retry(); }
    catch (e) { setFailed(e instanceof Error ? e.message : "The claim could not be saved."); }
    finally { setPending(""); }
  }
  return (
    <Paper variant="outlined" sx={{ mt: 2, borderRadius: 2, overflow: "hidden" }}>
      {loading && <LinearProgress aria-label="Loading claims" />}
      {(error || failed) && <Alert severity="error" action={error ? <Button onClick={retry}>Retry</Button> : undefined}>{error || failed}</Alert>}
      {data && !data.claims.length && <Typography color="text.secondary" sx={{ p: 3 }}>Nobody has claimed an organization yet. People claim theirs at myorgwallet.com/claim.</Typography>}
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
        {data?.claims.map((c) => (
          <Box component="li" key={c.organization + c.account} sx={{ px: { xs: 2, md: 3 }, py: 2, borderBottom: 1, borderColor: "divider", overflowWrap: "anywhere" }}>
            <Stack direction="row" flexWrap="wrap" alignItems="center" columnGap={1.5} rowGap={0.5}>
              <MuiLink component={Link} to={"/admin?organization=" + encodeURIComponent(c.organization)} underline="hover" fontWeight={600}>{c.name}</MuiLink>
              <Typography component="span" variant="body2" color="text.secondary">{c.place}</Typography>
              <Chip size="small" label={standing[c.state]} color={c.state === "matched" || c.state === "accepted" ? "success" : "default"} variant={c.state === "accepted" ? "filled" : "outlined"} />
            </Stack>
            <Typography variant="body2">Asked for by the organization agent {c.accountName}{c.accountName !== c.account && " (" + c.account + ")"} on {c.askedAt.slice(0, 10)}</Typography>
            <Typography variant="body2" color="text.secondary">
              {c.domain ? "The agent proved it controls " + c.domain + ", the website on this record." : c.website ? "The agent has not proved it controls " + c.website + "." : "This record has no website, so nothing has been checked."}
            </Typography>
            <Stack direction="row" gap={1} sx={{ mt: 1 }}>
              {c.state !== "accepted" && <Button size="small" variant={c.state === "matched" ? "contained" : "outlined"} disableElevation disabled={!!pending} onClick={() => void decide(c, true)}>Link them</Button>}
              {c.state !== "refused" && <Button size="small" color="error" disabled={!!pending} onClick={() => void decide(c, false)}>{c.state === "accepted" ? "Remove the link" : "Refuse"}</Button>}
            </Stack>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}
