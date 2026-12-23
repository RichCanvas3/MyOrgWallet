import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { charityFiles } from "../scripts/charity-files";

async function read(state: string, records: object[]) {
  const dir = mkdtempSync(join(tmpdir(), "charities-")), path = join(dir, "x.jsonl");
  try { writeFileSync(path, records.map((r) => JSON.stringify(r)).join("\n")); return (await charityFiles[state]!.read(path)).rows; } finally { rmSync(dir, { recursive: true }); }
}

test("Massachusetts: hidden, refused and repeated records are left out, and an accepted one says so", async () => {
  const r = (n: string, more: object = {}) => ({ AGO_Charity_Number__c: n, Organization_Name__c: "Harbor Aid, Inc.", Employer_Idendification_Number_EIN__c: "04-1234567", Application_Status__c: "Accepted", Show_Record_to_Public__c: true, ...more });
  const rows = await read("MA", [r("000001", { Charity_Status__c: "In-Progress" }), r("000002", { Charity_Status__c: "Dissolved" }), r("000003", { Show_Record_to_Public__c: false }), r("000004", { Application_Status__c: "Rejected" }),
    r("000005", { Charity_Status__c: "Closed-Duplicate" }), r("000006", { Organization_Name__c: "<<REFER TO AG# 000001>>Harbor Aid" })]);
  assert.deepEqual(rows.map((c) => [c.id, c.status, c.maySolicit, c.ein]), [["000001", "Registration accepted", null, "041234567"], ["000002", "Dissolved", false, "041234567"]]);
});

test("Washington: charities and trusts keep the state's business number, and paid fundraisers are left out", async () => {
  const rows = await read("WA", [{ id: "1100318", name: "FOOD BANK", ein: "820388109", ubi: "601 634 370", type: "Charity", status: "Active", city: "CLARKSTON", state: "WA" },
    { id: "5", name: "CALLERS LLC", type: "Commercial Fundraiser", status: "Active" }, { id: "6", name: "OLD TRUST", ein: "000000000", ubi: "", type: "Trust", status: "Closed", state: "WA" }]);
  assert.deepEqual(rows.map((c) => [c.id, c.register, c.ein, c.maySolicit, c.region]), [["1100318", "601634370", "820388109", true, "WA"], ["6", null, null, false, "WA"]]);
});
