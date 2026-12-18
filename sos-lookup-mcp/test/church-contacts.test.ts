import assert from "node:assert/strict";
import test from "node:test";
import { contactsOf, emailOf, namesIn, OFFICE, readList, sameName, socialOf, type Held, type Place } from "../src/church-contacts";

test("each pastor's email, phone and LinkedIn go to that pastor at their church", () => {
  const list = readList(["source\tname\twebsite\tsize\tlocation\tPastor\tContact\tphone\tlinkedin",
    "list\tarise church denver\thttps://www.arisedenver.com/\t\tDenver\tMATT WOLF\tmwolf@arisedenver.com\t\thttps://www.linkedin.com/in/wolfmr/",
    "list\taddis kidan evangelical church\t\t\tDenver\tTeame Desta\tdenveraddiskidan@gmail.com\t720-857-9402\t",
    "list\tcalvary bible church\thttps://calvarybible.com\t\tBoulder\tRev. Tom Shirk\ttshirk@calvarybible.com\t\t",
    "list\tnowhere church\t\t\tDenver\tAl Bee\tal@nowhere.org\t\t",
    "list\tgrace church\t\t\tDenver\tJohn & Jane Smith\tjane@grace.org\t\t"].join("\n"));
  const places: Place[] = [
    { id: "arise", name: "Arise Church", city: "Denver", website: "https://arisedenver.com", top: null },
    { id: "addis", name: "Addis Kidan Evangelical Church", city: "Denver", website: null, top: null },
    { id: "cbc", name: "Calvary Bible Church", city: "Boulder", website: "https://calvarybible.com", top: null },
    { id: "cbc-erie", name: "Calvary Bible Church - Erie", city: "Erie", website: "https://calvarybible.com/erie", top: "cbc" },
    { id: "grace", name: "Grace Church", city: "Denver", website: null, top: null },
  ];
  const held: Held[] = [{ profile: "cbc-erie", person: "person-t", key: "pt", name: "Tom Shirk", role: "Pastor Emeritus", source: "Church website", url: null, confirmed: 0 }];
  const { contacts, unplaced } = contactsOf(list, places, held);
  const by = new Map(contacts.map((c) => [c.name, c]));
  assert.deepEqual([...by.keys()].sort(), ["Jane Smith", "Matt Wolf", "Teame Desta", "Tom Shirk"]);
  assert.deepEqual([by.get("Matt Wolf")!.linkedin, by.get("Matt Wolf")!.mailbox], ["https://www.linkedin.com/in/wolfmr", false]);
  assert.deepEqual([by.get("Teame Desta")!.phone, by.get("Teame Desta")!.mailbox], ["720-857-9402", true]);
  assert.deepEqual([by.get("Tom Shirk")!.profile, by.get("Tom Shirk")!.held?.person], ["cbc-erie", "person-t"]);
  assert.deepEqual(unplaced.map((r) => r.church), ["nowhere church"]);
});

test("names and emails", () => {
  assert.deepEqual(namesIn("Pastor John & Jane Smith"), ["John Smith", "Jane Smith"]);
  assert.ok(sameName("Rev. Michael Rapp", "Michael Rapp") && sameName("Jodi More", "Jodi Moore") && sameName("J. Smith", "John Smith"));
  assert.ok(!sameName("John Smith", "Jane Smith") && !sameName("Mark Lee", "Mark Leeds"));
  assert.ok(emailOf("will@allsoulsboulder.org", "Will Forsythe") && emailOf("jmoore@arvadacovenant.org", "Jodi Moore") && !emailOf("office@grace.org", "Al Bee"));
});

test("the list's Facebook, X and Instagram profiles are a person's own; rows marked inactive and office boxes are told apart", () => {
  const list = readList(["active\tsource\tname\twebsite\tlocation\tPastor\tContact\tfacebook\ttwitter\tinstagram",
    "1\tlist\tthe vail church\thttps://www.thevailchurch.com/\tVail\tCraig Smith\tcraig@thevailchurch.com\thttps://www.facebook.com/craig.smith.9/\thttp://twitter.com/csmith?lang=en\thttps://www.instagram.com/p/abc/",
    "0\tlist\tclosed church\t\tDenver\tAl Bee\tal@closed.org\t\t\t"].join("\n"));
  assert.equal(list.length, 1);
  assert.equal(list[0]!.facebook, "https://www.facebook.com/craig.smith.9");
  assert.equal(list[0]!.x, "https://x.com/csmith");
  assert.equal(list[0]!.instagram, undefined);
  assert.equal(socialOf("facebook", "https://www.facebook.com/groups/1234567/"), "");
  assert.ok(OFFICE.test("info@missionhills.org") && !OFFICE.test("pastor@grace.org") && !OFFICE.test("craig@thevailchurch.com"));
});

test("an organization's office email is a role mailbox of its own, never a person's address", async () => {
  const { officeBox } = await import("../src/church-contacts");
  assert.equal(officeBox("Office@CalvaryBible.com", "https://calvarybible.com/boulder"), "office@calvarybible.com");
  assert.equal(officeBox("connect@boulder.calvarybible.com", "https://www.calvarybible.com"), "connect@boulder.calvarybible.com");
  assert.equal(officeBox("tom.shirk@cbcderry.org", "https://calvarybible.com/boulder"), undefined);
  assert.equal(officeBox("tim@arvadaumc.org", "https://arvadaumc.org"), undefined);
  assert.equal(officeBox("info@arvadaumc.org", "https://other.org"), undefined);
  assert.equal(officeBox("sothoffices@gmail.com", ""), "sothoffices@gmail.com");
  assert.equal(officeBox("john.musil@gmail.com", "https://westgreeleybaptist.org"), undefined);
});
