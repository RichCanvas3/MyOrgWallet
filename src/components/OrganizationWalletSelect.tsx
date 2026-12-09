import { Box, Button, FormControl, InputLabel, MenuItem, Select, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { useFaithnetSession } from "../context/faithnetSession";

export function OrganizationWalletSelect() {
  const { account, busy, chooseOrganization } = useFaithnetSession();
  if (!account) return null;
  const { organization, organizations, organizationError } = account;
  if (!organizations.length) {
    return (
      <Button component={Link} to="/wallet" color="inherit">
        {organizationError ? "Organization wallets unavailable" : "Connect an organization"}
      </Button>
    );
  }
  return (
    <FormControl fullWidth size="small" disabled={busy}>
      <InputLabel id="organization-wallet-label" shrink>Organization wallet</InputLabel>
      <Select
        id="organization-wallet"
        labelId="organization-wallet-label"
        label="Organization wallet"
        displayEmpty
        notched
        value={organization?.address ?? ""}
        onChange={(event) => void chooseOrganization(event.target.value)}
        renderValue={() => organization ? (
          <Box component="span" sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
            {organization.name && (
              <Typography component="span" variant="body2" noWrap>{organization.name}</Typography>
            )}
            <Typography component="span" variant="caption" color="text.secondary"
              title={organization.address} sx={{ flexShrink: 0, fontFamily: "monospace" }}>
              {organization.address.slice(0, 6)}…{organization.address.slice(-4)}
            </Typography>
          </Box>
        ) : "Choose an organization"}
      >
        {organizations.map((org) => (
          <MenuItem key={org.address} value={org.address}
            sx={{ display: "block", whiteSpace: "normal", overflowWrap: "anywhere" }}>
            {org.name && <Typography variant="body2">{org.name}</Typography>}
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: "monospace" }}>
              {org.address}
            </Typography>
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
