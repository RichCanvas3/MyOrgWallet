import { useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
  useMediaQuery, useTheme,
} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Check from "@mui/icons-material/Check";
import { countries } from "../../sos-lookup-mcp/src/countries";
import { entryKey, type DirectoryEntry } from "../../sos-lookup-mcp/src/records";
import { registers } from "../../sos-lookup-mcp/src/states/registers";
import { callSkill } from "../service/workspaceAgent";

/** What to add: a row of the results, or only a name when nothing was found. */
export type Addition = Pick<DirectoryEntry, "name"> & Partial<DirectoryEntry>;
const stateOf = (authority?: string) => Object.values(registers).find((r) => r.authority === authority)?.state;
const isRegistry = (row: Addition) => !!row.record || /^(RA|ein:)/.test(row.ref ?? "");

/** Where the row says it is, or else the state that registers it. */
function placeOf(row: Addition) {
  if (row.place) return { country: row.place.country ?? "", region: row.place.region ?? "", city: row.place.city ?? "" };
  const [, city = "", region = ""] = /^([^,]+), ([A-Z]{2})$/.exec(row.address ?? "") ?? [];
  if (Object.hasOwn(registers, region)) return { country: "US", region, city };
  const home = row.record?.state ?? stateOf(row.ref?.split(":")[0]);
  // An address with a region that is not a US state is abroad. Which country is for the steward to say.
  return region || !home ? { country: "", region: "", city } : { country: "US", region: home, city: "" };
}

export function AddButton({ row, open, size = "small" }: { row: Addition; open: (row: Addition) => void; size?: "small" | "medium" }) {
  return row.added ? (
    <Stack component="span" direction="row" alignItems="center" justifyContent="center" gap={0.5} color="success.main" sx={{ minWidth: 76 }}>
      <Check fontSize="small" /><Typography component="span" variant="body2" fontWeight={600}>Added</Typography>
    </Stack>
  ) : (
    <Button size={size} variant="outlined" startIcon={<Add />} aria-label={"Add " + row.name + " to MyOrgWallet"}
      sx={{ minWidth: 76, textTransform: "none" }} onClick={() => open(row)}>Add</Button>
  );
}

type Saved = { organization: DirectoryEntry; existed: boolean };
export function AddDialog({ row, close, saved }: { row: Addition; close: () => void; saved: (key: string | null, result: Saved) => void }) {
  const mobile = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [form, setForm] = useState({ name: row.name, website: row.website ?? "", ...placeOf(row) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (change: Partial<typeof form>) => setForm((was) => ({ ...was, ...change }));
  async function save() {
    setBusy(true); setError("");
    try {
      const key = entryKey({ ref: row.ref ?? null, key: row.key, record: row.record });
      const website = form.website.trim();
      const result = await callSkill<Saved>("myorgwallet.admin.organizations", { action: "add", organization: {
        key: key ?? undefined, fromRegistry: isRegistry(row), name: form.name, kind: row.entityType?.slice(0, 120) || undefined, country: form.country || undefined,
        region: form.region.trim() || undefined, city: form.city.trim() || undefined,
        website: website && !/^https?:\/\//i.test(website) ? "https://" + website : website || undefined,
        ein: row.ein || undefined, source: row.source,
        sources: row.sources ?? (row.record?.url ? [{ title: row.source ?? "Registry", url: row.record.url }] : []),
      } });
      saved(key, result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "It was not saved. Try again.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={busy ? undefined : close} fullWidth fullScreen={mobile} maxWidth="sm" aria-labelledby="add-title">
      <Box component="form" onSubmit={(e) => { e.preventDefault(); void save(); }} sx={{ display: "contents" }}>
        <DialogTitle id="add-title">Add to MyOrgWallet</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {row.source ? "From " + row.source + ". Check the details, and change what is wrong." : "Enter what you know. Only the name is needed."}
            </Typography>
            <TextField label="Organization name" size="small" required autoFocus={!row.source} value={form.name} onChange={(e) => set({ name: e.target.value })} slotProps={{ htmlInput: { maxLength: 300 } }} />
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" } }}>
              <TextField select label="Country" size="small" value={form.country || "none"} slotProps={{ select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 420 } } } } } }}
                onChange={(e) => set({ country: e.target.value === "none" ? "" : e.target.value, region: "" })}>
                <MenuItem value="none">No country</MenuItem>
                <MenuItem value="US">United States</MenuItem>
                {Object.entries(countries).filter(([code]) => code !== "US").map(([code, name]) => <MenuItem key={code} value={code}>{name}</MenuItem>)}
              </TextField>
              {form.country === "US" ? (
                <TextField select label="State" size="small" value={form.region || "none"} slotProps={{ select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 420 } } } } } }}
                  onChange={(e) => set({ region: e.target.value === "none" ? "" : e.target.value })}>
                  <MenuItem value="none">No state</MenuItem>
                  {Object.values(registers).map((r) => <MenuItem key={r.state} value={r.state}>{r.name}</MenuItem>)}
                </TextField>
              ) : (
                <TextField label="State or province" size="small" value={form.region} disabled={!form.country} onChange={(e) => set({ region: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} />
              )}
              <TextField label="City" size="small" value={form.city} onChange={(e) => set({ city: e.target.value })} slotProps={{ htmlInput: { maxLength: 100 } }} />
              <TextField label="Website" size="small" value={form.website} onChange={(e) => set({ website: e.target.value })} slotProps={{ htmlInput: { maxLength: 400, inputMode: "url" } }} />
            </Box>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={close} disabled={busy} sx={{ textTransform: "none" }}>Cancel</Button>
          <Button type="submit" variant="contained" disableElevation disabled={busy || !form.name.trim()} sx={{ textTransform: "none" }}>{busy ? "Adding…" : "Add organization"}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
