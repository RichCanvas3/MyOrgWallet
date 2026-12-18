import { useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  IconButton,
  Tooltip,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import LinkedInIcon from "@mui/icons-material/LinkedIn";
import GoogleIcon from "@mui/icons-material/Google";
import EmailIcon from "@mui/icons-material/Email";
import DescriptionIcon from "@mui/icons-material/Description";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import PendingIcon from "@mui/icons-material/Pending";
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser";
import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import LanguageIcon from "@mui/icons-material/Language";
import AlternateEmailIcon from "@mui/icons-material/AlternateEmail";
import PublicIcon from "@mui/icons-material/Public";
import PublicOutlinedIcon from "@mui/icons-material/PublicOutlined";
import { usePublishBadge } from "../service/publishBadge";
import type { Address } from "viem";
import type { SmartAccount } from "../context/faithnetSession";
import type { StoredRef } from "../service/walletRecordIndex";
import {
  openRecordAtHome,
  reserveRecordWindow,
  useEmailBadge,
  type BadgeAction,
  type useAccountBadge,
} from "../service/faithnetRecords";

type Organization = SmartAccount & { relationship: string };
type Badge = {
  action: BadgeAction;
  title: string;
  color: string;
  icon: typeof EmailIcon;
  done: string;
  match: (ref: StoredRef) => boolean;
};
// The personal badges FaithNet Home can verify. More join this list as Home adds providers.
const personalBadges: Badge[] = [
  {
    action: "linkedin",
    title: "LinkedIn",
    color: "#0a66c2",
    icon: LinkedInIcon,
    done: "Connected",
    match: (r) => r.type === "SocialAccountCredential" && r.platform === "LinkedIn",
  },
  {
    action: "google",
    title: "Google",
    color: "#1a73e8",
    icon: GoogleIcon,
    done: "Connected",
    match: (r) => r.type === "SocialAccountCredential" && r.platform === "Google",
  },
  {
    action: "email",
    title: "Email",
    color: "#15803d",
    icon: EmailIcon,
    done: "Verified",
    match: (r) => r.type === "EmailCredential",
  },
];
const typeLabel = (type?: string) =>
  (type ?? "Credential").replace(/Credential$/, "").replace(/([a-z])([A-Z])/g, "$1 $2") ||
  "Credential";

/** The original MyOrgWallet attestation card (AttestationCard.tsx): 180×120, accent line, tinted icon, verified check. */
function BadgeCard({
  title,
  color,
  icon: Icon,
  value,
  complete,
  action,
  publish,
}: {
  title: string;
  color: string;
  icon: typeof EmailIcon;
  value?: string;
  complete: boolean;
  action?: React.ReactNode;
  /** A saved badge that can be published as a public attestation, or already is. */
  publish?: { published: boolean; pending: boolean; disabled?: boolean; onPublish: () => void };
}) {
  const accent = complete ? color : "#9e9e9e";
  return (
    <Card
      sx={{
        width: 180,
        height: 120,
        borderRadius: 2,
        boxShadow: 2,
        opacity: complete ? 1 : 0.85,
        transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        "&:hover": {
          bgcolor: `${accent}0a`,
          boxShadow: `0 8px 25px ${accent}40`,
          transform: "translateY(-4px)",
        },
      }}
    >
      <Box sx={{ height: 3, bgcolor: accent, borderRadius: "2px 2px 0 0" }} />
      <Box sx={{ p: 1.5, height: "calc(100% - 3px)", display: "flex", flexDirection: "column" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", minWidth: 0, flex: 1 }}>
            <Avatar sx={{ bgcolor: `${accent}20`, color: accent, width: 32, height: 32 }}>
              <Icon fontSize="small" />
            </Avatar>
            <Typography variant="subtitle2" noWrap sx={{ ml: 1, fontWeight: 600, fontSize: "0.75rem" }}>
              {title}
            </Typography>
          </Box>
          {publish &&
            (publish.published ? (
              <Tooltip title="Published as a public attestation on FaithNet">
                <PublicIcon fontSize="small" sx={{ color: "primary.main", mr: 0.5 }} aria-label="Published" />
              </Tooltip>
            ) : (
              <Tooltip title="Publish a public attestation on FaithNet">
                <span>
                  <IconButton
                    size="small"
                    aria-label={"Publish " + title + " as a public attestation"}
                    disabled={publish.pending || publish.disabled}
                    onClick={publish.onPublish}
                    sx={{ mr: 0.25, p: 0.25 }}
                  >
                    {publish.pending ? <CircularProgress size={16} /> : <PublicOutlinedIcon fontSize="small" />}
                  </IconButton>
                </span>
              </Tooltip>
            ))}
          {complete ? (
            <CheckCircleIcon fontSize="small" color="success" aria-label="Verified" />
          ) : (
            <PendingIcon fontSize="small" color="warning" aria-label="Missing" />
          )}
        </Box>
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", minWidth: 0 }}>
          {action ?? (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                lineHeight: 1.3,
                fontSize: "0.75rem",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                overflowWrap: "anywhere",
              }}
            >
              {value}
            </Typography>
          )}
        </Box>
      </Box>
    </Card>
  );
}

function EmailDialog({
  open,
  onClose,
  home,
  person,
}: {
  open: boolean;
  onClose: () => void;
  home?: string;
  person: Address;
}) {
  const email = useEmailBadge(home, person);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const close = () => {
    email.reset();
    setCode("");
    onClose();
  };
  const codeValue = code || email.devCode || "";
  return (
    <Dialog open={open} onClose={email.pending ? undefined : close} fullWidth maxWidth="xs">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!email.state) await email.sendCode(address);
          else if (await email.verify(codeValue)) close();
        }}
      >
        <DialogTitle>Add your email badge</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {!email.state ? (
              <>
                <Typography variant="body2" color="text.secondary">
                  FaithNet will email you a 6-digit code.
                </Typography>
                <TextField
                  autoFocus
                  type="email"
                  label="Email address"
                  autoComplete="email"
                  required
                  value={address}
                  disabled={email.pending}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </>
            ) : (
              <>
                <Typography variant="body2" color="text.secondary">
                  Enter the code sent to {address}. FaithNet Home then asks you to approve the badge.
                </Typography>
                <TextField
                  autoFocus
                  label="6-digit code"
                  required
                  value={codeValue}
                  disabled={email.pending}
                  inputProps={{ inputMode: "numeric", pattern: "\\d{6}", autoComplete: "one-time-code", maxLength: 6 }}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
              </>
            )}
            {email.error && <Alert severity="error">{email.error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          {email.state && (
            <Button
              disabled={email.pending}
              onClick={() => {
                email.reset();
                setCode("");
              }}
            >
              Use a different address
            </Button>
          )}
          <Button onClick={close} disabled={email.pending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={email.pending}>
            {email.pending ? <CircularProgress size={20} /> : email.state ? "Continue" : "Send code"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The wallet's badges: what FaithNet Home has verified for the person, and the organization's saved credentials. */
type ProviderBadge = ReturnType<typeof useAccountBadge>;
export function BadgePanel({
  home,
  person,
  organization,
  refs,
  linkedin,
  google,
  emailOpen,
  onEmailOpen,
  onFindOrganization,
  onAddDomain,
  onAddOrgEmail,
}: {
  home?: string;
  person: SmartAccount;
  organization?: Organization | null;
  refs: StoredRef[];
  linkedin: ProviderBadge;
  google: ProviderBadge;
  emailOpen: boolean;
  onEmailOpen: (open: boolean) => void;
  onFindOrganization: (name: string) => void;
  onAddDomain: () => void;
  onAddOrgEmail: () => void;
}) {
  const [tab, setTab] = useState<"individual" | "organization">("individual");
  const publisher = usePublishBadge(home, person.address);
  // The publish icon for a saved badge: personal badges by the person, an organization's by its steward.
  const publishFor = (ref: StoredRef | undefined, org?: Address) =>
    ref && {
      published: !!ref.uid,
      pending: publisher.pending === ref.hash,
      disabled: !home || !!publisher.pending,
      onPublish: () => void publisher.publish(ref, org),
    };
  const setEmailOpen = onEmailOpen;
  const hooks = { linkedin, google };
  const personal = refs.filter((r) => r.issuer === "myorgwallet" && r.org === "personal");
  const badges = personalBadges.map((b) => ({ ...b, ref: personal.find(b.match) }));
  const done = badges.filter((b) => b.ref).length;
  const others = personal.filter((r) => !personalBadges.some((b) => b.match(r)));
  const orgRefs = organization
    ? refs.filter((r) => r.org === organization.address.toLowerCase())
    : [];
  const registration = orgRefs.find((r) => r.type === "StateRegistrationCredential");
  const domain = orgRefs.find((r) => r.type === "DomainRegistrationCredential");
  const orgEmail = orgRefs.find((r) => r.type === "EmailCredential");
  const steward = organization?.relationship === "steward";
  const [syncError, setSyncError] = useState("");
  // The organization's vault at Home is the record; this browser only lists what it has seen. A sync lists it again.
  function syncVault() {
    if (!home || !organization) return;
    const popup = reserveRecordWindow();
    try {
      setSyncError("");
      openRecordAtHome(home, person.address, { action: "personal" }, organization.address, popup);
    } catch (e) {
      popup?.close();
      setSyncError((e as Error).message);
    }
  }
  const errors = [linkedin.error, google.error, publisher.error].filter(Boolean);
  return (
    <Stack spacing={2}>
      <Stack direction="row" alignItems="center" gap={1}>
        <VerifiedUserIcon color="primary" />
        <Typography variant="h6">Badges</Typography>
      </Stack>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ minHeight: 0 }}>
        <Tab value="individual" label="Individual" />
        <Tab value="organization" label="Organization" />
      </Tabs>
      {tab === "individual" ? (
        <>
          <Paper
            elevation={1}
            sx={{ p: 2, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}
          >
            <Box display="flex" alignItems="center" gap={2}>
              <Chip icon={<CheckCircleIcon />} color="success" variant="outlined" label={`${done} Completed`} />
              <Chip icon={<PendingIcon />} color="warning" variant="outlined" label={`${badges.length - done} Missing`} />
            </Box>
            <Typography variant="body2" color="text.secondary">
              {Math.round((done / badges.length) * 100)}% Complete
            </Typography>
          </Paper>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              Badge details
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {done + others.length} verified in your personal vault
            </Typography>
          </Box>
          {errors.map((e) => (
            <Alert key={e} severity="error">
              {e}
            </Alert>
          ))}
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
            {badges.map((b) => {
              const hook = b.action === "email" ? undefined : hooks[b.action];
              return (
                <BadgeCard
                  key={b.action}
                  title={b.title}
                  color={b.color}
                  icon={b.icon}
                  complete={!!b.ref}
                  publish={publishFor(b.ref)}
                  value={b.ref ? b.ref.display || b.done : undefined}
                  action={
                    !b.ref && (
                      <Button
                        size="small"
                        variant="outlined"
                        fullWidth
                        disabled={hook?.pending || !home}
                        onClick={() => (hook ? void hook.start() : setEmailOpen(true))}
                      >
                        {hook?.pending ? "Opening FaithNet…" : "Add badge"}
                      </Button>
                    )
                  }
                />
              );
            })}
            {others.map((r) => (
              <BadgeCard
                key={r.hash}
                title={typeLabel(r.type)}
                color="#6b7280"
                icon={DescriptionIcon}
                complete
                publish={publishFor(r)}
                value="Saved in your vault"
              />
            ))}
          </Box>
        </>
      ) : (
        <>
          <Paper elevation={1} sx={{ p: 2 }}>
            <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
              <Avatar sx={{ bgcolor: "#7c3aed1a", color: "#7c3aed" }}>
                <AccountBalanceIcon />
              </Avatar>
              <Box sx={{ flex: 1, minWidth: 180 }}>
                <Typography sx={{ fontWeight: 600 }}>Registry identity</Typography>
                <Typography variant="body2" color="text.secondary">
                  Find a state ID, EIN, LEI and good standing in public records.
                </Typography>
              </Box>
              <Button variant="outlined" size="small" onClick={() => onFindOrganization(organization?.name ?? "")}>
                {organization?.name ? "Find " + organization.name : "Find an organization"}
              </Button>
            </Stack>
          </Paper>
          {organization && steward && (
            <Stack direction="row" alignItems="center" gap={1}>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                Badges in {organization.name || "this organization"}'s vault
              </Typography>
              <Button size="small" disabled={!home} onClick={syncVault}>
                Sync from vault
              </Button>
            </Stack>
          )}
          {syncError && <Alert severity="error">{syncError}</Alert>}
          {publisher.error && <Alert severity="error">{publisher.error}</Alert>}
          {!organization ? (
            <Typography color="text.secondary">
              Choose an organization in the top bar to see its credentials.
            </Typography>
          ) : (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
              <BadgeCard
                title="State registration"
                color="#7c3aed"
                icon={AccountBalanceIcon}
                complete={!!registration}
                publish={steward ? publishFor(registration, organization.address) : undefined}
                value={registration ? registration.display || "Saved in the organization vault" : undefined}
                action={
                  !registration &&
                  organization.relationship === "steward" && (
                    <Button size="small" variant="outlined" fullWidth onClick={() => onFindOrganization(organization.name ?? "")}>
                      Add badge
                    </Button>
                  )
                }
              />
              <BadgeCard
                title="Domain & website"
                color="#0f766e"
                icon={LanguageIcon}
                complete={!!domain}
                publish={steward ? publishFor(domain, organization.address) : undefined}
                value={domain ? domain.display || "Saved in the organization vault" : undefined}
                action={
                  !domain &&
                  organization.relationship === "steward" && (
                    <Button size="small" variant="outlined" fullWidth onClick={onAddDomain}>
                      Add badge
                    </Button>
                  )
                }
              />
              <BadgeCard
                title="Organization email"
                color="#b45309"
                icon={AlternateEmailIcon}
                complete={!!orgEmail}
                publish={steward ? publishFor(orgEmail, organization.address) : undefined}
                value={orgEmail ? orgEmail.display || "Saved in the organization vault" : undefined}
                action={
                  !orgEmail &&
                  steward && (
                    <Button size="small" variant="outlined" fullWidth onClick={onAddOrgEmail}>
                      Add badge
                    </Button>
                  )
                }
              />
              {orgRefs.filter((r) => ![registration, domain, orgEmail].includes(r)).map((r) => (
                <BadgeCard
                  key={r.hash}
                  title={typeLabel(r.type)}
                  color="#6b7280"
                  icon={DescriptionIcon}
                  complete
                  publish={steward ? publishFor(r, organization.address) : undefined}
                  value={r.uid ? "Published on FaithNet" : "Saved in " + (organization.name || "the organization") + " vault"}
                />
              ))}
            </Box>
          )}
        </>
      )}
      <EmailDialog open={emailOpen} onClose={() => setEmailOpen(false)} home={home} person={person.address} />
    </Stack>
  );
}
