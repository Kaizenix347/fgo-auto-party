import test from "node:test";
import assert from "node:assert/strict";
import { suggest } from "../src/engine.js";
import { normalizeServant, normalizeCE } from "../src/data.js";

const servants = [
  {
    id: "damage",
    name: "Damage",
    className: "Saber",
    rarity: 5,
    cost: 16,
    card: "Arts",
    role: "damage",
    tags: ["single"],
  },
  {
    id: "support",
    name: "Support",
    className: "Caster",
    rarity: 5,
    cost: 16,
    card: "Arts",
    role: "support",
    tags: ["arts", "charge"],
  },
  {
    id: "other",
    name: "Other",
    className: "Rider",
    rarity: 2,
    cost: 4,
    card: "Quick",
    role: "flex",
    tags: [],
  },
  {
    id: "friend",
    name: "Friend",
    className: "Caster",
    rarity: 5,
    cost: 16,
    card: "Arts",
    role: "support",
    tags: ["arts", "charge"],
  },
];
const ces = [{ id: "ce", name: "CE", cost: 12, tags: ["arts"], quantity: 1 }];
const base = {
  servants,
  ces,
  owned: new Set(["damage", "support", "other"]),
  core: ["damage"],
  friend: false,
  goal: "boss",
  enemy: "any",
  costLimit: 112,
};

test("keeps the selected core and never adds unowned units without friend support", () => {
  const { results } = suggest(base);
  assert.ok(results.length > 0);
  for (const party of results) {
    assert.ok(party.front.some((unit) => unit.id === "damage"));
    assert.ok(!party.front.some((unit) => unit.id === "friend"));
    assert.ok(party.cost <= 112);
  }
});

test("an unowned core needs the friend support slot", () => {
  const input = { ...base, core: ["friend"] };
  assert.match(suggest(input).error, /friend support/);
  const { results } = suggest({ ...input, friend: true });
  assert.ok(
    results.every((party) => party.front[party.friendSlot].id === "friend"),
  );
});

test("one owned CE copy is assigned no more than once", () => {
  const { results } = suggest(base);
  assert.ok(
    results.every(
      (party) => party.ces.filter((ce) => ce?.id === "ce").length <= 1,
    ),
  );
  const best = results[0];
  const damageSlot = best.front.findIndex((unit) => unit.id === "damage");
  assert.equal(best.ces[damageSlot]?.id, "ce");
});

test("a low cost limit can leave backline slots empty", () => {
  const { results } = suggest({ ...base, costLimit: 36 });
  assert.ok(results.length > 0);
  assert.ok(results.every((party) => party.cost <= 36));
});

test("a friend support uses no player cost or owned CE", () => {
  const { results } = suggest({
    ...base,
    owned: new Set(["damage", "other"]),
    core: ["friend"],
    friend: true,
    costLimit: 20,
  });

  assert.ok(results.length > 0);
  const { friendSlot } = results[0];
  assert.equal(results[0].front[friendSlot].id, "friend");
  assert.equal(results[0].ces[friendSlot], null);
  assert.ok(results[0].cost <= 20);
});

test("the documented Arts farming example picks both supports", () => {
  const catalog = [
    {
      collectionNo: 284,
      name: "Altria Caster",
      className: "caster",
      rarity: 5,
    },
    {
      collectionNo: 268,
      name: "Space Ishtar",
      className: "avenger",
      rarity: 5,
    },
    {
      collectionNo: 37,
      name: "Zhuge Liang (Lord El-Melloi II)",
      className: "caster",
      rarity: 5,
    },
  ].map((s) => normalizeServant(s));
  const kaleidoscope = normalizeCE({
    collectionNo: 34,
    name: "Kaleidoscope",
    rarity: 5,
  });

  const { results } = suggest({
    servants: catalog,
    ces: [{ ...kaleidoscope, quantity: 1 }],
    owned: new Set(catalog.map((servant) => servant.id)),
    core: [catalog[0].id],
    friend: false,
    goal: "farming",
    enemy: "any",
    costLimit: 112,
  });

  assert.deepEqual(
    new Set(results[0].front.map((s) => s.name)),
    new Set(catalog.map((s) => s.name)),
  );
  assert.equal(results[0].cost, 60);
  assert.equal(results[0].ces[1]?.name, "Kaleidoscope");
});

test("a friend may be a copy of an owned support", () => {
  const { results } = suggest({
    ...base,
    servants: servants.filter((s) => s.id !== "friend"),
    friend: true,
  });
  const [best] = results;
  assert.deepEqual(
    best.front.map((s) => s.id),
    ["damage", "support", "support"],
  );
  assert.equal(best.friendSlot, 2);
  assert.equal(best.ces[2], null);
  assert.equal(best.cost, 48); // 16 + 16 + backline 4 + CE 12
  assert.match(best.reasons.join(" "), /Support \(friend\)/);
});

test("a Servant is never duplicated without a friend", () => {
  for (const { front, back, friendSlot } of suggest(base).results) {
    assert.equal(friendSlot, null);
    const ids = [...front, ...back].map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test("suggestions do not repeat the same frontline", () => {
  const { results } = suggest({
    ...base,
    owned: new Set(servants.map((s) => s.id)),
    friend: true,
  });
  const keys = results.map((r) =>
    r.front
      .map((s) => s.id)
      .sort()
      .join("|"),
  );
  assert.equal(new Set(keys).size, keys.length);
});

for (const costLimit of [20, 30]) {
  test(`expensive Servants never hide a valid party at cost ${costLimit}`, () => {
    const unit = (id, cost, role, tags) => ({
      id,
      name: id,
      className: "Saber",
      rarity: 1,
      cost,
      card: "Buster",
      role,
      tags,
    });
    const big = Array.from({ length: 60 }, (_, i) =>
      unit(`big${i}`, 16, "damage", ["aoe", "charge"]),
    );
    const small = ["a", "b"].map((id) => unit(id, 3, "flex", []));
    const all = [unit("core", 3, "damage", ["aoe"]), ...big, ...small];
    const { results, error } = suggest({
      servants: all,
      ces: [],
      owned: new Set(all.map((s) => s.id)),
      core: ["core"],
      friend: false,
      goal: "farming",
      costLimit,
    });
    assert.equal(error, undefined);
    assert.ok(results.every((r) => r.cost <= costLimit));
  });
}
