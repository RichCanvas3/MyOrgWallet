import { useEffect, useState } from "react";
import { Alert, Box, Button, Paper, Stack, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { useFaithnetSession, walletRequest } from "../context/faithnetSession";

type Status = {
  workspace: string | null;
  workspaceName: string;
  governorName: string;
  delegate: string | null;
  custodian: boolean;
  serviceAuthorized: boolean;
  peerAuthorized: boolean;
  approvedDigest: string | null;
  issuerKeyConfigured: boolean;
  issuerFacetRegistered: boolean;
  issuerStatusMessage?: string;
};
export function WorkspaceSetup() {
  const { account, start, busy } = useFaithnetSession();
  const [status, setStatus] = useState<Status | null>(null);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus(null);
    walletRequest("workspace")
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch((err) => {
        if (active) setNotice(err.message);
      });
    return () => {
      active = false;
    };
  }, [account?.address, account?.organization?.address, refresh]);
  async function assign() {
    setSaving(true);
    setNotice("");
    try {
      await walletRequest("playbook", {});
      setRefresh((n) => n + 1);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Could not assign the playbook.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Box
      component="main"
      sx={{ maxWidth: 720, mx: "auto", p: 3, width: "100%" }}
    >
      <Typography variant="h4" gutterBottom>
        Workspace setup
      </Typography>
      <Stack spacing={2}>
        {notice && (
          <Alert severity="warning">{notice}</Alert>
        )}
        {!status && !notice && (
          <Typography role="status">
            Checking the workspace at FaithNet…
          </Typography>
        )}
        {status && (
          <>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="h6">MyOrgWallet workspace</Typography>
              <Typography sx={{ overflowWrap: "anywhere" }}>
                {status.workspace
                  ? `${status.workspaceName} · ${status.workspace}`
                  : `Your custodian can charter ${status.governorName} to govern ${status.workspaceName}.`}
              </Typography>
              {status.custodian && !status.workspace && (
                <Button
                  disabled={busy}
                  onClick={() => start("workspace-create")}
                >
                  Review charter at FaithNet Home
                </Button>
              )}
            </Paper>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="h6">Endpoint authorization</Typography>
              <Typography>
                {status.serviceAuthorized
                  ? "Service permission stored."
                  : status.delegate
                    ? "Authorize the endpoint to serve the workspace."
                    : "FaithNet must provision the endpoint’s signing key before you can authorize it."}
              </Typography>
              {status.delegate && (
                <Typography sx={{ overflowWrap: "anywhere" }}>
                  Delegate · {status.delegate}
                </Typography>
              )}
              {status.custodian && (
                <Button
                  disabled={busy || !status.workspace || !status.delegate}
                  onClick={() => start("service-agent-wire")}
                >
                  Review endpoint permission at Home
                </Button>
              )}
            </Paper>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="h6">Credential signing</Typography>
              <Typography>
                {status.issuerFacetRegistered
                  ? "The workspace has current authorization to sign credentials as myorgwallet-app.org."
                  : status.issuerStatusMessage || (status.issuerKeyConfigured
                    ? "The organization custodian can authorize the workspace to issue holder-provided statements."
                    : "FaithNet must provision a dedicated credential-issuing key for this workspace.")}
              </Typography>
              {status.issuerKeyConfigured && account && (
                <Button
                  onClick={() => {
                    const u = new URL("/wallet-record", account.issuer);
                    u.hash = new URLSearchParams({
                      request: JSON.stringify({
                        action: "authorize-workspace",
                        state: crypto.randomUUID(),
                        person: account.address,
                      }),
                      wallet: window.location.origin,
                    }).toString();
                    window.location.assign(u.href);
                  }}
                >
                  Review issuer authorization at Home
                </Button>
              )}
            </Paper>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="h6">Workspace playbook</Typography>
              <Typography sx={{ overflowWrap: "anywhere" }}>
                {status.approvedDigest ||
                  "Approve the Skills playbook release stored in the private MCP vault for this workspace."}
              </Typography>
              {status.custodian && (
                <Button
                  disabled={saving || !status.serviceAuthorized}
                  onClick={assign}
                >
                  Assign playbook to workspace
                </Button>
              )}
            </Paper>
            {account?.organization && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Typography variant="h6">Organization questions</Typography>
                <Typography>
                  {account.organization.name || account.organization.address} ·{" "}
                  {status.peerAuthorized
                    ? "Peer permission stored."
                    : "Peer approval pending."}
                </Typography>
                {status.custodian && (
                  <Button
                    disabled={busy || !status.workspace || !status.delegate}
                    onClick={() => start("peer-session")}
                  >
                    Review organization permission at Home
                  </Button>
                )}
              </Paper>
            )}
            {!status.custodian && (
              <Typography>
                The MyOrgWallet domain custodian can approve the workspace and
                its organization connections.
              </Typography>
            )}
          </>
        )}
        <Stack direction="row">
          <Button
            onClick={() => {
              setNotice("");
              setRefresh((n) => n + 1);
            }}
          >
            Refresh status
          </Button>
          <Button component={Link} to="/chat/">
            Back to chat
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
