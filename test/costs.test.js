import test from "node:test";
import assert from "node:assert/strict";
import {
  ceCost,
  ceSeeds,
  normalizeServant,
  servantCost,
  servantSeeds,
} from "../src/data.js";

test("CEs use CE costs", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((r) => ceCost(-1, r)),
    [1, 3, 5, 9, 12],
  );
});

test("Servants use Servant costs", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((r) => servantCost(-1, r)),
    [4, 3, 4, 7, 12, 16],
  );
});

test("Mash is free in both regions even without a cost field", () => {
  const mash = {
    collectionNo: 1,
    name: "Mash Kyrielight",
    className: "shielder",
    rarity: 3,
  };
  for (const region of ["NA", "JP"])
    assert.equal(normalizeServant(mash, region).cost, 0);
});

test("the offline sample uses the same costs", () => {
  const mash = servantSeeds.find((s) => s.name === "Mash Kyrielight");
  assert.equal(mash.cost, 0);
  assert.equal(ceSeeds.find((c) => c.name === "Kaleidoscope").cost, 12);
});
