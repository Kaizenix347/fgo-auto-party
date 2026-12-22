# M2 to M5 Implementation Plan

**Goal:** Replace hand-written tags with game data, plan real 3-turn farming, rescore boss and survival, and make the app quicker to use.

**Spec:** `docs/superpowers/specs/2026-12-22-farming-planner-design.md`

**Execution:** native, on `farming-planner`, one commit per task, tests first, one fresh review at the end.

## Constraints

- Node.js 20 or newer, plain JavaScript, no runtime dependencies.
- Estimates are labelled as estimates. Effects we cannot read are shown as warnings.
- Conditional damage (for example "against Humanity") is not counted, because enemy traits are unknown.
- Saved collections from earlier versions keep loading.

## Tasks

1. **Data build.** `scripts/trim.mjs` (pure) and `scripts/build-data.mjs` (`npm run data`) write `src/data/NA.json` and `JP.json`: Servants, CEs, Mystic Codes and class rules. Replaces `costs.js`, `rarity.js` and the seed lists.
2. **App on local data.** `loadCatalog(region)` reads the local file. Old sample entries in saves still resolve by alias.
3. **Turn simulator.** `src/simulate.js`: gauge, cooldowns, buffs, refund, damage, Order Change, sacrifice, for a fixed party and NP order.
4. **Farming search.** `src/planner.js`: `planFarming(input)` picks parties and CEs from the roster and returns up to three plans with a verdict, skill order and shortfall. Runs in `src/worker.js`.
5. **Boss and survival.** `src/engine.js` scores from game data and real class multipliers for every class. "Balanced" is removed; old saves become farming.
6. **Ease of use.** Class and rarity filters, bulk add, nicknames, Servant details, CE limit break, exclude and lock, no required core, wave and Mystic Code inputs, Master level cost, saved teams, share links, a Generate button that stays reachable on phones, and the portrait strip.
7. **Check and review.** Browser test at desktop and phone sizes, known-team tests, final review, pull request.

## Known teams used as tests

- Loops: Mélusine with two Koyanskaya of Light and Oberon; Space Ishtar with double Altria Caster.
- Fails: the same attackers with no supports and no starting-charge CE.

## Review Focus

- Skill effects that target only some allies must not charge the wrong Servant.
- A Servant who has left the field cannot act or fire.
- A friend copy must be tracked separately from the player's own copy.
- Wave counts and HP that are blank, zero or very large.
- A shared link or saved team that mentions Servants missing from this region.
