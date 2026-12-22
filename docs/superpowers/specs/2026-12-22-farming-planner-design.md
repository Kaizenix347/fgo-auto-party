# Farming planner and roadmap: design

Status: draft for review. Direction chosen: charge and refund planner with rough damage.
Items marked **(call)** are proposals, not decisions the owner has made.

## Intent

Answer "what can I run with what I own, and why?" for FGO farming. A suggestion
should say who uses their NP on each wave, which skills get them there, and whether
the enemies are likely to die. Today's score adds up tags and cannot do this.

## Goals

- Produce recognisable 3-turn teams, including a friend copy of an owned support.
- Show a skill order for each wave and explain failures ("Wave 3 is 20% NP short").
- Read Servant and CE effects from game data instead of hand-written tags.
- Never lose a saved collection.

## Non-goals

- A full battle simulator (Chaldea's Laplace already does this).
- Card-draw luck, crits, or face-card damage in the farming result.
- JP Grand Servants, event bonuses and quest import. These come later.

## Anti-goals

- Claiming a guaranteed clear. Results are estimates and are labelled as such.
- Silently ignoring an effect we cannot read. The result must show a warning.

## Constraints

- Keep plain JavaScript, no framework and no runtime dependencies.
- NA detailed Servant export: about 5.2 MB gzipped, 46 MB raw. Too heavy per visit.
- The basic exports contain no `cost`.

## Approaches

| Approach | Gain | Cost |
|---|---|---|
| Better tags only | Quick | Cannot tell whether a team finishes in 3 turns |
| **Charge/refund planner + rough damage (chosen)** | Believable teams and skill orders | Needs a data step and a new engine |
| Full simulator | Most accurate | Very large; duplicates Laplace |

## Milestones

Each is usable alone and gets its own implementation plan.

### M1. Trust fixes

- Do not write to the saved collection until the live catalog has loaded. In
  offline mode, keep saved entries that the sample does not recognise.
- Backup export and import as a JSON file.
- Real Servant and CE costs, through a small generated cost file that M2 replaces.
- A friend may be a copy of an owned Servant. Identify party members by slot,
  not Servant ID, since the same ID can now appear twice. At most one friend.
- Friend support on by default for new users **(call)**.
- Apply the cost limit before trimming to the best candidates.

### M2. Game data

- A manually run script (`npm run data`) converts Atlas detailed exports into
  trimmed files per region, committed to the repo **(call)**. The app reads these
  local files, so it also works offline and the sample catalog can go.
- Keep per Servant: cost, class, attribute, traits, ATK, NP versions, hit
  distribution, NP gain, skills (all levels, cooldowns), passives, appends.
- Keep per CE: cost, and effects at base and max limit break.
- Also keep Mystic Codes and the class, attribute and card constants.
- Skill and NP upgrades: use the newest version by default **(call)**.
- Effects that refer to another skill by ID need a small hand-written override
  list. Known cases: the delayed effects of Oberon's second and third skills.
- Unread effects are recorded so the result can warn about them.
- Saved collections must carry over, matched by collection number.

### M3. Farming planner

**Inputs:** roster, optional core Servants, one friend, CEs, cost limit, Mystic
Code, and three waves (enemy count, class, HP). HP is optional; without it only
NP charge is checked. The user may leave out Mystic Codes.

**Defaults when details are unknown (call):** Servant level at its normal cap,
skills 10/10/10, NP1, no appends, CE not max limit broken except where stated. The
friend is assumed to be 10/10/10 with a max limit broken CE from a short list.
Assumptions are shown next to the result.

**Steps:**

1. Build candidate parties around attackers, supports, the friend and backline
   swap-ins. Reject over-cost parties immediately.
2. Choose which Servant or Servants use an NP on each wave.
3. Assign skills by wave. A targeted skill goes to one ally. Track cooldowns,
   cooldown reduction, buff duration, NP drain and Servants who leave the field.
4. Allow one Order Change when the selected Mystic Code has it.
5. Add starting charge from CEs and Append 2, then NP refund per enemy hit.
6. If HP is known, estimate damage at the lowest random roll. Leftover enemies
   mean the wave is not cleared.

**Verdict for each party:** `Clears (estimate)`, `Loops, damage unknown`,
`Short on damage`, or `Short on NP`, with the wave and the amount missing.

**Ranking:** verdict first, then spare damage and NP, then fewer skill uses,
then lower cost. No single "synergy" number for farming.

**Search:** limit candidates by what they contribute (charge to others, matching
card buffs, NP type), not one overall score. Run it in a Web Worker. Target:
under 2 seconds for a full roster on a typical laptop **(call)**.

### M4. Boss and survival

Split these from farming: boss uses single-target damage and buff uptime;
survival uses defence, healing and taunts. Until then they keep the current
scoring. "Balanced" is removed **(call)**. Extra-class enemies and real class
multipliers apply to every mode.

### M5. Ease of use (can overlap with M3)

- Bulk add, class and rarity filters, nickname search.
- Optional Servant details: NP level, skills, appends. CE limit break status.
- Lock, exclude and swap in results; save teams; share by link.
- Pick Master level to set max cost. NA maximum is 115.
- No required core Servant.
- Visual and mobile check in a real browser.

### Later

Quest presets, event CE bonuses, JP Grand Servants, collection import.

## What a result looks like

```
Mélusine + Koyanskaya of Light + Koyanskaya of Light (friend) | Back: Oberon
Loops, damage unknown                                      Cost 111 / 115
Wave 1  <skills and targets>              -> Mélusine NP
Wave 2  <skills and targets>              -> Mélusine NP
Wave 3  Order Change: Oberon in, <skills> -> Mélusine NP
Assumes: skills 10/10/10, NP1, friend CE max limit broken
```

This shows the layout only; the engine has not verified the team or its cost.

## Testing

- Real trimmed records as fixtures, including missing-cost and same-ID friend cases.
- Regression tests for collection loss, CE costs and the false "no party fits".
- Refund and damage checked against hand-worked examples or Laplace results.
- A set of known working and known failing teams, reviewed by the owner.
- No test should pin an arbitrary score, as the current "scores 95" test does.

## Left to the builder

File layout, search method, trimmed data format and exact wording.

## Risks

- **Unusual skills:** some effects will not parse. Warn, then add overrides.
- **Refund accuracy:** overkill and rounding matter. Report the margin and flag
  loops that only just work.
- **Stale data:** show the data date in the app and refresh with the script.
