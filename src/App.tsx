import { ClaimPage } from "./components/ClaimPage";
import { useState } from "react";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Divider,
  Menu,
  MenuItem,
  Stack,
  Toolbar,
  Typography,
} from "@mui/material";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import {
  FaithnetConnectProvider,
  useFaithnetSession,
} from "./context/faithnetSession";
import { FaithnetConnect } from "./components/FaithnetConnect";
import { FaithnetWalletChat } from "./components/FaithnetWalletChat";
import { headerButton, oneLine, OrganizationWalletSelect } from "./components/OrganizationWalletSelect";
import LinkedinCallback from "./components/LinkedinCallback";
import { WalletRecords } from "./components/WalletRecords";
import { AdminPage } from "./components/AdminPage";
import { WorkspaceSetup } from "./components/WorkspaceSetup";
import AboutUs from "./components/AboutUs";
import ReadmeViewer from "./components/ReadmeViewer";
import "./App.css";

function Navigation() {
  const { account, adminAccess, busy, error, logout } = useFaithnetSession();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  return (
    <AppBar position="static" color="primary" elevation={0}>
      <Toolbar sx={{
        display: "grid",
        gridTemplateColumns: { xs: "auto minmax(0, 1fr)", sm: "minmax(max-content, 1fr) minmax(190px, 320px) minmax(0, auto)" },
        alignItems: "center", gap: 1.5, py: 1,
      }}>
        <Button component={Link} to="/" color="inherit" sx={{ justifySelf: "start", fontWeight: 700, fontSize: 18, textTransform: "none" }}>
          MyOrgWallet
        </Button>
        {account && (
          <>
            <Box sx={{ gridRow: { xs: 2, sm: 1 }, gridColumn: { xs: "1 / -1", sm: 2 }, minWidth: 0, display: "flex", justifyContent: { sm: "flex-end" } }}>
              <OrganizationWalletSelect />
            </Box>
            <Button
              id="connected-user"
              color="inherit"
              aria-haspopup="menu"
              aria-expanded={!!anchor}
              aria-label={"Account: " + (account.name || account.address)}
              title={account.name || account.address}
              startIcon={<AccountCircleIcon />}
              endIcon={<ExpandMoreIcon />}
              sx={{ ...headerButton, gridRow: 1, gridColumn: { xs: 2, sm: 3 }, justifySelf: "end" }}
              onClick={(e) => setAnchor(e.currentTarget)}
            >
              <Box component="span" sx={oneLine}>
                {account.name || account.address}
              </Box>
            </Button>
            <Menu anchorEl={anchor} open={!!anchor} onClose={close} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }} slotProps={{ list: { "aria-labelledby": "connected-user" }, paper: { sx: { mt: 0.5, minWidth: 220 } } }}>
              <MenuItem component={Link} to="/chat/" onClick={close}>
                Chat
              </MenuItem>

              <MenuItem component={Link} to="/records" onClick={close}>
                Credentials and attestations
              </MenuItem>
              <MenuItem component={Link} to="/wallet" onClick={close}>
                Connected accounts
              </MenuItem>
              <MenuItem component={Link} to="/claim" onClick={close}>
                Claim an organization
              </MenuItem>
              <MenuItem component={Link} to="/workspace" onClick={close}>
                Workspace setup
              </MenuItem>
              {adminAccess === "granted" && (
                <MenuItem component={Link} to="/admin" onClick={close}>
                  Admin
                </MenuItem>
              )}
              <Divider />
              <MenuItem
                disabled={busy}
                onClick={() => {
                  close();
                  void logout();
                }}
              >
                Sign out
              </MenuItem>
            </Menu>
          </>
        )}
      </Toolbar>
      {account && error && <Alert severity="error">{error}</Alert>}
    </AppBar>
  );
}
/** Where anyone the workspace does not let in yet lands after connecting. They are already signed out. */
function ComingSoon() {
  return (
    <Box component="main" sx={{ maxWidth: 560, mx: "auto", my: { xs: 5, sm: 10 }, px: 2, textAlign: "center" }}>
      <Typography variant="overline" color="primary" fontWeight={700}>MyOrgWallet</Typography>
      <Typography variant="h3" component="h1" fontWeight={700} gutterBottom>Coming soon</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Thank you for connecting. MyOrgWallet isn’t open yet. We’re letting people in a few at a time, and you’ll be able to sign in once it opens.
      </Typography>
      <Button component={Link} to="/aboutus" variant="outlined">About MyOrgWallet</Button>
    </Box>
  );
}
type View = "home" | "welcome" | "chat" | "wallet" | "records" | "workspace" | "admin" | "claim";
function WalletRoute({ page }: { page: View }) {
  const { account, adminAccess, busy, refresh } = useFaithnetSession();
  if (!account && busy)
    return <Typography role="status">Connecting to FaithNet…</Typography>;
  if (!account || page === "wallet")
    return (
      <Box component="main" sx={{ maxWidth: 640, mx: "auto", my: 4, p: 2 }}>
        <Typography variant="h4" gutterBottom>
          {account
            ? "Connected accounts"
            : page === "admin"
              ? "Admin"
            : page === "claim"
              ? "Claim an organization"
            : page === "workspace"
              ? "Workspace setup"
              : page === "welcome"
                ? "Onboard with FaithNet"
                : "Log In"}
        </Typography>
        <FaithnetConnect onboarding={page === "welcome"} />
        {account && (
          <Stack direction="row">
            <Button component={Link} to="/chat/">
              Back to chat
            </Button>

            <Button component={Link} to="/records">
              Credentials and attestations
            </Button>
          </Stack>
        )}
      </Box>
    );
  if (page === "admin") {
    if (adminAccess === "granted") return <AdminPage key={account.address} />;
    return (
      <Box component="main" sx={{ maxWidth: 640, mx: "auto", my: 4, p: 2 }}>
        <Typography variant="h4" component="h1" gutterBottom>Admin</Typography>
        {adminAccess === "checking" ? (
          <Typography role="status">Checking admin access…</Typography>
        ) : (
          <Stack spacing={2}>
            <Alert severity={adminAccess === "denied" ? "info" : "warning"}>
              {adminAccess === "denied"
                ? "Only stewards of the MyOrgWallet workspace or its governing organization have admin access."
                : "FaithNet could not verify your admin access."}
            </Alert>
            <Stack direction="row">
              <Button onClick={refresh} disabled={busy}>Check again</Button>
              <Button component={Link} to="/chat/">Back to chat</Button>
            </Stack>
          </Stack>
        )}
      </Box>
    );
  }
  if (page === "claim") return <ClaimPage key={account.address} />;
  const key = account.address + (account.organization?.address ?? "personal");
  if (page === "workspace") return <WorkspaceSetup key={key} />;
  if (page === "records") return <WalletRecords key={key} />;
  if (page === "chat")
    return (
      <FaithnetWalletChat
        key={key}
        person={account}
        organization={account.organization}
      />
    );
  return <Navigate to="/chat/" replace />;
}
export default function App() {
  if (window.location.pathname.toLowerCase() === "/linkedincallback") return <LinkedinCallback />;
  return (
    <BrowserRouter>
      <FaithnetConnectProvider>
        <Navigation />
        <Routes>
          <Route path="/" element={<WalletRoute page="home" />} />
          <Route path="/welcome" element={<WalletRoute page="welcome" />} />
          <Route path="/chat/*" element={<WalletRoute page="chat" />} />
          <Route path="/wallet" element={<WalletRoute page="wallet" />} />
          <Route path="/records" element={<WalletRoute page="records" />} />
          <Route path="/claim" element={<WalletRoute page="claim" />} />
          <Route path="/admin" element={<WalletRoute page="admin" />} />
          <Route path="/workspace" element={<WalletRoute page="workspace" />} />
          <Route path="/setup" element={<Navigate to="/wallet" replace />} />
          <Route
            path="/organizations"
            element={<Navigate to="/wallet" replace />}
          />
          <Route path="/coming-soon" element={<ComingSoon />} />
          <Route path="/readme" element={<ReadmeViewer />} />
          <Route path="/aboutus" element={<AboutUs />} />
          <Route path="*" element={<Navigate to="/chat/" replace />} />
        </Routes>
      </FaithnetConnectProvider>
    </BrowserRouter>
  );
}
