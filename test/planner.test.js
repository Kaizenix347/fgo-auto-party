import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planFarming } from "../src/planner.js";
import { createUnit, simulate } from "../src/simulate.js";

const data = JSON.parse(readFileSync(new URL("../src/data/NA.json", import.meta.url)));
const find = (name, cls) =>
  data.servants.find((s) => s.name === name && (!cls || s.cls === cls)).no;
const ce = (name) => data.ces.find((c) => c.name === name).no;
const id = {
  castoria: find("Altria Caster", "caster"),
  koyanskaya: find("Koyanskaya of Light"),
  oberon: find("Oberon"),
  ishtar: find("Space Ishtar"),
  melusine: find("Mélusine"),
  arash: find("Arash"),
  waver: find("Zhuge Liang (Lord El-Melloi II)"),
};
const ORDER_CHANGE = 20;
const plan = (extra) =>
  planFarming({
    data,
    owned: [],
    core: [],
    excluded: [],
    ces: [],
    details: {},
    friend: false,
    mysticCode: ORDER_CHANGE,
    costLimit: 115,
    waves: [3, 3, 3].map((count) => ({ count, cls: "any", hp: null })),
    ...extra,
  });
const kaleidoscope = { no: ce("Kaleidoscope"), count: 1, mlb: false };
const members = (party) => [...party.front, ...party.back].map((m) => m.no);

test("Mélusine loops with two Koyanskaya and Oberon", () => {
  const { results } = plan({
    owned: [id.melusine, id.koyanskaya, id.oberon],
    core: [id.melusine],
    ces: [kaleidoscope],
    friend: true,
  });
  const [best] = results;
  assert.equal(best.verdict, "loops");
  assert.deepEqual(best.waves.map((w) => w.short), [0, 0, 0]);
  assert.ok(members(best).includes(id.koyanskaya));
});

test("Space Ishtar loops with Castoria and a friend", () => {
  const { results } = plan({
    owned: [id.ishtar, id.castoria],
    core: [id.ishtar],
    ces: [kaleidoscope],
    friend: true,
  });
  assert.equal(results[0].verdict, "loops");
  const doubled = results.some(
    (r) => members(r).filter((no) => no === id.castoria).length === 2,
  );
  assert.ok(doubled, "double Castoria is offered");
});

test("an attacker without support is reported short on NP", () => {
  const { results } = plan({ owned: [id.ishtar] });
  assert.equal(results[0].verdict, "np");
  assert.ok(results[0].waves.some((w) => w.short > 0));
});

test("every plan replays to the same result", () => {
  const owned = [id.ishtar, id.castoria, id.arash, id.oberon];
  const { results } = plan({ owned, ces: [kaleidoscope], friend: true });
  assert.ok(results.length > 0);
  for (const party of results) {
    const replay = simulate(party.replay);
    assert.deepEqual(replay.waves.map((w) => w.short), party.waves.map((w) => w.short));
  }
});

test("ownership, cost and friend rules hold", () => {
  const owned = [id.melusine, id.koyanskaya, id.arash, id.waver];
  for (const costLimit of [45, 115]) {
    const { results } = plan({ owned, ces: [kaleidoscope], friend: true, costLimit });
    for (const party of results) {
      const all = [...party.front, ...party.back];
      const own = all.filter((m) => !m.friend).map((m) => m.no);
      assert.ok(party.cost <= costLimit);
      assert.ok(all.length - own.length <= 1);
      assert.equal(new Set(own).size, own.length);
      assert.ok(own.every((no) => owned.includes(no)));
      assert.ok(own.length <= 5);
      assert.ok(all.filter((m) => m.ce?.no === kaleidoscope.no && !m.friend).length <= 1);
    }
  }
});

test("excluded Servants never appear, as own or friend", () => {
  const { results } = plan({
    owned: Object.values(id),
    excluded: [id.oberon],
    friend: true,
  });
  assert.ok(results.every((r) => !members(r).includes(id.oberon)));
});

test("known HP separates clearing from falling short", () => {
  const owned = [id.melusine, id.koyanskaya, id.oberon];
  const at = (hp) =>
    plan({
      owned,
      core: [id.melusine],
      ces: [kaleidoscope],
      friend: true,
      waves: [1, 2, 3].map(() => ({ count: 3, cls: "any", hp })),
    }).results[0].verdict;
  assert.equal(at(1000), "clears");
  assert.equal(at(100000000), "damage");
});

test("single-target NPs are not used against groups", () => {
  const heracles = find("Heracles");
  assert.match(plan({ owned: [heracles], core: [heracles] }).error, /hits all enemies/);
});

test("an unowned core needs the friend slot", () => {
  assert.match(plan({ owned: [id.castoria], core: [id.ishtar] }).error, /friend/);
  const { results } = plan({ owned: [id.castoria], core: [id.ishtar], friend: true });
  assert.ok(results[0].front.some((m) => m.no === id.ishtar && m.friend));
});

test("a full roster is planned quickly", () => {
  // CPU time, so other programs running do not affect the result.
  const started = process.cpuUsage();
  const { results } = plan({
    owned: data.servants.map((s) => s.no),
    ces: data.ces.slice(0, 400).map((c) => ({ no: c.no, count: 1, mlb: false })),
    friend: true,
  });
  assert.ok(results.length === 3);
  assert.ok(process.cpuUsage(started).user / 1000 < 8000);
});

test("Servants who stun themselves or seal skills do not break planning", (t) => {
  // The planner warns when it has to skip a party it could not play.
  const warn = t.mock.method(console, "warn", () => {});
  for (const name of ["Passionlip", "Charlemagne", "Tristan", "Cnoc na Riabh Yaraändoo", "Jinako Carigiri", "Tamamo Cat"]) {
    const no = find(name);
    const { results } = plan({ owned: [no, id.ishtar, id.waver], core: [no], friend: true });
    assert.ok(results?.length, name);
    for (const r of results) simulate(r.replay);
  }
  assert.equal(warn.mock.callCount(), 0);
});

test("a full field is used when enough Servants are owned", () => {
  const { results } = plan({
    owned: [id.arash, find("Heracles"), find("Sasaki Kojirou"), find("Medusa", "rider")],
    core: [id.arash],
  });
  for (const r of results) assert.equal(r.front.length, 3);
});
