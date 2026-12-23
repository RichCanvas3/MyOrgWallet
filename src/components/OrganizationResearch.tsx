import type { ReactNode } from "react";
import { Alert, Box, Button, Chip, Divider, LinearProgress, Link, Stack, Typography } from "@mui/material";
import type { Research, ResearchPerson, Said } from "../../sos-lookup-mcp/src/records";
import { RegistryLink } from "./OrganizationDetails";

const dollars = (n: number) => n >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "M" : "$" + n.toLocaleString("en-US");
const yearEnding = (v: string) => { const [y, m] = v.split("-"); return m ? new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) : y; };
const bare = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "130px minmax(0, 1fr)" }, columnGap: 1.5 }}>
      <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
      <Box component="dd" sx={{ m: 0, minWidth: 0 }}>{children}</Box>
    </Box>
  );
}

/** What the workspace agent collected about the organization: who leads it, how to reach it, its size, and where each fact was read. */
export function OrganizationResearch({ data, loading, error, again }: { data?: Research; loading: boolean; error?: string; again: () => void }) {
  if (!data) return (
    <Box>
      <Divider sx={{ mb: 2 }} />
      <Typography variant="subtitle2" component="h3">Leader, contacts and size</Typography>
      {loading ? (
        <Box role="status">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Reading its latest filings and its website. This can take up to a minute the first time.</Typography>
          <LinearProgress aria-label="Collecting information" />
        </Box>
      ) : error && <Alert severity="warning" action={<Button onClick={again}>Retry</Button>}>{error}</Alert>}
    </Box>
  );
  const number = new Map(data.sources.map((s, i) => [s.id, i + 1]));
  const cite = (from: string[]) => (
    <Typography component="span" variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
      {" "}{[...new Set(from)].slice(0, 3).map((id) => (
        <Link key={id} href={"#source-" + id} underline="hover" color="inherit" aria-label={"Source " + number.get(id)} sx={{ mr: 0.25 }}
          onClick={(e) => { e.preventDefault(); const at = document.getElementById("source-" + id); at?.closest("details")?.setAttribute("open", ""); at?.scrollIntoView({ block: "center" }); at?.focus(); }}>[{number.get(id)}]</Link>
      ))}
    </Typography>
  );
  const whose = (m: Said) => [...(data.leader ? [data.leader] : []), ...data.people].find((p) => p.email?.value === m.value);
  const mail = (m: Said, named = false) => <Typography key={m.value} variant="body2"><Link href={"mailto:" + m.value} underline="hover">{m.value}</Link>{named && whose(m) && " · " + whose(m)!.name}{cite(m.from)}</Typography>;
  const call = (p: Said) => <Typography key={p.value} variant="body2"><Link href={"tel:" + p.value.replace(/ ext\. /, ",").replace(/[^\d,]/g, "")} underline="hover">{p.value}</Link>{cite(p.from)}</Typography>;
  const pay = (p: ResearchPerson) => p.pay ? `Paid ${dollars(p.pay)}${p.otherPay ? ` and ${dollars(p.otherPay)} in other compensation` : ""}` : "";
  const { leader, money } = data;
  return (
    <Stack spacing={2} sx={{ overflowWrap: "anywhere" }}>
      <Divider />
      {leader && (
        <Box component="section" aria-label="Leader">
          <Typography variant="subtitle1" component="h3" fontWeight={600}>{leader.name}{cite(leader.from)}</Typography>
          <Typography variant="body2">{leader.role}</Typography>
          {pay(leader) && <Typography variant="body2" color="text.secondary">{pay(leader)}</Typography>}
          <Stack component="dl" spacing={0.5} sx={{ mt: 1, mb: 0 }}>
            {leader.email && <Field label="Email">{mail(leader.email)}</Field>}
            {leader.phone && <Field label="Phone">{call(leader.phone)}</Field>}
            {leader.linkedin && <Field label="LinkedIn"><Typography variant="body2"><RegistryLink url={leader.linkedin.value}>{bare(leader.linkedin.value)}</RegistryLink>{cite(leader.linkedin.from)}</Typography></Field>}
            {!!leader.background?.length && <Field label="Background">{leader.background.map((b) => <Typography key={b.value} variant="body2">{b.value}{cite(b.from)}</Typography>)}</Field>}
          </Stack>
        </Box>
      )}
      {(data.website || data.emails.length > 0 || data.phones.length > 0 || data.links.length > 0) && (
        <Box component="section" aria-label="Contact information">
          <Typography variant="subtitle2" component="h3" gutterBottom>Contact information</Typography>
          <Stack component="dl" spacing={0.5} sx={{ m: 0 }}>
            {data.website && <Field label="Website"><Typography variant="body2"><RegistryLink url={data.website.value}>{bare(data.website.value)}</RegistryLink>{cite(data.website.from)}</Typography></Field>}
            {data.emails.length > 0 && <Field label="Email">{data.emails.map((m) => mail(m, true))}</Field>}
            {data.phones.length > 0 && <Field label="Phone">{data.phones.map(call)}</Field>}
            {data.links.map((l) => <Field key={l.value} label={l.label}><Typography variant="body2"><RegistryLink url={l.value}>{bare(l.value)}</RegistryLink>{cite(l.from)}</Typography></Field>)}
          </Stack>
        </Box>
      )}
      {(data.mission || data.founded || money || data.programs.length > 0) && (
        <Box component="section" aria-label="Organization profile">
          <Typography variant="subtitle2" component="h3" gutterBottom>Organization profile</Typography>
          <Stack component="dl" spacing={0.5} sx={{ m: 0 }}>
            {data.founded && <Field label="Founded"><Typography variant="body2">{data.founded.value}{cite(data.founded.from)}</Typography></Field>}
            {data.mission && <Field label="Mission"><Typography variant="body2">{data.mission.value}{cite(data.mission.from)}</Typography></Field>}
            {money && (
              <Field label={"Year to " + yearEnding(money.year)}>
                <Typography variant="body2">
                  {[money.revenue != null && "Revenue " + dollars(money.revenue), money.expenses != null && "Expenses " + dollars(money.expenses), money.assets != null && "Assets " + dollars(money.assets)].filter(Boolean).join(" · ")}{cite(money.from)}
                </Typography>
              </Field>
            )}
            {(!!money?.employees || !!money?.volunteers) && <Field label="People"><Typography variant="body2">{[money.employees && money.employees.toLocaleString() + " employees", money.volunteers && money.volunteers.toLocaleString() + " volunteers"].filter(Boolean).join(" · ")}{cite(money.from.slice(-1))}</Typography></Field>}
            {data.programs.length > 0 && <Field label="Programs">{data.programs.map((p) => <Typography key={p.value} variant="body2" sx={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 3, overflow: "hidden", mb: 0.5 }} title={p.value}>{p.value}</Typography>)}</Field>}
          </Stack>
        </Box>
      )}
      {data.people.length > 0 && (
        <Box component="details" open={!leader}>
          <Typography component="summary" variant="subtitle2" sx={{ cursor: "pointer" }}>{leader ? "Other people" : "People"} ({data.people.length})</Typography>
          <Stack spacing={0.75} sx={{ mt: 1 }}>
            {data.people.map((p) => (
              <Box key={p.name + p.role}>
                <Typography variant="body2">{p.name}{p.role && <Typography component="span" variant="body2" color="text.secondary"> · {p.role}</Typography>}{cite(p.from)}</Typography>
                {p.email && mail(p.email)}
                {p.linkedin && <Typography variant="body2"><RegistryLink url={p.linkedin.value}>LinkedIn</RegistryLink></Typography>}
              </Box>
            ))}
          </Stack>
        </Box>
      )}
      {data.evidence.length > 0 && (
        <Box component="details">
          <Typography component="summary" variant="subtitle2" sx={{ cursor: "pointer" }}>How sure this is</Typography>
          <Stack spacing={0.75} sx={{ mt: 1 }}>
            {data.evidence.map((e) => (
              <Stack key={e.what} direction="row" gap={1} alignItems="flex-start" justifyContent="space-between">
                <Typography variant="body2">{e.what}<Typography component="span" variant="body2" color="text.secondary"> · {e.source}</Typography></Typography>
                <Chip size="small" variant="outlined" label={e.confidence} color={e.confidence === "High" ? "success" : e.confidence === "Medium" ? "warning" : "default"} sx={{ flexShrink: 0 }} />
              </Stack>
            ))}
          </Stack>
        </Box>
      )}
      {data.sources.length > 0 && (
        <Box component="details">
          <Typography component="summary" variant="subtitle2" sx={{ cursor: "pointer" }}>Sources ({data.sources.length})</Typography>
          <Box sx={{ mt: 1 }}>
            {data.sources.map((s, i) => <Typography key={s.id} id={"source-" + s.id} tabIndex={-1} variant="body2">[{i + 1}] <RegistryLink url={s.url}>{s.title}</RegistryLink>{s.date && <Typography component="span" variant="body2" color="text.secondary"> · {s.date}</Typography>}</Typography>)}
          </Box>
        </Box>
      )}
      {data.notes.map((n) => <Typography key={n} variant="body2" color="text.secondary">{n}</Typography>)}
      {error && <Alert severity="warning">{error}</Alert>}
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
        <Typography variant="caption" color="text.secondary">Collected {new Date(data.collected).toLocaleDateString()} and saved with this organization. A listing does not show who may act for it.</Typography>
        <Button size="small" disabled={loading} onClick={again} sx={{ textTransform: "none" }}>{loading ? "Collecting…" : "Collect again"}</Button>
      </Stack>
    </Stack>
  );
}
