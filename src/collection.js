import { sameServant } from "./data.js";

// Saved entries hold names and classes as well as IDs, because the offline
// sample and Atlas Academy use different IDs.
const GOALS = ["balanced", "farming", "boss", "survival"];
const ENEMIES = [
  "any",
  "Saber",
  "Archer",
  "Lancer",
  "Rider",
  "Caster",
  "Assassin",
  "Berserker",
];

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
  servants.find((unit) => entry.className && sameServant(unit, entry)) ||
  servants.find((unit) => unit.name === entry.name);
const findCE = (entry, ces) =>
  ces.find((ce) => ce.id === entry.id) ||
  ces.find((ce) => ce.name === entry.name);

export function resolveCollection(data, { servants, ces }) {
  const saved = savedEntries(data);
  const ids = (list) =>
    list.map((entry) => findServant(entry, servants)?.id).filter(Boolean);
  const ownedIds = ids(saved.owned);
  return {
    owned: new Set(ownedIds),
    core: [...new Set(ids(saved.core))].slice(0, 3),
    ceCounts: Object.fromEntries(
      saved.ces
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
  const merge = (list, find, ids, create) => {
    const known = new Map();
    const unknown = [];
    for (const entry of list) {
      const id = find(entry)?.id;
      if (!id) unknown.push(entry);
      else if (!known.has(id)) known.set(id, entry);
    }
    const current = ids.map((id) => known.get(id) || create(id));
    return [...current.filter(Boolean), ...unknown];
  };
  const mergeServants = (list, ids) =>
    merge(
      list,
      (entry) => findServant(entry, servants),
      ids,
      (id) => {
        const unit = servants.find((item) => item.id === id);
        return unit && { id, name: unit.name, className: unit.className };
      },
    );
  const counted = Object.keys(state.ceCounts).filter(
    (id) => state.ceCounts[id] > 0,
  );
  const mergedCEs = merge(
    saved.ces,
    (entry) => findCE(entry, ces),
    counted,
    (id) => {
      const ce = ces.find((item) => item.id === id);
      return ce && { id, name: ce.name };
    },
  ).map((entry) => {
    const id = findCE(entry, ces)?.id;
    return id ? { ...entry, count: state.ceCounts[id] } : entry;
  });

  return {
    ownedServants: mergeServants(saved.owned, [...state.owned]),
    coreServants: mergeServants(saved.core, state.core),
    ceCounts: mergedCEs,
  };
}

export function readSettings(data) {
  const cost = Number(data.cost ?? NaN);
  return {
    goal: GOALS.includes(data.goal) ? data.goal : "balanced",
    enemy: ENEMIES.includes(data.enemy) ? data.enemy : "any",
    friend: typeof data.friend === "boolean" ? data.friend : true,
    cost: Number.isFinite(cost) && cost >= 0 ? cost : 112,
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
    const valid =
      isObject(data) &&
      LIST_FIELDS.every(
        (field) => data[field] === undefined || Array.isArray(data[field]),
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
