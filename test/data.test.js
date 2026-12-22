import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NICKNAMES, matches, prepareCatalog } from "../src/data.js";

const load = (region) =>
  prepareCatalog(
    JSON.parse(readFileSync(new URL(`../src/data/${region}.json`, import.meta.url))),
  );
const na = load("NA");
const jp = load("JP");

test("costs come from the game", () => {
  const cost = (list, name) => list.find((x) => x.name === name).cost;
  assert.equal(cost(na.servants, "Mash Kyrielight"), 0);
  assert.equal(cost(na.servants, "Arash"), 3);
  assert.equal(cost(na.ces, "Kaleidoscope"), 12);
});

test("every Servant and CE has what the app needs", () => {
  for (const { servants, ces } of [na, jp]) {
    assert.ok(servants.length > 400);
    for (const s of servants) {
      assert.ok(s.id && s.name && s.className && Number.isFinite(s.cost), s.name);
      assert.equal(s.record.skills.length >= 1 && s.record.nps.length >= 1, true, s.name);
    }
    for (const c of ces) assert.ok(c.id && c.name && Number.isFinite(c.cost));
    assert.equal(new Set(servants.map((s) => s.id)).size, servants.length);
  }
});

test("search finds names without accents, classes and nicknames", () => {
  const search = (text) => na.servants.filter((s) => matches(s, text)).map((s) => s.name);
  assert.ok(search("melusine").includes("Mélusine"));
  assert.ok(search("castoria").includes("Altria Caster"));
  assert.ok(search("koyan").includes("Koyanskaya of Light"));
  assert.ok(search("moon cancer").length > 0);
  assert.deepEqual(search("zzzz"), []);
});

test("every nickname points at a real Servant", () => {
  const names = new Set([...na.servants, ...jp.servants].map((s) => s.name));
  assert.deepEqual(Object.keys(NICKNAMES).filter((n) => !names.has(n)), []);
});

test("Japanese text searches Japanese names instead of matching everything", () => {
  const found = jp.ces.filter((c) => matches(c, "礼装"));
  assert.ok(found.length < jp.ces.length / 10);
  assert.ok(found.every((c) => c.name.normalize("NFKD").includes("礼装")));
});
