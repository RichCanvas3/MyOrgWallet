import assert from "node:assert/strict";
import test from "node:test";
import { mcpResponse } from "../src/mcp.ts";
import { named, writeEntities } from "../src/store.ts";
import { syncAllNonprofits } from "../src/irs.ts";
import { registries, syncRegistry } from "../src/states/charities.ts";
import { csv, florida, floridaRole, iowa, newYork, syncFile, files, zipStart } from "../src/states/files.ts";
import { liveCharities } from "../src/states/charity-search.ts";
import { readRegister } from "../src/states/index.ts";
import { byAuthority, homeOf, registers, stateCode } from "../src/states/registers.ts";
import { day } from "../src/states/read.ts";
import { testDb } from "./d1.ts";

const transport = (answer: (url: string, init: RequestInit) => Response | Promise<Response>) => {
  const asked: { url: string; init: RequestInit }[] = [];
  return { asked, fetch: (async (u: RequestInfo | URL, init: RequestInit = {}) => { const url = decodeURIComponent(String(u)).replace(/\+/g, " "); asked.push({ url, init }); return answer(url, init); }) as typeof fetch };
};
const html = (body: string, headers: HeadersInit = {}) => new Response("<html><title>Business Name Search</title>" + body, { headers });

test("all fifty states have a register, an authority code and a page to search", () => {
  assert.equal(Object.keys(registers).length, 50);
  assert.equal(Object.keys(byAuthority).length, 50);
  for (const r of Object.values(registers)) {
    assert.match(r.page, /^https:\/\//);
    if (r.access === "by hand") assert.ok(r.why, r.state + " says why");
  }
  assert.equal(Object.values(registers).filter((r) => r.access !== "by hand").length, 13);
});

test("dates are read in every form the registers use, and never invented", () => {
  assert.deepEqual(["5/17/1954", "05171954", "1954-05-17T00:00:00", "2/30/2020", "", "0001-01-01"].map(day), ["1954-05-17", "1954-05-17", "1954-05-17", "", "", ""]);
});

test("Idaho: the JSON search, the article put back in front, and the city from the detail", async () => {
  const t = transport((url) => url.includes("businesssearch")
    ? Response.json({ rows: { 59293: { TITLE: ["LANTERN HOUSE (THE) (59293)", "Foreign Nonprofit Corporation"], ID: 59293, FILING_DATE: "05/06/1925", AGENT: "NO AGENT", STATUS: "Active-Good Standing" },
        396375: { TITLE: ["LANTERN HOUSE (THE) (396375)", "Assumed Business Name"], ID: 396375, FILING_DATE: "04/01/2009", AGENT: "X", STATUS: "Active-Current" } } })
    : Response.json({ DRAWER_DETAIL_LIST: [{ LABEL: "Principal Address", VALUE: "180 E OCEAN BLVD\nLONG BEACH, CA 90802" }] }));
  const a = await readRegister(t, "ID", { name: "Lantern House, Inc." });
  assert.equal(a.outcome, "ok");
  assert.deepEqual(a.rows, [{ authority: "RA000607", number: "59293", name: "THE LANTERN HOUSE", type: "Foreign Nonprofit Corporation", status: "Active-Good Standing", city: "LONG BEACH", state: "CA", formed: "1925-05-06", agent: "", people: [], url: "https://sosbiz.idaho.gov/search/business" }]);
  assert.doesNotMatch(JSON.stringify(a), /OCEAN/);
});

const kyForm = '<input type="hidden" name="__VIEWSTATE" id="v" value="a&amp;b" /><input type="text" name="ctl00$MainContent$txtSearch" />';
const kyProfile = [["Organization Number", "0080423"], ["Name", "LANTERN HOUSE, INC."], ["Profit or Non-Profit", "N - Non-profit"], ["Company Type", "KCO - Kentucky Corporation"], ["Status", "A - Active"], ["Standing", "G - Good"],
  ["File Date", "5/20/1977"], ["Principal Office", "11001 BLUEGRASS PKWY<br/>LOUISVILLE, KY, 40299"], ["Registered Agent", "AMY J MUTH<br/>11001 BLUEGRASS PKWY"]]
  .map(([k, v]) => `<div class="grid-label">${k}</div>\r\n <div class="grid-value">${v}</div>`).join("");
test("Kentucky: the form goes back with its hidden fields and cookie, and one match opens its profile", async () => {
  const t = transport((url, init) => url.includes("Profile.aspx") ? html(kyProfile)
    : init.method === "POST" ? new Response(null, { status: 302, headers: { location: "/BusSearchNProfile/Profile.aspx?ctr=121561" } }) : html(kyForm, { "set-cookie": "ASP.NET_SessionId=abc; path=/" }));
  const a = await readRegister(t, "KY", { number: "80423" });
  assert.equal((t.asked[1]!.init.headers as Record<string, string>).cookie, "ASP.NET_SessionId=abc");
  assert.equal(new URLSearchParams(String(t.asked[1]!.init.body)).get("__VIEWSTATE"), "a&b");
  const [r] = a.rows;
  assert.deepEqual([r!.number, r!.name, r!.status, r!.city, r!.state, r!.formed, r!.agent], ["0080423", "LANTERN HOUSE, INC.", "Active, Good Standing", "LOUISVILLE", "KY", "1977-05-20", "AMY J MUTH"]);
  assert.doesNotMatch(JSON.stringify(a), /BLUEGRASS/);
  // A redirect anywhere else, such as the site's own error page, is not an answer.
  const broken = transport((_u, init) => init.method === "POST" ? new Response(null, { status: 302, headers: { location: "/BusSearchNProfile/Oops.aspx?msg=x" } }) : html(kyForm));
  assert.equal((await readRegister(broken, "KY", { name: "Lantern House" })).outcome, "parse_failed");
});

test("New Jersey: a name search with the page's token; a number picks the entry", async () => {
  const t = transport((_u, init) => init.method === "POST" ? html(`<table><tr><th>Business Name</th></tr>
      <tr><td>LANTERN HOUSE</td><td>0900055171</td><td class="hidden-phone">UNION</td><td><abbr title="Domestic Non-Profit Corporation">NP</abbr></td><td>10/4/1920</td></tr>
      <tr><td>LANTERN HOUSE</td><td>0022786900</td><td>West Nyack</td><td><abbr title="Foreign Non-Profit Corporation">NF</abbr></td><td>1/19/1906</td></tr></table>`) : html('<input name="__RequestVerificationToken" type="hidden" value="tok" />'));
  assert.equal((await readRegister(t, "NJ", { name: "Lantern House" })).rows.length, 2);
  const one = await readRegister(t, "NJ", { name: "Lantern House", number: "0900055171" });
  assert.deepEqual(one.rows.map((r) => [r.number, r.city, r.type, r.formed, r.status]), [["0900055171", "UNION", "Domestic Non-Profit Corporation", "1920-10-04", ""]]);
  assert.equal((await readRegister(t, "NJ", { number: "0900055171" })).outcome, "access_required");
});

test("Virginia: both files are read, and their old standing is not given as today's", async () => {
  const t = transport((url) => Response.json({ success: true, result: { records: url.includes("c72f2bcd") ? [{ EntityID: "\tF1066861  ", OfficerFirstName: "James ", OfficerLastName: "Betts ", OfficerTitle: "Vice President" }, { EntityID: "\tF1066861  ", OfficerFirstName: "Evie", OfficerLastName: "Diaz", OfficerTitle: " " }]
    : url.includes("9d79f14f") ? [{ EntityID: "\tF1066861  ", Name: "Lantern House", Status: "INACTIVE ", IncorpDate: "1991-02-28 00:00:00", Street1: "615 Slaters Ln", City: "Alexandria", State: "Virginia  ", "RA-Name": "C T CORPORATION SYSTEM" }] : [] } }));
  const a = await readRegister(t, "VA", { name: "Lantern House" });
  assert.deepEqual([a.rows[0]!.number, a.rows[0]!.status, a.rows[0]!.state, a.date], ["F1066861", "", "VA", "2024-11-14"]);
  assert.deepEqual(a.rows[0]!.people, [{ name: "James Betts", role: "Vice President" }]);
  assert.doesNotMatch(JSON.stringify(a), /Slaters/);
});

test("a state that refuses automation is never asked: GLEIF answers, or the page to search is named", async () => {
  const lei = { lei: "254900AH9KDNKKTLVV68", entity: { legalName: { name: "Lantern House, Inc." }, registeredAt: { id: "RA000602" }, registeredAs: "7654321", headquartersAddress: { city: "Dover", region: "US-DE", addressLines: ["1 Main St"] }, creationDate: "2004-08-18T00:00:00Z" } };
  const t = transport((url) => Response.json({ data: url.includes("Lantern House") ? [{ attributes: lei }] : [] }));
  const a = await readRegister(t, "DE", { name: "Lantern House" });
  assert.deepEqual([a.outcome, a.rows[0]!.number, a.rows[0]!.via, a.rows[0]!.status], ["ok", "7654321", "GLEIF", ""]);
  const none = await readRegister(t, "DE", { name: "Nobody Here" });
  assert.equal(none.outcome, "access_required");
  assert.match(none.register.searchPage, /icis\.corp\.delaware\.gov/);
  assert.ok(t.asked.every((x) => x.url.startsWith("https://api.gleif.org/")));
});

test("a page that starts asking for a CAPTCHA is reported, not read as an empty register", async () => {
  const t = transport(() => html('<div class="g-recaptcha"></div>'));
  assert.equal((await readRegister(t, "NJ", { name: "Lantern House" })).outcome, "access_required");
  const waf = transport(() => new Response("", { status: 202, headers: { "x-amzn-waf-action": "challenge" } }));
  assert.equal((await readRegister(waf, "KY", { name: "Lantern House" })).outcome, "access_required");
});

const pad = (parts: [number, string][]) => { const a = Array<string>(1440).fill(" "); for (const [at, v] of parts) [...v].forEach((c, i) => { a[at - 1 + i] = c; }); return a.join(""); };
const record = pad([[1, "N12345678901"], [13, "LANTERN HOUSE, INC."], [205, "A"], [206, "DOMNP"], [221, "9 SECRET ST"], [305, "MIAMI"], [333, "FL"], [473, "01232004"], [481, "59-1234567"], [504, "FL"], [545, "REED, ANA"], [587, "P"],
  [669, "P, D"], [673, "P"], [674, "REED"], [694, "ANA"], [708, "Q"], [716, "9 SECRET ST"], [797, "Dire"], [801, "C"], [802, "HOLDINGS LLC"]]);
test("Florida: a fixed-width record gives the EIN and named officers, without an address", () => {
  const e = florida(record, "2026-10-07T00:00:00.000Z")!;
  assert.deepEqual([e.entityId, e.name, e.status, e.type, e.city, e.region, e.formed, e.ein, e.agent], ["N12345678901", "LANTERN HOUSE, INC.", "Active", "Nonprofit corporation", "MIAMI", "FL", "2004-01-23", "591234567", "REED, ANA"]);
  assert.deepEqual(e.people, [{ name: "ANA Q REED", role: "President, Director" }]);
  assert.doesNotMatch(JSON.stringify(e), /SECRET/);
  assert.deepEqual(["PD", "Trea", "Zz", ""].map(floridaRole), ["President, Director", "Treasurer", "Officer or director", "Officer or director"]);
});

test("a register file replaces what is held, and a short one changes nothing", async () => {
  const rows = [];
  for await (const r of csv((async function* () { yield '﻿a,b\r\n"x, ""y""\nz",1\r'; yield "\nlast,2"; })())) rows.push(r);
  assert.deepEqual(rows, [{ a: 'x, "y"\nz', b: "1" }, { a: "last", b: "2" }]);
  const zip = new Uint8Array(40); new DataView(zip.buffer).setUint32(0, 0x04034b50, true); zip[26] = 5; zip[28] = 2;
  assert.equal(zipStart(zip), 37);

  const db = testDb(), file = { ...files[1]!, zip: false, least: 2 };
  const serve = (n: number) => (async () => new Response("corp_number,legal_name,corporation_type,effective_date,registered_agent,ho_address_1,ho_city,ho_state\n" + Array.from({ length: n }, (_, i) => `${100 + i},LANTERN ${i},22 - REVISED DOMESTIC NON-PROFIT,2001-02-03,ANA REED,9 SECRET ST,AMES,IA\n`).join(""))) as typeof fetch;
  assert.deepEqual(await syncFile(db, file, { fetcher: serve(10), now: () => new Date("2026-12-01T00:00:00Z") }), { state: "IA", rows: 10 });
  assert.deepEqual(await syncFile(db, file, { fetcher: serve(10), now: () => new Date("2026-12-03T00:00:00Z") }), { state: "IA", skipped: "current" });
  await syncFile(db, file, { fetcher: serve(9), now: () => new Date("2026-12-09T00:00:00Z") });
  assert.equal((await readRegister({ db }, "IA", { number: "109" })).outcome, "not_found_in_source"); // gone from the active list
  await assert.rejects(syncFile(db, file, { fetcher: serve(3), now: () => new Date("2026-12-17T00:00:00Z") }), /only 3 rows/);
  const a = await readRegister({ db }, "IA", { name: "Lantern 5" });
  assert.deepEqual([a.outcome, a.rows[0]!.number, a.rows[0]!.type, a.date], ["ok", "105", "REVISED DOMESTIC NON-PROFIT", "2026-12-09"]);
  assert.doesNotMatch(JSON.stringify(a), /SECRET/);
  assert.equal((await readRegister({ db }, "IA", { name: "The Lantern 5, Inc." })).rows[0]!.number, "105"); // filed without the suffix
  assert.equal(iowa({ corp_number: "PK", legal_name: "x" }, "t"), null);
  assert.equal((await readRegister({ db }, "AK", { name: "Lantern 5" })).outcome, "source_unavailable"); // never loaded: not the same as not listed
});

test("the identity tools answer for any state", async () => {
  const db = testDb(), at = "2026-10-07T00:00:00.000Z";
  await writeEntities(db, [florida(record, at)!]);
  await db.prepare("INSERT INTO sync_state (state, phase, high_water, rows_written) VALUES ('FL', 'incremental', ?, 1)").bind(at).run();
  const held = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ data: [] })) as typeof fetch;
  try {
    const call = async (name: string, args: object) => ((await (await mcpResponse(new Request("https://sos.test/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }),
      { db, sources: [], query: async () => [] })).json()) as any).result;
    const found = (await call("organization.search", { name: "Lantern", jurisdiction: "US-FL" })).structuredContent;
    assert.deepEqual([found.candidates[0].ref, found.candidates[0].ein, found.sources[0].status], ["RA000603:N12345678901", "59-1234567", "ok"]);
    const org = (await call("organization.resolve", { ref: "RA000603:N12345678901" })).structuredContent;
    assert.deepEqual([org.legalName, org.legalStatus.legallyExists, org.legalStatus.goodStanding, org.identifiers[1].value], ["LANTERN HOUSE, INC.", true, null, "59-1234567"]);
    assert.deepEqual((await call("organization.getOfficers", { ref: "RA000603:N12345678901" })).structuredContent.people.map((p: any) => p.role), ["Registered agent", "President, Director"]);
    const by = await call("organization.resolve", { ref: "RA000602:7654321" });
    assert.equal(by.isError, true);
    assert.match(by.content[0].text, /by hand: https:\/\/icis/);
    assert.equal((await call("organization.syncStatus", {})).structuredContent.registers.length, 50);
  } finally { globalThis.fetch = held; }
});

const may = "\uFEFFRegistry Status,State Charity Reg#,FEIN,SOS/FTB#,Name,City,State,Issue Date,Last Renewal,Date Status Set,As-of Date\r\n"
  + "Current                ,CT0269945   ,843095746    ,4301724     ,\tLANTERN HOUSE        ,SACRAMENTO    ,CA   ,2020/08/04,2026/04/23  ,2026/04/23     ,2026/08/19\r\n"
  + "Exempt - Religious     ,            ,             ,9301724     ,\tLANTERN CHAPEL       ,FRESNO        ,CA   ,,,,2026/08/19\r\n"
  + "Current                ,104070      ,237069285    ,1865005     ,\tHARBOR LIGHT         ,FRESNO        ,CA   ,,,,2026/08/19\r\n";
const mayNot = "\uFEFFEntity Status,Registration Status,Registration Number,FEIN,SOS Entity Number,FTB Entity Number,Entity Name,City,State,Zip Code,Current Issuance Date\r\n"
  + "Listed,Delinquent,104070,23-7069285,1865005,,\"HARBOR LIGHT, INC.\",Fresno,CA,93650-0000,4/13/2026\r\n";
test("California: the charity registry gives the register number and EIN, and a newer list replaces an older one", async () => {
  const db = testDb(), registry = { ...registries[0]!, lists: registries[0]!.lists.map((l) => ({ ...l, least: 1 })) };
  const files = (async (u: RequestInfo | URL) => new Response(String(u).includes("may-not") ? mayNot : may, { headers: { "last-modified": "Thu, 03 Dec 2026 00:30:18 GMT" } })) as typeof fetch;
  // The chapel has only a tax board number and no EIN: nothing identifies it, so it is left out.
  assert.deepEqual(await syncRegistry(db, registry, { fetcher: files, now: () => new Date("2026-12-16T00:00:00Z") }), { state: "CHARITY:CA", rows: 2 });
  const none = transport(() => Response.json({ data: [] }));
  const a = await readRegister({ ...none, db }, "CA", { name: "Lantern House, Inc." });
  assert.deepEqual([a.outcome, a.rows[0]!.number, a.rows[0]!.ein, a.rows[0]!.status], ["ok", "4301724", "843095746", ""]);
  assert.match(a.rows[0]!.via!, /Attorney General/);
  assert.deepEqual([a.charities[0]!.maySolicit, a.charities[0]!.asOf], [true, "2026-08-19"]);
  const b = await readRegister({ ...none, db }, "CA", { number: "1865005" });
  // Standing with the charity registry is never passed off as the corporation's status.
  assert.deepEqual([b.rows[0]!.status, b.charities.length, b.charities[0]!.status, b.charities[0]!.maySolicit, b.charities[0]!.asOf], ["", 1, "Delinquent", false, "2026-12-03"]);
  await assert.rejects(syncRegistry(db, registries[0]!, { fetcher: files, force: true }), /only 3|only 2/);
});

test("the IRS files of every state are loaded, and answer beside a register that refuses automation", async () => {
  const db = testDb(), asked: string[] = [];
  const irs = (async (u: RequestInfo | URL, init: RequestInit = {}) => {
    const state = /eo_(..)\.csv/.exec(String(u))![1]!.toUpperCase(), since = new Headers(init.headers).get("if-modified-since");
    asked.push(state);
    if (state === "WY") return new Response("", { status: 503 });
    if (since) return new Response(null, { status: 304 });
    return new Response("EIN,NAME,STREET,CITY,STATE,ZIP,SUBSECTION,RULING,DEDUCTIBILITY,NTEE_CD,SORT_NAME\n" + Array.from({ length: 100 }, (_, i) => `${String(asked.length * 1000 + i).padStart(9, "0")},LANTERN ${i},9 SECRET ST,DOVER,${state},19901,03,200101,1,P20,\n`).join(""), { headers: { "last-modified": "Mon, 07 Dec 2026 10:00:00 GMT" } });
  }) as typeof fetch;
  const first = await syncAllNonprofits(db, Date.now() + 60_000, irs);
  assert.equal(Object.keys(first.loaded).length, 52);
  assert.deepEqual(first.failed, ["WY"]);
  assert.deepEqual((await syncAllNonprofits(db, Date.now() + 60_000, irs)).loaded, {});
  assert.deepEqual((await syncAllNonprofits(db, 0, irs)).loaded, {}); // past its deadline it asks for nothing
  const a = await readRegister({ ...transport(() => Response.json({ data: [] })), db }, "DE", { name: "Lantern 5, Inc." });
  assert.equal(a.outcome, "access_required");
  assert.deepEqual([a.taxExempt.length, a.taxExempt[0]!.name, a.taxExempt[0]!.state, a.taxExempt[0]!.asOf], [1, "LANTERN 5", "DE", "2026-12-07"]);
  assert.doesNotMatch(JSON.stringify(a), /SECRET/);
});

test("live charity registries: the entry of that name, its own words for standing, and no street", async () => {
  const says = (label: string, v: string) => `<p><strong>${label}:</strong> <var>${v}</var></p>`;
  const md = transport(() => Response.json({ total_count: 1, entries: [{ "f_aedd5545-808f-4725-9b1d-5fa61e994a75": "Lantern House", view_data: { content_element_data: { a: says("Registration Status", "Not Current"), b: says("Charity EIN", "82-4630058"), c: says("Charity ID", "39366"), d: says("Charity Address", "9 Hush Ave, Suite 2, Bethesda, Maryland, 20814") } } }] }));
  const [m] = await liveCharities(md, "MD", { name: "Lantern House, Inc." });
  assert.deepEqual([m!.number, m!.ein, m!.status, m!.maySolicit, m!.city, m!.state], ["39366", "824630058", "Not Current", null, "Bethesda", "MD"]);
  assert.doesNotMatch(JSON.stringify(m), /Hush/);
  await assert.rejects(liveCharities(transport(() => Response.json({ total_count: 35636, entries: [] })), "MD", { name: "Lantern House" }));

  const mn = transport((url) => url.includes("General") ? html('<tr><td><strong>Status</strong></td> <td>Active</font></td></tr>') : html('Conduct New Search<table><tr><td>Charity</td><td><a href="CHR_GeneralInfo.asp?FederalID=411634218&amp;Yr=CURR">Lantern House</a></td><td></td><td>Sauk Rapids, MN</td></tr><tr><td>Charity</td><td><a href="CHR_GeneralInfo.asp?FederalID=411781942&amp;Yr=CURR">Lantern House North</a></td><td></td><td>Cambridge, MN</td></tr></table>'));
  assert.deepEqual((await liveCharities(mn, "MN", { name: "Lantern House" })).map((r) => [r.ein, r.status, r.city]), [["411634218", "Active", "Sauk Rapids"]]);
  assert.equal(mn.asked.length, 2); // the other organization's page is not opened

  const oh = transport(() => html('<form id="frmResearchCharities"></form><table><tr>' + ["Lantern House, Inc.", "", "23-7122205", "K Food", "Cincinnati", "Ohio", "45204", "Hamilton", "<span>No</span>", "View"].map((c) => `<td>${c}</td>`).join("") + "</tr></table>"));
  assert.deepEqual((await liveCharities(oh, "OH", { eins: ["237122205"] })).map((r) => [r.status, r.maySolicit]), [["Not in compliance", null]]);
  assert.equal(new URLSearchParams(String(oh.asked[0]!.init.body)).get("EIN"), "23-7122205");

  const sc = transport((_u, init) => String(init.body ?? "").includes("GetCharityDetail") ? html('<span id="MainContent_lbl_CharityName">Lantern House</span><span id="MainContent_lblCharityID">P63494</span><span id="MainContent_lblCharity_Contact_Address1">9 SECRET ST</span><span id="MainContent_lblCharity_Contact_Address2">WINNSBORO, SC 29180</span><span id="MainContent_lblCharityDetail_Status">Registered. More below.</span>')
    : init.method === "POST" ? html('<input type="hidden" name="__VIEWSTATE" value="b" /><a href="javascript:CharityInfo(63494)">Lantern House</a>') : html('<input type="hidden" name="__VIEWSTATE" value="a" />'));
  const [s] = await liveCharities(sc, "SC", { name: "Lantern House" });
  assert.deepEqual([s!.number, s!.status, s!.maySolicit, s!.city], ["P63494", "Registered", true, "WINNSBORO"]);
  assert.doesNotMatch(JSON.stringify(s), /SECRET/);

  // A registry that is down leaves the register's own answer as it was.
  const down = await readRegister(transport((url) => url.includes("gleif") ? Response.json({ data: [] }) : new Response("", { status: 503 })), "OH", { name: "Lantern House" });
  assert.deepEqual([down.outcome, down.charities, down.unread], ["access_required", [], ["charities"]]);
});

test("an organization formed in one state and registered in another is found from its home state, as the other state's record", async () => {
  assert.deepEqual(["DE", "Delaware", "State of Delaware", "WASHINGTON STATE", "NEW YORK", "DC", "Canada", "CANADA", "", null].map(stateCode), ["DE", "DE", "DE", "WA", "NY", null, null, null, null, null]);
  assert.equal(homeOf({ state: "CO", jurisdiction: "Colorado" }), null);
  const db = testDb(), at = "2026-12-16T00:00:00.000Z", base = { address1: null, address2: null, city: "Denver", region: "CO", postal: null, country: null, agent: null, formed: "2001-02-03", type: "FLLC", sourceUpdated: at };
  await writeEntities(db, [{ ...base, state: "CO", entityId: "19871234567", name: "Lantern House LLC", status: "Good Standing", jurisdiction: "DELAWARE" }, { ...base, state: "CO", entityId: "2", name: "Lantern House LLC", status: "Good Standing", jurisdiction: "CO" },
    { ...base, state: "CO", entityId: "3", name: "Lantern House North LLC", status: "Good Standing", jurisdiction: "DE" }, newYork({ dos_id: "3688831", current_entity_name: "LANTERN HOUSE, LLC", jurisdiction: "Delaware", location_city: "ALBANY", location_state: "NY" }, at)!]);
  const none = transport(() => Response.json({ data: [] }));
  const a = await readRegister({ ...none, db }, "DE", { name: "The Lantern House LLC" });
  assert.equal(a.outcome, "access_required"); // another state's record is not Delaware's answer
  assert.deepEqual(a.rows, []);
  assert.deepEqual(a.registeredElsewhere.map((r) => [r.authority, r.number, r.formedIn]), [["RA000599", "19871234567", "DE"], ["RA000628", "3688831", "DE"]]);
  assert.deepEqual((await readRegister({ ...none, db }, "NV", { name: "Lantern House" })).registeredElsewhere, []);
});

test("a lookup by name reads only the names that start with it, never a whole state", async () => {
  const db = testDb();
  for (const [index, column] of [["entities_names", "state"], ["entities_homes", "home"]] as const) {
    const { results } = await db.business("FL").prepare("EXPLAIN QUERY PLAN " + named(index, column)).bind("FL", "A", "A~", "FL", "THE A", "THE A~").all<{ detail: string }>();
    const reads = results.map((r) => r.detail).filter((d) => /entities/.test(d));
    assert.equal(reads.length, 2);
    for (const d of reads) assert.match(d, new RegExp(`${index} \\(${column}=\\? AND name_key>\\? AND name_key<\\?\\)`));
  }
});
