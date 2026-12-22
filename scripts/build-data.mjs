// Regenerates src/data/<region>.json from Atlas Academy: "npm run data".
import { mkdir, writeFile } from "node:fs/promises";
import { delayedSkillIds, trimCE, trimMysticCode, trimServant } from "./trim.mjs";

const API = "https://api.atlasacademy.io";
const regions = { NA: "", JP: "_lang_en" };

async function get(path) {
  const response = await fetch(`${API}/${path}`, {
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

// Look up skills that other skills trigger later, a few at a time.
async function getSkills(region, ids) {
  const queue = [...ids];
  const skills = new Map();
  const worker = async () => {
    for (let id = queue.pop(); id !== undefined; id = queue.pop())
      skills.set(id, await get(`nice/${region}/skill/${id}?lang=en`));
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return skills;
}

async function build(region) {
  const lang = regions[region];
  const file = (name, suffix = "") => get(`export/${region}/${name}${suffix}.json`);
  const [servants, ces, codes, relations, attack, levels] = await Promise.all([
    file("nice_servant", lang),
    file("nice_equip", lang),
    file("nice_mystic_code", lang),
    file("NiceClassRelation"),
    file("NiceClassAttackRate"),
    file("NiceUserLevel"),
  ]);
  const playable = servants
    .filter((s) => s.collectionNo > 0 && s.type !== "enemyCollectionDetail")
    .sort((a, b) => a.collectionNo - b.collectionNo);
  const delayed = await getSkills(region, new Set(playable.flatMap(delayedSkillIds)));
  const classes = [...new Set(playable.map((s) => s.className))];
  const pick = (rates) => Object.fromEntries(classes.map((c) => [c, (rates?.[c] ?? 1000) / 1000]));
  return {
    region,
    date: new Date().toISOString().slice(0, 10),
    servants: playable.map((s) => trimServant(s, delayed)),
    ces: ces
      .filter((c) => c.collectionNo > 0)
      .sort((a, b) => a.collectionNo - b.collectionNo)
      .map(trimCE),
    mysticCodes: codes.map(trimMysticCode),
    classRelation: Object.fromEntries(classes.map((c) => [c, pick(relations[c])])),
    classAttack: pick(attack),
    // Maximum party cost for each Master level, starting at level 1.
    levelCost: Object.values(levels).map((l) => l.maxCost),
  };
}

// One record per line keeps the file small and its changes readable.
function serialize(data) {
  const fields = Object.entries(data).map(([key, value]) =>
    typeof value[0] === "object"
      ? `${JSON.stringify(key)}:[\n${value.map((v) => JSON.stringify(v)).join(",\n")}\n]`
      : `${JSON.stringify(key)}:${JSON.stringify(value)}`,
  );
  return `{\n${fields.join(",\n")}\n}\n`;
}

const built = await Promise.all(Object.keys(regions).map(build));
const folder = new URL("../src/data/", import.meta.url);
await mkdir(folder, { recursive: true });
for (const data of built) {
  await writeFile(new URL(`${data.region}.json`, folder), serialize(data));
  console.log(`${data.region}: ${data.servants.length} Servants, ${data.ces.length} CEs, ${data.mysticCodes.length} Mystic Codes`);
}
