import { test } from "node:test";
import assert from "node:assert/strict";

import {
  APPLICATION_FORM,
  completeness,
  missingFields,
  sectionProgress,
  visible,
  visibleFields,
  moveField,
  moveItem,
  type Field,
  type FormSchema,
} from "./forms.ts";

const field = (o: Partial<Field> = {}): Field => ({
  id: "f",
  label: "F",
  type: "text",
  ...o,
});

test("an unconditional field is always visible", () => {
  assert.equal(visible(field(), {}), true);
});

test("a conditional field appears only on a matching value", () => {
  const f = field({ visibleWhen: { field: "previouslyCertified", in: ["Yes"] } });
  assert.equal(visible(f, { previouslyCertified: "No" }), false);
  assert.equal(visible(f, { previouslyCertified: "Yes" }), true);
  assert.equal(visible(f, {}), false);
});

test("a multiselect matches if any selected value matches", () => {
  const f = field({ visibleWhen: { field: "standards", in: ["ISO27001"] } });
  assert.equal(visible(f, { standards: ["ISO9001", "ISO27001"] }), true);
  assert.equal(visible(f, { standards: ["ISO9001"] }), false);
});

test("hidden required fields never count as missing", () => {
  const base = { standards: ["ISO9001"] };
  const missing = missingFields(APPLICATION_FORM, base).map((f) => f.id);
  assert.ok(!missing.includes("haccpStudies"));
  assert.ok(!missing.includes("ismsScope"));
  assert.ok(missing.includes("legalName"));
});

test("selecting a scheme pulls in its own required questions", () => {
  const before = missingFields(APPLICATION_FORM, { standards: ["ISO9001"] }).length;
  const after = missingFields(APPLICATION_FORM, { standards: ["ISO9001", "ISO22000"] }).length;
  assert.equal(after, before + 2); // haccpStudies + foodCategories
});

test("answering Yes reveals the follow-up questions", () => {
  const no = visibleFields(APPLICATION_FORM, { previouslyCertified: "No" }).map((f) => f.id);
  const yes = visibleFields(APPLICATION_FORM, { previouslyCertified: "Yes" }).map((f) => f.id);
  assert.ok(!no.includes("previousCB"));
  assert.ok(yes.includes("previousCB"));
  assert.ok(yes.includes("transferReason"));
});

test("completeness is zero on an empty form and 100 when every visible required field is answered", () => {
  assert.equal(completeness(APPLICATION_FORM, {}), 0);

  const data: Record<string, unknown> = { standards: ["ISO9001"] };
  for (const f of visibleFields(APPLICATION_FORM, data)) {
    if (f.required) data[f.id] = f.type === "boolean" ? true : f.type === "number" ? 1 : "x";
  }
  assert.equal(completeness(APPLICATION_FORM, data), 100);
  assert.deepEqual(missingFields(APPLICATION_FORM, data), []);
});

test("section progress counts only visible required fields", () => {
  const rows = sectionProgress(APPLICATION_FORM, { standards: ["ISO9001"] });
  const scheme = rows.find((r) => r.id === "scheme");
  assert.equal(scheme!.total, 0);
  assert.equal(scheme!.complete, true);
});

test("every field id in the schema is unique", () => {
  const ids = APPLICATION_FORM.sections.flatMap((s) => s.fields.map((f) => f.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("every conditional field points at a field that exists", () => {
  const ids = new Set(APPLICATION_FORM.sections.flatMap((s) => s.fields.map((f) => f.id)));
  for (const s of APPLICATION_FORM.sections) {
    for (const f of s.fields) {
      if (f.visibleWhen) assert.ok(ids.has(f.visibleWhen.field), `${f.id} -> ${f.visibleWhen.field}`);
    }
  }
});

const moving: FormSchema = {
  version: "1",
  title: "t",
  sections: [
    { id: "a", title: "A", fields: [{ id: "a1", label: "", type: "text" }, { id: "a2", label: "", type: "text" }] },
    { id: "b", title: "B", fields: [{ id: "b1", label: "", type: "text" }] },
  ],
};
const ids = (s: FormSchema) => s.sections.map((x) => x.fields.map((f) => f.id).join(","));

test("moveItem reorders without touching the original or stepping off the ends", () => {
  const list = [1, 2, 3];
  assert.deepEqual(moveItem(list, 0, 2), [2, 3, 1]);
  assert.deepEqual(list, [1, 2, 3]);
  assert.equal(moveItem(list, 0, -1), list);
  assert.equal(moveItem(list, 2, 3), list);
});

test("moveField moves within a section, across sections, and to the end by default", () => {
  assert.deepEqual(ids(moveField(moving, "a2", "a", 0)), ["a2,a1", "b1"]);
  assert.deepEqual(ids(moveField(moving, "a1", "b", 0)), ["a2", "a1,b1"]);
  assert.deepEqual(ids(moveField(moving, "a1", "b")), ["a2", "b1,a1"]);
  // Dropping after itself in the same list: the index is against the list with it removed.
  assert.deepEqual(ids(moveField(moving, "a1", "a", 1)), ["a2,a1", "b1"]);
  assert.equal(moveField(moving, "zz", "a"), moving);
  assert.equal(moveField(moving, "a1", "zz"), moving);
  assert.deepEqual(ids(moving), ["a1,a2", "b1"]);
});
