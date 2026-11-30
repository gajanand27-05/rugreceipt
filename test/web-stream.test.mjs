import { test } from "node:test";
import assert from "node:assert/strict";
import { toLine, makeLineReader, fetchErrorMessage } from "../lib/web/stream.mjs";

test("toLine: one JSON object + newline", () => {
  assert.equal(toLine({ type: "row", row: { id: "a" } }), '{"type":"row","row":{"id":"a"}}\n');
});

test("makeLineReader: handles lines split across chunks and several lines per chunk", () => {
  const got = [];
  const feed = makeLineReader((m) => got.push(m));
  feed('{"a":1}\n{"b"');
  feed(':2}\n\n{"c":3}');
  assert.deepEqual(got, [{ a: 1 }, { b: 2 }]);   // {"c":3} has no newline yet
  feed("\n");
  assert.deepEqual(got, [{ a: 1 }, { b: 2 }, { c: 3 }]);
});

test("fetchErrorMessage: before the response arrived, nothing new was started", () => {
  assert.match(fetchErrorMessage(false), /nothing new was started/i);
});
test("fetchErrorMessage: after the response arrived, some checks may have been paid", () => {
  const m = fetchErrorMessage(true);
  assert.match(m, /connection dropped/i);
  assert.match(m, /may have been paid/i);
  assert.match(m, /report was still saved/i);
});

// ?format=json on /api/check: one JSON object instead of a stream (for agents whose HTTP tool can't read NDJSON).
import { finalMessage } from "../lib/web/stream.mjs";
const streamOf = (...lines) => new Response(lines.join("")).body;

test("finalMessage: returns the last line (the done message with the report), not the progress rows", async () => {
  const got = await finalMessage(streamOf(toLine({ type: "row", row: { id: "a" } }), toLine({ type: "done", id: "abc", report: { verdict: "LIST" } })));
  assert.deepEqual(got, { type: "done", id: "abc", report: { verdict: "LIST" } });
});
test("finalMessage: a refusal comes back as the error message with charged: false", async () => {
  const got = await finalMessage(streamOf(toLine({ type: "error", message: "That is not a token address. Nothing was charged.", charged: false })));
  assert.equal(got.type, "error");
  assert.equal(got.charged, false);
});
test("finalMessage: an empty stream is an error that does not claim nothing was paid", async () => {
  const got = await finalMessage(streamOf());
  assert.equal(got.type, "error");
  assert.equal(got.charged, null);
});
