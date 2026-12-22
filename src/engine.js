const triangle = {
  Saber: "Lancer",
  Lancer: "Archer",
  Archer: "Saber",
  Rider: "Caster",
  Caster: "Assassin",
  Assassin: "Rider",
};
const weak = {
  Saber: "Archer",
  Lancer: "Saber",
  Archer: "Lancer",
  Rider: "Assassin",
  Caster: "Rider",
  Assassin: "Caster",
};
const has = (unit, tag) => unit.tags?.includes(tag);
const unitCost = (u) => u.cost;
// A friend's Servant uses none of the player's cost. The friend is tracked by
// slot because it may be a copy of a Servant the player also fields.
const partyCost = (party, friendSlot) =>
  party.reduce(
    (total, unit, slot) => total + (slot === friendSlot ? 0 : unitCost(unit)),
    0,
  );

// Higher scores mean a better fit for the selected battle plan.
function roleScore(unit, goal, enemy) {
  let score = unit.role === "damage" ? 12 : unit.role === "support" ? 10 : 5;
  if (goal === "farming") {
    score += has(unit, "aoe") ? 9 : 0;
    score += has(unit, "charge") ? 5 : 0;
    score -= has(unit, "single") ? 4 : 0;
  }
  if (goal === "boss") {
    score += has(unit, "single") ? 8 : 0;
    score += has(unit, "defense") || has(unit, "heal") ? 4 : 0;
  }
  if (goal === "survival") {
    score +=
      has(unit, "defense") || has(unit, "heal") || has(unit, "survival")
        ? 8
        : 0;
    score += has(unit, "taunt") ? 4 : 0;
  }
  if (enemy !== "any") {
    if (
      triangle[unit.className] === enemy ||
      (unit.className === "Berserker" && unit.role === "damage")
    )
      score += 8;
    if (weak[unit.className] === enemy) score -= 6;
  }
  return score;
}
function scoreFront(front, goal, enemy) {
  const damage = front.filter((x) => x.role === "damage");
  const supports = front.filter((x) => x.role === "support");
  let score = front.reduce((n, x) => n + roleScore(x, goal, enemy), 0);
  for (const d of damage) {
    for (const s of supports) {
      // Matching a support's NP card is not the same as a card-type buff.
      if (
        ["Arts", "Buster", "Quick"].includes(d.card) &&
        has(s, d.card.toLowerCase())
      )
        score += 7;
      if (has(s, "charge")) score += 5;
      if (has(s, "np") && goal === "farming") score += 3;
      if (has(s, "crit") && goal === "boss") score += 3;
    }
  }
  if (damage.length === 1 && supports.length === 2) score += 13;
  else if (damage.length === 2 && supports.length === 1)
    score += goal === "farming" ? 11 : 6;
  else if (damage.length === 0) score -= 16;
  if (goal === "survival")
    score +=
      front.filter(
        (x) => has(x, "defense") || has(x, "heal") || has(x, "survival"),
      ).length * 5;
  if (goal === "farming")
    score += damage.filter((x) => has(x, "aoe")).length * 4;
  return score;
}
function ceScore(ce, servant, goal) {
  // Unknown CEs still remain usable. We simply avoid claiming a special synergy.
  let score = 1;
  const damage = servant.role === "damage";
  if (damage) {
    if (has(ce, "charge")) score += goal === "farming" ? 10 : 5;
    if (has(ce, "np")) score += 9;
    if (has(ce, "attack")) score += 5;
    if (has(ce, servant.card?.toLowerCase())) score += 7;
    if (has(ce, "crit") && goal === "boss") score += 6;
  } else {
    if (has(ce, "support")) score += 8;
    if (has(ce, "defense")) score += goal === "survival" ? 9 : 4;
    if (has(ce, "charge")) score += 2;
  }
  return score;
}
function assignCEs(party, ces, costLimit, goal, friendSlot) {
  // Treat every owned CE copy as a separate item, then use each at most once.
  const base = partyCost(party, friendSlot);
  if (base > costLimit) return null;
  let remaining = costLimit - base;
  const copies = ces.flatMap((ce) =>
    Array.from({ length: Math.min(6, ce.quantity || 0) }, () => ce),
  );
  const assignments = Array(party.length).fill(null);
  let ceTotal = 0;

  // Pick the strongest CE/Servant match across all unfilled slots each time.
  // This avoids spending the only damage CE on a support just because it is first.
  while (copies.length) {
    let best = null;
    party.forEach((servant, slot) => {
      if (slot === friendSlot || assignments[slot]) return;
      copies.forEach((ce, copyIndex) => {
        if (unitCost(ce) <= remaining) {
          const score = ceScore(ce, servant, goal) + 1 - unitCost(ce) * 0.025;
          if (!best || score > best.score) best = { slot, copyIndex, score };
        }
      });
    });

    if (!best) break;
    const [ce] = copies.splice(best.copyIndex, 1);
    assignments[best.slot] = ce;
    remaining -= unitCost(ce);
    ceTotal += best.score;
  }
  return { assignments, cost: costLimit - remaining, ceScore: ceTotal };
}
function reasons(units, friendSlot, goal, enemy, assignments) {
  const out = [];
  const front = units.map((unit, slot) =>
    slot === friendSlot ? { ...unit, name: `${unit.name} (friend)` } : unit,
  );
  const damage = front.find((s) => s.role === "damage");
  const supports = front.filter((s) => s.role === "support");
  if (damage && supports.length) {
    const match = supports.find((s) => has(s, damage.card?.toLowerCase()));
    if (match)
      out.push(`${match.name} supports ${damage.name}'s ${damage.card} focus.`);
    const chargers = supports.filter((s) => has(s, "charge"));
    if (chargers.length)
      out.push(
        `${chargers.map((s) => s.name).join(" and ")} ${chargers.length === 1 ? "brings" : "bring"} NP charge support.`,
      );
  }
  if (goal === "farming" && front.some((s) => has(s, "aoe")))
    out.push("AoE damage helps clear farming waves.");
  if (
    goal === "survival" &&
    front.some((s) => has(s, "defense") || has(s, "heal"))
  )
    out.push("Defensive or healing tools improve staying power.");
  if (enemy !== "any" && front.some((s) => triangle[s.className] === enemy))
    out.push(`Includes class advantage against ${enemy}.`);
  if (assignments.some(Boolean))
    out.push("Craft Essences are assigned within the cost limit.");
  if (!out.length)
    out.push("This lineup fits your selected roster and cost limit.");
  return out.slice(0, 4);
}
const choose = (items, n) => {
  if (n === 0) return [[]];
  if (items.length < n) return [];
  const result = [];
  function walk(start, picked) {
    if (picked.length === n) {
      result.push([...picked]);
      return;
    }
    for (let i = start; i <= items.length - (n - picked.length); i++) {
      picked.push(items[i]);
      walk(i + 1, picked);
      picked.pop();
    }
  }
  walk(0, []);
  return result;
};

export function suggest({
  servants,
  ces,
  owned,
  core,
  friend,
  goal = "balanced",
  enemy = "any",
  costLimit = 112,
}) {
  // A chosen core always stays in the frontline. Candidate teammates must be
  // owned, except for one optional friend support Servant.
  const byId = new Map(servants.map((s) => [s.id, s]));
  const locked = core.map((id) => byId.get(id)).filter(Boolean);
  if (!locked.length)
    return { error: "Choose at least one core Servant to build around." };
  if (locked.length > 3)
    return { error: "Choose no more than three core Servants." };
  const unownedCore = locked.filter((s) => !owned.has(s.id));
  if (unownedCore.length > (friend ? 1 : 0))
    return {
      error: friend
        ? "Only one unowned core Servant can use the friend support slot."
        : "Own your core Servant or enable a friend support slot.",
    };
  const ownedUnits = servants.filter(
    (s) => owned.has(s.id) && !core.includes(s.id),
  );
  // Any support may come from a friend, including one the player owns.
  const friendCandidates =
    friend && !unownedCore.length
      ? servants.filter((s) => s.role === "support")
      : [];
  const coreFriendSlot = unownedCore.length
    ? locked.indexOf(unownedCore[0])
    : null;
  const need = 3 - locked.length;
  // Keep the cheapest units alongside the best ones, so a frontline that fits
  // the cost limit is always considered when one exists.
  const frontPool = [
    ...new Set([
      ...ownedUnits
        .toSorted((a, b) => roleScore(b, goal, enemy) - roleScore(a, goal, enemy))
        .slice(0, 20),
      ...ownedUnits
        .toSorted((a, b) => unitCost(a) - unitCost(b))
        .slice(0, need),
    ]),
  ];
  const fronts = [];
  for (const countFriend of friendCandidates.length && need ? [0, 1] : [0]) {
    for (const group of choose(frontPool, need - countFriend)) {
      const own = [...locked, ...group];
      if (countFriend) {
        for (const support of friendCandidates)
          fronts.push({ front: [...own, support], friendSlot: own.length });
      } else fronts.push({ front: own, friendSlot: coreFriendSlot });
    }
  }
  if (!fronts.length)
    return { error: "Add enough owned Servants to complete the frontline." };
  const unique = [];
  const seen = new Set();
  for (const row of fronts) {
    const ids = row.front.map((x) => x.id).sort();
    const key = [...ids, `friend:${row.front[row.friendSlot]?.id}`].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(row);
    }
  }
  const ranked = unique
    .filter((row) => partyCost(row.front, row.friendSlot) <= costLimit)
    .map((row) => ({
      ...row,
      baseScore: scoreFront(row.front, goal, enemy),
    }))
    .sort((a, b) => b.baseScore - a.baseScore)
    .slice(0, 50);
  const results = [];
  for (const row of ranked) {
    const { front, friendSlot } = row;
    const used = new Set(
      front.filter((_, slot) => slot !== friendSlot).map((s) => s.id),
    );
    const remainingCost = costLimit - partyCost(front, friendSlot);
    let backCost = 0;
    const back = [];
    const eligibleBack = servants
      .filter((s) => owned.has(s.id) && !used.has(s.id))
      .sort(
        (a, b) =>
          unitCost(a) - unitCost(b) ||
          roleScore(b, "survival", enemy) - roleScore(a, "survival", enemy),
      );
    for (const unit of eligibleBack) {
      if (back.length === 3) break;
      if (backCost + unitCost(unit) <= remainingCost) {
        back.push(unit);
        backCost += unitCost(unit);
      }
    }
    const party = [...front, ...back];
    const ce = assignCEs(party, ces, costLimit, goal, friendSlot);
    if (!ce) continue;
    const score = Math.round(row.baseScore + ce.ceScore * 0.4);
    results.push({
      front,
      back,
      ces: ce.assignments,
      cost: ce.cost,
      score,
      reasons: reasons(front, friendSlot, goal, enemy, ce.assignments),
      friendSlot,
    });
  }
  results.sort((a, b) => b.score - a.score);
  const distinct = [];
  const signatures = new Set();
  for (const result of results) {
    const key = result.front
      .map((s) => s.id)
      .sort()
      .join("|");
    if (!signatures.has(key)) {
      signatures.add(key);
      distinct.push(result);
    }
    if (distinct.length === 3) break;
  }
  if (!distinct.length)
    return {
      error:
        "No party fits this cost limit. Raise it or use lower-cost Servants.",
    };
  return { results: distinct };
}
