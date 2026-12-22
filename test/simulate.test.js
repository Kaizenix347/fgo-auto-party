import test from "node:test";
import assert from "node:assert/strict";
import { createUnit, damagePerEnemy, simulate } from "../src/simulate.js";

const fx = (k, to, v, extra) => ({ k, to, v, ...extra });
const skill = (effects, cd = 5) => ({ name: "Skill", cd, fx: effects });
const record = (extra = {}) => ({
  no: 1,
  name: "Attacker",
  cls: "saber",
  atk: 10000,
  traits: [1],
  skills: [],
  passive: [],
  nps: [
    { card: "Buster", aoe: true, power: 300, gain: 0.5, hits: [50, 50], before: [], after: [] },
  ],
  ...extra,
});
const support = (skills, extra = {}) =>
  record({ no: 2, name: "Support", skills, nps: [], ...extra });
const rules = {
  classRelation: { saber: { lancer: 2, saber: 1 } },
  classAttack: { saber: 1 },
};
const waves = (hp, count = 3) =>
  Array.from({ length: 3 }, () => ({ count, cls: "any", hp }));
const run = (units, extra = {}) =>
  simulate({
    units,
    waves: waves(null),
    firing: [0, 0, 0],
    swap: null,
    mystic: null,
    rules,
    actions: [[], [], []],
    ...extra,
  });

test("an NP needs a full gauge", () => {
  const result = run([createUnit(record(), { charge: 80 })]);
  assert.equal(result.waves[0].short, 20);
  assert.equal(result.loops, false);
});

test("a targeted charge reaches only its target", () => {
  const units = [
    createUnit(record()),
    createUnit(support([skill([fx("np", "ptOne", 50)])])),
    createUnit(support([], { no: 3 })),
  ];
  const result = run(units, {
    actions: [[{ unit: 1, skill: 0, target: 2 }], [], []],
  });
  assert.equal(result.waves[0].short, 100);
});

test("an ally restriction is respected", () => {
  const units = [
    createUnit(record({ traits: [1] })),
    createUnit(support([skill([fx("np", "ptAll", 100, { need: [2] })])])),
  ];
  const result = run(units, { actions: [[{ unit: 1, skill: 0 }], [], []] });
  assert.equal(result.waves[0].short, 100);
});

test("Buster gives no refund and Arts refunds three times its gain per hit per enemy", () => {
  const arts = record();
  arts.nps = [{ ...arts.nps[0], card: "Arts" }];
  const refund = (unit) => run([createUnit(unit, { charge: 100 })]).waves[0].refund;
  assert.equal(refund(record()), 0);
  assert.equal(refund(arts), 9); // 0.5 x 3 x 2 hits x 3 enemies
});

test("a skill on cooldown cannot be used again, but cooldown reduction helps", () => {
  const units = (extra) => [
    createUnit(record({ skills: [skill([fx("np", "self", 100)], 4)] })),
    createUnit(support([skill([fx("cd", "ptOne", 2)], 8), ...extra])),
  ];
  const twice = [{ unit: 0, skill: 0 }];
  assert.throws(() => run(units([]), { actions: [twice, [], twice] }), /cooldown/);
  const helped = run(units([]), {
    actions: [[...twice, { unit: 1, skill: 0, target: 0 }], [], twice],
  });
  assert.equal(helped.waves[2].short, 0);
});

test("a one-turn buff is gone on the next wave", () => {
  const units = [
    createUnit(record({ skills: [skill([fx("atk", "self", 100, { turns: 1 })])] }), {
      charge: 100,
    }),
    createUnit(support([skill([fx("np", "ptOne", 100)])])),
  ];
  const { waves: w } = run(units, {
    actions: [[{ unit: 0, skill: 0 }], [{ unit: 1, skill: 0, target: 0 }], []],
  });
  assert.ok(Math.abs(w[0].damage / w[1].damage - 2) < 0.001);
});

test("damage follows the game's formula", () => {
  // 10000 ATK x 300% x 0.23 x 1.5 Buster x 0.9 lowest roll
  const unit = createUnit(record());
  assert.equal(Math.round(damagePerEnemy(unit, [], { cls: "any" }, rules)), 9315);
  assert.equal(Math.round(damagePerEnemy(unit, [], { cls: "lancer" }, rules)), 18630);
});

test("known HP decides whether a wave is cleared", () => {
  const units = [createUnit(record(), { charge: 100 })];
  assert.equal(run(units, { waves: waves(9000) }).waves[0].cleared, true);
  assert.equal(run(units, { waves: waves(10000) }).waves[0].cleared, false);
  assert.equal(run(units, { waves: waves(null) }).waves[0].cleared, null);
});

test("Order Change brings in a backline Servant and removes the other", () => {
  const units = [
    createUnit(record(), { charge: 100 }),
    createUnit(support([skill([fx("np", "ptOne", 100)])])),
    createUnit(support([], { no: 3 })),
    createUnit(support([skill([fx("np", "ptOne", 100)])], { no: 4 })),
  ];
  const swap = { wave: 1, out: 1, in: 3 };
  const ok = run(units, {
    swap,
    actions: [
      [],
      [{ unit: 1, skill: 0, target: 0 }],
      [{ unit: 3, skill: 0, target: 0 }],
    ],
  });
  assert.equal(ok.loops, true);
  assert.throws(
    () => run(units, { swap, actions: [[{ unit: 3, skill: 0, target: 0 }], [], []] }),
    /not on the field/,
  );
  assert.throws(
    () => run(units, { swap, actions: [[], [], [{ unit: 1, skill: 0, target: 0 }]] }),
    /not on the field/,
  );
});

test("a Servant who sacrifices themselves is replaced by the first backline member", () => {
  const doomed = record({ no: 5 });
  doomed.nps = [{ ...doomed.nps[0], after: [{ k: "leave", to: "self" }] }];
  const units = [
    createUnit(doomed, { charge: 100 }),
    createUnit(record(), { charge: 100 }),
    createUnit(support([])),
    createUnit(support([skill([fx("np", "ptOne", 100)])], { no: 4 })),
  ];
  const result = run(units, {
    firing: [0, 1, 1],
    actions: [[], [], [{ unit: 3, skill: 0, target: 1 }]],
  });
  assert.equal(result.loops, true);
  assert.throws(() => run(units, { firing: [0, 0, 1] }), /not on the field/);
});

test("a delayed drain lands before the next wave", () => {
  const units = [
    createUnit(record(), { charge: 100 }),
    createUnit(
      support([
        skill([
          fx("np", "ptOne", 50),
          { k: "late", to: "ptOne", fx: [fx("drain", "self", 20)] },
        ]),
        skill([fx("np", "ptOne", 100)]),
      ]),
    ),
  ];
  const use = (skillIndex) => ({ unit: 1, skill: skillIndex, target: 0 });
  // The gauge is emptied by the NP, so the drain cannot go below zero.
  const result = run(units, { actions: [[use(0)], [use(1)], []] });
  assert.equal(result.waves[1].short, 0);
});

test("the simulation does not change its inputs", () => {
  const units = [createUnit(record({ skills: [skill([fx("np", "self", 30)])] }), { charge: 80 })];
  const before = JSON.stringify(units);
  run(units, { actions: [[{ unit: 0, skill: 0 }], [], []] });
  assert.equal(JSON.stringify(units), before);
});

test("two NP damage boosts do not stack", () => {
  const unit = createUnit(record());
  const damage = (buffs) => damagePerEnemy(unit, buffs, { cls: "any" }, rules);
  const npd = { k: "npd", v: 30 };
  const boost = { k: "boost", v: 100 };
  assert.equal(damage([npd, boost, boost]), damage([npd, boost]));
  assert.ok(damage([npd, boost]) > damage([npd]));
});

const stun = (turns) => ({ k: "stun", to: "self", ...(turns && { turns }) });
const charger = (effects) => support([skill([fx("np", "ptOne", 100), ...effects])]);

test("a stunned Servant can neither act nor fire until it wears off", () => {
  const units = [
    createUnit(record({ skills: [skill([stun(1)]), skill([fx("atk", "self", 10)])] }), {
      charge: 100,
    }),
    createUnit(charger([])),
  ];
  const own = (n) => ({ unit: 0, skill: n });
  assert.throws(() => run(units, { actions: [[own(0)], [], []] }), /cannot act/);
  assert.throws(() => run(units, { actions: [[own(0), own(1)], [], []] }), /cannot act/);
});

test("a stun from an NP covers the next turn and then ends", () => {
  const sleepy = record({ skills: [skill([fx("atk", "self", 10)])] });
  sleepy.nps = [{ ...sleepy.nps[0], after: [stun(2)] }];
  const units = [
    createUnit(sleepy, { charge: 100 }),
    createUnit(record(), { charge: 100 }),
    createUnit(charger([])),
  ];
  const act = [{ unit: 0, skill: 0 }];
  assert.throws(() => run(units, { firing: [0, 1, 0], actions: [[], act, []] }), /cannot act/);
  const later = run(units, {
    firing: [0, 1, 0],
    actions: [[], [], [...act, { unit: 2, skill: 0, target: 0 }]],
  });
  assert.equal(later.waves[2].short, 0);
});

test("seals block only NPs or only skills", () => {
  const sealed = (k) => [
    createUnit(record({ skills: [skill([{ k, to: "self", turns: 1 }]), skill([])] }), {
      charge: 100,
    }),
  ];
  const both = [[{ unit: 0, skill: 0 }, { unit: 0, skill: 1 }], [], []];
  assert.throws(() => run(sealed("noNp"), { actions: both }), /cannot use an NP/);
  assert.throws(() => run(sealed("noSkill"), { actions: both }), /cannot use skills/);
  assert.equal(run(sealed("noSkill"), { actions: [both[0].slice(0, 1), [], []] }).waves[0].short, 0);
});

test("a buff that starts next turn is active next turn", () => {
  const delayed = { k: "late", to: "self", after: 1, fx: [fx("atk", "self", 100, { turns: 1 })] };
  const units = [
    createUnit(record({ skills: [skill([delayed])] }), { charge: 100 }),
    createUnit(charger([])),
  ];
  const { waves: w } = run(units, {
    actions: [[{ unit: 0, skill: 0 }], [{ unit: 1, skill: 0, target: 0 }], []],
  });
  assert.ok(Math.abs(w[1].damage / w[0].damage - 2) < 0.001);
  assert.ok(Math.abs(w[2].damage / w[0].damage - 1) < 0.001);
});

test("a Servant leaving at the end of a turn does not cost the next one their regen", () => {
  const goes = { k: "late", to: "self", after: 1, fx: [{ k: "leave", to: "self" }] };
  const units = [
    createUnit(support([skill([goes])])),
    createUnit(record({ passive: [fx("regen", "self", 100)] }), { charge: 100 }),
  ];
  const result = run(units, { firing: [1, 1, 1], actions: [[{ unit: 0, skill: 0 }], [], []] });
  assert.equal(result.waves[1].short, 0);
});

test("NPs that ignore defense still benefit from defense down", () => {
  const unit = createUnit(record());
  unit.np.pierce = true;
  const damage = (enemy) => damagePerEnemy(unit, [], { cls: "any" }, rules, enemy);
  assert.ok(Math.abs(damage([{ k: "def", v: 30 }]) / damage([]) - 1.3) < 0.001);
});
