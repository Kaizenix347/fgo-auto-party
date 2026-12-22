// A team as plain data: what the page shows, saves and shares. Links come from
// other people, so readTeam checks every field.
const VERDICTS = ["clears", "loops", "damage", "np", "ranked"];
const text = (value, limit = 200) => String(value ?? "").slice(0, limit);
const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const list = (value, limit) => (Array.isArray(value) ? value.slice(0, limit) : []);

const memberOf = (m) => ({
  no: number(m?.no),
  friend: m?.friend === true,
  ce: m?.ce ? { no: number(m.ce.no), mlb: m.ce.mlb === true } : null,
});

export function fromPlan(party, region) {
  return readTeam({ ...party, region, goal: "farming" });
}

export function fromRanking(party, region, goal) {
  const all = [...party.front, ...party.back].map((unit, slot) => ({
    no: unit.record.no,
    friend: slot === party.friendSlot,
    ce: party.ces[slot] && { no: party.ces[slot].record.no, mlb: Boolean(party.ces[slot].mlb) },
  }));
  return readTeam({
    region,
    goal,
    verdict: "ranked",
    cost: party.cost,
    score: party.score,
    reasons: party.reasons,
    front: all.slice(0, 3),
    back: all.slice(3),
  });
}

export function readTeam(data) {
  const front = list(data?.front, 3).map(memberOf);
  if (!front.length) throw new Error("This link does not contain a team.");
  const back = list(data.back, 3).map(memberOf);
  const size = front.length + back.length;
  const slot = (value) =>
    Number.isInteger(value) && value >= 0 && value < size ? value : undefined;
  return {
    region: data.region === "JP" ? "JP" : "NA",
    goal: ["farming", "boss", "survival"].includes(data.goal) ? data.goal : "farming",
    verdict: VERDICTS.includes(data.verdict) ? data.verdict : "ranked",
    cost: number(data.cost),
    score: number(data.score),
    front,
    back,
    swap: data.swap
      ? { wave: number(data.swap.wave), out: slot(data.swap.out), in: slot(data.swap.in) }
      : null,
    reasons: list(data.reasons, 6).map((r) => text(r)),
    unread: list(data.unread, 6).map(number),
    waves: list(data.waves, 3).map((w) => ({
      unit: slot(w?.unit),
      short: number(w?.short),
      refund: number(w?.refund),
      damage: number(w?.damage),
      hp: number(w?.hp) || null,
      cleared: typeof w?.cleared === "boolean" ? w.cleared : null,
      actions: list(w?.actions, 24).map((a) => ({
        unit: a?.unit === "mystic" ? "mystic" : slot(a?.unit),
        target: slot(a?.target),
        name: text(a?.name, 80),
      })),
    })),
  };
}

export function encodeTeam(team) {
  const bytes = new TextEncoder().encode(JSON.stringify(team));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
export function decodeTeam(code) {
  let data;
  try {
    const raw = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
    data = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
  } catch {
    throw new Error("This team link is damaged.");
  }
  return readTeam(data);
}
