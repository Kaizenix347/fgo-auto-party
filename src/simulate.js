// Plays out three turns for a fixed party: gauge, cooldowns, buffs, refund and
// damage. Enemy attacks, critical hits and face cards are left out, so results
// are estimates. Percentages are plain numbers: 50 means 50%.
const CARD_DAMAGE = { Arts: 1, Buster: 1.5, Quick: 0.8 };
export const CARD_REFUND = { Arts: 3, Buster: 0, Quick: 1 };
// How much NP a hit earns against each enemy class.
const CLASS_REFUND = {
  rider: 1.1,
  caster: 1.2,
  assassin: 0.9,
  berserker: 0.8,
  moonCancer: 1.2,
};
const LOWEST_ROLL = 0.9;
const OVERKILL = 1.5;
const FULL = 99; // The game rounds 99% up to a full gauge.
export const MYSTIC = "mystic";
const BLOCKS_NP = ["stun", "noNp"];
const BLOCKS_SKILLS = ["stun", "noSkill"];
const BLOCKS = ["stun", "noNp", "noSkill"];
const ALLIES = ["ptOne", "ptOneOther", "ptAll", "ptOther", "ptFull"];

const at = (value, level) => (Array.isArray(value) ? value[level - 1] : value);
const atLevel = (effects, level) =>
  effects.map((e) => ({
    ...e,
    ...(e.v !== undefined && { v: at(e.v, level) }),
    ...(e.fx && { fx: atLevel(e.fx, level) }),
  }));

export function createSkills(skills, levels = [10, 10, 10]) {
  return skills.map((s, i) => {
    const fx = atLevel(s.fx, levels[i] ?? 10).filter((e) => e.k !== "tag");
    const has = (k) => fx.some((e) => e.k === k);
    return {
      name: s.name,
      cd: at(s.cd, levels[i] ?? 10),
      fx,
      // Looked up often while searching, so worked out once.
      charges: has("np"),
      form: has("form"),
      swap: has("swap"),
      cools: has("cd"),
      // Leaves its target unable to act on a later turn.
      stuns: fx.some((e) => e.k === "late" && e.fx.some((f) => BLOCKS.includes(f.k))),
      // Stops NPs or skills straight away, for the user or for allies.
      blocksOwnNp: fx.some((e) => BLOCKS_NP.includes(e.k) && e.to === "self"),
      blocksAllyNp: fx.some((e) => BLOCKS_NP.includes(e.k) && ALLIES.includes(e.to)),
      seals: fx.some((e) => BLOCKS_SKILLS.includes(e.k) && ALLIES.includes(e.to)),
      targeted: fx.some((e) => ["ptOne", "ptOneOther"].includes(e.to)),
      selfOnly: fx.every((e) => e.to === "self" || e.k === "swap"),
      turns: Math.min(99, ...fx.filter((e) => e.turns).map((e) => e.turns)),
    };
  });
}

// Combine a Servant's record with its levels, CE and appends.
export function createUnit(record, options = {}) {
  const { np = 1, levels, form = 0, charge = 0, ce = [], reload = false } = options;
  const shape = record.nps[form];
  const constant = [...record.passive, ...ce].filter(
    (e) => ["self", "ptAll", "ptFull"].includes(e.to) && !e.need,
  );
  return {
    no: record.no,
    name: record.name,
    cls: record.cls,
    atk: record.atk,
    traits: record.traits,
    skills: createSkills(record.skills, levels),
    np: shape && {
      ...shape,
      power: at(shape.power, np),
      before: atLevel(shape.before, np),
      after: atLevel(shape.after, np),
    },
    cap: np >= 5 ? 300 : np >= 2 ? 200 : 100,
    gauge: constant.filter((e) => e.k === "np").reduce((n, e) => n + e.v, charge),
    buffs: constant.filter((e) => e.k !== "np"),
    reload,
  };
}

export function start(context) {
  const { units, mystic } = context;
  return {
    wave: 0,
    field: units.map((_, i) => i).slice(0, 3),
    bench: units.map((_, i) => i).slice(3),
    gauge: units.map((u) => Math.min(u.cap, u.gauge)),
    buffs: units.map((u) => u.buffs),
    cooldowns: units.map((u) => u.skills.map(() => 0)),
    used: units.map((u) => u.skills.map(() => false)),
    fired: units.map(() => false),
    mystic: (mystic?.skills || []).map(() => 0),
    enemy: [],
    swapped: false,
  };
}
export const copy = (s) => ({
  ...s,
  field: [...s.field],
  bench: [...s.bench],
  gauge: [...s.gauge],
  buffs: [...s.buffs],
  cooldowns: s.cooldowns.map((c) => [...c]),
  used: s.used.map((c) => [...c]),
  fired: [...s.fired],
  mystic: [...s.mystic],
  enemy: [...s.enemy],
});

function targetsOf(effect, state, user, target) {
  const others = state.field.filter((i) => i !== user);
  switch (effect.to) {
    case "self":
      return user === MYSTIC ? [] : [user];
    case "ptOne":
    case "ptOneOther":
      return target === undefined ? [] : [target];
    case "ptAll":
      return state.field;
    case "ptFull":
      return [...state.field, ...state.bench];
    case "ptOther":
      return others;
    case "ptSelfAnotherFirst":
      return others.slice(0, 1);
    default:
      return [];
  }
}

function apply(effects, context, state, user, target) {
  for (const effect of effects) {
    if (effect.k === "def" || effect.k === "cardres") {
      if (effect.to.startsWith("enemy")) state.enemy.push(effect);
      continue;
    }
    for (const i of targetsOf(effect, state, user, target)) {
      const unit = context.units[i];
      if (effect.need && !effect.need.some((t) => unit.traits.includes(t))) continue;
      if (effect.k === "np")
        state.gauge[i] = Math.min(unit.cap, state.gauge[i] + effect.v);
      else if (effect.k === "drain")
        state.gauge[i] = Math.max(0, state.gauge[i] - effect.v);
      else if (effect.k === "cd")
        state.cooldowns[i] = state.cooldowns[i].map((c) => c - effect.v);
      else if (effect.k === "leave") leave(state, i);
      else if (effect.k !== "form" && effect.k !== "swap")
        state.buffs[i] = [...state.buffs[i], effect];
    }
  }
}

const blocked = (state, unit, kinds) => state.buffs[unit].some((b) => kinds.includes(b.k));
export const canUseSkills = (state, unit) =>
  unit === MYSTIC || !blocked(state, unit, BLOCKS_SKILLS);
export const canFire = (state, unit) => !blocked(state, unit, BLOCKS_NP);
const cannot = (state, unit, what) =>
  blocked(state, unit, ["stun"]) ? "cannot act" : `cannot use ${what}`;

function leave(state, unit) {
  const slot = state.field.indexOf(unit);
  if (slot < 0) return;
  if (state.bench.length) state.field[slot] = state.bench.shift();
  else state.field.splice(slot, 1);
}

export function swapNow(context, state) {
  const { swap } = context;
  if (!swap || state.swapped || swap.wave !== state.wave) return;
  const slot = state.field.indexOf(swap.out);
  const seat = state.bench.indexOf(swap.in);
  if (slot < 0 || seat < 0) throw new Error("Order Change needs both Servants in place");
  state.field[slot] = swap.in;
  state.bench[seat] = swap.out;
  state.swapped = true;
}

export function useSkill(context, state, { unit, skill, target }) {
  const { units, mystic, swap } = context;
  if (swap?.in === unit) swapNow(context, state);
  const isMystic = unit === MYSTIC;
  if (!isMystic && !state.field.includes(unit))
    throw new Error(`${units[unit].name} is not on the field`);
  if (target !== undefined && !state.field.includes(target))
    throw new Error("The target is not on the field");
  if (!canUseSkills(state, unit))
    throw new Error(`${units[unit].name} ${cannot(state, unit, "skills")}`);
  const cooldowns = isMystic ? state.mystic : state.cooldowns[unit];
  if (cooldowns[skill] > 0) throw new Error("That skill is on cooldown");
  const used = (isMystic ? mystic : units[unit]).skills[skill];
  if (!isMystic && state.fired[unit] && used.form)
    throw new Error("This skill changes form and must come before the NP");
  const early = !isMystic && units[unit].reload && !state.used[unit][skill];
  cooldowns[skill] = used.cd - (early ? 1 : 0);
  if (!isMystic) state.used[unit][skill] = true;
  apply(used.fx, context, state, unit, target);
}

const sum = (buffs, k, card) =>
  buffs.reduce(
    (n, b) => (b.k === k && !b.vs && (!card || b.card === card) ? n + b.v : n),
    0,
  );

export function damagePerEnemy(unit, buffs, wave, rules, enemy = []) {
  const { np } = unit;
  if (!np?.power) return 0;
  const relation = rules.classRelation[unit.cls]?.[wave.cls] ?? 1;
  const card = sum(buffs, "card", np.card) + sum(enemy, "cardres", np.card);
  const attack = sum(buffs, "atk") + sum(enemy, "def");
  // Boosts to NP damage buffs do not stack, so only the largest counts.
  const boost = buffs.reduce((n, b) => (b.k === "boost" ? Math.max(n, b.v) : n), 0);
  const strength = sum(buffs, "npd") * (1 + boost / 100);
  return (
    unit.atk *
    (np.power / 100) *
    0.23 *
    CARD_DAMAGE[np.card] *
    (1 + card / 100) *
    (rules.classAttack[unit.cls] ?? 1) *
    relation *
    LOWEST_ROLL *
    (1 + attack / 100) *
    (1 + (sum(buffs, "dmg") + strength) / 100)
  );
}

function refundFor(unit, buffs, wave, damage, enemy) {
  const { np } = unit;
  if (!np.power || !CARD_REFUND[np.card]) return 0;
  const card = sum(buffs, "card", np.card) + sum(enemy, "cardres", np.card);
  const perHit =
    np.gain *
    CARD_REFUND[np.card] *
    (1 + card / 100) *
    (1 + sum(buffs, "gain") / 100) *
    (CLASS_REFUND[wave.cls] ?? 1);
  const total = np.hits.reduce((n, h) => n + h, 0);
  let dealt = 0;
  let refund = 0;
  for (const hit of np.hits) {
    dealt += (damage * hit) / total;
    // Without HP we cannot know about overkill, so assume there is none.
    const over = wave.hp && dealt >= wave.hp ? OVERKILL : 1;
    refund += Math.floor(perHit * over * 100 + 1e-6) / 100;
  }
  return refund * (np.aoe ? wave.count : 1);
}

export const shortfall = (state, unit) =>
  state.gauge[unit] >= FULL ? 0 : Math.round((100 - state.gauge[unit]) * 100) / 100;

// Use the NP, then end the turn.
export function fire(context, state, unit) {
  const { units, waves, rules } = context;
  swapNow(context, state);
  if (!state.field.includes(unit)) throw new Error(`${units[unit].name} is not on the field`);
  if (!canFire(state, unit))
    throw new Error(`${units[unit].name} ${cannot(state, unit, "an NP")}`);
  const attacker = units[unit];
  const wave = waves[state.wave];
  const gauge = state.gauge[unit];
  const short = shortfall(state, unit);
  state.gauge[unit] = 0;
  state.fired[unit] = true;
  apply(attacker.np.before, context, state, unit);
  const buffs = state.buffs[unit];
  const damage = damagePerEnemy(attacker, buffs, wave, rules, state.enemy);
  const refund = refundFor(attacker, buffs, wave, damage, state.enemy);
  state.gauge[unit] = Math.min(attacker.cap, state.gauge[unit] + refund);
  state.buffs[unit] = buffs
    .map((b) => (b.count ? { ...b, count: b.count - 1 } : b))
    .filter((b) => b.count !== 0);
  apply(attacker.np.after, context, state, unit);
  endTurn(context, state);
  const reaches = attacker.np.aoe || wave.count <= 1;
  return {
    unit,
    gauge: Math.round(gauge * 100) / 100,
    short,
    refund: Math.round(refund * 100) / 100,
    damage,
    cleared: wave.hp ? reaches && damage >= wave.hp : null,
    reaches,
  };
}

function endTurn(context, state) {
  const due = [];
  // Work from a copy, because a Servant may leave during the loop.
  for (const i of [...state.field]) {
    state.gauge[i] = Math.min(context.units[i].cap, state.gauge[i] + sum(state.buffs[i], "regen"));
    for (const b of state.buffs[i]) if (b.k === "late" && !(b.after > 1)) due.push([i, b]);
  }
  state.buffs = state.buffs.map((list, i) =>
    state.bench.includes(i)
      ? list
      : list
          .filter((b) => !due.some(([, late]) => late === b))
          .map((b) => ({
            ...b,
            ...(b.turns && { turns: b.turns - 1 }),
            ...(b.after && { after: b.after - 1 }),
          }))
          .filter((b) => b.turns !== 0),
  );
  // Delayed effects start after this turn's countdown, so a one-turn buff
  // lasts through the next turn.
  for (const [i, late] of due) apply(late.fx, context, state, i, i);
  state.cooldowns = state.cooldowns.map((list, i) =>
    state.bench.includes(i) ? list : list.map((c) => c - 1),
  );
  state.mystic = state.mystic.map((c) => c - 1);
  state.enemy = [];
  state.wave += 1;
}

export function simulate(context) {
  const state = start(context);
  const waves = context.waves.map((_, wave) => {
    for (const action of context.actions[wave]) useSkill(context, state, action);
    return fire(context, state, context.firing[wave]);
  });
  return { waves, loops: waves.every((w) => w.short === 0) };
}
