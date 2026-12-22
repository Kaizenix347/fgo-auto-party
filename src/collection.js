import { canonicalName, norm } from "./data.js";

// Saved entries hold names and classes as well as IDs, because earlier versions
// used different IDs and some Servants are missing from one region.
const GOALS = ["farming", "boss", "survival"];
export const ENEMIES = [
  "any",
  "saber",
  "archer",
  "lancer",
  "rider",
  "caster",
  "assassin",
  "berserker",
  "ruler",
  "avenger",
  "alterEgo",
  "moonCancer",
  "foreigner",
  "pretender",
];
export const ORDER_CHANGE = 20; // Mystic Code: Chaldea Combat Uniform

export const storageKey = (region) => `chaldea-party-lab:${region}`;

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function readSaved(storage, region) {
  const key = storageKey(region);
  try {
    const text = storage.getItem(key);
    if (!text) return {};
    try {
      const data = JSON.parse(text);
      if (isObject(data)) return data;
    } catch {}
    // Keep unreadable data so a later save cannot destroy it.
    storage.setItem(`${key}:corrupt`, text);
  } catch (error) {
    console.warn("Saved collection could not be read:", error);
  }
  return {};
}

// Older versions saved plain names and [name, count] pairs.
function entries(list) {
  return (Array.isArray(list) ? list : [])
    .map((entry) => {
      if (typeof entry === "string") return { name: entry };
      if (Array.isArray(entry)) return { name: entry[0], count: entry[1] };
      return entry;
    })
    .filter((entry) => isObject(entry) && (entry.id || entry.name));
}
const savedEntries = (data) => ({
  owned: entries(data.ownedServants || data.ownedNames),
  core: entries(data.coreServants || data.coreNames),
  ces: entries(data.ceCounts),
});

const findServant = (entry, servants) =>
  servants.find((unit) => unit.id === entry.id) ||
  // Different Servants share a name, so trust the name alone only for old
  // saves that have no class.
  servants.find((unit) =>
    entry.className
      ? canonicalName(unit.name) === canonicalName(entry.name) &&
        norm(unit.className).replace(" ", "") === norm(entry.className).replace(" ", "")
      : canonicalName(unit.name) === canonicalName(entry.name),
  );
const findCE = (entry, ces) =>
  ces.find((ce) => ce.id === entry.id) ||
  ces.find((ce) => canonicalName(ce.name) === canonicalName(entry.name));

export function resolveCollection(data, { servants, ces }) {
  const saved = savedEntries(data);
  const ids = (list) =>
    list.map((entry) => findServant(entry, servants)?.id).filter(Boolean);
  const ownedIds = ids(saved.owned);
  return {
    owned: new Set(ownedIds),
    core: [...new Set(ids(saved.core))].slice(0, 3),
    ceCounts: Object.fromEntries(
      // When two entries match one CE, the first one is shown and edited.
      saved.ces
        .toReversed()
        .map((entry) => [
          findCE(entry, ces)?.id,
          Math.max(0, Math.min(6, Number(entry.count) || 0)),
        ])
        .filter(([id]) => id),
    ),
    hidden: saved.owned.length - ownedIds.length,
  };
}

// Combine the current picks with saved entries this catalog cannot show, so
// saving from the offline sample never drops them.
export function mergeCollection(previous, { servants, ces }, state) {
  const saved = savedEntries(previous);
  const mergeServants = (list, ids) => {
    const known = new Map();
    const unknown = [];
    for (const entry of list) {
      const id = findServant(entry, servants)?.id;
      if (id) known.set(id, [...(known.get(id) || []), entry]);
      else unknown.push(entry);
    }
    const current = ids.flatMap((id) => {
      if (known.has(id)) return known.get(id);
      const unit = servants.find((item) => item.id === id);
      return unit ? [{ id, name: unit.name, className: unit.className }] : [];
    });
    return [...current, ...unknown];
  };

  const seen = new Set();
  const savedCEs = saved.ces.map((entry) => {
    const id = findCE(entry, ces)?.id;
    if (!id || seen.has(id)) return entry;
    seen.add(id);
    return { ...entry, count: state.ceCounts[id] || 0 };
  });
  const newCEs = ces
    .filter((ce) => state.ceCounts[ce.id] > 0 && !seen.has(ce.id))
    .map((ce) => ({ id: ce.id, name: ce.name, count: state.ceCounts[ce.id] }));

  return {
    ownedServants: mergeServants(saved.owned, [...state.owned]),
    coreServants: mergeServants(saved.core, state.core),
    ceCounts: [...savedCEs, ...newCEs].filter((entry) => entry.count !== 0),
  };
}

const clamp = (value, low, high, fallback) => {
  const number = Number(value ?? NaN);
  return Number.isFinite(number)
    ? Math.max(low, Math.min(high, Math.round(number)))
    : fallback;
};
const idList = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((id) => ["string", "number"].includes(typeof id))
    .map(String);

function readWave(wave) {
  const hp = Number(wave?.hp);
  return {
    count: clamp(wave?.count, 1, 6, 3),
    cls: ENEMIES.includes(wave?.cls) ? wave.cls : "any",
    hp: Number.isFinite(hp) && hp > 0 ? Math.round(hp) : null,
  };
}
export function readDetails(details) {
  const levels = Array.isArray(details.levels) ? details.levels : [];
  return {
    np: clamp(details.np, 1, 5, 1),
    levels: [0, 1, 2].map((i) => clamp(levels[i], 1, 10, 10)),
    append2: clamp(details.append2, 0, 20, 0),
    append5: details.append5 === true,
  };
}

export function readSettings(data) {
  const cost = Number(data.cost ?? NaN);
  const enemy = String(data.enemy || "any");
  const enemyKey = enemy[0].toLowerCase() + enemy.slice(1);
  const waves = Array.isArray(data.waves) ? data.waves : [];
  return {
    goal: GOALS.includes(data.goal) ? data.goal : "farming",
    enemy: ENEMIES.includes(enemyKey) ? enemyKey : "any",
    friend: typeof data.friend === "boolean" ? data.friend : true,
    cost: Number.isFinite(cost) && cost >= 0 ? cost : 112,
    waves: [0, 1, 2].map((i) => readWave(waves[i])),
    mysticCode:
      data.mysticCode === 0 || Number(data.mysticCode) > 0
        ? Number(data.mysticCode)
        : ORDER_CHANGE,
    details: Object.fromEntries(
      Object.entries(isObject(data.details) ? data.details : {})
        .filter(([, d]) => isObject(d))
        .map(([id, d]) => [id, readDetails(d)]),
    ),
    excluded: idList(data.excluded),
    limitBroken: idList(data.limitBroken),
    teams: (Array.isArray(data.teams) ? data.teams : []).filter(isObject),
  };
}

const BACKUP_APP = "chaldea-party-lab";
const REGIONS = ["NA", "JP"];
const LIST_FIELDS = [
  "ownedServants",
  "ownedNames",
  "coreServants",
  "coreNames",
  "ceCounts",
];

export function createBackup(storage, now = new Date()) {
  const regions = {};
  for (const region of REGIONS) {
    const data = readSaved(storage, region);
    if (Object.keys(data).length) regions[region] = data;
  }
  return JSON.stringify(
    {
      app: BACKUP_APP,
      version: 1,
      exportedAt: now.toISOString(),
      regions,
    },
    null,
    2,
  );
}

export function parseBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("This file is not a readable backup.");
  }
  if (backup?.app !== BACKUP_APP)
    throw new Error("This is not a Chaldea Party Lab backup.");
  if (backup.version !== 1)
    throw new Error("This backup version is not supported.");
  const regions = {};
  for (const region of REGIONS) {
    const data = backup.regions?.[region];
    if (data === undefined) continue;
    const lists = isObject(data)
      ? LIST_FIELDS.filter((field) => data[field] !== undefined)
      : [];
    const valid =
      lists.length > 0 &&
      lists.every(
        (field) =>
          Array.isArray(data[field]) &&
          entries(data[field]).length === data[field].length,
      );
    if (!valid) throw new Error(`The ${region} data in this backup is damaged.`);
    regions[region] = data;
  }
  if (!Object.keys(regions).length)
    throw new Error("This backup has no collections in it.");
  return regions;
}

export function restoreBackup(storage, regions) {
  const previous = Object.keys(regions).map((region) => {
    const key = storageKey(region);
    return [key, storage.getItem(key)];
  });
  try {
    for (const [region, data] of Object.entries(regions))
      storage.setItem(storageKey(region), JSON.stringify(data));
  } catch (error) {
    for (const [key, text] of previous) {
      if (text === null) storage.removeItem(key);
      else storage.setItem(key, text);
    }
    throw error;
  }
}
