import assert from "node:assert/strict";
import test from "node:test";
import type { ResearchStart } from "../../sos-lookup-mcp/src/records";
import { gather, samePerson } from "../src/gather";
import { allowed, readHtml, readSite } from "../src/site";

const filing = { url: "https://example.org/990", form: "990", period: "2026-06-30", name: "HOPE HOUSE INC", phone: "2155550100", website: "WWW.HOPEHOUSE.ORG", mission: "TO HOUSE FAMILIES. WE SERVE ALL.", formed: "1932", principalOfficer: "Dana Reyes PhD", signer: "Dana Reyes", signerTitle: "CEO",
  people: [{ name: "DANA REYES", role: "PRESIDENT AND CEO", former: false, pay: 100000, otherPay: 5000 }, { name: "Lee Park", role: "President, board", former: false, pay: null, otherPay: null }, { name: "Old Boss", role: "CEO", former: true, pay: 9, otherPay: null }],
  programs: [], revenue: 5, expenses: 4, assets: 3, employees: 2, volunteers: 1 };
const start = (more: Partial<ResearchStart> = {}): ResearchStart => ({ owner: "ein:231352104", name: "Hope House, Inc.", ein: "231352104", einLinked: false, city: "Philadelphia", state: "PA", website: null, websiteSource: null, register: null, saved: null, current: false, filing, listed: null, failed: [],
  audit: { report_id: "R1", year: 2025, accepted: "2026-01-02", contact: "Kim Ito", contact_title: "CFO", email: "kito@hopehouse.org", phone: "2155550100", signer: "Dana Reyes", signer_title: "President and CEO" }, ...more });
const page = readHtml("https://www.hopehouse.org/team", `<title>Hope House</title><body><!-- <a href="mailto:hidden@hopehouse.org">x</a> --><p>Hope House</p><p>Dana Reyes, President and CEO</p><p>Dana joined in 2016.</p><p>Max Ode, Program Director</p>
  <a href="mailto:DReyes@hopehouse.org?subject=hi">Email</a> info@hopehouse.org other@elsewhere.com logo@2x.png <a href="tel:+12155550111">call</a> (215) 555-0100
  <a href="https://www.google.com/url?q=https%3A%2F%2Fwww.linkedin.com%2Fcompany%2Fhope-house&sa=D">in</a><a href="https://www.linkedin.com/in/dana-reyes-1a2b">Dana</a><a href="https://www.linkedin.com/in/someone-else">x</a><a href="/cdn-cgi/l/email-protection#abcdef">hidden</a>`);
const read = async () => ({ pages: [page] }), now = () => new Date("2026-12-16T00:00:00Z");

test("the leader, contacts and figures come with the source of each, and no address is guessed", async () => {
  const r = await gather({}, start(), { read, now });
  assert.deepEqual([r.leader!.name, r.leader!.role, r.leader!.pay, r.leader!.otherPay], ["Dana Reyes", "President and CEO", 100000, 5000]);
  assert.equal(r.leader!.email!.value, "dreyes@hopehouse.org");
  assert.equal(r.sources.find((s) => s.id === r.leader!.email!.from[0])!.kind, "website");
  assert.equal(r.leader!.linkedin!.value, "https://www.linkedin.com/in/dana-reyes-1a2b");
  assert.deepEqual(new Set(r.emails.map((e) => e.value)), new Set(["kito@hopehouse.org", "dreyes@hopehouse.org", "info@hopehouse.org"]));
  assert.deepEqual(r.phones.map((p) => p.value), ["(215) 555-0100", "(215) 555-0111"]);
  assert.deepEqual(r.links.map((l) => [l.label, l.value]), [["LinkedIn", "https://www.linkedin.com/company/hope-house"]]);
  assert.ok(!r.people.some((p) => p.name === "Old Boss"));
  assert.equal(r.people.find((p) => p.name === "Kim Ito")!.email!.value, "kito@hopehouse.org");
  assert.equal(r.mission!.value, "To house families. We serve all.");
  assert.equal(r.evidence.find((e) => e.what === "Who leads it")!.confidence, "High");
  assert.equal(r.evidence.find((e) => e.what === "Email delivery")!.confidence, "Unknown");
  const none = await gather({}, start(), { read: async () => ({ pages: [], note: "The website did not open." }), now });
  assert.equal(none.leader!.email, undefined);
  assert.ok(none.partial);
});

test("nothing is taken from a website that does not name the organization", async () => {
  const other = readHtml("https://www.hopehouse.org/", "<title>Casino</title><p>Best bets</p><a href='mailto:win@hopehouse.org'>x</a>");
  const r = await gather({}, start({ audit: null }), { read: async () => ({ pages: [other] }), now });
  assert.deepEqual([r.emails, r.links], [[], []]);
  assert.match(r.notes.join(" "), /does not name this organization/);
});

test("Haiku's people must be on the page, and its web facts on a page its search returned", async () => {
  const replies: any[] = [
    { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ founded: "1999", mission: "We cure everything", programs: ["Moon trips"], people: [{ name: "Max Ode", role: "Program Director", background: "", page: "P1" }, { name: "Made Up", role: "CEO", background: "", page: "P1" }, { name: "Dana Reyes", role: "President and CEO", background: "Dana joined in 2016.", page: "P1" }] }) }] },
    { stop_reason: "tool_use", content: [{ type: "web_search_tool_result", content: [{ url: "https://news.org/dana", title: "News" }] }, { type: "tool_use", name: "report_person", input: { linkedin: "https://www.linkedin.com/in/dana-reyes-zz", background: [{ text: "COO before 2016.", page: "https://news.org/dana" }, { text: "I did not find a degree.", page: "https://news.org/dana" }, { text: "She led it for years.", page: "https://news.org/dana" }, { text: "Won a prize.", page: "https://made.up" }] } }] },
  ];
  const r = await gather({}, start(), { read, now, client: { messages: { create: async () => replies.shift() } } });
  assert.ok(r.people.some((p) => p.name === "Max Ode") && !r.people.some((p) => p.name === "Made Up"));
  assert.deepEqual(r.leader!.background!.map((b) => b.value), ["Dana joined in 2016.", "COO before 2016."]);
  assert.equal(r.leader!.linkedin!.value, "https://www.linkedin.com/in/dana-reyes-1a2b");
  assert.equal(r.founded!.value, "1932");
  assert.ok(!JSON.stringify(r).includes("cure everything") && !JSON.stringify(r).includes("Moon trips"));
});

test("a site's robots.txt is followed, and a site that sends visitors elsewhere is not read", async () => {
  assert.equal(allowed("User-agent: *\nDisallow: /private\nAllow: /private/team$", "/private/x"), false);
  assert.equal(allowed("User-agent: *\nDisallow: /private\nAllow: /private/team$", "/private/team"), true);
  assert.equal(allowed("User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/"), false);
  assert.equal(allowed("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow:", "/"), true);
  const asked: string[] = [], site = (robots: string) => (async (u: string) => { asked.push(u); return u.endsWith("robots.txt") ? new Response(robots) : new Response(null, { status: 302, headers: { location: "https://elsewhere.com/" } }); }) as unknown as typeof fetch;
  assert.match((await readSite("https://hopehouse.org", site("User-agent: *\nDisallow: /"))).note!, /stay out/);
  assert.equal(asked.length, 1);
  assert.match((await readSite("https://hopehouse.org", site(""))).note!, /different site/);
  assert.ok(!asked.some((u) => u.includes("elsewhere")));
});

test("people are the same when their last names agree and one first name shortens the other", () => {
  assert.ok(samePerson("Gerald Macdonald PhD", "GERALD MACDONALD") && samePerson("Dan Smith", "Daniel Q. Smith") && samePerson("Jerry Macdonald, Ph.D.", "Gerald Macdonald") && samePerson("Jamal B. Dennis, M.Ed., M.Ed.Admin.", "Jamal Dennis"));
  assert.ok(!samePerson("Dana Smith", "Dan Jones") && !samePerson("Smith", "Dan Smith") && !samePerson("Mary Smith", "Mark Smith"));
});
