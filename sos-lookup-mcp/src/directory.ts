// Only the workspace's private service binding can page through the synced records.
// Keep separate registrations separate, even if two sources report the same name.
import { coloradoForms } from "./colorado";
import { formatEin } from "./irs";
import { filingsFor, officersFor, RefError, resolveOrganization, type Context } from "./organization";
import type { DirectoryEntry, DirectoryPage, DirectoryQuery, DirectorySource, Profile } from "./records";
import { charityEntry, registryOf } from "./states/charities";
import { registers } from "./states/registers";
import { matchKey, nameKey } from "./store";

const pageSize = 25;
const sources = {
  business: { table: "entities", key: "name_key", id: "entity_id", fields: "status, type, formed, region, agent, jurisdiction, source_updated AS updated" },
  nonprofit: { table: "nonprofits", key: "match_key", id: "ein", fields: "state AS region, dba, subsection, ntee, ruling, file_modified AS updated" },
  charity: { table: "charities", key: "match_key", id: "charity_id", fields: "region, status, may_solicit, register_number, as_of AS updated" },
};
type Position = { state: string; key: string; kind: DirectorySource; id: string };
type Row = Position & {
  name: string; ein: string | null; city: string | null; region: string | null; updated: string;
  type?: string; status?: string; formed?: string; agent?: string; jurisdiction?: string;
  dba?: string; subsection?: string; ntee?: string; ruling?: string;
  register_number?: string; may_solicit?: number | null;
};

function position(cursor: string): Position {
  try {
    const { state, key, kind, id } = JSON.parse(cursor);
    if (typeof state === "string" && Object.hasOwn(registers, state) && typeof key === "string" &&
        typeof kind === "string" && Object.hasOwn(sources, kind) && typeof id === "string")
      return { state, key, kind: kind as DirectorySource, id };
  } catch { /* invalid cursor */ }
  throw new RefError("Invalid directory page. Start the search again.");
}

// Each table has an index on (state, normalized name) ending in its primary key.
// Seek in that index, including for deep pages of names shared by many companies.
async function readPage(db: D1Database, kind: DirectorySource, states: string[], name: string, after?: Position) {
  const { table, key, id, fields } = sources[kind];
  const prefix = kind === "business" ? nameKey(name) : matchKey(name);
  const rows: Row[] = [];
  async function read(inStates: string[], lower = `${key} >= ?`, values = [prefix]) {
    if (!inStates.length || rows.length > pageSize) return;
    const result = await db.prepare(
      `SELECT state, ${key} AS key, '${kind}' AS kind, ${id} AS id, name, ein, city, ${fields}
       FROM ${table} WHERE state IN (${inStates.map(() => "?").join(",")})
       AND ${lower} ${prefix ? `AND ${key} < ?` : ""}
       ORDER BY state, ${key}, ${id} LIMIT ?`,
    ).bind(...inStates, ...values, ...(prefix ? [prefix + "~"] : []), pageSize + 1 - rows.length).all<Row>();
    rows.push(...result.results);
  }
  if (after && states.includes(after.state)) {
    // A single lower bound lets SQLite seek straight to the cursor instead of scanning from the prefix.
    if (after.key < prefix) await read([after.state]);
    else if (kind === after.kind) await read([after.state], `(${key}, ${id}) > (?, ?)`, [after.key, after.id]);
    else await read([after.state], `${key} ${kind > after.kind ? ">=" : ">"} ?`, [after.key]);
  }
  await read(states.filter((s) => !after || s > after.state));
  return rows;
}

function entry(r: Row): DirectoryEntry {
  if (r.kind === "charity") {
    const registry = registryOf(r.state)!;
    return charityEntry(r.state, {
      name: r.name, registry: registry.label, url: registry.page, number: r.id, registerNumber: r.register_number ?? "",
      ein: r.ein ?? "", city: r.city ?? "", state: r.region ?? "", status: r.status ?? "",
      asOf: r.updated, maySolicit: r.may_solicit == null ? null : !!r.may_solicit,
    });
  }
  const info = registers[r.state]!;
  const ein = r.ein ? formatEin(r.ein) : null;
  const record = { state: r.state, kind: r.kind, id: r.id, updated: r.updated };
  const common = {
    name: r.name, ein, address: [r.city, r.region].filter(Boolean).join(", ") || null,
    status: r.status ?? null, formed: r.formed ?? null, entityType: r.type ?? null,
  };
  if (r.kind === "nonprofit") return {
    ...common, ref: "ein:" + ein, status: "Tax-exempt", entityType: r.subsection ? "501(c)(" + Number(r.subsection) + ")" : null,
    source: "IRS exempt organizations", einSource: "IRS",
    record: { ...record, url: "https://apps.irs.gov/app/eos/", ntee: r.ntee, dba: r.dba, ruling: r.ruling },
  };
  const source = info.name + " " + info.office;
  return {
    ...common, ref: info.authority + ":" + r.id, source, einSource: ein ? source : null,
    entityType: r.state === "CO" && r.type ? coloradoForms[r.type] ?? r.type : common.entityType,
    record: { ...record, url: info.page, agent: r.agent, jurisdiction: r.jurisdiction },
  };
}

export async function browse(db: D1Database, query: DirectoryQuery): Promise<DirectoryPage> {
  const { state, source, name = "", cursor } = query;
  if (state && !Object.hasOwn(registers, state)) throw new RefError("Choose a US state.");
  if (source && !Object.hasOwn(sources, source)) throw new RefError("Choose a directory source.");
  if (name && nameKey(name).length < 2) throw new RefError("Enter at least two letters or digits.");
  const after = cursor ? position(cursor) : undefined;
  const states = state ? [state] : Object.keys(registers);
  const kinds = source ? [source] : Object.keys(sources) as DirectorySource[];
  const rows = (await Promise.all(kinds.map((k) => readPage(db, k, states, name, after)))).flat();
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  rows.sort((a, b) => compare(a.state, b.state) || compare(a.key, b.key) || compare(a.kind, b.kind) || compare(a.id, b.id));
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    candidates: page.map(entry),
    next: last && rows.length > pageSize
      ? JSON.stringify({ state: last.state, key: last.key, kind: last.kind, id: last.id }) : null,
  };
}

// Resolve once, including the name for registers (such as NJ) that cannot search by number alone.
// A temporarily unavailable filing feed must not hide the registration or the people listed.
export async function profile(ctx: Context, ref: string, name: string): Promise<Profile> {
  const organization = await resolveOrganization(ctx, ref, name);
  const [people, history] = await Promise.all([
    officersFor(ctx, organization).catch(() => null),
    filingsFor(ctx, organization).catch(() => null),
  ]);
  return { organization, people, history };
}
