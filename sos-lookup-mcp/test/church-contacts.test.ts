import assert from "node:assert/strict";
import test from "node:test";
import { contactsOf, emailOf, namesIn, readList, sameName, type Held, type Place } from "../src/church-contacts";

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
