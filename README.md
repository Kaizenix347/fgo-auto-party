# Chaldea Party Lab

An unofficial Fate/Grand Order party planner. Record the Servants and Craft Essences you own, then:

- **3-turn farming** finds parties that can fire a Noble Phantasm on every wave, with the skill order, NP refund and rough damage for each turn.
- **Boss fight** and **survival** rank frontlines by buffed NP damage, class advantage, NP charge and protection.

Core picks are optional. You can set levels per Servant, max limit broken CEs, waves, Mystic Code, party cost and a friend support, exclude Servants, save teams and copy a link to a team.

## Run locally

Requires Node.js 20 or newer. No package installation is needed.

```powershell
npm start
```

Open http://localhost:4173. The app saves collection choices in browser local storage, separately for NA and JP. Use **Export backup** and **Import backup** to keep a copy or move to another browser.

## Data

Game data comes from [Atlas Academy](https://atlasacademy.io) and is stored in `src/data/NA.json` and `src/data/JP.json`, so the page does not depend on their API (portraits still load from their site). Run this after new releases to refresh it:

```powershell
npm run data
```

## What the farming plan counts

Verdicts mean:

- **Clears (estimate)**: every wave has HP set, and the estimated damage is enough.
- **Loops, damage unknown**: an NP is ready on every wave, but at least one wave has no HP set.
- **Short on damage** / **Short on NP**: the closest party found, with what is missing.

Unless you set levels, it assumes skills at 10/10/10, NP1, no append skills and CEs that are not max limit broken. Damage uses the lowest roll. It leaves out critical hits, normal attack cards, event bonuses, effects that only sometimes happen, and damage bonuses against particular enemies. The search tries the most promising parties, not every possible one, so treat results as strong suggestions and **not** as proof.

## Reading the code

- `src/app.js`: the page's state, events and saving.
- `src/render.js`: turns data into HTML.
- `src/collection.js`: reads and checks saved collections, settings and backups.
- `src/data.js`: loads the game data, search and nicknames.
- `src/planner.js`: chooses farming parties and skill orders. `src/worker.js` runs it in the background.
- `src/simulate.js`: the rules for charge, refund, buffs, cooldowns and damage.
- `src/engine.js`: ranks boss and survival parties.
- `src/team.js`: checks saved and shared teams, and makes links.
- `scripts/trim.mjs` and `scripts/build-data.mjs`: turn Atlas Academy's exports into the data files.

Run the tests with `npm test`.
