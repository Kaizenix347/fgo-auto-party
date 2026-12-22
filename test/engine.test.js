import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareCatalog } from "../src/data.js";
import { suggest } from "../src/engine.js";

const catalog = prepareCatalog(
  JSON.parse(readFileSync(new URL("../src/data/NA.json", import.meta.url))),
);
const { servants, rules } = catalog;
const id = (name) => servants.find((s) => s.name === name).id;
const ce = (name, quantity = 1) => ({
  ...catalog.ces.find((c) => c.name === name),
  quantity,
  mlb: false,
});
const heracles = id("Heracles");
const arash = id("Arash");
const mash = id("Mash Kyrielight");
const waver = id("Zhuge Liang (Lord El-Melloi II)");
const castoria = id("Altria Caster");
const jason = id("Jason");
const bride = id("Nero Claudius (Bride)");
const run = (extra) =>
  suggest({
    servants,
    rules,
    ces: [],
    owned: new Set([heracles, waver, mash]),
    core: [],
    excluded: [],
    details: {},
    friend: false,
    goal: "boss",
    enemy: "any",
    costLimit: 115,
    ...extra,
  });
const ids = (party) => [...party.front, ...party.back].map((s) => s.id);

test("core Servants stay in front and unowned ones never appear", () => {
  const { results } = run({ core: [heracles] });
  for (const party of results) {
    assert.ok(party.front.some((s) => s.id === heracles));
    assert.ok(ids(party).every((x) => [heracles, waver, mash].includes(x)));
  }
});

test("no core is needed", () => {
  assert.equal(run().results[0].front.length, 3);
});

test("an unowned core needs the friend slot", () => {
  assert.match(run({ core: [castoria] }).error, /friend support/);
  const { results } = run({ core: [castoria], friend: true });
  assert.ok(results.every((p) => p.front[p.friendSlot].id === castoria));
});

test("a friend may be a copy of an owned support, free of cost and CE", () => {
  const { results } = run({
    owned: new Set([heracles, waver]),
    core: [heracles, waver],
    ces: [ce("Kaleidoscope")],
    friend: true,
  });
  for (const party of results) {
    assert.equal(party.ces[party.friendSlot], null);
    const own = party.front.filter((_, i) => i !== party.friendSlot);
    assert.equal(party.cost, own.reduce((n, s) => n + s.cost, 0) + 12);
  }
});

test("a CE copy is used once and goes to the attacker", () => {
  const { results } = run({ core: [heracles], ces: [ce("The Black Grail")] });
  const [best] = results;
  const slots = best.ces.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  assert.equal(slots.length, 1);
  assert.equal(best.front[slots[0]].id, heracles);
});

test("a Servant is never duplicated without a friend", () => {
  for (const party of run().results)
    assert.equal(new Set(ids(party)).size, ids(party).length);
});

test("expensive Servants never hide a valid party", () => {
  const fives = servants.filter((s) => s.rarity === 5).map((s) => s.id);
  for (const costLimit of [12, 25]) {
    const { results, error } = run({
      owned: new Set([arash, jason, mash, ...fives]),
      core: [arash],
      costLimit,
    });
    assert.equal(error, undefined);
    assert.ok(results.every((p) => p.cost <= costLimit));
  }
});

test("class advantage counts for extra classes too", () => {
  const score = (cls, enemy) => {
    const attacker = servants.find(
      (s) => s.record.cls === cls && s.record.nps.some((np) => np.power),
    );
    const owned = new Set([attacker.id, waver, mash]);
    return run({ owned, core: [attacker.id], enemy }).results[0].score;
  };
  assert.ok(score("saber", "lancer") > score("saber", "archer"));
  assert.ok(score("moonCancer", "avenger") > score("moonCancer", "ruler"));
});

test("reasons tell a friend apart from the player's own copy", () => {
  const { results } = run({
    owned: new Set([bride, castoria]),
    core: [bride, castoria],
    friend: true,
    // Castoria is then the only support a friend can offer.
    servants: servants.filter((s) => [bride, castoria].includes(s.id)),
  });
  const doubled = results.find((p) => p.front.filter((s) => s.id === castoria).length === 2);
  assert.ok(doubled);
  assert.match(doubled.reasons.join(" "), /Altria Caster and Altria Caster \(friend\)/);
});

test("survival prefers protection", () => {
  const owned = new Set([heracles, arash, jason, mash, castoria, id("Jeanne d'Arc")]);
  const front = run({ owned, goal: "survival" }).results[0].front.map((s) => s.name);
  assert.ok(front.includes("Jeanne d'Arc") || front.includes("Mash Kyrielight"));
});

test("excluded Servants do not appear", () => {
  const { results } = run({ excluded: [mash], owned: new Set([heracles, waver, mash, arash]) });
  assert.ok(results.every((p) => !ids(p).includes(mash)));
});

test("a full roster is ranked quickly", () => {
  // CPU time, so other programs running do not affect the result.
  const started = process.cpuUsage();
  const { results } = run({ owned: new Set(servants.map((s) => s.id)), friend: true });
  assert.equal(results.length, 3);
  assert.ok(process.cpuUsage(started).user / 1000 < 8000);
});

const spoken = (party) => Number(party.reasons.join(" ").match(/about (\d+)k/)[1]);

test("support skill levels change the estimate, but never a friend's", () => {
  const koyan = id("Koyanskaya of Light");
  const low = { [koyan]: { np: 1, levels: [1, 1, 1] } };
  const mine = { owned: new Set([heracles, koyan, mash]), core: [heracles, koyan] };
  assert.ok(spoken(run({ ...mine, details: low }).results[0]) < spoken(run(mine).results[0]));
  const theirs = { owned: new Set([heracles, mash]), core: [heracles, koyan], friend: true };
  assert.equal(
    spoken(run({ ...theirs, details: low }).results[0]),
    spoken(run(theirs).results[0]),
  );
});

test("a buff for other allies does not raise the caster's own damage", () => {
  const ishtar = servants.find((s) => s.name === "Space Ishtar");
  const strip = (s) => ({
    ...s,
    record: {
      ...s.record,
      skills: s.record.skills.map((k) => ({
        ...k,
        fx: k.fx.filter((e) => !["ptOther", "ptOneOther"].includes(e.to)),
      })),
    },
  });
  const others = servants.filter((s) => [arash, mash].includes(s.id));
  const estimate = (unit) =>
    spoken(
      run({
        servants: [unit, ...others],
        owned: new Set([unit.id, arash, mash]),
        core: [unit.id],
      }).results[0],
    );
  assert.equal(estimate(ishtar), estimate(strip(ishtar)));
});
