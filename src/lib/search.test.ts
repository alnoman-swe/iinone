import { test } from "node:test";
import assert from "node:assert/strict";

import { DESTINATIONS, normalise, rank, score, type Hit } from "./search.ts";

const hit = (o: Partial<Hit> = {}): Hit => ({
  id: "h1",
  kind: "CLIENT",
  title: "Acme Foods",
  detail: "",
  href: "/clients/1",
  ...o,
});

test("normalising folds case and the separators a reference is typed with", () => {
  assert.equal(normalise("GRS-0042"), "grs 0042");
  assert.equal(normalise("  Acme   Foods "), "acme foods");
  assert.equal(normalise("ISO/IEC_27001"), "iso iec 27001");
});

test("an exact match beats a prefix, which beats a word start, which beats a substring", () => {
  const exact = score("acme", "acme");
  const prefix = score("acme foods", "acme");
  const word = score("the acme group", "acme");
  const inside = score("supacme ltd", "acme");

  assert.ok(exact > prefix, "exact over prefix");
  assert.ok(prefix > word, "prefix over word start");
  assert.ok(word > inside, "word start over substring");
  assert.equal(score("nothing", "acme"), 0);
});

test("a shorter prefix match outranks a longer one", () => {
  // Typing "acme" should land on "Acme Ltd" before "Acme International Holdings".
  assert.ok(score("acme ltd", "acme") > score("acme international holdings", "acme"));
});

test("a reference is findable however the hyphen is typed", () => {
  const rows = [hit({ kind: "CYCLE", title: "GRS-0042", href: "/cycles/x" })];
  for (const q of ["GRS-0042", "grs0042", "grs 0042", "0042"])
    assert.equal(rank(rows, q).length, 1, `failed on ${q}`);
});

test("at equal match strength a record outranks a page", () => {
  const rows = [
    hit({ id: "page", kind: "PAGE", title: "Receivables", href: "/invoices" }),
    hit({ id: "record", kind: "CLIENT", title: "Receivables Ltd", href: "/clients/9" }),
  ];
  // Both are prefix matches on "receivab"; the bias is what separates them.
  assert.equal(rank(rows, "receivab")[0].id, "record");
});

test("but an exact match wins regardless of kind", () => {
  // Typing a page's name exactly should go to that page, not to a client who
  // happens to be called something starting with it.
  const rows = [
    hit({ id: "page", kind: "PAGE", title: "Clients", href: "/clients" }),
    hit({ id: "record", kind: "CLIENT", title: "Clients Co-operative", href: "/clients/9" }),
  ];
  assert.equal(rank(rows, "clients")[0].id, "page");
});

test("the title matters more than the detail line", () => {
  const rows = [
    hit({ id: "in-detail", title: "Nordwind GmbH", detail: "Acme Foods parent" }),
    hit({ id: "in-title", title: "Acme Foods" }),
  ];
  assert.equal(rank(rows, "acme")[0].id, "in-title");
});

test("hidden keywords match but never outrank a real title", () => {
  const rows = [
    hit({ id: "kw", title: "Templates", kind: "PAGE", keywords: "forms schema builder" }),
    hit({ id: "real", title: "Forms Direct Ltd" }),
  ];
  const found = rank(rows, "forms");
  assert.equal(found.length, 2);
  assert.equal(found[0].id, "real");
});

test("an empty query returns nothing rather than everything", () => {
  assert.deepEqual(rank(DESTINATIONS, ""), []);
  assert.deepEqual(rank(DESTINATIONS, "   "), []);
});

test("results are capped", () => {
  const many = Array.from({ length: 50 }, (_, i) => hit({ id: `h${i}`, title: `Acme ${i}` }));
  assert.equal(rank(many, "acme").length, 12);
  assert.equal(rank(many, "acme", 3).length, 3);
});

test("every shipped destination is reachable by its own name", () => {
  for (const d of DESTINATIONS) {
    const found = rank(DESTINATIONS, d.title, 50);
    assert.ok(
      found.some((f) => f.id === d.id),
      `${d.title} is not findable`,
    );
  }
});
