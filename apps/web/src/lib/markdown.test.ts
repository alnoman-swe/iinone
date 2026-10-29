import { test } from "node:test";
import assert from "node:assert/strict";

import { parseBlocks, parseSpans } from "./markdown.ts";

test("blank lines separate paragraphs", () => {
  const blocks = parseBlocks("First.\n\nSecond.");
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].kind, "paragraph");
});

test("consecutive lines join into one paragraph", () => {
  const blocks = parseBlocks("One\ntwo\nthree");
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0], {
    kind: "paragraph",
    spans: [{ kind: "text", text: "One two three" }],
  });
});

test("headings carry their level", () => {
  const blocks = parseBlocks("# One\n## Two\n### Three");
  assert.deepEqual(
    blocks.map((b) => (b.kind === "heading" ? b.level : null)),
    [1, 2, 3],
  );
});

test("bullets and numbers make separate lists", () => {
  const blocks = parseBlocks("- a\n- b\n\n1. first\n2. second");
  assert.equal(blocks.length, 2);
  assert.deepEqual(
    blocks.map((b) => b.kind === "list" && b.ordered),
    [false, true],
  );
  assert.equal(blocks[0].kind === "list" && blocks[0].items.length, 2);
});

test("switching list style starts a new list", () => {
  const blocks = parseBlocks("- a\n1. b");
  assert.equal(blocks.length, 2);
});

test("inline emphasis is parsed into typed spans", () => {
  assert.deepEqual(parseSpans("a **b** c *d* e `f`"), [
    { kind: "text", text: "a " },
    { kind: "bold", text: "b" },
    { kind: "text", text: " c " },
    { kind: "italic", text: "d" },
    { kind: "text", text: " e " },
    { kind: "code", text: "f" },
  ]);
});

test("markup in the source stays text, never structure", () => {
  const blocks = parseBlocks('<script>alert("x")</script>');
  assert.deepEqual(blocks, [
    { kind: "paragraph", spans: [{ kind: "text", text: '<script>alert("x")</script>' }] },
  ]);
});

test("empty input produces no blocks", () => {
  assert.deepEqual(parseBlocks("   \n\n  "), []);
  assert.deepEqual(parseBlocks(""), []);
});
