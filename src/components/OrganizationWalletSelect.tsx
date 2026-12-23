import { useState } from "react";
import { Box, Button, Divider, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import BusinessIcon from "@mui/icons-material/Business";
import CheckIcon from "@mui/icons-material/Check";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import RefreshIcon from "@mui/icons-material/Refresh";
import { Link } from "react-router-dom";
import { useFaithnetSession } from "../context/faithnetSession";

const short = (address: string) => address.slice(0, 6) + "…" + address.slice(-4);
/** The header's two menu buttons. A darker tint keeps white text readable on the blue bar. */
export const headerButton = {
  minWidth: 0, maxWidth: "100%", minHeight: 40, px: 1.5, textTransform: "none", fontSize: 15, fontWeight: 500,
  "& .MuiButton-startIcon, & .MuiButton-endIcon": { flexShrink: 0 },
} as const;
const tinted = { ...headerButton, justifyContent: "flex-start", bgcolor: "rgba(0, 0, 0, 0.16)", "&:hover, &[aria-expanded=true]": { bgcolor: "rgba(0, 0, 0, 0.26)" }, "&.Mui-disabled": { color: "rgba(255, 255, 255, 0.8)" } } as const;
export const oneLine = { flex: 1, minWidth: 0, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/** Shows which organization the wallet is working for, and switches to another. */
export function OrganizationWalletSelect() {
  const { account, busy, chooseOrganization, refresh } = useFaithnetSession();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  if (!account) return null;
  const { organization, organizations, organizationError } = account;
  if (!organizations.length) {
    return organizationError ? (
      <Button color="inherit" sx={tinted} startIcon={<RefreshIcon />} disabled={busy} title={organizationError} onClick={() => void refresh()}>
        <Box component="span" sx={oneLine}>Reload organizations</Box>
      </Button>
    ) : (
      <Button component={Link} to="/wallet" color="inherit" sx={tinted} startIcon={<AddIcon />}>
        <Box component="span" sx={oneLine}>Connect an organization</Box>
      </Button>
    );
  }
  const current = organization ? organization.name || short(organization.address) : "Choose an organization";
  return (
    <>
      <Button id="organization-wallet" color="inherit" fullWidth disabled={busy} sx={tinted}
        startIcon={<BusinessIcon />} endIcon={<ExpandMoreIcon />}
        aria-haspopup="menu" aria-expanded={!!anchor} aria-label={organization ? "Organization: " + current : current} title={organization?.name}
        onClick={(e) => setAnchor(e.currentTarget)}>
        <Box component="span" sx={oneLine}>{current}</Box>
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close}
        slotProps={{ list: { "aria-labelledby": "organization-wallet" }, paper: { sx: { mt: 0.5, width: Math.max(anchor?.offsetWidth ?? 0, 300), maxWidth: "calc(100vw - 32px)", maxHeight: 420 } } }}>
        <ListSubheader role="presentation" disableSticky sx={{ lineHeight: "32px" }}>Your organizations</ListSubheader>
        {organizations.map((org) => {
          const selected = org.address === organization?.address;
          return (
            <MenuItem key={org.address} role="menuitemradio" aria-checked={selected} selected={selected} title={org.address}
              onClick={() => { close(); if (!selected) void chooseOrganization(org.address); }}>
              <ListItemText primary={org.name || short(org.address)}
                secondary={[org.relationship === "steward" ? "Steward" : "Member", org.name && short(org.address)].filter(Boolean).join(" · ")}
                slotProps={{ primary: { sx: { whiteSpace: "normal", overflowWrap: "anywhere" } } }} />
              {selected && <CheckIcon color="primary" fontSize="small" sx={{ ml: 2, flexShrink: 0 }} />}
            </MenuItem>
          );
        })}
        <Divider />
        <MenuItem component={Link} to="/wallet" onClick={close}>
          <ListItemIcon><AddIcon fontSize="small" /></ListItemIcon>
          Connect another organization
        </MenuItem>
      </Menu>
    </>
  );
}
