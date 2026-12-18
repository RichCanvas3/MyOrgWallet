import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined";
import { lazy, Suspense } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AdminOrganizations } from "./AdminOrganizations";
import { DirectoryClaims } from "./DirectoryClaims";
import { DirectoryPeople } from "./DirectoryPeople";
import { DirectoryProfiles } from "./DirectoryProfiles";

const DirectoryWorkspace = lazy(() => import("./DirectoryWorkspace").then((m) => ({ default: m.DirectoryWorkspace })));

/** The stewards' directory: every organization in the public registers, the ones MyOrgWallet keeps a record of, the people named there, and one of them in full. */
export function AdminPage() {
  const [at] = useSearchParams(), organization = at.get("organization"), person = at.get("person") ?? undefined, view = at.get("view") ?? "registers";
  if (organization) return (
    <Box component="main">
      <Suspense fallback={<Typography role="status" sx={{ p: 4 }}>Opening…</Typography>}><DirectoryWorkspace key={organization + "/" + (person ?? "")} organization={organization} person={person} /></Suspense>
    </Box>
  );
  return (
    <Box component="main" sx={{ maxWidth: 1140, mx: "auto", px: { xs: 1.5, sm: 3 }, py: { xs: 3, sm: 5 }, color: "text.primary" }}>
      <Stack direction="row" gap={0.75} alignItems="center" color="primary.main">
        <AdminPanelSettingsOutlined fontSize="small" />
        <Typography variant="overline" fontWeight={600}>Admin</Typography>
      </Stack>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>Directory</Typography>
      <Tabs aria-label="Directory" value={["profiles", "people", "claims"].includes(view) ? view : "registers"} variant="scrollable">
        <Tab label="Public registers" value="registers" component={Link} to="/admin" />
        <Tab label="Our organizations" value="profiles" component={Link} to="/admin?view=profiles" />
        <Tab label="People" value="people" component={Link} to="/admin?view=people" />
        <Tab label="Claims" value="claims" component={Link} to="/admin?view=claims" />
      </Tabs>
      {view === "profiles" ? <DirectoryProfiles /> : view === "people" ? <DirectoryPeople /> : view === "claims" ? <DirectoryClaims /> : <AdminOrganizations />}
    </Box>
  );
}
