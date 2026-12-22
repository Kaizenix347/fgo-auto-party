// Turns Atlas Academy records into the small records the app uses.
// Percentages are stored as plain numbers: 50 means 50%.
const CARDS = { 1: "Arts", 2: "Buster", 3: "Quick", arts: "Arts", buster: "Buster", quick: "Quick" };
const CARD_TRAITS = { cardArts: "Arts", cardBuster: "Buster", cardQuick: "Quick" };

// Buffs the planner uses. Everything here has a value in tenths of a percent.
const BUFFS = {
  upAtk: "atk",
  upDamage: "dmg",
  upNpdamage: "npd",
  upCommandall: "card",
  upDropnp: "gain",
  downDefence: "def",
  downDefencecommandall: "cardres",
  buffRate: "boost",
};
// Buffs that matter only to the boss and survival scores.
const TRAITS = {
  upDefence: "defense",
  invincible: "defense",
  specialInvincible: "defense",
  avoidance: "defense",
  downAtk: "defense",
  guts: "guts",
  regainHp: "heal",
  upHate: "taunt",
  upCriticaldamage: "crit",
  regainStar: "stars",
};
// Effects that stop a Servant from acting, using NPs or using skills.
const BLOCKS = { donotAct: "stun", donotNoble: "noNp", donotSkill: "noSkill" };
const DELAYED = ["selfturnendFunction", "delayFunction"];
// Effects on NP gauge or cooldowns that we cannot calculate, so we warn.
const WARN = [
  "gainNpFromTargets",
  "gainNpBuffIndividualSum",
  "gainNpIndividualSum",
  "gainNpTargetSum",
  "gainMultiplyNp",
  "moveState",
  "extendBuffturn",
];

// Requirements we cannot assume are met: stars, HP, battle points, luck.
const CONDITIONS = [
  "StarHigher",
  "ActSetWeight",
  "UseRate",
  "RatioHPLow",
  "RatioHPHigh",
  "RatioHPRangeLow",
  "RatioHPRangeHigh",
  "TriggeredTargetHpRateRange",
  "FieldIndividuality",
  "CheckBattlePointPhaseRange",
  "CheckOverChargeStageRange",
];

const round = (value) => Math.round(value * 100) / 100;
function values(svals, divisor, key = "Value") {
  const list = svals.map((s) => round((s[key] ?? 0) / divisor));
  return list.every((v) => v === list[0]) ? list[0] : list;
}

export function trimEffects(functions, delayed = new Map()) {
  const fx = [];
  const unread = new Set();
  for (const f of functions) {
    if (f.funcTargetTeam === "enemy") continue;
    const base = f.svals?.[0] || {};
    const type = f.funcType;
    // Event-only bonuses do not apply to ordinary quests.
    if (base.EventId || f.funcquestTvals?.length) continue;
    // When a skill offers a choice, count the first option.
    if (base.ActSelectIndex > 0) continue;
    const need = (f.functvals || []).map((t) => t.id);
    const to = f.funcTargetType;
    const conditional =
      CONDITIONS.some((name) => base[name] !== undefined) ||
      (to === "self" && need.length > 0);
    const add = (effect) => {
      if ((base.Rate ?? 1000) < 1000) {
        if (["np", "cd"].includes(effect.k)) unread.add(`${type} (chance)`);
        return;
      }
      if (conditional) {
        if (["np", "cd"].includes(effect.k)) unread.add(`${type} (condition)`);
        return;
      }
      if (need.length) effect.need = need;
      fx.push(effect);
    };
    if (type === "gainNp") add({ k: "np", to, v: values(f.svals, 100) });
    else if (type === "lossNp" && !to.startsWith("enemy"))
      add({ k: "drain", to, v: values(f.svals, 100) });
    else if (type === "shortenSkill") add({ k: "cd", to, v: values(f.svals, 1) });
    else if (type === "gainHp") add({ k: "tag", to, tag: "heal" });
    else if (type === "gainStar") add({ k: "tag", to, tag: "stars" });
    else if (type === "transformServant") add({ k: "form", to });
    else if (type === "replaceMember") add({ k: "swap", to });
    else if (type === "forceInstantDeath") add({ k: "leave", to });
    else if (WARN.includes(type)) unread.add(type);
    else if (type === "addState" || type === "addStateShort")
      for (const b of f.buffs || []) addBuff(b, f, to, base, add, unread, delayed);
  }
  return { fx, unread: [...unread] };
}

function addBuff(b, f, to, base, add, unread, delayed) {
  const timing = {};
  if (base.Turn > 0) timing.turns = base.Turn;
  if (base.Count > 0) timing.count = base.Count;
  if (BUFFS[b.type]) {
    const effect = { k: BUFFS[b.type], to, v: values(f.svals, 10), ...timing };
    const cards = (b.ckSelfIndv || []).map((t) => CARD_TRAITS[t.name]);
    const resisted = (b.ckOpIndv || []).map((t) => CARD_TRAITS[t.name]);
    if (effect.k === "card" || effect.k === "cardres") {
      effect.card = [...cards, ...resisted].find(Boolean);
      // Extra Attack and other special cards do not affect NPs.
      if (!effect.card) return;
    } else if (b.ckOpIndv?.length || b.ckSelfIndv?.length) effect.vs = true;
    add(effect);
  } else if (b.type === "regainNp")
    add({ k: "regen", to, v: values(f.svals, 100), ...timing });
  else if (b.type === "shortenSkillAfterUseSkill")
    add({ k: "reload", to, v: values(f.svals, 1, "Count") });
  else if (BLOCKS[b.type]) {
    if (!to.startsWith("enemy")) add({ k: BLOCKS[b.type], to, ...timing });
  }
  else if (b.type === "upChagetd") return;
  else if (TRAITS[b.type]) add({ k: "tag", to, tag: TRAITS[b.type] });
  else if (DELAYED.includes(b.type)) {
    const skill = delayed.get(base.Value);
    if (!skill) {
      unread.add(b.type);
      return;
    }
    const inner = trimEffects(skill.functions, delayed);
    const useful = inner.fx.filter((e) => e.k !== "tag");
    if (useful.length) add({ k: "late", to, fx: useful, ...(b.type === "delayFunction" && { after: base.Turn }) });
    inner.unread.forEach((u) => unread.add(u));
  }
}

export function delayedSkillIds(record) {
  const ids = new Set();
  const groups = [...(record.skills || []), ...(record.noblePhantasms || [])];
  for (const { functions } of groups)
    for (const f of functions)
      if (f.funcTargetTeam !== "enemy")
        for (const b of f.buffs || [])
          if (DELAYED.includes(b.type) && f.svals[0]?.Value) ids.add(f.svals[0].Value);
  return [...ids];
}

// The newest version has the highest priority. A version that changes form
// comes first, because it is the one available at the start of a battle.
function newest(list, key) {
  const best = new Map();
  const rank = (item) => [
    item.functions.some((f) => f.funcType === "transformServant") ? 1 : 0,
    item.priority,
    item.id,
  ];
  for (const item of list) {
    const current = best.get(key(item));
    if (!current) best.set(key(item), item);
    else {
      const [a, b] = [rank(item), rank(current)];
      const i = a.findIndex((v, n) => v !== b[n]);
      if (i >= 0 && a[i] > b[i]) best.set(key(item), item);
    }
  }
  return [...best.values()];
}

function trimSkill(skill, delayed) {
  const { fx, unread } = trimEffects(skill.functions, delayed);
  return {
    name: skill.name,
    cd: values(skill.coolDown.map((Value) => ({ Value })), 1),
    fx,
    ...(unread.length && { unread }),
  };
}

const damageOf = (np) => np.functions.find((f) => /^damageNp/.test(f.funcType));

function trimNP(np, delayed) {
  const damage = damageOf(np);
  const split = damage ? np.functions.indexOf(damage) : np.functions.length;
  const before = trimEffects(np.functions.slice(0, split), delayed);
  const after = trimEffects(np.functions.slice(split + 1), delayed);
  const unread = [...new Set([...before.unread, ...after.unread])];
  return {
    card: CARDS[np.card],
    aoe: damage ? damage.funcTargetType === "enemyAll" : null,
    power: damage ? values(damage.svals, 10) : 0,
    gain: round((np.npGain?.np?.[0] ?? 0) / 100),
    hits: np.npDistribution,
    before: before.fx,
    after: after.fx,
    ...(unread.length && { unread }),
  };
}

export function trimServant(s, delayed = new Map()) {
  const target = (np) => damageOf(np)?.funcTargetType;
  return {
    no: s.collectionNo,
    name: s.name,
    cls: s.className,
    rarity: s.rarity,
    cost: s.cost,
    atk: s.atkMax,
    attr: s.attribute,
    face: s.extraAssets?.faces?.ascension?.[1] || null,
    traits: s.traits.map((t) => t.id),
    skills: newest(s.skills, (k) => k.num)
      .sort((a, b) => a.num - b.num)
      .map((k) => trimSkill(k, delayed)),
    nps: newest(s.noblePhantasms, (n) => `${n.card}:${target(n)}`).map((n) =>
      trimNP(n, delayed),
    ),
    passive: trimEffects(s.classPassive.flatMap((p) => p.functions)).fx.filter(
      (e) => e.k !== "tag",
    ),
  };
}

export function trimCE(c) {
  const at = (limit) => {
    // Use the strongest version of each skill available at this limit break.
    const usable = c.skills.filter((s) => s.condLimitCount <= limit);
    const best = new Map();
    for (const s of usable)
      if (!best.has(s.num) || s.condLimitCount >= best.get(s.num).condLimitCount)
        best.set(s.num, s);
    return trimEffects([...best.values()].flatMap((s) => s.functions)).fx;
  };
  return {
    no: c.collectionNo,
    name: c.name,
    rarity: c.rarity,
    cost: c.cost,
    face: Object.values(c.extraAssets?.faces?.equip || {})[0] || null,
    ...(c.bondEquipOwner && { owner: true }),
    fx: at(0),
    mlb: at(4),
  };
}

export function trimMysticCode(m) {
  return {
    id: m.id,
    name: m.name,
    skills: m.skills.map((s) => trimSkill(s)),
  };
}
