import assert from "node:assert/strict";
import test from "node:test";
import { causeOf, natureOf, traditionOf } from "../src/classify";
import { browse } from "../src/directory";
import { nonprofit, nonprofitColumns, nonprofitValues } from "../src/irs";
import { connecticut, insertMany, newYork, newYorkClosed, oregon, stateLists, syncStateList, texas, texasExempt, virginia } from "../src/states/nonprofits";
import { domainOf, storeWebsites, website } from "../src/websites";
import { testDb } from "./d1";

const irs = async (db: D1Database, rows: Record<string, string>[]) => { for (const r of rows) await db.prepare(`INSERT INTO nonprofits (${nonprofitColumns}) VALUES (${nonprofitColumns.split(",").map(() => "?").join(",")})`).bind(...nonprofitValues(nonprofit(r, false)!, "x")).run(); };

test("a name is read for its cause, its kind and its faith, and says nothing when it says nothing", () => {
  assert.deepEqual([causeOf("First Baptist Church of Salem"), natureOf("First Baptist Church of Salem"), traditionOf("First Baptist Church of Salem")], ["X", "religious", "baptist"]);
  assert.equal(natureOf("Quail Run Homeowners Association"), "mutual-benefit");
  assert.equal(causeOf("Canby Little League"), "N");
  assert.deepEqual(["Temple Beth Israel", "Islamic Center of Reno", "Holy Trinity Greek Orthodox Church", "Jehovah's Witnesses, Elm Congregation", "Grace Community Church", "Rotary Club of Bend"].map(traditionOf), ["jewish", "muslim", "orthodox", "jehovahs-witnesses", "christian", null]);
  assert.deepEqual([causeOf("ZQX"), natureOf("ZQX"), traditionOf("ZQX")], [null, null, null]);
});

test("each state's own words for a nonprofit are read, and its EIN only where the number holds one", () => {
  assert.deepEqual([newYork({ dos_id: "1", current_entity_name: "St Mary's", entity_type: "DOMESTIC RELIGIOUS CORPORATION", jurisdiction: "New York" })!].map((n) => [n.nature, n.cause, n.home, n.also]), [["religious", "X", null, false]]);
  assert.equal(oregon({ registry_number: "2", business_name: "Elks", entity_type: "DOMESTIC NONPROFIT CORPORATION", nonprofit_type: "MUTUAL BENEFIT WITH MEMBERS" })!.nature, "mutual-benefit");
  assert.equal(connecticut({ accountnumber: "3", name: "Held Name", business_type: "Non-Stock", status: "Reserved" }), null);
  const tx = { taxpayer_number: "15909392068", taxpayer_name: "WORLD RADIO", taxpayer_organizational_type: "CM", secretary_of_state_sos_or_coa_file_number: "0800617332", sos_status_code: "A", right_to_transact_business_code: "A", current_exempt_reason_code: "04" };
  assert.deepEqual([texas(tx)!.ein, texas(tx)!.nature, texas(tx)!.status], ["590939206", "religious", "Active"]);
  assert.equal(texas({ ...tx, taxpayer_number: "32012345678", right_to_transact_business_code: "N" })!.ein, null);
  assert.equal(texas({ ...tx, right_to_transact_business_code: "N" })!.status, "Not in good standing");
  assert.equal(texasExempt({ tp_id: "10103488499", name: "MAPS" })!.number, "TAX:10103488499");
  assert.equal(virginia({ EntityID: "\t11763213 ", Name: "Kukkiwon", StatusReason: "Rejected" }), null);
  assert.equal(virginia({ EntityID: "11763213", Name: "Kukkiwon", StatusReason: "Automatically Terminated - Annual Report - Can Reinstate", IncorpState: "VA" })!.status, "Administratively Dissolved");
});

test("a state's list is sorted by the state, then the IRS, then the name, and a short file changes nothing", async () => {
  const db = testDb();
  // A church with no NTEE code, and a club with a code its name does not suggest.
  await irs(db, [{ EIN: "111111111", NAME: "LIVING WATER", CITY: "SALEM", STATE: "OR", SUBSECTION: "03", FOUNDATION: "10", NTEE_CD: "" }, { EIN: "222222222", NAME: "THE GATHERING", CITY: "BEND", STATE: "OR", SUBSECTION: "07", FOUNDATION: "00", NTEE_CD: "N50" }]);
  const names = ["Living Water, Inc.", "The Gathering", "Canby Little League", "ZQX"];
  let rows = names.map((name, i) => ({ number: String(i), name, status: "Active", ...(i === 3 && { nature: "public-benefit" as const }) }));
  const list = { state: "OR", label: "x", page: "https://x.test", least: 1, rows: async function* () { yield* [...rows, rows.at(-1)!]; } };
  assert.deepEqual(await syncStateList(db, list, { force: true }), { state: "NONPROFITS:OR", rows: 4 });
  const read = async () => (await db.prepare("SELECT name, nature, nature_from, cause, cause_from FROM state_nonprofits ORDER BY number").all<Record<string, string>>()).results.map((r) => Object.values(r));
  const held = await read();
  assert.deepEqual(held, [["Living Water, Inc.", "religious", "irs", "X", "irs"], ["The Gathering", "mutual-benefit", "irs", "N", "irs"], ["Canby Little League", natureOf("Canby Little League"), "name", "N", "name"], ["ZQX", "public-benefit", "state", null, null]]);
  rows = rows.slice(0, 2);
  await assert.rejects(syncStateList(db, list, { force: true }), /only 2 rows/);
  assert.equal((await read()).length, 4);
  assert.ok(stateLists.length >= 10);
});

test("a website puts its organizations first, in every list that has them, and hides nothing", async () => {
  const db = testDb();
  assert.deepEqual(["HTTPS://WWW.Grace-Church.org/about", "grace.org", "www.facebook.com/grace", "n/a", "none", "info@x", ""].map(domainOf), ["grace-church.org", "grace.org", null, null, null, null, null]);
  await irs(db, [{ EIN: "111111111", NAME: "ZION HALL", STATE: "OR", CITY: "SALEM", SUBSECTION: "03" }, { EIN: "222222222", NAME: "ABLE FUND", STATE: "OR", CITY: "SALEM", SUBSECTION: "03" }, { EIN: "333333333", NAME: "MERCY HALL", STATE: "OR", CITY: "SALEM", SUBSECTION: "03" }]);
  await insertMany(db, "faith_places", "id, state, name, match_key, faith, place, as_of, loaded", [["overture:1", "OR", "Zion Chapel", "ZION CHAPEL", "christian", "place-of-worship", "x", "x"]]).run();
  await storeWebsites(db, [website("ein:111111111", "www.zion.org", "IRS Form 990-N")!, website("ein:333333333", "zion.org.uk", "IRS Form 990-N")!, website("overture:1", "https://zion.org/visit", "Overture Maps")!]).run();
  const page = await browse(db, { state: "OR", website: "https://www.zion.org/" });
  assert.deepEqual(page.candidates.map((c) => [c.name, c.websiteMatch ?? null]), [["ZION HALL", "same"], ["Zion Chapel", "same"], ["MERCY HALL", "similar"], ["ABLE FUND", null]]);
  assert.equal(page.candidates[1]!.website, "https://zion.org/visit");
  assert.deepEqual((await browse(db, { state: "OR", source: "faith", website: "zion" })).candidates.map((c) => c.websiteMatch), ["similar"]);
  await assert.rejects(browse(db, { website: "z" }), /three letters/);
});

test("a New York nonprofit missing from the active list is shown as ended, with how it ended", () => {
  const f = (documenttype: string, date_filed: string) => ({ corpid_num: "55", corp_name: "HOPE SOCIETY, INC.", entitytype: "DOMESTIC NOT-FOR-PROFIT CORPORATION", documenttype, date_filed, juris: "NY" });
  const n = newYorkClosed([f("CERTIFICATE OF INCORPORATION", "1980-02-03T00:00:00.000"), f("CERTIFICATE OF DISSOLUTION", "1999-01-01T00:00:00.000"), f("CERTIFICATE OF CHANGE", "1999-02-01T00:00:00.000")])!;
  assert.deepEqual([n.number, n.status, n.formed, n.home, n.also], ["55", "Dissolved", "1980-02-03", null, false]);
  assert.equal(newYorkClosed([f("CERTIFICATE OF INCORPORATION", "1980-02-03")])!.status, "Inactive");
});

test("an organization whose exemption the IRS ended is listed as that, not as exempt or dissolved", async () => {
  const db = testDb();
  await db.prepare("INSERT INTO revocations (ein, name, match_key, city, state, subsection, revoked, as_of, loaded) VALUES ('000003154', 'OAKLEAF FOREST', 'OAKLEAF FOREST', 'NORFOLK', 'VA', '03', '2017-11-15', 'x', 'x')").run();
  const [c] = (await browse(db, { state: "VA", name: "oakleaf" })).candidates;
  assert.deepEqual([c!.status, c!.entityType, c!.ein, c!.held, c!.record!.revoked], ["Tax exemption revoked", "Formerly 501(c)(3)", "00-0003154", true, "2017-11-15"]);
});
