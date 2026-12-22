import test from "node:test";
import assert from "node:assert/strict";
import { ceSeeds, servantSeeds } from "../src/data.js";
import {
  createBackup,
  mergeCollection,
  parseBackup,
  readSaved,
  readSettings,
  resolveCollection,
  restoreBackup,
} from "../src/collection.js";

const sample = { servants: servantSeeds, ces: ceSeeds };
const saved = {
  ownedServants: [
    { id: "284", name: "Altria Caster", className: "Caster" },
    { id: "12", name: "Gilgamesh", className: "Archer" },
  ],
  coreServants: [{ id: "12", name: "Gilgamesh", className: "Archer" }],
  ceCounts: [{ id: "99999", name: "Unknown to sample", count: 2 }],
};

test("an unchanged offline save loses nothing", () => {
  const state = resolveCollection(saved, sample);
  assert.equal(state.hidden, 1);
  assert.deepEqual(mergeCollection(saved, sample, state), saved);
});

test("removing a visible Servant keeps hidden ones", () => {
  const state = resolveCollection(saved, sample);
  state.owned.clear();
  assert.deepEqual(mergeCollection(saved, sample, state).ownedServants, [
    saved.ownedServants[1],
  ]);
});

test("new picks are saved with a name and class", () => {
  const state = resolveCollection({}, sample);
  const morgan = servantSeeds.find((s) => s.name === "Morgan");
  const kaleidoscope = ceSeeds.find((c) => c.name === "Kaleidoscope");
  state.owned.add(morgan.id);
  state.ceCounts = { [kaleidoscope.id]: 1, [ceSeeds[1].id]: 0 };
  const merged = mergeCollection({}, sample, state);
  assert.deepEqual(merged.ownedServants, [
    { id: morgan.id, name: "Morgan", className: "Berserker" },
  ]);
  assert.deepEqual(merged.ceCounts, [
    { id: kaleidoscope.id, name: "Kaleidoscope", count: 1 },
  ]);
});

test("old formats still load", () => {
  const old = {
    ownedNames: ["Morgan"],
    coreNames: ["Morgan"],
    ceCounts: [["Kaleidoscope", 2]],
  };
  const { owned, core, ceCounts } = resolveCollection(old, sample);
  assert.equal(owned.size, 1);
  assert.equal(core.length, 1);
  assert.deepEqual(Object.values(ceCounts), [2]);
});

test("malformed entries are skipped", () => {
  const state = resolveCollection(
    { ownedServants: [null, 5, {}], ceCounts: [null, {}], coreServants: "x" },
    sample,
  );
  assert.equal(state.owned.size, 0);
  assert.equal(state.hidden, 0);
});

test("corrupt data is set aside", () => {
  const store = { "chaldea-party-lab:NA": "{broken" };
  const storage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => {
      store[k] = v;
    },
  };
  assert.deepEqual(readSaved(storage, "NA"), {});
  assert.equal(store["chaldea-party-lab:NA:corrupt"], "{broken");
});

test("friend defaults on, but a saved choice wins", () => {
  assert.equal(readSettings({}).friend, true);
  assert.equal(readSettings({ friend: false }).friend, false);
  assert.equal(readSettings({ goal: "<b>" }).goal, "balanced");
  assert.equal(readSettings({}).cost, 112);
});

test("a backup round-trips", () => {
  const storage = {
    getItem: (k) => (k.endsWith(":NA") ? JSON.stringify(saved) : null),
    setItem() {},
  };
  assert.deepEqual(parseBackup(createBackup(storage)), { NA: saved });
});

for (const text of [
  "not json",
  "null",
  "{}",
  '{"app":"chaldea-party-lab","version":2,"regions":{"NA":{}}}',
  '{"app":"chaldea-party-lab","version":1,"regions":{}}',
  '{"app":"chaldea-party-lab","version":1,"regions":{"NA":{"ownedServants":5}}}',
])
  test(`rejects backup: ${text}`, () =>
    assert.throws(() => parseBackup(text), /backup/i));

test("a failed restore puts every region back", () => {
  const store = { "chaldea-party-lab:NA": "old" };
  const storage = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => {
      if (k.endsWith(":JP")) throw new Error("full");
      store[k] = v;
    },
    removeItem: (k) => delete store[k],
  };
  assert.throws(() => restoreBackup(storage, { NA: saved, JP: saved }), /full/);
  assert.deepEqual(store, { "chaldea-party-lab:NA": "old" });
});

test("same-name Servants of another class stay separate offline", () => {
  const data = {
    ownedServants: [
      { id: "51", name: "Sakata Kintoki", className: "Berserker" },
      { id: "115", name: "Sakata Kintoki", className: "Rider" },
    ],
    coreServants: [],
    ceCounts: [],
  };
  const state = resolveCollection(data, sample);
  assert.equal(state.owned.size, 1);
  assert.equal(state.hidden, 1);
  assert.deepEqual(mergeCollection(data, sample, state), data);

  const riderOnly = { ownedServants: [data.ownedServants[1]] };
  assert.equal(resolveCollection(riderOnly, sample).owned.size, 0);
});

test("entries sharing one sample unit are all kept", () => {
  const data = {
    ownedServants: [
      { id: "a", name: "Morgan", className: "Berserker" },
      { id: "b", name: "Morgan", className: "Berserker" },
    ],
    coreServants: [],
    ceCounts: [
      { id: "c", name: "Kaleidoscope", count: 1 },
      { id: "d", name: "Kaleidoscope", count: 3 },
    ],
  };
  const state = resolveCollection(data, sample);
  assert.deepEqual(mergeCollection(data, sample, state), data);
  state.owned.clear();
  assert.deepEqual(mergeCollection(data, sample, state).ownedServants, []);
});

for (const region of [{}, { foo: 1 }, { ownedServants: [5, null, {}] }])
  test(`rejects damaged region: ${JSON.stringify(region)}`, () => {
    const text = JSON.stringify({
      app: "chaldea-party-lab",
      version: 1,
      regions: { NA: region },
    });
    assert.throws(() => parseBackup(text), /damaged/);
  });
