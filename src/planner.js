// Finds 3-turn farming parties. Candidates are narrowed by what they add
// (charge, matching buffs, NP type), then each party is played out by the
// simulator with different NP orders, CEs and Order Change timings.
import {
  CARD_REFUND,
  MYSTIC,
  canFire,
  canUseSkills,
  copy,
  createSkills,
  createUnit,
  damagePerEnemy,
  fire,
  shortfall,
  start,
  useSkill,
} from "./simulate.js";

const ALLY = ["ptOne", "ptOneOther", "ptAll", "ptOther"];
const LIMITS = { attackers: 10, supports: 8, friends: 8, fronts: 45, plugs: 4 };
// CEs a friend is assumed to offer on an attacker: Kaleidoscope, Black Grail.
const FRIEND_CES = [34, 48];
const VERDICTS = ["clears", "loops", "damage", "np"];

const top = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
const hitsWave = (np, wave) => np.power && (np.aoe || wave.count <= 1);

/* ---------- Choosing candidates ---------- */

function chargeTo(record, targets) {
  return record.skills
    .flatMap((s) => s.fx)
    .filter((e) => e.k === "np" && targets.includes(e.to))
    .reduce((n, e) => n + top(e.v), 0);
}
function buffsTo(record, targets, card) {
  const weight = { atk: 1, dmg: 1, npd: 1, card: 1, gain: 0.5, def: 1, cardres: 1, boost: 0.6 };
  return record.skills
    .flatMap((s) => s.fx)
    .filter(
      (e) =>
        weight[e.k] &&
        !e.vs &&
        (targets.includes(e.to) || e.to.startsWith("enemy")) &&
        (!e.card || e.card === card) &&
        !(e.k === "gain" && card === "Buster"),
    )
    .reduce((n, e) => n + top(e.v) * weight[e.k], 0);
}
// Cooldown reduction can make a second use of a battery possible.
const cooldownTo = (record) =>
  record.skills.flatMap((s) => s.fx).filter((e) => e.k === "cd").length * 25;

const supportValue = (record, card) =>
  chargeTo(record, ALLY) * 1.2 + buffsTo(record, ALLY, card) * 0.7 + cooldownTo(record);

function baseDamage(member, form, waves, rules, extra = []) {
  const unit = createUnit(member.record, { ...member.options, form, ce: extra });
  const buffs = [
    ...unit.buffs,
    ...unit.skills.flatMap((s) => s.fx).filter((e) => e.to === "self" && e.v),
    ...unit.np.before.filter((e) => e.to === "self"),
  ];
  return waves.reduce((n, w) => n + damagePerEnemy(unit, buffs, w, rules), 0) / waves.length;
}

const forms = (record, waves) =>
  record.nps
    .map((np, form) => ({ np, form }))
    .filter(({ np }) => waves.some((w) => hitsWave(np, w)));

function attackerValue(member, waves, rules) {
  const best = Math.max(
    0,
    ...forms(member.record, waves).map(({ form }) => baseDamage(member, form, waves, rules)),
  );
  if (!best) return 0;
  const charge = Math.min(100, chargeTo(member.record, ["self", "ptAll"]));
  return best / 400 + charge;
}

function combinations(items, size) {
  if (size === 0) return [[]];
  return items.flatMap((item, i) =>
    combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  );
}

/* ---------- Playing out one party ---------- */

// Does any effect of this skill help one of the Servants who still fire?
function helps(context, skill, user, wave) {
  const cards = context.firing.slice(wave).map((i) => context.units[i].np.card);
  return skill.fx.some((e) => {
    if (e.vs) return false;
    if (e.to === "self" && !context.firing.slice(wave).includes(user)) return false;
    if (e.k === "card" || e.k === "cardres") return cards.includes(e.card);
    if (e.k === "gain") return wave < 2 && cards.some((c) => c !== "Buster");
    if (e.k === "regen") return wave < 2;
    return ["atk", "dmg", "npd", "def", "boost"].includes(e.k);
  });
}

function readySkills(context, state) {
  const { units, mystic, swap } = context;
  const present = [...state.field];
  if (swap && !state.swapped && swap.wave === state.wave) present.push(swap.in);
  const list = [];
  for (const unit of present.filter((u) => canUseSkills(state, u)))
    units[unit].skills.forEach((skill, i) => {
      if (state.cooldowns[unit][i] > 0) return;
      if (state.fired[unit] && skill.form) return;
      list.push({ unit, skill: i, data: skill });
    });
  (mystic?.skills || []).forEach((skill, i) => {
    if (state.mystic[i] <= 0 && !skill.swap)
      list.push({ unit: MYSTIC, skill: i, data: skill });
  });
  return list;
}

// The Servant leaving by Order Change acts first, the one entering acts last.
const turnOrder = (context, unit, firing) =>
  unit === context.swap?.out ? 0 : unit === firing ? 1 : unit === MYSTIC ? 4 : unit === context.swap?.in ? 3 : 2;

function chargeFrom(context, state, option, target) {
  const { traits } = context.units[target];
  return option.data.fx.reduce((n, e) => {
    if (e.k !== "np" || (e.need && !e.need.some((t) => traits.includes(t)))) return n;
    const reaches =
      e.to === "self"
        ? option.unit === target
        : ["ptOne", "ptAll", "ptFull"].includes(e.to) ||
          (["ptOther", "ptOneOther"].includes(e.to) && option.unit !== target);
    return reaches ? n + e.v : n;
  }, 0);
}

// Smallest sets of charge skills that fill the gauge, least waste first.
function chargeSets(options, needed) {
  const found = [];
  const walk = (i, picked, total) => {
    if (total >= needed) {
      if (picked.every((o) => total - o.charge < needed)) found.push({ picked, total });
      return;
    }
    if (i === options.length || found.length > 60) return;
    walk(i + 1, [...picked, options[i]], total + options[i].charge);
    walk(i + 1, picked, total);
  };
  walk(0, [], 0);
  return found
    .sort((a, b) => a.total - b.total || a.picked.length - b.picked.length)
    .slice(0, 5)
    .map((f) => f.picked);
}

function solve(context, { allowShort = false, limit = 1, budget = 30 } = {}) {
  let best = null;
  let solutions = 0;
  let nodes = 0;
  const last = context.waves.length - 1;

  const act = (state, actions, option, target) => {
    const action = { unit: option.unit, skill: option.skill, ...(option.data.targeted && { target }) };
    useSkill(context, state, action);
    actions.push(action);
  };
  // A stun or seal on this turn's attacker would cost the NP.
  const stopsNp = ({ data, unit }, firing) =>
    data.blocksAllyNp || (data.blocksOwnNp && unit === firing);
  // Skills that seal allies go last, after those allies have used theirs.
  // Someone arriving by Order Change comes later still, and avoids the seal.
  const skillOrder = (firing) => {
    const place = ({ data, unit }) => {
      const usual = turnOrder(context, unit, firing);
      return data.seals ? Math.max(2.5, usual + 0.5) : usual;
    };
    return (a, b) => place(a) - place(b);
  };

  function useBuffs(state, actions, firing, final) {
    const { wave } = state;
    const options = readySkills(context, state)
      .filter((o) => helps(context, o.data, o.unit, wave))
      .sort(skillOrder(firing));
    for (const option of options) {
      const { data, unit } = option;
      const leaving = context.swap?.wave === wave && context.swap.out === unit;
      const lastChance = wave === last || leaving;
      // Batteries are spent by the gauge search; leftovers add their buffs.
      if (data.charges !== final || (final && !lastChance)) continue;
      if (final && state.used[unit]?.[option.skill] && state.cooldowns[unit][option.skill] > 0) continue;
      const { turns } = data;
      if (stopsNp(option, firing) || !canUseSkills(state, unit)) continue;
      // Do not seal or put to sleep an ally who still has skills to give.
      if (data.seals && wave !== last) continue;
      if (data.stuns && wave !== last && canStillHelp(state, firing)) continue;
      if (data.selfOnly && unit !== firing) continue;
      const firesAgain = context.firing.slice(wave + 1).includes(firing);
      if (data.stuns && firesAgain) continue;
      // Save short buffs for the last wave, where enemies are toughest.
      if (!lastChance && turns < 3 && wave + turns <= last) continue;
      act(state, actions, option, firing);
    }
  }

  const canStillHelp = (state, unit) =>
    context.units[unit].skills.some((s, i) => !s.selfOnly && state.cooldowns[unit][i] <= 1);

  function step(state, history, results) {
    if (solutions >= limit || nodes > budget) return;
    nodes += 1;
    if (state.wave > last) {
      solutions += 1;
      const outcome = { actions: history, waves: results };
      if (!best || compareOutcome(context, outcome, best) < 0) best = outcome;
      return;
    }
    const firing = context.firing[state.wave];
    const { swap } = context;
    if (!state.field.includes(firing) || !canFire(state, firing)) return;
    // A sacrifice may already have moved someone out of or into the field.
    if (swap?.wave === state.wave)
      if (!state.field.includes(swap.out) || !state.bench.includes(swap.in)) return;
    const prepared = copy(state);
    const opening = [];
    useBuffs(prepared, opening, firing, false);

    const needed = shortfall(prepared, firing);
    const options = readySkills(context, prepared)
      .map((o) => ({ ...o, charge: chargeFrom(context, prepared, o, firing) }))
      .filter((o) => o.charge > 0 && !stopsNp(o, firing))
      .filter((o) => !(o.data.stuns && context.firing.slice(state.wave + 1).includes(firing)));
    let sets = needed ? chargeSets(options, needed - 1) : [[]];
    if (!sets.length) {
      if (!allowShort) return;
      sets = [options];
    }
    for (const set of sets) {
      const next = copy(prepared);
      const actions = [...opening];
      const ordered = [...set].sort(skillOrder(firing));
      const usable = ordered.every((option) => {
        if (!canUseSkills(next, option.unit)) return false;
        act(next, actions, option, firing);
        return true;
      });
      if (!usable) continue;
      useBuffs(next, actions, firing, true);
      precharge(next, actions, firing);
      const result = fire(context, next, firing);
      step(next, [...history, actions], [...results, result]);
      if (solutions >= limit || nodes > budget) return;
    }
  }

  // A Servant about to leave can still charge whoever fires next.
  function precharge(state, actions, firing) {
    const { swap, firing: order } = context;
    const nextUp = order[state.wave + 1];
    if (swap?.wave !== state.wave || nextUp === undefined || nextUp === firing) return;
    if (state.swapped || !state.field.includes(nextUp) || !state.field.includes(swap.out)) return;
    for (const option of readySkills(context, state))
      if (canUseSkills(state, option.unit) && option.unit === swap.out && chargeFrom(context, state, option, nextUp) > 0)
        act(state, actions, option, nextUp);
  }

  step(start(context), [], []);
  return best;
}

// The most NP this order could ever produce. Cheap, so most hopeless
// combinations are dropped before being played out.
function canLoop(context) {
  const { units, firing, waves, mystic } = context;
  const all = [...units.map((u, i) => [i, u.skills]), [MYSTIC, mystic?.skills || []]];
  const reduces = all.some(([, skills]) => skills.some((s) => s.cools));
  const shooters = [...new Set(firing)];
  const supply = shooters.map((target) => {
    const { np, gauge, buffs } = units[target];
    let charge = gauge;
    let card = 0;
    let gain = 0;
    let extra = 0;
    const read = (e, user) => {
      if (e.to === "self" ? user !== target : e.to.startsWith("enemy") && e.k !== "cardres") return;
      if (e.k === "np") charge += user === target && reduces ? e.v * 2 : e.v;
      if (e.k === "card" || e.k === "cardres") card += e.card === np.card ? e.v : 0;
      if (e.k === "gain") gain += e.v;
      if (e.k === "regen") extra += e.v;
    };
    buffs.forEach((e) => read(e, target));
    for (const [user, skills] of all) skills.forEach((s) => s.fx.forEach((e) => read(e, user)));
    for (const u of shooters)
      [...units[u].np.before, ...units[u].np.after].forEach((e) => read(e, u));
    const shots = firing.map((u, w) => (u === target ? w : -1)).filter((w) => w >= 0);
    const perHit = np.gain * (CARD_REFUND[np.card] ?? 0) * (1 + card / 100) * (1 + gain / 100) * 1.8;
    // The last shot's refund comes too late to help.
    const refund = shots
      .slice(0, -1)
      .reduce((n, w) => n + Math.min(units[target].cap, perHit * np.hits.length * (np.aoe ? waves[w].count : 1)), 0);
    return charge + refund + extra * 2 - (shots.length * 100 - 3);
  });
  return supply.every((spare) => spare >= 0);
}

function verdictOf(context, waves) {
  if (waves.some((w) => w.short > 0)) return "np";
  if (waves.some((w) => w.cleared === false)) return "damage";
  return waves.every((w) => w.cleared) ? "clears" : "loops";
}

// Spare damage where HP is known; otherwise damage, mostly on the last wave.
function strength(context, waves) {
  const known = waves.filter((_, i) => context.waves[i].hp);
  if (known.length)
    return Math.min(...waves.map((w, i) => (context.waves[i].hp ? w.damage / context.waves[i].hp : Infinity)));
  return waves[waves.length - 1].damage + 0.25 * waves.slice(0, -1).reduce((n, w) => n + w.damage, 0);
}
const totalShort = (waves) => waves.reduce((n, w) => n + w.short, 0);

function compareOutcome(context, a, b) {
  const [va, vb] = [a, b].map((o) => VERDICTS.indexOf(verdictOf(context, o.waves)));
  if (va !== vb) return va - vb;
  if (VERDICTS[va] === "np") {
    const gap = totalShort(a.waves) - totalShort(b.waves);
    if (gap) return gap;
  }
  const count = (o) => o.actions.flat().length;
  return strength(context, b.waves) - strength(context, a.waves) || count(a) - count(b);
}

/* ---------- Craft Essences ---------- */

function ceChoices(member, form, ces, waves, rules) {
  const list = member.friend ? ces.friend : ces.own;
  const rated = list
    .map((ce) => ({
      ce,
      charge: ce.fx.filter((e) => e.k === "np").reduce((n, e) => n + e.v, 0),
      damage: baseDamage(member, form, waves, rules, ce.fx),
    }))
    .filter((r) => r.charge || r.damage > baseDamage(member, form, waves, rules) * 1.01);
  const best = (score) =>
    rated.reduce((a, b) => (!a || score(b) > score(a) || (score(b) === score(a) && b.ce.cost < a.ce.cost) ? b : a), null);
  const picks = [
    best((r) => r.damage),
    best((r) => (r.charge >= 30 ? r.damage : 0)),
    best((r) => (r.charge >= 50 ? r.damage : 0)),
    best((r) => r.charge * 1e6 + r.damage),
  ].filter(Boolean);
  const unique = [...new Map(picks.map((p) => [p.ce.no, p.ce])).values()];
  return [...unique, null];
}

/* ---------- The search ---------- */

export function planFarming(input) {
  const { data, waves, costLimit, details } = input;
  const byNo = new Map(data.servants.map((s) => [s.no, s]));
  const excluded = new Set(input.excluded);
  const owned = new Set(input.owned.filter((no) => byNo.has(no)));
  const core = input.core.filter((no) => byNo.has(no));
  const rules = { classRelation: data.classRelation, classAttack: data.classAttack };
  const code = data.mysticCodes.find((m) => m.id === input.mysticCode);
  const mystic = code && { name: code.name, skills: createSkills(code.skills, Array(10).fill(10)) };
  const canSwap = Boolean(mystic?.skills.some((s) => s.swap));

  const mine = (no) => {
    const d = details[no] || {};
    return {
      record: byNo.get(no),
      friend: false,
      options: { np: d.np || 1, levels: d.levels, charge: d.append2 || 0, reload: Boolean(d.append5) },
    };
  };
  const friends = (no) => ({ record: byNo.get(no), friend: true, options: {} });

  const unowned = core.filter((no) => !owned.has(no));
  if (unowned.length > (input.friend ? 1 : 0))
    return {
      error: input.friend
        ? "Only one unowned core Servant can use the friend support slot."
        : "Own your core Servant or enable a friend support slot.",
    };
  const locked = core.map((no) => (owned.has(no) ? mine(no) : friends(no)));
  const friendLeft = input.friend && !unowned.length;

  // Friends are assumed to bring supports. Only a friend chosen as core attacks.
  const canAttack = (m) =>
    (!m.friend || locked.includes(m)) && forms(m.record, waves).length > 0;
  const pool = [...owned].filter((no) => !excluded.has(no) && !core.includes(no)).map(mine);
  const rate = (list, score, limit) =>
    list
      .map((m) => ({ m, value: score(m) }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, limit)
      .map((r) => r.m);

  const lockedAttackers = locked.filter(canAttack);
  const attackers = rate(
    pool.filter(canAttack),
    (m) => attackerValue(m, waves, rules),
    lockedAttackers.length ? 6 : LIMITS.attackers,
  );
  if (!lockedAttackers.length && !attackers.length)
    return { error: "Add an owned Servant whose NP hits all enemies." };

  const cards = [
    ...new Set(
      [...lockedAttackers, ...(lockedAttackers.length ? [] : attackers)].flatMap((m) =>
        forms(m.record, waves).map(({ np }) => np.card),
      ),
    ),
  ];
  const supportsFrom = (list, limit) => [
    ...new Set(
      cards.flatMap((card) => rate(list, (m) => supportValue(m.record, card), limit)),
    ),
  ];
  const supports = supportsFrom(pool, LIMITS.supports);
  const friendPool = friendLeft
    ? supportsFrom(
        data.servants.filter((s) => !excluded.has(s.no)).map((s) => friends(s.no)),
        LIMITS.friends,
      )
    : [];

  const cost = (members) => members.reduce((n, m) => n + (m.friend ? 0 : m.record.cost), 0);

  /* Frontlines */
  const slots = 3 - locked.length;
  const fill = [...new Set([...attackers, ...supports])];
  // The game fills all three places, so add the cheapest Servants if few help.
  for (const m of [...pool].sort((a, b) => a.record.cost - b.record.cost))
    if (fill.length < slots && !fill.some((f) => f.record.no === m.record.no)) fill.push(m);
  const makeFronts = (places) => {
    const fronts = [];
    for (const withFriend of friendPool.length && slots ? [true, false] : [false]) {
      const size = Math.max(0, Math.min(places - (withFriend ? 1 : 0), fill.length));
      for (const group of combinations(fill, size)) {
        const base = [...locked, ...group];
        if (!withFriend) fronts.push(base);
        else for (const f of friendPool) fronts.push([...base, f]);
      }
    }
    return fronts.filter((f) => cost(f) <= costLimit && f.some(canAttack));
  };
  const frontValue = (front) => {
    const [value] = front
      .filter(canAttack)
      .flatMap((a) =>
        forms(a.record, waves).map(({ np }) => {
          const rest = front.filter((m) => m !== a);
          const help = rest.reduce((n, m) => n + supportValue(m.record, np.card), 0);
          const second = Math.max(0, ...rest.filter(canAttack).map((m) => attackerValue(m, waves, rules)));
          return attackerValueCached(a) + help + second * 0.4;
        }),
      )
      .sort((x, y) => y - x);
    return value ?? 0;
  };
  const cache = new Map();
  function attackerValueCached(m) {
    if (!cache.has(m)) cache.set(m, attackerValue(m, waves, rules));
    return cache.get(m);
  }
  let affordable = [];
  // Leave a place empty only when the cost limit allows nothing else.
  for (let places = slots; places >= 0 && !affordable.length; places -= 1)
    affordable = makeFronts(places);
  if (!affordable.length)
    return { error: "No party fits this cost limit. Raise it or use lower-cost Servants." };
  const rankedFronts = affordable
    .map((front) => ({ front, value: frontValue(front) }))
    .sort((a, b) => b.value - a.value);
  // Keep some variety, so one strong attacker does not crowd out the rest.
  const perAttacker = new Map();
  const chosenFronts = rankedFronts
    .filter(({ front }) => {
      const key = front.find(canAttack).record.no;
      const seen = perAttacker.get(key) || 0;
      perAttacker.set(key, seen + 1);
      return seen < (lockedAttackers.length ? LIMITS.fronts : 8);
    })
    .slice(0, LIMITS.fronts);

  /* Craft Essences, with one entry per copy */
  const ceRecord = (no, mlb) => {
    const c = data.ces.find((x) => x.no === no);
    return c && { no, name: c.name, cost: c.cost, mlb, fx: c.owner ? [] : mlb ? c.mlb : c.fx };
  };
  const ces = {
    own: input.ces.filter((c) => c.count > 0).map((c) => ceRecord(c.no, c.mlb)).filter(Boolean),
    friend: FRIEND_CES.map((no) => ceRecord(no, true)).filter(Boolean),
  };
  const copies = new Map(input.ces.map((c) => [c.no, c.count]));

  /* Play out every candidate */
  const evaluate = (candidates, { allowShort = false, allowTrios = true, plugLimit = LIMITS.plugs }) => {
    const found = [];
    for (const { front } of candidates) {
      const taken = new Set(front.filter((m) => !m.friend).map((m) => m.record.no));
      const hasFriend = front.some((m) => m.friend);
      const bench = [
        ...supports.filter((m) => !taken.has(m.record.no)),
        ...(hasFriend ? [] : friendPool.slice(0, 3)),
      ];
      const lead = front.filter(canAttack).sort((a, b) => attackerValueCached(b) - attackerValueCached(a))[0];
      const card = forms(lead.record, waves)[0].np.card;
      const plugs = [
        null,
        ...rate(bench, (m) => supportValue(m.record, card), plugLimit - 1),
      ].filter((p) => !p || cost([...front, p]) <= costLimit);
      for (const plug of plugs) {
        const members = plug ? [...front, plug] : front;
        let outcome = null;
        try {
          outcome = playParty(members, front.length, { allowShort, allowTrios });
        } catch (error) {
          // One party the simulator cannot play must not hide all the others.
          console.warn("A party was skipped:", error);
        }
        if (outcome) found.push({ ...outcome, front });
      }
    }
    return found;
  };

  function playParty(members, size, options) {
    const { allowShort, allowTrios } = options;
    const spare = costLimit - cost(members);
    const attackersHere = members.slice(0, size).map((m, i) => ({ m, i })).filter(({ m }) => canAttack(m));
    // Locked attackers may also be there only for support, so try each alone.
    attackersHere.sort((a, b) => attackerValueCached(b.m) - attackerValueCached(a.m));
    const groups = [
      ...attackersHere.slice(0, 2).map((a) => [a]),
      // Pairs are built around the strongest attacker.
      ...attackersHere.slice(1).map((a) => [attackersHere[0], a]),
      ...(attackersHere.length === 3 && allowTrios ? [attackersHere] : []),
    ];
    let best = null;
    for (const group of groups)
      for (const shapes of formChoices(group)) {
        let looped = false;
        // Gear is ordered from most damage to most charge, so the first that
        // loops is the strongest that does.
        for (const gear of gearChoices(group, shapes, spare)) {
          if (looped) break;
          for (const firing of firingOrders(group, shapes)) {
            const units = members.map((m, i) => {
              const g = group.findIndex((a) => a.i === i);
              return g >= 0 ? unitOf(m, shapes[g], gear[g]) : unitOf(m, 0, null);
            });
            if (!allowShort && !canLoop({ units, waves, firing, mystic })) continue;
            for (const swap of swapChoices(members, size, firing)) {
              const context = { units, waves, firing, swap, mystic, rules };
              const solution = solve(context, options);
              if (!solution) continue;
              if (!allowShort) looped = true;
              const candidate = { ...solution, context, members, size, group, gear };
              if (!best || compareOutcome(context, candidate, best) < 0) best = candidate;
            }
          }
        }
      }
    return best;
  }

  const unitCache = new Map();
  function unitOf(m, form, ce) {
    if (!unitCache.has(m)) unitCache.set(m, new Map());
    const cache = unitCache.get(m);
    const key = `${form}:${ce?.no}:${ce?.mlb}`;
    if (!cache.has(key))
      cache.set(key, createUnit(m.record, { ...m.options, form, ce: ce?.fx || [] }));
    return cache.get(key);
  }

  const formChoices = (group) =>
    group.reduce(
      (all, { m }) => all.flatMap((c) => forms(m.record, waves).map(({ form }) => [...c, form])),
      [[]],
    );

  const gearCache = new Map();
  function gearChoices(group, shapes, spare) {
    const lists = group.map(({ m }, g) => {
      const key = `${m.record.no}:${m.friend}:${shapes[g]}`;
      if (!gearCache.has(key)) gearCache.set(key, ceChoices(m, shapes[g], ces, waves, rules));
      return gearCache.get(key);
    });
    const longest = Math.max(...lists.map((l) => l.length));
    const styles = Array.from({ length: longest }, (_, i) => i);
    const seen = new Set();
    return styles
      .map((style) => {
        let money = spare;
        const used = new Map();
        return group.map(({ m }, g) => {
          const from = Math.min(style, lists[g].length - 1);
          const order = [...lists[g].slice(from), ...lists[g].slice(0, from)];
          if (order[0] === null) return null;
          const pick = order.find((ce) => {
            if (!ce) return false;
            if (m.friend) return true;
            return ce.cost <= money && (used.get(ce.no) || 0) < copies.get(ce.no);
          });
          if (pick && !m.friend) {
            money -= pick.cost;
            used.set(pick.no, (used.get(pick.no) || 0) + 1);
          }
          return pick || null;
        });
      })
      .filter((gear) => {
        const key = gear.map((c) => c?.no).join();
        return !seen.has(key) && seen.add(key);
      });
  }

  function firingOrders(group, shapes) {
    const usable = waves.map((w) =>
      group.filter(({ m }, g) => hitsWave(m.record.nps[shapes[g]], w)).map(({ i }) => i),
    );
    return usable
      .reduce((all, options) => all.flatMap((o) => options.map((i) => [...o, i])), [[]])
      .filter((order) => new Set(order).size === group.length)
      // The last wave is the toughest, so the strongest attacker takes it.
      .filter((order) => {
        const strongest = group.find((g) => usable[usable.length - 1].includes(g.i));
        return strongest && order[order.length - 1] === strongest.i;
      });
  }

  function swapChoices(members, size, firing) {
    if (!canSwap || members.length <= size || size < 3) return [null];
    const plug = size;
    // Without a sacrifice, an unused backline adds nothing to try.
    const opens = firing.some((i) =>
      [...members[i].record.nps].some((np) => np.after.some((e) => e.k === "leave")),
    );
    const options = opens ? [null] : [];
    for (let wave = 1; wave < waves.length; wave += 1)
      for (let out = 0; out < size; out += 1)
        if (!firing.slice(wave).includes(out)) options.push({ wave, out, in: plug });
    return options;
  }

  // A quick pass over every frontline, then a closer look at the best few.
  const order = (a, b) =>
    compareOutcome(a.context, a, b) || cost(a.members) - cost(b.members);
  let found = evaluate(chosenFronts, { allowTrios: false, plugLimit: 2 }).sort(order);
  // When HP is known and nothing clears it yet, more parties deserve a look.
  const enough = found.length && ["clears", "loops"].includes(verdictOf(found[0].context, found[0].waves));
  const promising = found.length
    ? [...new Set(found.map((o) => o.front))].slice(0, enough ? 8 : 24).map((front) => ({ front }))
    : chosenFronts;
  found = [...found, ...evaluate(promising, {})];
  if (!found.length) found = evaluate(chosenFronts.slice(0, 12), { allowShort: true });
  if (!found.length) return { error: "No attacker here can reach every wave." };
  found.sort(order);

  // Look harder at the leaders: more skill orders for the same party.
  found = found.map((o, i) => {
    if (i >= 12 || verdictOf(o.context, o.waves) === "np") return o;
    const better = solve(o.context, { limit: 12, budget: 400 });
    return better && compareOutcome(o.context, better, o) < 0 ? { ...o, ...better } : o;
  });
  found.sort(order);

  /* Three different suggestions */
  const results = [];
  const seen = new Set();
  const signature = (o) =>
    (lockedAttackers.length ? o.members : o.group.map((g) => g.m))
      .map((m) => m.record.no)
      .sort((a, b) => a - b)
      .join();
  for (const outcome of found) {
    if (results.length === 3) break;
    if (seen.has(signature(outcome))) continue;
    seen.add(signature(outcome));
    results.push(present(outcome));
  }
  return { results };

  function present(o) {
    const { context, members, size, group, gear } = o;
    const ceOf = (i) => {
      const g = group.findIndex((a) => a.i === i);
      return g >= 0 ? gear[g] : null;
    };
    const describe = (m, i) => ({
      no: m.record.no,
      friend: m.friend,
      ce: ceOf(i) && { no: ceOf(i).no, mlb: ceOf(i).mlb },
    });
    const all = members.map(describe);
    let spent =
      cost(members) + members.reduce((n, m, i) => n + (m.friend ? 0 : (ceOf(i)?.cost ?? 0)), 0);
    // Fill the backline with the cheapest Servants left over.
    const inside = new Set(members.map((m) => m.record.no));
    const own = () => all.filter((m) => !m.friend).length;
    for (const m of pool.filter((p) => !inside.has(p.record.no)).sort((a, b) => a.record.cost - b.record.cost)) {
      if (size < 3 || all.length === 6 || own() === 5 || spent + m.record.cost > costLimit) break;
      all.push({ no: m.record.no, friend: false, ce: null });
      spent += m.record.cost;
    }
    const verdict = verdictOf(context, o.waves);
    return {
      verdict,
      front: all.slice(0, size),
      back: all.slice(size),
      cost: spent,
      swap: context.swap && context.swap,
      waves: o.waves.map((w, i) => ({
        ...w,
        hp: waves[i].hp,
        damage: Math.round(w.damage),
        actions: o.actions[i].map((a) => ({
          ...a,
          name: (a.unit === MYSTIC ? mystic : context.units[a.unit]).skills[a.skill].name,
        })),
      })),
      unread: unreadOf(members),
      replay: { ...context, actions: o.actions },
    };
  }

  function unreadOf(members) {
    return members
      .filter((m) => [...m.record.skills, ...m.record.nps].some((s) => s.unread))
      .map((m) => m.record.no);
  }
}
