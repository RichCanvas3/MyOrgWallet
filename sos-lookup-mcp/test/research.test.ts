import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import { entryOf } from "../src/directory";
import { crc32, inflate64 } from "../src/inflate64";
import { readFiling, researchStart, saveResearch } from "../src/research";
import type { Research } from "../src/records";
import { returnFigures } from "../src/public-source";
import { testDb } from "./d1";

const xml = `<Return><ReturnTypeCd>990</ReturnTypeCd><TaxPeriodEndDt>2025-06-30</TaxPeriodEndDt><BusinessOfficerGrp><PersonNm>Dana Reyes</PersonNm></BusinessOfficerGrp><Filer><EIN>231352104</EIN><BusinessNameLine1Txt>HOPE HOUSE</BusinessNameLine1Txt></Filer><CYTotalRevenueAmt>15</CYTotalRevenueAmt>
<Form990PartVIISectionAGrp><PersonNm>Dana Reyes</PersonNm><TitleTxt>CEO</TitleTxt><ReportableCompFromOrgAmt>234535</ReportableCompFromOrgAmt><OtherCompensationAmt>20000</OtherCompensationAmt></Form990PartVIISectionAGrp></Return>` + Array.from({ length: 900 }, (_, i) => i * 7919).join(" ");
// A run longer than 257 is written differently in each packing, so the text has none.
/** A zip entry: its header, name and packed bytes. */
const zipped = (how: number, sum = crc32(Buffer.from(xml))) => { const name = Buffer.from("202611329349307121_public.xml"), head = Buffer.alloc(30), body = deflateRawSync(xml); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(how, 8); head.writeUInt32LE(sum, 14); head.writeUInt16LE(name.length, 26); return { bytes: Buffer.concat([head, name, body, Buffer.alloc(99)]), size: body.length }; };

test("one filing is read out of the archive, in either packing, and checked against its sum", async () => {
  for (const how of [8, 9]) {
    const { bytes, size } = zipped(how), at: string[] = [];
    const fetcher = (async (_: string, init: RequestInit) => { at.push((init.headers as Record<string, string>).range!); return new Response(bytes, { status: 206 }); }) as unknown as typeof fetch;
    assert.equal(await readFiling({ object_id: "202611329349307121", archive: "2026/x", start: 10, size, form: "990", period: "202506" }, fetcher), xml);
    assert.equal(at[0], `bytes=10-${10 + size + 600}`);
  }
  const bad = zipped(9, 1);
  await assert.rejects(readFiling({ object_id: "202611329349307121", archive: "x", start: 0, size: bad.size, form: "", period: "" }, (async () => new Response(bad.bytes, { status: 206 })) as unknown as typeof fetch), /unpack/);
  // Text packed with stored and fixed blocks, whose codes both packings share.
  for (const options of [{ level: 0 }, { strategy: 4 }]) assert.equal(Buffer.from(inflate64(deflateRawSync("hope hope hope house", options))).toString(), "hope hope hope house");
});

test("a filing's pay is read for the workspace, and only for the organization asked about", () => {
  const r = returnFigures(xml, "231352104", "u");
  assert.deepEqual([r.people[0]!.pay, r.people[0]!.otherPay, r.revenue, r.signer], [234535, 20000, 15, "Dana Reyes"]);
  assert.throws(() => returnFigures(xml, "111111111", "u"));
});

test("a listing is found by its key, and what was collected for it is kept and used until it is old", async () => {
  const db = testDb();
  await db.prepare("INSERT INTO nonprofits (ein, name, match_key, city, state, subsection, file_modified) VALUES ('231352104', 'HOPE HOUSE INC', 'HOPE HOUSE', 'PHILADELPHIA', 'PA', '03', '2026-11-01')").run();
  assert.equal((await entryOf(db, "ein:23-1352104"))!.name, "HOPE HOUSE INC");
  assert.equal(await entryOf(db, "ein:11-1111111"), null);
  const saved = { version: 1, owner: "ein:231352104", name: "HOPE HOUSE INC", collected: new Date().toISOString(), partial: false, sources: [{ id: "S1", title: "IRS Form 990" }], website: { value: "https://www.hopehouse.org", from: ["S1"] } } as unknown as Research;
  await saveResearch(db, saved);
  const ctx = { db, sources: [], query: async () => [] } as never, start = await researchStart(ctx, "ein:23-1352104", false);
  assert.deepEqual([start.current, start.owner, start.website], [true, "ein:231352104", "https://hopehouse.org"]);
  await assert.rejects(researchStart(ctx, "web:https://x.org", false), /Add it first/);
});
