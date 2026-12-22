# M1 Trust Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop collection loss, use real costs, allow a friend copy of an owned Servant, and remove the false "no party fits" error.

**Architecture:** Collection reading, merging and backup move from `app.js` to a pure module, `src/collection.js`. Costs come from corrected rarity defaults plus a generated exceptions file. The engine identifies the friend by frontline slot and checks cost before trimming candidates.

**Tech Stack:** Plain JavaScript ES modules, Node's built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-22-farming-planner-design.md` (section M1)

## Global Constraints

- Node.js 20 or newer. No framework and no runtime dependencies.
- At most one friend per party. The friend uses no player cost or owned CE.
- Do not write to the saved collection until the catalog load has finished. Offline, keep saved entries the sample does not recognise.
- Friend support is on by default for new users; an existing saved choice is kept.
- Scoring weights do not change in M1. Double supports become possible, but may not rank first until M3.
- Work on a branch, not `main`.

## Review Focus

- Corrupt saved JSON: keep the raw text in a separate key before anything overwrites it (Task 4).
- Old save formats (`ownedNames`, `coreNames`, `[name, count]`) still load (Task 4).
- Atlas never answers: fall back to offline after 15 seconds instead of staying locked (Task 4).
- Wrong or damaged backup file: show an error and change nothing (Task 5).
- Every expensive Servant fits alone but no pair fits: still find the cheap party (Task 3).

## Files

| File | Responsibility |
|---|---|
| `scripts/build-costs.mjs` (new) | Generate cost exceptions from Atlas |
| `src/costs.js` (new, generated) | Exceptions by region and collection number |
| `src/collection.js` (new) | Read, resolve, merge, export and import saves |
| `src/data.js`, `src/engine.js`, `src/app.js`, `src/index.html` | Changes described below |
| `test/costs.test.js`, `test/collection.test.js`, `test/app.test.js` (new) | Tests; `test/engine.test.js` is extended |

---

### Task 1: Real costs

**Files:** Create `scripts/build-costs.mjs`, `src/costs.js`, `test/costs.test.js`. Modify `src/data.js`, `src/engine.js`, `test/engine.test.js`, `package.json`, `README.md`.

**Interfaces (produced):**
- `src/costs.js`: `generatedOn: string`, `costExceptions: { NA: { servants: {[collectionNo]: number}, ces: {...} }, JP: {...} }`
- `src/data.js`: `servantCost(collectionNo, rarity, region = "NA"): number`, `ceCost(collectionNo, rarity, region = "NA"): number`, `normalizeServant(item, region = "NA")`, `normalizeCE(item, region = "NA")`. `costFor` is removed.

- [ ] **Step 1: Write failing tests in `test/costs.test.js`**

```js
test("CEs use CE costs", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((r) => ceCost(-1, r)), [1, 3, 5, 9, 12]);
});
test("Servants use Servant costs", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((r) => servantCost(-1, r)), [4, 3, 4, 7, 12, 16]);
});
test("Mash is free in both regions even without a cost field", () => {
  const mash = { collectionNo: 1, name: "Mash Kyrielight", className: "shielder", rarity: 3 };
  for (const region of ["NA", "JP"]) assert.equal(normalizeServant(mash, region).cost, 0);
});
test("the offline sample uses the same costs", () => {
  assert.equal(servantSeeds.find((s) => s.name === "Mash Kyrielight").cost, 0);
  assert.equal(ceSeeds.find((c) => c.name === "Kaleidoscope").cost, 12);
});
```

- [ ] **Step 2: Set the `test` script to `node --test`, run `npm test`.** Expected: FAIL, missing exports.
- [ ] **Step 3: Write `scripts/build-costs.mjs`, exposed as `npm run costs`.** For NA and JP, fetch the basic and nice Servant and equip exports (JP uses the `_lang_en` files). Keep an exception when the nice `cost` differs from the default for the **basic** export's rarity, because the app sees basic data and the two can disagree (Mash is 3★ in basic, 4★ in nice). Write sorted keys and the date. Exit non-zero without writing if any request fails.
- [ ] **Step 4: Run `npm run costs`.** Expected: `src/costs.js` has Servant `1: 0` in both regions and several hundred NA CE exceptions.
- [ ] **Step 5: Implement the cost functions.** Order: `item.cost`, then exception, then rarity default. In `loadCatalog`, use arrow functions that pass `region`; a bare `.map(normalizeServant)` would pass the array index. Give the Mash seed cost 0. In the engine, `unitCost` returns `u.cost` and the `costFor` import goes.
- [ ] **Step 6: Update the documented Arts example test.** Remove `cost` from its raw records, use `.map((s) => normalizeServant(s))`, replace the exact score check with a check that the three expected Servants are in front, and expect party cost `60`.
- [ ] **Step 7: Correct the README's cost source and mention `npm run costs`. Run `npm test`.** Expected: PASS.
- [ ] **Step 8: Commit** `fix: use real servant and CE costs`

### Task 2: Friend copy of an owned Servant

**Files:** Modify `src/engine.js`, `src/app.js`, `src/index.html`, `test/engine.test.js`.

**Interfaces (produced):** each result replaces `friendId` with `friendSlot: number | null`, an index into `front`.

- [ ] **Step 1: Update existing tests to use `friendSlot`, and add failing tests**

```js
test("a friend may be a copy of an owned support", () => {
  const { results } = suggest({
    ...base, servants: servants.filter((s) => s.id !== "friend"), friend: true,
  });
  const [best] = results;
  assert.deepEqual(best.front.map((s) => s.id), ["damage", "support", "support"]);
  assert.equal(best.friendSlot, 2);
  assert.equal(best.ces[2], null);
  assert.equal(best.cost, 48); // 16 + 16 + backline 4 + CE 12
});
test("a Servant is never duplicated without a friend", () => {
  for (const { front, back, friendSlot } of suggest(base).results) {
    assert.equal(friendSlot, null);
    const ids = [...front, ...back].map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});
test("suggestions do not repeat the same frontline", () => {
  const { results } = suggest({ ...base, owned: new Set(servants.map((s) => s.id)), friend: true });
  const keys = results.map((r) => r.front.map((s) => s.id).sort().join("|"));
  assert.equal(new Set(keys).size, keys.length);
});
```

- [ ] **Step 2: Run `npm test`.** Expected: the new friend test FAILS.
- [ ] **Step 3: Implement in `suggest`.** Carry `{ front, friendSlot }` through generation.
  - An unowned core takes the friend slot. Otherwise, when a slot is free, try parties with and without a friend.
  - Friend candidates are **all** `support` Servants, owned and core included. Drop the limit of 8: ties currently push out useful supports.
  - Include the friend's ID in the early duplicate key, but not in the final one.
  - The backline excludes only the player's own frontline Servants, so an owned copy may sit behind a friend copy.
  - `assignCEs` and all cost sums use `friendSlot`.
  - In `reasons`, show the friend as `<name> (friend)`.
- [ ] **Step 4: Update `suggestionCard` to compare `slot === party.friendSlot`.** Change the switch text to "Use one friend's Servant, including a copy of one you own."
- [ ] **Step 5: Run `npm test` and `grep -rn friendId src test`.** Expected: PASS, no matches.
- [ ] **Step 6: Commit** `feat: allow friend copies of owned servants`

### Task 3: Check cost before trimming

**Files:** Modify `src/engine.js`, `test/engine.test.js`.

**Interfaces:** Uses `friendSlot` from Task 2. `suggest` keeps its signature.

- [ ] **Step 1: Write the failing test**

```js
for (const costLimit of [20, 30]) {
  test(`expensive Servants never hide a valid party at cost ${costLimit}`, () => {
    const unit = (id, cost, role, tags) =>
      ({ id, name: id, className: "Saber", rarity: 1, cost, card: "Buster", role, tags });
    const big = Array.from({ length: 60 }, (_, i) => unit(`big${i}`, 16, "damage", ["aoe", "charge"]));
    const small = ["a", "b"].map((id) => unit(id, 3, "flex", []));
    const all = [unit("core", 3, "damage", ["aoe"]), ...big, ...small];
    const { results, error } = suggest({
      servants: all, ces: [], owned: new Set(all.map((s) => s.id)),
      core: ["core"], friend: false, goal: "farming", costLimit,
    });
    assert.equal(error, undefined);
    assert.ok(results.every((r) => r.cost <= costLimit));
  });
}
```

- [ ] **Step 2: Run `npm test`.** Expected: both new tests FAIL.
- [ ] **Step 3: Implement.** Build the pool as the top 20 by `roleScore` plus the `need` cheapest owned non-core Servants, without duplicates. The cheapest ones guarantee that a valid frontline is found if one exists. Drop over-cost frontlines before ranking and keeping 50. Keep both error messages: "Add enough owned Servants…" when no frontline can be formed, and "No party fits this cost limit…" when all are over cost.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `fix: apply cost limit before trimming candidates`

### Task 4: Safe collection saving

**Files:** Create `src/collection.js`, `test/collection.test.js`, `test/app.test.js`. Modify `src/app.js`, `src/data.js`.

**Interfaces (produced), with `catalog = { servants, ces }`:**
- `storageKey(region): string`, still `chaldea-party-lab:<region>`
- `readSaved(storage, region): object`, `{}` when missing or corrupt
- `resolveCollection(data, catalog): { owned: Set, core: string[], ceCounts: object, hidden: number }`; `hidden` counts owned Servants the catalog does not recognise
- `mergeCollection(previous, catalog, { owned, core, ceCounts }): { ownedServants, coreServants, ceCounts }`
- `readSettings(data): { goal, enemy, friend, cost }`

- [ ] **Step 1: Write failing tests in `test/collection.test.js`**

```js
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
  assert.deepEqual(mergeCollection(saved, sample, state).ownedServants, [saved.ownedServants[1]]);
});
test("old formats still load", () => {
  const old = { ownedNames: ["Morgan"], coreNames: ["Morgan"], ceCounts: [["Kaleidoscope", 2]] };
  const { owned, core, ceCounts } = resolveCollection(old, sample);
  assert.equal(owned.size, 1);
  assert.equal(core.length, 1);
  assert.deepEqual(Object.values(ceCounts), [2]);
});
test("corrupt data is set aside", () => {
  const store = { "chaldea-party-lab:NA": "{broken" };
  const storage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  assert.deepEqual(readSaved(storage, "NA"), {});
  assert.equal(store["chaldea-party-lab:NA:corrupt"], "{broken");
});
test("friend defaults on, but a saved choice wins", () => {
  assert.equal(readSettings({}).friend, true);
  assert.equal(readSettings({ friend: false }).friend, false);
  assert.equal(readSettings({ goal: "<b>" }).goal, "balanced");
});
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/collection.js`.** Move the matching rules out of `loadSaved` in the same order: ID, `sameServant`, then name. `mergeCollection` keeps the original entry for a Servant still selected, adds new `{ id, name, className }` entries, then appends unrecognised entries. CE entries keep their original ID and name with the new count; zero counts are dropped. Skip malformed entries. `readSettings` accepts only goals and enemies offered by the page, else `balanced` and `any`; cost defaults to 112. If storage throws, `readSaved` returns `{}`.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Write failing `test/app.test.js`.** Stub `document`, `localStorage` and a `fetch` whose promises the test controls, then import `src/app.js`. Seed storage with `saved` from Step 1 and assert:
  - while loading, firing the `#goal` change handler leaves the stored text unchanged;
  - after the fetches reject, firing it again stores the new goal and still has both owned Servants.
- [ ] **Step 6: Run `npm test`.** Expected: the app test FAILS.
- [ ] **Step 7: Wire up `app.js`.** Add `state.catalog: "loading" | "live" | "offline"`. While loading, `save()` does nothing and `.content-grid` is `inert`; region switching stays usable. `save()` merges into `readSaved(...)`, and `state.friend` starts `true`. Offline status reads `Offline sample catalog · N saved Servants hidden` when N is above 0. In `loadCatalog`, pass `AbortSignal.timeout(15000)` to each fetch.
- [ ] **Step 8: Run `npm test`.** Expected: PASS.
- [ ] **Step 9: Commit** `fix: never drop unrecognised collection entries`

### Task 5: Backup export and import

**Files:** Modify `src/collection.js`, `src/app.js`, `src/index.html`, `src/style.css`, `test/collection.test.js`, `README.md`.

**Interfaces:**
- Uses `storageKey` and `readSaved` from Task 4.
- Produces `createBackup(storage, now = new Date()): string` and `parseBackup(text): { NA?: object, JP?: object }`, which throws `Error` with a message suitable for users.
- Format: `{ "app": "chaldea-party-lab", "version": 1, "exportedAt": "<ISO>", "regions": { "NA": {...}, "JP": {...} } }`. Regions with no save are left out.

- [ ] **Step 1: Write failing tests**

```js
test("a backup round-trips", () => {
  const storage = { getItem: (k) => (k.endsWith(":NA") ? JSON.stringify(saved) : null), setItem() {} };
  assert.deepEqual(parseBackup(createBackup(storage)), { NA: saved });
});
for (const text of [
  "not json", "null", "{}",
  '{"app":"chaldea-party-lab","version":2,"regions":{"NA":{}}}',
  '{"app":"chaldea-party-lab","version":1,"regions":{}}',
  '{"app":"chaldea-party-lab","version":1,"regions":{"NA":{"ownedServants":5}}}',
]) test(`rejects backup: ${text}`, () => assert.throws(() => parseBackup(text), Error));
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, missing exports.
- [ ] **Step 3: Implement both functions.** Ignore region keys other than NA and JP. Validate everything before returning.
- [ ] **Step 4: Add "Export backup" and "Import backup" buttons to the Servant collection header, plus a status line with `role="status"`.** Export downloads `chaldea-party-lab-YYYY-MM-DD.json`. Import parses first, then uses `confirm()` to name the regions being replaced, writes only those regions, and reloads the current region's saved state. On a parse or storage error, show the message; if a write fails, restore the previous text.
- [ ] **Step 5: Document backups in the README and remove the link to the missing `docs/INTERVIEW_GUIDE.md`. Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Check by hand with `npm start`.** Export, remove a Servant, import, and see it return. Block `api.atlasacademy.io` in the browser, reload, change the battle plan, unblock, reload: the full collection remains.
- [ ] **Step 7: Commit** `feat: add collection backup and restore`
