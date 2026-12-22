// Loads the game data built by "npm run data" and prepares it for the page.
const CLASS_NAMES = {
  alterEgo: "Alter Ego",
  moonCancer: "Moon Cancer",
  beastEresh: "Beast",
  unBeastOlgaMarie: "Beast",
};
export const className = (cls) =>
  CLASS_NAMES[cls] || cls[0].toUpperCase() + cls.slice(1);

// Common community names, so people can search the way they talk.
export const NICKNAMES = {
  "Altria Caster": "castoria artoria",
  "Koyanskaya of Light": "koyan light kol vitch",
  "Koyanskaya of Dark": "koyan dark kod",
  "Scáthach-Skadi": "skadi cskadi",
  "Zhuge Liang (Lord El-Melloi II)": "waver",
  "Sima Yi (Reines)": "reines",
  "Lady Avalon": "proto merlin",
  "Altria Pendragon": "artoria saber arturia",
  "Altria Pendragon (Alter)": "salter lalter artoria",
  "Jeanne d'Arc (Alter)": "jalter",
  "Space Ishtar": "ashtart",
  "Edmond Dantès": "monte cristo",
  Heracles: "hercules herc",
  "Aesc the Rain Witch": "morgan caster",
  Mélusine: "lancelot tam lin",
  Gilgamesh: "gil",
  "Oda Nobunaga": "nobu",
  "Minamoto-no-Raikou": "raikou mama",
  "Van Gogh": "gogh",
  Ozymandias: "ozy",
  Ereshkigal: "eresh",
  Quetzalcoatl: "quetz",
};

export const norm = (text) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

// Every word must match, so "caster gil" narrows the list.
export const matches = (item, text) =>
  norm(text)
    .split(" ")
    .every((word) => item.search.includes(word));

export function prepareCatalog(data) {
  return {
    data,
    date: data.date,
    rules: {
      classRelation: data.classRelation,
      classAttack: data.classAttack,
    },
    mysticCodes: data.mysticCodes,
    levelCost: data.levelCost,
    servants: data.servants.map((record) => ({
      id: String(record.no),
      name: record.name,
      className: className(record.cls),
      rarity: record.rarity,
      cost: record.cost,
      face: record.face,
      search: norm(
        `${record.name} ${className(record.cls)} ${NICKNAMES[record.name] || ""}`,
      ),
      record,
    })),
    ces: data.ces.map((record) => ({
      id: String(record.no),
      name: record.name,
      rarity: record.rarity,
      cost: record.cost,
      face: record.face,
      search: norm(record.name),
      record,
    })),
  };
}

export async function loadCatalog(region) {
  const response = await fetch(`/data/${region}.json`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(`Catalog request failed: ${response.status}`);
  return prepareCatalog(await response.json());
}

// Names used by the sample catalog in earlier versions of the app.
const OLD_NAMES = {
  "artoria caster": "altria caster",
  "senko muramasa": "senji muramasa",
  "zhuge liang el melloi ii": "zhuge liang lord el melloi ii",
  reines: "sima yi reines",
  dantes: "edmond dantes",
  "ibuki doji berserker": "ibuki douji berserker",
  "ocean flyer": "ocean flier",
  "fragment of 2030": "a fragment of 2030",
};
export const canonicalName = (name) => OLD_NAMES[norm(name)] || norm(name);
