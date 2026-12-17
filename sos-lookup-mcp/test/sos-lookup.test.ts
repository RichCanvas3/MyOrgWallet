import assert from "node:assert/strict";
import test from "node:test";
import { readPublicSource } from "../src/public-source";
import type { Directory } from "../src/shards.ts";
import { testDb } from "./d1.ts";
import { colorado, coloradoEntity } from "../src/colorado.ts";
import { matchKey, nameKey, nonprofitByEin } from "../src/store.ts";
import { nonprofit, syncNonprofits } from "../src/irs.ts";
import type { Context } from "../src/organization.ts";
import type { Query } from "../src/colorado-live.ts";
import { pageSize, syncSource } from "../src/sync.ts";
import { mcpResponse } from "../src/mcp.ts";
import type { Source } from "../src/types.ts";

const row = (id: number, name: string, status = "Good Standing", updated = "2026-01-01T00:00:00.000Z") => ({
  ":updated_at": updated,
  entityid: String(id),
  entityname: name,
  entitystatus: status,
  entitytype: "DLLC",
  jurisdictonofformation: "CO",
  entityformdate: "2020-08-20T00:00:00.000",
  principaladdress1: "3501 Wazee St",
  principalcity: "Denver",
  principalstate: "CO",
  principalzipcode: "80216",
  principalcountry: "US",
  agentfirstname: "Pat",
  agentlastname: "Lee",
});

/** A source over an in-memory table, paged exactly like the Socrata queries. */
function fakeSource(rows: ReturnType<typeof row>[]): Source & { rows: typeof rows } {
  const co = colorado();
  const src = {
    ...co,
    rows,
    live: {
      async byId(id: string) {
        return src.rows.filter((r) => r.entityid === id);
      },
      async named(text: string) {
        const t = text.toUpperCase();
        return src.rows.filter((r) => r.entityname.toUpperCase().startsWith(t) || r.entityname.toUpperCase().startsWith("THE " + t));
      },
    },
    async backfill(after: string | null, limit: number) {
      return src.rows.filter((r) => !after || BigInt(r.entityid) > BigInt(after))
        .sort((a, b) => Number(BigInt(a.entityid) - BigInt(b.entityid))).slice(0, limit);
    },
    async changes(since: string, after: string | null, limit: number) {
      const at = since.replace(/Z$/, "");
      return src.rows
        .filter((r) => {
          const u = r[":updated_at"].replace(/Z$/, "");
          return u > at || (u === at && !!after && BigInt(r.entityid) > BigInt(after));
        })
        .sort((a, b) => a[":updated_at"].localeCompare(b[":updated_at"]) || Number(BigInt(a.entityid) - BigInt(b.entityid)))
        .slice(0, limit);
    },
  };
  return src;
}
// Live sources stubbed: GLEIF finds nothing; Colorado charity datasets answer from fixtures.
globalThis.fetch = (async (url: string | URL) => {
  const u = String(url);
  if (u.includes("api.gleif.org")) return Response.json({ data: [], meta: { pagination: { lastPage: 1 } } });
  throw Error("unexpected fetch " + u);
}) as typeof fetch;

const charityRows = [
  { entityid: "20023003251", name: "THE DENVER RESCUE MISSION", fein: "84-6038762", currentstatus: "GOOD",
    legalbusinessformation: "CORPORATION", website: "WWW.DENVERRESCUEMISSION.ORG", principalcity: "Denver" },
];
const people = [
  { entityid: "20023003251", documentid: "2", name: "THE DENVER RESCUE MISSION", firstname: "JANE", lastname: "DOE", title: "Chief Executive Officer" },
  { entityid: "20023003251", documentid: "1", name: "THE DENVER RESCUE MISSION", firstname: "OLD", lastname: "OFFICER", title: "Treasurer" },
];
const fakeQuery: Query = async (dataset, params) => {
  const where = params.$where ?? "";
  if (dataset === "37wu-kn3g") {
    if (where.includes("fein in")) return charityRows.filter((r) => where.includes(r.fein));
    if (where.includes("entityid =")) return charityRows.filter((r) => where.includes(r.entityid));
    const like = /like '%(.+)%'/.exec(where)?.[1] ?? "";
    return charityRows.filter((r) => r.name.includes(like));
  }
  if (dataset === "mr4v-jz8u") return people.filter((p) => where.includes(p.entityid));
  return [];
};
const ctxFor = (db: Directory, src: Source): Context => ({ db, sources: [src], query: fakeQuery });

async function call(db: Directory, src: Source, name: string, args: object) {
  const res = await mcpResponse(
    new Request("https://sos-lookup.test/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    ctxFor(db, src),
  );
  return ((await res.json()) as any).result;
}

const irsCsv = [
  "EIN,NAME,ICO,STREET,CITY,STATE,ZIP,GROUP,SUBSECTION,AFFILIATION,CLASSIFICATION,RULING,DEDUCTIBILITY,FOUNDATION,ACTIVITY,ORGANIZATION,STATUS,TAX_PERIOD,ASSET_CD,INCOME_CD,FILING_REQ_CD,PF_FILING_REQ_CD,ACCT_PD,ASSET_AMT,INCOME_AMT,REVENUE_AMT,NTEE_CD,SORT_NAME",
  '846038762,DENVER RESCUE MISSION,,"6100 SMITH RD",DENVER,CO,80216-0000,0000,03,3,1000,195301,1,15,000000000,1,01,202406,6,6,01,0,06,1,1,1,P85,',
  '840000001,"CALVARY BIBLE CHURCH, INC.",,1 MAIN ST,BOULDER,CO,80301,0000,03,3,7000,198701,1,10,0,1,01,,0,0,06,0,12,0,0,0,X21,',
  ...Array.from({ length: 120 }, (_, i) => `${850000000 + i},FILLER ORG ${i},,,DENVER,CO,80202,0,03,3,0,0,1,0,0,1,01,,0,0,0,0,12,0,0,0,,`),
].join("\r\n");
const irsFetch = (async (_url: string | URL, init?: RequestInit) =>
  (init?.headers as Record<string, string>)?.["if-modified-since"] === "Mon, 07 Dec 2026 00:00:00 GMT"
    ? new Response(null, { status: 304 })
    : new Response(irsCsv, { headers: { "last-modified": "Mon, 07 Dec 2026 00:00:00 GMT" } })) as typeof fetch;

test("names are normalized for matching", () => {
  assert.equal(nameKey("Rich Canvas, L.L.C."), "RICH CANVAS L L C");
  assert.equal(nameKey("Smith & Sons"), "SMITH AND SONS");
  assert.equal(nameKey("Café  Olé"), "CAFE OLE");
});

test("Colorado rows map to registrations and skip invalid rows", () => {
  const e = coloradoEntity(row(20201748606, "Rich Canvas LLC"))!;
  assert.equal(e.state, "CO");
  assert.equal(e.formed, "2020-08-20");
  assert.equal(e.agent, "Pat Lee");
  assert.equal(coloradoEntity({ ...row(1, "x"), entityid: "abc" }), null);
  assert.equal(coloradoEntity({ ...row(1, "  ") }), null);
});

test("a backfill resumes across runs, then only changes are pulled", async () => {
  const db = testDb();
  const many = Array.from({ length: pageSize * 2 + 10 }, (_, i) => row(1000 + i, "Company " + i));
  const src = fakeSource(many);
  const now = () => new Date("2026-06-01T12:00:00Z");
  let r = await syncSource(db, src, { maxPages: 1, now });
  assert.deepEqual([r.phase, r.rows, r.done], ["backfill", pageSize, false]);
  r = await syncSource(db, src, { maxPages: 5, now });
  assert.equal(r.phase, "incremental");
  assert.equal(r.done, true);
  const status = (await call(db, src, "organization.syncStatus", {})).structuredContent;
  assert.equal(status.coloradoSecretaryOfState.rowsWritten, pageSize * 2 + 10);
  assert.equal(status.coloradoSecretaryOfState.complete, true);
  // A status change published later is applied; an older copy of the same row never overwrites it.
  src.rows.push({ ...row(1003, "Company 3", "Delinquent", "2026-06-02T00:00:00.000Z") });
  r = await syncSource(db, src, { now });
  assert.equal(r.rows, 1);
  const got = (await call(db, src, "organization.verifyLegalStatus", { ref: "RA000599:1003" })).structuredContent;
  assert.deepEqual([got.status, got.goodStanding, got.legallyExists], ["Delinquent", false, true]);
  r = await syncSource(db, src, { now });
  assert.equal(r.rows, 0);
});

test("match keys drop what differs between registries", () => {
  assert.equal(matchKey("Rich Canvas, L.L.C."), "RICH CANVAS");
  assert.equal(matchKey("THE DENVER RESCUE MISSION"), "DENVER RESCUE MISSION");
  assert.equal(matchKey("Calvary Bible Chapel, Delinquent August 1, 2012"), "CALVARY BIBLE CHAPEL");
  assert.equal(matchKey("Acme Corp."), "ACME");
  assert.equal(matchKey("Inc"), "INC");
});

test("the IRS file is parsed, loaded once per publication, and replaced when it changes", async () => {
  const row = { EIN: "840000001", NAME: "CALVARY BIBLE CHURCH, INC.", STATE: "CO", CITY: "DENVER", STREET: "6100 SMITH RD", ZIP: "80216" };
  assert.equal(nonprofit(row, true)!.street, "6100 SMITH RD");
  assert.equal(nonprofit({ ...row, STATE: "CA" }, false)!.street, null); // elsewhere only the city is kept
  assert.equal(nonprofit({ ...row, EIN: "84" }, true), null);
  const db = testDb();
  assert.equal(await syncNonprofits(db, "CO", irsFetch), 122);
  assert.equal(await syncNonprofits(db, "CO", irsFetch), 0);
  assert.equal((await nonprofitByEin(db, "840000001"))!.match_key, "CALVARY BIBLE CHURCH");
});

test("search links Secretary of State records to EINs and lists charities without a business record", async () => {
  const db = testDb();
  const src = fakeSource([
    row(20201748606, "Rich Canvas LLC"),
    row(19871107741, "Calvary Bible Church", "Good Standing"),
    row(19871427879, "Calvary Bible Chapel, Delinquent August 1, 2012", "Delinquent"),
  ]);
  await syncSource(db, src, { now: () => new Date("2026-06-01T00:00:00Z") });
  await syncNonprofits(db, "CO", irsFetch);
  const calvary = (await call(db, src, "organization.search", { name: "Calvary Bible" })).structuredContent;
  const church = calvary.candidates.find((c: any) => c.ref === "RA000599:19871107741");
  assert.equal(church.ein, "84-0000001");
  assert.match(church.einSource, /IRS/);
  assert.equal(calvary.candidates.find((c: any) => c.ref === "RA000599:19871427879").ein, null);
  const rich = (await call(db, src, "organization.search", { name: "rich canvas" })).structuredContent;
  assert.deepEqual(rich.candidates.map((c: any) => [c.ref, c.ein]), [["RA000599:20201748606", null]]);
  const mission = (await call(db, src, "organization.search", { name: "Denver Rescue" })).structuredContent;
  assert.deepEqual(mission.candidates.map((c: any) => c.ref), ["ein:84-6038762"]);
  assert.equal(mission.candidates[0].ein, "84-6038762");
});

test("resolve gathers registrations, identifiers and evidence; registry data never grants authority", async () => {
  const db = testDb();
  const src = fakeSource([row(19871107741, "Calvary Bible Church")]);
  await syncSource(db, src, { now: () => new Date("2026-06-01T00:00:00Z") });
  await syncNonprofits(db, "CO", irsFetch);
  const org = (await call(db, src, "organization.resolve", { ref: "RA000599:19871107741" })).structuredContent;
  assert.equal(org.legalName, "Calvary Bible Church");
  assert.equal(org.entityType, "limited liability company");
  assert.deepEqual(org.legalStatus, { status: "Good Standing", goodStanding: true, legallyExists: true, authority: "Colorado Secretary of State" });
  assert.deepEqual(org.identifiers.map((i: any) => [i.scheme, i.value]), [["sos", "19871107741"], ["ein", "84-0000001"]]);
  const irs = org.evidence.find((e: any) => e.claim === "tax-exempt organization");
  assert.deepEqual([irs.method, irs.confidence], ["name match", "probable"]);
  assert.equal(org.evidence[0].confidence, "authoritative");
  assert.match(org.evidence[0]["prov:wasDerivedFrom"], /masterFileId=19871107741$/);

  const byEin = (await call(db, src, "organization.resolve", { ref: "ein:84-6038762" })).structuredContent;
  assert.equal(byEin.legalName, "THE DENVER RESCUE MISSION");
  assert.equal(byEin.website, "https://www.denverrescuemission.org");
  assert.deepEqual(byEin.registrations.map((r: any) => r.kind), ["charity", "tax-exempt"]);
  assert.ok(byEin.evidence.every((e: any) => e.confidence === "authoritative"));

  const rep = (await call(db, src, "organization.verifyRepresentative", { ref: "ein:846038762", personName: "Jane Doe" })).structuredContent;
  assert.equal(rep.relationship, "listed in public registry records");
  assert.equal(rep.relationshipEvidence[0].role, "Chief Executive Officer");
  assert.equal(rep.authority.established, false);
  const listed = (await call(db, src, "organization.getOfficers", { ref: "ein:84-6038762" })).structuredContent;
  assert.deepEqual(listed.people.map((p: any) => p.name), ["JANE DOE"]);

  const bad = await call(db, src, "organization.resolve", { ref: "ein:123" });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /nine digits/);
  const none = await call(db, src, "organization.resolve", { ref: "RA000599:999" });
  assert.match(none.content[0].text, /No organization/);
});

test("speaks MCP: initialize, tools/list, notifications and unknown methods", async () => {
  const db = testDb();
  const src = fakeSource([]);
  const post = (body: object) =>
    mcpResponse(new Request("https://sos-lookup.test/mcp", { method: "POST", body: JSON.stringify(body) }), ctxFor(db, src));
  const init = (await (await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })).json()) as any;
  assert.equal(init.result.serverInfo.name, "sos-lookup-mcp");
  const list = (await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json()) as any;
  assert.deepEqual(list.result.tools.map((t: any) => t.name), [
    "organization.search", "organization.resolve", "organization.getRegistrations", "organization.getIdentifiers",
    "organization.verifyLegalStatus", "organization.getFilingHistory", "organization.getOfficers",
    "organization.getEvidence", "organization.verifyRepresentative", "organization.listRegistrationAuthorities",
    "organization.findNonprofits", "organization.readPublicSource", "organization.getProfile", "organization.listProfiles", "organization.syncStatus",
  ]);
  assert.equal((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const bad = (await (await post({ jsonrpc: "2.0", id: 3, method: "resources/list" })).json()) as any;
  assert.equal(bad.error.code, -32601);
  assert.equal((await mcpResponse(new Request("https://sos-lookup.test/mcp"), ctxFor(db, src))).status, 405);
});

test("until the copy is complete, lookups also query the source live", async () => {
  const db = testDb();
  const src = fakeSource(Array.from({ length: pageSize + 3 }, (_, i) => row(1000 + i, "Filler " + i)));
  await syncSource(db, src, { maxPages: 1, now: () => new Date("2026-06-01T00:00:00Z") });
  // Not yet copied: a later ID, found live by name and by ID.
  src.rows.push(row(20251780950, "The Nexus ML Holdings LLC"));
  const found = (await call(db, src, "organization.search", { name: "nexus ml" })).structuredContent;
  assert.deepEqual(found.candidates.map((c: any) => c.ref), ["RA000599:20251780950"]);
  assert.equal(found.sources[0].status, "ok");
  const org = (await call(db, src, "organization.resolve", { ref: "RA000599:20251780950" })).structuredContent;
  assert.equal(org.legalName, "The Nexus ML Holdings LLC");
  // Copied rows still come from the database, merged without duplicates.
  const filler = (await call(db, src, "organization.search", { name: "Filler 1", limit: 3 })).structuredContent;
  assert.equal(filler.candidates[0].ref, "RA000599:1001");
  assert.equal(new Set(filler.candidates.map((c: any) => c.ref)).size, filler.candidates.length);
  // Once complete, the source is not queried live.
  await syncSource(db, src, { maxPages: 5, now: () => new Date("2026-06-01T00:00:00Z") });
  src.live.named = async () => { throw Error("should not be called"); };
  const after = (await call(db, src, "organization.search", { name: "nexus ml" })).structuredContent;
  assert.deepEqual(after.candidates.map((c: any) => c.ref), ["RA000599:20251780950"]);
});

test("lists nonprofits by city, NTEE code and keyword, without a street", async () => {
  const db = testDb();
  const src = fakeSource([]);
  await syncNonprofits(db, "CO", irsFetch);
  const denver = (await call(db, src, "organization.findNonprofits", { city: "denver", limit: 5 })).structuredContent as any;
  assert.equal(denver.total, 121);
  assert.equal(denver.organizations.length, 5);
  const human = (await call(db, src, "organization.findNonprofits", { ntee: "p" })).structuredContent as any;
  assert.deepEqual(human.organizations.map((o: any) => [o.name, o.city, o.ein, o.ntee]), [["DENVER RESCUE MISSION", "DENVER", "84-6038762", "P85"]]);
  assert.ok(!JSON.stringify(human).includes("SMITH RD"));
  const church = (await call(db, src, "organization.findNonprofits", { keyword: "bible church", city: "Boulder" })).structuredContent as any;
  assert.equal(church.organizations[0].ref, "ein:84-0000001");
  const page = (await call(db, src, "organization.findNonprofits", { keyword: "filler", limit: 100, offset: 100 })).structuredContent as any;
  assert.equal(page.total, 120);
  assert.equal(page.organizations.length, 20);
  assert.equal((await call(db, src, "organization.findNonprofits", {})).isError, true);
});

test("organization.readPublicSource reads only named sources and reports how each read went", async () => {
  const { readPublicSource } = await import("../src/public-source");
  const seen: string[] = [];
  const csv = "EIN,NAME,STATE,SUBSECTION,STATUS,RULING,DEDUCTIBILITY,TAX_PERIOD,FILING_REQ_CD,NTEE_CD,CITY,STREET\n" +
    '840000999,"EXAMPLE HOUSING, INC.",CO,03,01,200110,1,202512,01,L99,DENVER,SECRET\n' +
    "840000111,TWICE LISTED,CO,03,01,200110,1,202512,01,L99,DENVER,X\n840000111,TWICE LISTED,CO,03,01,200110,1,202512,01,L99,DENVER,X\n";
  const ctx = {
    fetch: (async (url: string | URL) => {
      const u = String(url);
      seen.push(u);
      if (u.includes("eo_co.csv")) return new Response(csv, { headers: { "last-modified": "Mon, 07 Dec 2026 00:00:00 GMT" } });
      if (u.includes("propublica")) return u.includes("840000999")
        ? Response.json({ organization: { ein: 840000999 }, filings_with_data: [], filings_without_data: [] }) : new Response("", { status: 404 });
      if (u.includes("7jm9-f28m")) return Response.json([{ documentid: "1", statementofpurpose: "Housing." }]);
      if (u.includes("casm-dbbj")) return new Response("", { status: 429 });
      return Response.json([]);
    }) as typeof fetch,
  };
  const co = (dataset: string) => readPublicSource(ctx, { source: "colorado-open-data", dataset, select: "documentid,statementofpurpose", where: "documentid='1'" });
  const purpose = await co("7jm9-f28m");
  assert.equal(purpose.outcome, "ok");
  assert.equal(purpose.url, "https://data.colorado.gov/resource/7jm9-f28m.json?%24select=documentid,statementofpurpose&%24where=documentid%3D%271%27&%24limit=2");
  assert.equal((await co("casm-dbbj")).outcome, "rate_limited");
  assert.equal((await co("4ykn-tg5h")).outcome, "not_found_in_source");
  await assert.rejects(co("aaaa-bbbb"), /does not read/);
  await assert.rejects(readPublicSource(ctx, { source: "https://elsewhere.example" }), /Name a source/);

  const irs = (args: object) => readPublicSource(ctx, { source: "irs-exempt-organizations", ...args }) as Promise<any>;
  const one = await irs({ ein: "84-0000999" });
  assert.deepEqual([one.outcome, one.date, one.rows[0].NAME, "STREET" in one.rows[0]], ["ok", "2026-12-07", "EXAMPLE HOUSING, INC.", false]);
  assert.equal((await irs({ ein: "840000111" })).outcome, "ambiguous_match");
  assert.equal((await irs({ ein: "840000222" })).outcome, "not_found_in_source");
  assert.equal((await irs({ name: "The Example Housing Inc", city: "Denver" })).rows[0].EIN, "840000999");
  assert.equal(seen.filter((u) => u.includes("eo_co.csv")).length, 1); // one download serves every read

  const pp = (ein: string) => readPublicSource(ctx, { source: "propublica-nonprofit-explorer", ein });
  assert.equal((await pp("84-0000999")).outcome, "ok");
  assert.equal((await pp("84-0000222")).outcome, "not_found_in_source");
});

test("other states: nonprofits by name, a filed Form 990 and state business registers", async () => {
  const asked: string[] = [];
  const file = "https://gt990datalake-rawdata.s3.amazonaws.com/EfileData/XmlFiles/";
  const xml = `<Return><TaxPeriodEndDt>2024-06-30</TaxPeriodEndDt><ReturnTypeCd>990</ReturnTypeCd><PreparerPersonGrp><PhoneNum>5550000000</PhoneNum></PreparerPersonGrp>
    <Filer><EIN>030000001</EIN><BusinessName><BusinessNameLine1Txt>Lantern &amp; Harbor</BusinessNameLine1Txt></BusinessName><PhoneNum>4015550100</PhoneNum><USAddress><AddressLine1Txt>1 Elm St</AddressLine1Txt><CityNm>Providence</CityNm><StateAbbreviationCd>RI</StateAbbreviationCd></USAddress></Filer>
    <WebsiteAddressTxt>LANTERN.ORG</WebsiteAddressTxt><MissionDesc>Safe harbor for children.</MissionDesc>
    <Form990PartVIISectionAGrp><PersonNm>ANA REED</PersonNm><TitleTxt>EXECUTIVE DIRECTOR</TitleTxt><ReportableCompFromOrgAmt>90000</ReportableCompFromOrgAmt></Form990PartVIISectionAGrp></Return>`;
  const ctx = { fetch: (async (url: RequestInfo | URL) => {
    const u = decodeURIComponent(String(url)); asked.push(u);
    if (u.includes("search.json")) return Response.json({ organizations: [{ ein: 30000001, name: "Lantern & Harbor", city: "Providence", state: "RI", ntee_code: "P30", subseccd: 3 }] });
    // The newest return is a 990-T, which names nobody.
    if (u.includes("efilexml")) return Response.json({ body: { results: [{ EIN: "030000001", FormType: "990", TaxPeriod: "2024-06-30", URL: file + "202400000000000001_public.xml" },
      { EIN: "030000001", FormType: "990T", TaxPeriod: "2025-06-30", URL: file + "202500000000000001_public.xml" }, { EIN: "030000001", FormType: "990", TaxPeriod: "2026-06-30", URL: "https://elsewhere.example/x_public.xml" }] } });
    if (u.startsWith(file)) return new Response(xml);
    if (u.includes("xvd7-5r2c")) return Response.json([["Kush", "Treasurer"], ["Arter", "President"]].map(([last_name, party_type]) =>
      ({ filing_number: "0001", business_name: "Lantern & Harbor, Inc.", city: "Erie", state: "PA", address_line1: "2 Oak St", first_name: "Jo", last_name, party_type })).concat([{ filing_number: "0002", business_name: "Lantern & Harbor Boats" } as never]));
    return new Response("", { status: 500 });
  }) as typeof fetch };
  const read = (args: object) => readPublicSource(ctx, args as Record<string, unknown>) as Promise<any>;
  assert.deepEqual((await read({ source: "nonprofit-search", name: "Lantern & Harbor" })).rows[0], { EIN: "030000001", NAME: "Lantern & Harbor", CITY: "Providence", STATE: "RI", NTEE_CD: "P30", SUBSECTION: "3" });
  const filed = await read({ source: "irs-form-990", ein: "03-0000001" });
  assert.equal(filed.url, file + "202400000000000001_public.xml");
  assert.deepEqual(filed.record.people, [{ name: "ANA REED", role: "EXECUTIVE DIRECTOR", former: false }]);
  assert.deepEqual([filed.record.name, filed.record.phone, filed.record.website], ["Lantern & Harbor", "4015550100", "LANTERN.ORG"]);
  assert.doesNotMatch(JSON.stringify(filed), /90000|Elm St|5550000000/);
  const pa = await read({ source: "state-business-register", state: "PA", name: "Lantern & Harbor" });
  assert.equal(pa.rows.length, 1);
  assert.deepEqual(pa.rows[0].people.map((p: any) => p.name + " " + p.role), ["Jo Kush Treasurer", "Jo Arter President"]);
  assert.doesNotMatch(JSON.stringify(pa.rows), /Oak St/);
  assert.equal((await read({ source: "state-business-register", state: "PR", name: "Lantern & Harbor" })).outcome, "unsupported_record_type");
  assert.equal((await read({ source: "state-business-register", state: "NY", name: "Lantern & Harbor" })).outcome, "source_unavailable");
  await assert.rejects(read({ source: "state-business-register", state: "PA", number: "1' OR '1'='1" }), /registration number/);
});
