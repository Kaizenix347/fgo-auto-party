// Ranks parties for boss fights and survival. Farming has its own planner.
// Scores compare parties with each other; they are not damage predictions.
import { createUnit, damagePerEnemy } from "./simulate.js";

const ALLY = ["ptOne", "ptOneOther", "ptAll", "ptOther", "ptFull"];
// Buffs the caster gives to others but does not receive.
const OTHERS = ["ptOther", "ptOneOther", "ptSelfAnotherFirst"];
const skillEffects = (unit) => unit.record.skills.flatMap((s) => s.fx);
const tagCount = (unit, tags) =>
  [...skillEffects(unit), ...unit.record.nps[0].before, ...unit.record.nps[0].after].filter(
    (e) => e.k === "tag" && tags.includes(e.tag),
  ).length;
// A friend's Servant uses none of the player's cost. The friend is tracked by
// slot because it may be a copy of a Servant the player also fields.
const partyCost = (party, friendSlot) =>
  party.reduce((n, unit, slot) => n + (slot === friendSlot ? 0 : unit.cost), 0);

export function suggest({
  servants,
  rules,
  ces,
  owned,
  core,
  excluded = [],
  details = {},
  friend,
  goal = "boss",
  enemy = "any",
  costLimit = 112,
}) {
  const wave = { count: 1, cls: enemy };
  const byId = new Map(servants.map((s) => [s.id, s]));
  const banned = new Set(excluded);

  // A friend's Servant keeps the assumed levels, even when it is a copy of one
  // whose levels the player has set.
  const asFriend = (unit) => ({ ...unit, isFriend: true });
  const levelsOf = (unit) => (unit.isFriend ? {} : details[unit.id] || {});
  const leveled = new Map();
  const atLevels = (unit) =>
    cached(leveled, unit, () => {
      const { np = 1, levels } = levelsOf(unit);
      const shape = createUnit(unit.record, { np, levels });
      return { skills: shape.skills.flatMap((s) => s.fx), before: shape.np?.before || [] };
    });
  const cached = (map, key, make) => {
    if (!map.has(key)) map.set(key, make());
    return map.get(key);
  };
  const allyCharge = (unit) =>
    atLevels(unit)
      .skills.filter((e) => e.k === "np" && ALLY.includes(e.to))
      .reduce((n, e) => n + e.v, 0);

  /* Scoring */
  const shapes = new Map();
  const shapesOf = (unit) => {
    if (!shapes.has(unit)) {
      const d = levelsOf(unit);
      shapes.set(
        unit,
        unit.record.nps
          .map((np, form) => ({ np, form }))
          .filter(({ np }) => np.power)
          .map(({ form }) => createUnit(unit.record, { np: d.np, levels: d.levels, form })),
      );
    }
    return shapes.get(unit);
  };
  // Buffs a Servant can give to others, looked up once.
  const gifts = new Map();
  const giftsOf = (ally) => {
    if (!gifts.has(ally))
      gifts.set(
        ally,
        [...atLevels(ally).skills, ...atLevels(ally).before]
          .filter((e) => (ALLY.includes(e.to) || e.to.startsWith("enemy")) && e.v)
          .filter((e) => !e.vs && !["np", "cd", "gain", "regen"].includes(e.k)),
      );
    return gifts.get(ally);
  };
  // One fully buffed NP against a single enemy.
  function burst(unit, allies, ce = []) {
    const given = allies.flatMap((ally) =>
      giftsOf(ally).filter(
        (e) => !e.need || e.need.some((t) => unit.record.traits.includes(t)),
      ),
    );
    const debuffs = given.filter((e) => ["def", "cardres"].includes(e.k));
    return Math.max(
      0,
      ...shapesOf(unit).map((shape) => {
        const own = [...shape.skills.flatMap((s) => s.fx), ...shape.np.before].filter(
          (e) => e.v && !OTHERS.includes(e.to),
        );
        const enemySide = own.filter((e) => ["def", "cardres"].includes(e.k));
        const buffs = [...shape.buffs, ...own, ...given, ...ce].filter(
          (e) => !["def", "cardres", "np"].includes(e.k),
        );
        return damagePerEnemy(shape, buffs, wave, rules, [...debuffs, ...enemySide]);
      }),
    );
  }
  const guards = new Map();
  const guard = (unit) => {
    if (!guards.has(unit)) guards.set(unit, guardOf(unit));
    return guards.get(unit);
  };
  const guardOf = (unit) =>
    tagCount(unit, ["defense"]) * 5 +
    tagCount(unit, ["heal"]) * 5 +
    tagCount(unit, ["taunt"]) * 4 +
    tagCount(unit, ["guts"]) * 3;
  const solo = new Map();
  const soloBurst = (unit) => {
    if (!solo.has(unit)) solo.set(unit, burst(unit, []));
    return solo.get(unit);
  };
  const roles = new Map();
  const isAttacker = (unit) => {
    if (!roles.has(unit)) roles.set(unit, soloBurst(unit) > 0 && allyCharge(unit) < 50);
    return roles.get(unit);
  };

  function rate(unit) {
    const damage = isAttacker(unit) ? soloBurst(unit) / 4000 : 0;
    if (goal === "survival") return guard(unit) + damage * 0.5;
    const support = atLevels(unit)
      .skills.filter((e) => ALLY.includes(e.to) && !e.vs && e.v)
      .reduce((n, e) => n + e.v, 0);
    return damage + support * 0.25 + guard(unit) * 0.4;
  }
  function scoreFront(front) {
    const best = Math.max(
      0,
      ...front.map((unit, slot) =>
        isAttacker(unit) ? burst(unit, front.filter((_, i) => i !== slot)) : 0,
      ),
    );
    const attackers = front.filter(isAttacker).length;
    const protection = front.reduce((n, unit) => n + guard(unit), 0);
    const charge = Math.min(100, front.reduce((n, unit) => n + allyCharge(unit), 0));
    const crit = front.reduce((n, unit) => n + tagCount(unit, ["crit"]), 0);
    const penalty = attackers ? 0 : 30;
    return goal === "survival"
      ? protection * 1.5 + best / 10000 + charge * 0.05 - penalty
      : best / 2500 + charge * 0.15 + crit * 1.5 + protection * 0.3 - penalty;
  }

  /* Craft Essences */
  const ceValues = new Map();
  function ceValue(ce, unit) {
    const key = `${ce.id}:${unit.id}`;
    if (ceValues.has(key)) return ceValues.get(key);
    const { record } = ce;
    const fx = record.owner ? [] : ce.mlb ? record.mlb : record.fx;
    const charge = fx.filter((e) => e.k === "np").reduce((n, e) => n + e.v, 0);
    const safe = fx.filter((e) => e.k === "tag" && ["defense", "heal", "guts"].includes(e.tag)).length;
    const gain = isAttacker(unit) ? burst(unit, [], fx) / soloBurst(unit) - 1 : 0;
    const value =
      gain * 40 + charge * (isAttacker(unit) ? 0.1 : 0.06) + safe * (goal === "survival" ? 6 : 1);
    ceValues.set(key, value);
    return value;
  }
  function assignCEs(party, friendSlot) {
    let remaining = costLimit - partyCost(party, friendSlot);
    const copies = new Map(ces.map((ce) => [ce, Math.min(6, ce.quantity || 0)]));
    const assignments = Array(party.length).fill(null);
    let total = 0;
    // Take the best remaining match each time, so an attacker's CE is not
    // spent on a support that happens to come first.
    for (;;) {
      let best = null;
      party.forEach((unit, slot) => {
        if (slot === friendSlot || assignments[slot]) return;
        for (const [ce, left] of copies) {
          if (!left || ce.cost > remaining) continue;
          const value = ceValue(ce, unit);
          if (value > 0 && (!best || value > best.value)) best = { slot, ce, value };
        }
      });
      if (!best) break;
      copies.set(best.ce, copies.get(best.ce) - 1);
      assignments[best.slot] = best.ce;
      remaining -= best.ce.cost;
      total += best.value;
    }
    return { assignments, cost: costLimit - remaining, value: total };
  }

  /* Candidates */
  const locked = core
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((s) => (owned.has(s.id) ? s : asFriend(s)));
  if (locked.length > 3) return { error: "Choose no more than three core Servants." };
  const unowned = locked.filter((s) => !owned.has(s.id));
  if (unowned.length > (friend ? 1 : 0))
    return {
      error: friend
        ? "Only one unowned core Servant can use the friend support slot."
        : "Own your core Servant or enable a friend support slot.",
    };
  const need = 3 - locked.length;
  const available = servants.filter(
    (s) => owned.has(s.id) && !banned.has(s.id) && !core.includes(s.id),
  );
  const byRate = available
    .map((unit) => ({ unit, value: rate(unit) }))
    .sort((a, b) => b.value - a.value)
    .map((r) => r.unit);
  // Keep the cheapest units alongside the best ones, so a frontline that fits
  // the cost limit is always considered when one exists.
  const pool = [
    ...new Set([
      ...byRate.slice(0, 16),
      ...[...available].sort((a, b) => a.cost - b.cost).slice(0, need),
    ]),
  ];
  const friends =
    friend && !unowned.length && need
      ? servants
          .filter((s) => !banned.has(s.id))
          .map(asFriend)
          .filter((s) => !isAttacker(s))
          .map((unit) => ({ unit, value: rate(unit) }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 12)
          .map((r) => r.unit)
      : [];
  const coreFriend = unowned.length ? locked.indexOf(unowned[0]) : null;
  const fronts = [];
  for (const group of combinations(pool, need))
    fronts.push({ front: [...locked, ...group], friendSlot: coreFriend });
  if (friends.length)
    for (const group of combinations(pool, need - 1)) {
      const own = [...locked, ...group];
      for (const unit of friends) fronts.push({ front: [...own, unit], friendSlot: own.length });
    }
  if (!fronts.length) return { error: "Add enough owned Servants to complete the frontline." };

  const ranked = fronts
    .filter((row) => partyCost(row.front, row.friendSlot) <= costLimit)
    .map((row) => ({ ...row, base: scoreFront(row.front) }))
    .sort((a, b) => b.base - a.base);
  if (!ranked.length)
    return { error: "No party fits this cost limit. Raise it or use lower-cost Servants." };

  const seen = new Set();
  const results = [];
  for (const { front, friendSlot, base } of ranked) {
    const key = front.map((s) => s.id).sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const back = backline(front, friendSlot);
    const gear = assignCEs([...front, ...back], friendSlot);
    results.push({
      front,
      back,
      ces: gear.assignments,
      cost: gear.cost,
      score: Math.round(base + gear.value * 0.4),
      reasons: reasons(front, friendSlot),
      friendSlot,
    });
    if (results.length === 30) break;
  }
  results.sort((a, b) => b.score - a.score);
  return { results: results.slice(0, 3) };

  function backline(front, friendSlot) {
    const used = new Set(front.filter((_, i) => i !== friendSlot).map((s) => s.id));
    // A party holds five of your own Servants plus one support.
    const room = 5 - used.size;
    let left = costLimit - partyCost(front, friendSlot);
    const back = [];
    const order = [...available].sort((a, b) => a.cost - b.cost || guard(b) - guard(a));
    for (const unit of order) {
      if (back.length === Math.min(3, room)) break;
      if (used.has(unit.id) || unit.cost > left) continue;
      back.push(unit);
      left -= unit.cost;
    }
    return back;
  }

  function reasons(front, friendSlot) {
    // Work with slots, because a friend may be a copy of an owned Servant.
    const slots = front.map((unit, slot) => ({
      unit,
      name: slot === friendSlot ? `${unit.name} (friend)` : unit.name,
      damage: isAttacker(unit) ? burst(unit, front.filter((_, i) => i !== slot)) : 0,
    }));
    const names = (list) => list.map((s) => s.name).join(" and ");
    const out = [];
    const lead = slots.reduce((a, b) => (b.damage > a.damage ? b : a));
    if (lead.damage) {
      const np = levelsOf(lead.unit).np || 1;
      out.push(
        `${lead.name}'s NP deals about ${Math.round(lead.damage / 1000)}k at NP${np} with every buff active.`,
      );
      const relation = rules.classRelation[lead.unit.record.cls]?.[enemy] ?? 1;
      if (relation > 1) out.push(`${lead.name} deals ${relation}x damage to this class.`);
    }
    const chargers = slots.filter((s) => s !== lead && allyCharge(s.unit) >= 20);
    if (chargers.length) out.push(`NP charge for allies: ${names(chargers)}.`);
    const protectors = slots.filter((s) => guard(s.unit) >= 8);
    if (protectors.length) out.push(`Defense and healing: ${names(protectors)}.`);
    return out.length ? out : ["This lineup fits your roster and cost limit."];
  }
}

function combinations(items, size) {
  if (size === 0) return [[]];
  return items.flatMap((item, i) =>
    combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  );
}
