import test from "node:test";
import assert from "node:assert/strict";
import { trimCE, trimEffects, trimServant } from "../scripts/trim.mjs";

const func = (funcType, funcTargetType, svals, extra = {}) => ({
  funcType,
  funcTargetType,
  funcTargetTeam: "player",
  functvals: [],
  buffs: [],
  svals,
  ...extra,
});
const buff = (type, extra = {}) => ({
  buffs: [{ type, ckSelfIndv: [], ckOpIndv: [], script: {}, ...extra }],
});
const levels = (from, to) =>
  Array.from({ length: 10 }, (_, i) => ({
    Rate: 1000,
    Value: from + ((to - from) * i) / 9,
  }));

test("charge keeps its target and level values as percentages", () => {
  const { fx } = trimEffects([func("gainNp", "ptOne", levels(3000, 5000))]);
  assert.equal(fx.length, 1);
  assert.equal(fx[0].k, "np");
  assert.equal(fx[0].to, "ptOne");
  assert.equal(fx[0].v[0], 30);
  assert.equal(fx[0].v[9], 50);
});

test("constant values collapse to one number", () => {
  const { fx } = trimEffects([func("gainNp", "ptAll", levels(2000, 2000))]);
  assert.equal(fx[0].v, 20);
});

test("enemy versions and chance effects are not counted", () => {
  const { fx, unread } = trimEffects([
    func("gainNp", "ptAll", levels(2000, 2000), { funcTargetTeam: "enemy" }),
    func("gainNp", "self", [{ Rate: 500, Value: 2000 }]),
  ]);
  assert.deepEqual(fx, []);
  assert.deepEqual(unread, ["gainNp (chance)"]);
});

test("card buffs keep their card, turns and ally restriction", () => {
  const { fx } = trimEffects([
    func("addStateShort", "ptAll", [{ Rate: 1000, Value: 300, Turn: 3, Count: -1 }], {
      functvals: [{ id: 2 }],
      ...buff("upCommandall", { ckSelfIndv: [{ id: 4001, name: "cardArts" }] }),
    }),
  ]);
  assert.deepEqual(fx, [
    { k: "card", to: "ptAll", v: 30, turns: 3, card: "Arts", need: [2] },
  ]);
});

test("damage against a trait is marked conditional", () => {
  const { fx } = trimEffects([
    func("addStateShort", "ptOne", [{ Rate: 1000, Value: 500, Turn: 3, Count: -1 }], {
      ...buff("upDamage", { ckOpIndv: [{ id: 303 }] }),
    }),
  ]);
  assert.equal(fx[0].vs, true);
});

test("delayed effects are resolved from the referenced skill", () => {
  const drain = { functions: [func("lossNp", "self", [{ Rate: 1000, Value: 2000 }])] };
  const { fx } = trimEffects(
    [
      func("addStateShort", "ptOne", [{ Rate: 5000, Turn: -1, Count: 1, Value: 7 }], {
        ...buff("selfturnendFunction"),
      }),
    ],
    new Map([[7, drain]]),
  );
  assert.deepEqual(fx, [
    { k: "late", to: "ptOne", fx: [{ k: "drain", to: "self", v: 20 }] },
  ]);
});

test("a servant keeps the newest version of each skill and every NP form", () => {
  const skill = (num, priority, value) => ({
    id: priority,
    num,
    name: `S${num}v${priority}`,
    priority,
    coolDown: [8, 6],
    functions: [func("gainNp", "self", [{ Rate: 1000, Value: value }])],
  });
  const np = (card, target, priority) => ({
    id: priority,
    num: 1,
    card,
    priority,
    npDistribution: [50, 50],
    npGain: { np: [50, 50] },
    functions: [func("damageNp", target, [{ Rate: 1000, Value: 3000 }], { funcTargetTeam: "playerAndEnemy" })],
  });
  const unit = trimServant({
    collectionNo: 9,
    name: "X",
    className: "lancer",
    rarity: 5,
    cost: 16,
    atkMax: 10000,
    attribute: "sky",
    traits: [{ id: 1 }],
    extraAssets: { faces: { ascension: { 1: "face.png" } } },
    skills: [skill(1, 1, 1000), skill(1, 2, 3000), skill(2, 1, 2000)],
    noblePhantasms: [np("1", "enemy", 101), np("2", "enemyAll", 101), np("2", "enemyAll", 102)],
    classPassive: [],
    appendPassive: [],
  });
  assert.deepEqual(unit.skills.map((s) => s.name), ["S1v2", "S2v1"]);
  assert.deepEqual(unit.nps.map((n) => [n.card, n.aoe]), [["Arts", false], ["Buster", true]]);
  assert.equal(unit.nps[1].gain, 0.5);
  assert.equal(unit.nps[1].hits.length, 2);
});

test("a CE keeps base and limit broken effects apart", () => {
  const ce = trimCE({
    collectionNo: 34,
    name: "Kaleidoscope",
    rarity: 5,
    cost: 12,
    extraAssets: { faces: { equip: { 1: "k.png" } } },
    skills: [
      { num: 1, condLimitCount: 0, functions: [func("gainNp", "self", [{ Rate: 1000, Value: 8000 }])] },
      { num: 1, condLimitCount: 4, functions: [func("gainNp", "self", [{ Rate: 1000, Value: 10000 }])] },
    ],
  });
  assert.equal(ce.fx[0].v, 80);
  assert.equal(ce.mlb[0].v, 100);
});

test("only the first option of a choice counts, and conditions are not assumed", () => {
  const charge = (Value, extra) => func("gainNp", "self", [{ Rate: 1000, Value, ...extra }]);
  const { fx, unread } = trimEffects([
    charge(1000, { ActSelectIndex: 0 }),
    charge(2000, { ActSelectIndex: 1 }),
    charge(3000, { StarHigher: 30 }),
    charge(4000, { ActSet: 1, ActSetWeight: 50 }),
  ]);
  assert.deepEqual(fx, [{ k: "np", to: "self", v: 10 }]);
  assert.deepEqual(unread, ["gainNp (condition)"]);
});

test("stuns and seals keep how long they last", () => {
  const state = (type) => ({
    ...func("addState", "self", [{ Rate: 5000, Turn: 2, Count: -1 }]),
    buffs: [{ type }],
  });
  const { fx } = trimEffects(["donotAct", "donotNoble", "donotSkill"].map(state));
  assert.deepEqual(fx, ["stun", "noNp", "noSkill"].map((k) => ({ k, to: "self", turns: 2 })));
});
