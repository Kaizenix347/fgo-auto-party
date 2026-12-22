import test from "node:test";
import assert from "node:assert/strict";
import { decodeTeam, encodeTeam, readTeam } from "../src/team.js";

const team = readTeam({
  region: "NA",
  goal: "farming",
  verdict: "loops",
  cost: 60,
  front: [{ no: 312, ce: { no: 48, mlb: true } }, { no: 314 }, { no: 316, friend: true }],
  back: [{ no: 316 }],
  swap: { wave: 1, out: 1, in: 3 },
  waves: [{ unit: 0, short: 0, damage: 5, actions: [{ unit: 1, target: 0, name: "Diatrekhōn" }] }],
});

test("a team link round-trips", () => {
  assert.deepEqual(decodeTeam(encodeTeam(team)), team);
});

test("damaged links are refused", () => {
  assert.throws(() => decodeTeam("%%%"), /damaged/);
  assert.throws(() => decodeTeam(encodeTeam({ front: [] })), /does not contain/);
  assert.throws(() => decodeTeam(btoa("null")), /does not contain/);
});

test("a link cannot smuggle in unexpected values", () => {
  const read = readTeam({
    region: "<b>",
    verdict: "x",
    cost: "<img>",
    front: [{ no: "<script>" }, null],
    waves: [{ unit: 99, actions: [{ unit: "__proto__", target: -1, name: "x".repeat(999) }] }],
  });
  assert.equal(read.region, "NA");
  assert.equal(read.cost, 0);
  assert.equal(read.front[0].no, 0);
  assert.equal(read.waves[0].unit, undefined);
  assert.equal(read.waves[0].actions[0].unit, undefined);
  assert.equal(read.waves[0].actions[0].name.length, 80);
});
