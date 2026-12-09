import { Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import type { OnboardingAction, OnboardingStep } from "../service/onboarding";

const factLabel: Record<string, string> = {
  email: "Verified email",
  domain: "Domain",
  siteName: "Website name",
  region: "State",
};
const statusColor = (s: string | null) =>
  !s ? "default" : /good/i.test(s) ? "success" : /delinquent|noncompliant/i.test(s) ? "warning" : "default";

/** The next badge, worked out from the badges already held: shown in the chat with its actions. */
export function OnboardingGuide({
  step,
  loading,
  error,
  busy,
  onAction,
  onRetry,
}: {
  step?: OnboardingStep;
  loading: boolean;
  error: string;
  busy?: boolean;
  onAction: (a: OnboardingAction) => void;
  onRetry: () => void;
}) {
  if (!step && !loading && !error) return null;
  const facts = Object.entries(step?.facts ?? {}).filter(([k]) => factLabel[k]);
  return (
    <Paper
      variant="outlined"
      aria-label="Next badge"
      sx={{ m: 2, p: 2, bgcolor: "#232323", color: "#fff", borderColor: "#3a3a3a" }}
    >
      <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1 }}>
        <AutoAwesomeIcon fontSize="small" sx={{ color: "#a78bfa" }} />
        <Typography variant="subtitle2" sx={{ color: "grey.300" }}>
          Next badge
        </Typography>
        {loading && <CircularProgress size={14} sx={{ color: "grey.500" }} />}
      </Stack>
      {error ? (
        <Alert severity="warning" action={<Button size="small" onClick={onRetry}>Retry</Button>}>
          {error}
        </Alert>
      ) : !step ? (
        <Typography variant="body2" sx={{ color: "grey.400" }}>
          Looking at your badges…
        </Typography>
      ) : (
        <>
          <Typography sx={{ mb: facts.length ? 1 : 1.5 }}>{step.say}</Typography>
          {facts.length > 0 && (
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mb: 1.5 }}>
              {facts.map(([k, v]) => (
                <Chip
                  key={k}
                  size="small"
                  label={factLabel[k] + ": " + v}
                  variant="outlined"
                  sx={{ color: "grey.300", borderColor: "grey.700" }}
                />
              ))}
            </Stack>
          )}
          {step.candidates && step.candidates.length > 0 && (
            <Stack spacing={1} sx={{ mb: 1.5 }}>
              {step.candidates.slice(0, 3).map((c) => (
                <Box key={c.ref} sx={{ p: 1.25, borderRadius: 1, bgcolor: "#2c2c2c" }}>
                  <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                    <Typography sx={{ fontWeight: 600 }}>{c.name}</Typography>
                    {c.status && <Chip size="small" label={c.status} color={statusColor(c.status)} />}
                  </Stack>
                  <Typography variant="body2" sx={{ color: "grey.400" }}>
                    {["State ID " + c.ref.split(":")[1], c.entityType, c.formed && "formed " + c.formed, c.ein && "EIN " + c.ein]
                      .filter(Boolean)
                      .join(" · ")}
                  </Typography>
                  {step.actions.some((a) => a.kind === "registration" && a.ref === c.ref) && (
                    <Button
                      size="small"
                      variant="contained"
                      disabled={busy}
                      sx={{ mt: 1 }}
                      onClick={() => onAction({ kind: "registration", ref: c.ref, label: c.name })}
                    >
                      {busy ? "Opening FaithNet…" : "This is us: add State registration badge"}
                    </Button>
                  )}
                </Box>
              ))}
            </Stack>
          )}
          <Stack direction="row" gap={1} flexWrap="wrap">
            {step.actions
              .filter((a) => a.kind !== "registration")
              .map((a) => (
                <Button
                  key={a.kind + a.label}
                  size="small"
                  variant={["badge", "domain", "org-website", "org-email"].includes(a.kind) ? "contained" : "outlined"}
                  disabled={busy}
                  onClick={() => onAction(a)}
                  sx={["badge", "domain", "org-website", "org-email"].includes(a.kind) ? undefined : { color: "grey.200", borderColor: "grey.600" }}
                >
                  {a.label}
                </Button>
              ))}
          </Stack>
        </>
      )}
    </Paper>
  );
}
