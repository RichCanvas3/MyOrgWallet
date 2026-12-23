// The filing read in full: grants, where the money went, what was owned and owed, governance and explanations.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readPublicSource, returnDetail } from "../src/public-source";

const xml = `<Return><ReturnHeader><ReturnTs>2026-11-15T21:56:31-07:00</ReturnTs><TaxPeriodEndDt>2025-12-31</TaxPeriodEndDt><TaxPeriodBeginDt>2025-01-01</TaxPeriodBeginDt><ReturnTypeCd>990</ReturnTypeCd>
<Filer><EIN>030000001</EIN><BusinessName><BusinessNameLine1Txt>Lantern &amp; Harbor</BusinessNameLine1Txt></BusinessName><USAddress><AddressLine1Txt>9 Elm St</AddressLine1Txt><CityNm>Providence</CityNm><StateAbbreviationCd>RI</StateAbbreviationCd></USAddress></Filer></ReturnHeader>
<ReturnData><IRS990><PYTotalRevenueAmt>100</PYTotalRevenueAmt><CYTotalRevenueAmt>250</CYTotalRevenueAmt><CYTotalExpensesAmt>200</CYTotalExpensesAmt><CYGrantsAndSimilarPaidAmt>90</CYGrantsAndSimilarPaidAmt><PYGrantsAndSimilarPaidAmt>0</PYGrantsAndSimilarPaidAmt>
<GoverningBodyVotingMembersCnt>4</GoverningBodyVotingMembersCnt><IndependentVotingMemberCnt>3</IndependentVotingMemberCnt><ConflictOfInterestPolicyInd>1</ConflictOfInterestPolicyInd><FSAuditedInd>0</FSAuditedInd>
<Form990PartVIISectionAGrp><PersonNm>ANA REED</PersonNm><TitleTxt>EXECUTIVE DIRECTOR</TitleTxt><ReportableCompFromOrgAmt>90000</ReportableCompFromOrgAmt></Form990PartVIISectionAGrp><TotalReportableCompFromOrgAmt>90000</TotalReportableCompFromOrgAmt>
<TotalFunctionalExpensesGrp><TotalAmt>200</TotalAmt><ProgramServicesAmt>150</ProgramServicesAmt><ManagementAndGeneralAmt>30</ManagementAndGeneralAmt><FundraisingAmt>20</FundraisingAmt></TotalFunctionalExpensesGrp>
<TotalAssetsBOYAmt>10</TotalAssetsBOYAmt><TotalAssetsEOYAmt>60</TotalAssetsEOYAmt><LoansFromOfficersDirectorsGrp><BOYAmt>7</BOYAmt><EOYAmt>5</EOYAmt></LoansFromOfficersDirectorsGrp></IRS990>
<IRS990ScheduleI><RecipientTable><RecipientBusinessName><BusinessNameLine1Txt>HARBOR KIDS</BusinessNameLine1Txt></RecipientBusinessName><USAddress><AddressLine1Txt>1 Pier Rd</AddressLine1Txt><CityNm>Newport</CityNm><StateAbbreviationCd>RI</StateAbbreviationCd></USAddress>
<RecipientEIN>050000002</RecipientEIN><CashGrantAmt>60</CashGrantAmt><PurposeOfGrantTxt>After-school sailing</PurposeOfGrantTxt></RecipientTable>
<RecipientTable><RecipientBusinessName><BusinessNameLine1Txt>BAY READERS</BusinessNameLine1Txt></RecipientBusinessName><RecipientEIN>050000003</RecipientEIN><CashGrantAmt>30</CashGrantAmt><PurposeOfGrantTxt>Books</PurposeOfGrantTxt></RecipientTable></IRS990ScheduleI>
<IRS990ScheduleO><SupplementalInformationDetail><FormAndLineReferenceDesc>Form 990, Part VI, Line 15</FormAndLineReferenceDesc><ExplanationTxt>The board compares pay with similar organizations.</ExplanationTxt></SupplementalInformationDetail></IRS990ScheduleO></ReturnData></Return>`;

test("a filing read in full gives its grants, money, governance and explanations, and nobody's own pay or address", () => {
  const d = returnDetail(xml);
  assert.deepEqual(d.grants.map((g) => [g.name, g.ein, g.amount, g.city, g.purpose]), [["HARBOR KIDS", "050000002", 60, "Newport", "After-school sailing"], ["BAY READERS", "050000003", 30, "", "Books"]]);
  assert.equal(d.grantsTotal, 90);
  assert.deepEqual([d.filed, d.money.revenue, d.money.revenueBefore, d.money.grantsPaid, d.money.spent.program, d.money.assets.end, d.money.owedToInsiders.end, d.money.paidToOfficers], ["2026-11-15", 250, 100, 90, 150, 60, 5, 90000]);
  assert.deepEqual([d.governance.votingMembers, d.governance.independentMembers, d.governance.conflictPolicy, d.governance.audited, d.governance.whistleblowerPolicy], [4, 3, true, false, null]);
  assert.deepEqual(d.notes, [{ about: "Form 990, Part VI, Line 15", text: "The board compares pay with similar organizations." }]);
  assert.doesNotMatch(JSON.stringify(d), /Elm St|Pier Rd|ANA REED/);
});

test("the newest filing is found through the directory's own table, and the detail comes only when asked for", async () => {
  const seen: string[] = [];
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({ object_id: "202600000000000009" }) }) }) } as never;
  const ctx = { db, fetch: (async (u: string | URL) => { seen.push(String(u)); return new Response(xml); }) as typeof fetch };
  const plain = await readPublicSource(ctx, { source: "irs-form-990", ein: "03-0000001" }) as any;
  assert.equal(plain.outcome, "ok");
  assert.equal(plain.url, "https://gt990datalake-rawdata.s3.amazonaws.com/EfileData/XmlFiles/202600000000000009_public.xml");
  assert.equal(seen.length, 1);
  assert.equal(plain.detail, undefined);
  assert.doesNotMatch(JSON.stringify(plain), /90000/);
  const full = await readPublicSource(ctx, { source: "irs-form-990", ein: "03-0000001", detail: true }) as any;
  assert.equal(full.detail.grants.length, 2);
});
