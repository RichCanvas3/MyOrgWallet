import { personKey } from "../../../sos-lookup-mcp/src/profile/person-record";
// The skill the page calls, with the directory's own storage behind it. No network, model or browser.
import { structure } from "../../../sos-lookup-mcp/src/community";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, expect, it, vi } from "vitest";
import { home } from "../../src/authority";
import { directoryAssistant, type DirectoryEnv } from "../../src/directory-assistant";
import * as profiles from "../../../sos-lookup-mcp/src/profiles";
import { people } from "../../../sos-lookup-mcp/src/people";
import { newProfile } from "./store";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const who = { address: "0x" + "1".repeat(40), token: "t", account: { label: "Robin" } };
afterEach(() => vi.unstubAllGlobals());
async function setup(admin = true) {
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => String(url).startsWith(home + "/connect/related-orgs") ? Response.json({ person: who.address, admin }) : new Response("", { status: 503 })));
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../../sos-lookup-mcp/schema-lists.sql", import.meta.url), "utf8"));
  const prepare = (q: string, a: unknown[] = []): any => ({ bind: (...v: unknown[]) => prepare(q, v), all: async () => ({ results: db.prepare(q).all(...a as never[]) }), first: async () => db.prepare(q).get(...a as never[]) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(q).run(...a as never[]).changes) } }) });
  const d = { prepare, batch: (all: any[]) => Promise.all(all.map((s) => s.all())) } as never;
  const kept = async (run: Promise<unknown>) => JSON.stringify(await run.then((value) => ({ value: value ?? null }), (e) => ({ error: e.message, status: e.status })));
  const store = { profiles: (q: any) => kept(profiles.profilesPage(d, q)), people: (q: any) => kept(people(d, q)), structure: (id: string) => kept(structure(d, id)), readProfile: (id: string) => kept(profiles.readProfile(d, id)), personIds: (id: string) => kept(profiles.personIds(d, id)),
    recordProfile: (a: any, by: any) => kept(profiles.recordProfile(d, a, by)), readDiscussion: (by: any, id: string, p?: string) => kept(profiles.readDiscussion(d, by, id, p)), keepDiscussion: (by: any, id: string, r: string, e: unknown, p?: string) => kept(profiles.keepDiscussion(d, by, id, r, e, p)) };
  const id = await newProfile(d, { name: "Harbor Light Alliance", city: "Denver", state: "CO", website: "", registration: null, topics: [], source: "Test", notes: "", mission: "", ein: "84-1234567" });
  return { id, d: d as any, ask: (input: object) => directoryAssistant({ SOS_DIRECTORY: store } as unknown as DirectoryEnv, who, input as never) as Promise<any> };
}

it("answers nobody but a steward", async () => {
  const s = await setup(false);
  for (const action of ["list", "people", "open", "read", "photos", "update"]) await expect(s.ask({ action, id: s.id })).rejects.toMatchObject({ status: 403 });
});

it("opens a profile, saves a typed contact and gives that person a directory ID that stays", async () => {
  const s = await setup();
  expect((await s.ask({ action: "list", name: "Harbor" })).profiles).toHaveLength(1);
  const open = await s.ask({ action: "update", update: { lead: s.id, do: "open" }, requestId: "request-01" });
  expect(open.cards.length).toBeGreaterThan(0);
  const saved = await s.ask({ action: "update", update: { lead: s.id, do: "accept", typed: [{ contact: { name: "Maria Lopez", role: "Director", email: "maria@example.org", phone: "" } }] }, requestId: "request-02" });
  const [person] = (await s.ask({ action: "people", name: "Maria" })).people;
  expect(person).toMatchObject({ name: "Maria Lopez", email: "maria@example.org", organizations: [{ id: s.id, name: "Harbor Light Alliance" }] });
  expect(Object.values(saved.personIds)).toEqual([person.id]);
  expect((await s.ask({ action: "read", id: s.id })).personIds).toEqual(saved.personIds);
});

it("shows a person a loaded list names, under the ID they have, and saving them keeps it", async () => {
  const s = await setup(), at = "2026-12-17T00:00:00.000Z", key = personKey({ name: "Ana Reed" }), person = "person-11111111-1111-5111-8111-111111111111";
  await s.d.prepare("INSERT INTO directory_people (id, name, name_key, details, created_at, updated_at) VALUES (?, 'Ana Reed', 'ANA REED', '{}', ?, ?)").bind(person, at, at).run();
  await s.d.prepare("INSERT INTO directory_affiliations (profile, person, person_key, role, board, confirmed, source, url, updated_at, photo) VALUES (?, ?, ?, 'Lead Pastor', 0, 0, 'Church website', 'https://harbor.example.org/team', ?, 'https://harbor.example.org/ana.jpg')").bind(s.id, person, key, at).run();
  expect((await s.ask({ action: "structure", id: s.id })).people).toMatchObject([{ id: person, key, role: "Lead Pastor", photo: "https://harbor.example.org/ana.jpg" }]);
  const open = await s.ask({ action: "update", update: { lead: s.id, person: key, do: "open" }, requestId: "request-11" });
  expect(open.person).toMatchObject({ saved: false, contact: { name: "Ana Reed", role: "Lead Pastor" }, sources: [{ url: "https://harbor.example.org/team" }] });
  expect(open.personIds[key]).toBe(person);
  const saved = await s.ask({ action: "update", update: { lead: s.id, do: "accept", typed: [{ contact: { name: "Ana Reed", role: "Lead Pastor", email: "ana@harbor.example.org", phone: "" } }] }, requestId: "request-12" });
  expect(saved.personIds[key]).toBe(person);
  expect((await s.ask({ action: "people", id: person })).people).toMatchObject([{ id: person, email: "ana@harbor.example.org", organizations: [{ confirmed: true }] }]);
});

it("refuses what it does not know", async () => {
  const s = await setup();
  await expect(s.ask({ action: "read", id: "d-" + "f".repeat(24) })).rejects.toMatchObject({ status: 404 });
  await expect(s.ask({ action: "remove" })).rejects.toMatchObject({ status: 400 });
  await expect(s.ask({ action: "update", update: { lead: s.id, do: "open" }, requestId: "x" })).rejects.toMatchObject({ status: 400 });
});
