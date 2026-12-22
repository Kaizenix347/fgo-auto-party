// Turns data into HTML. Nothing here reads or changes the app's state.
import { className } from "./data.js";

export const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );

export function portrait(item) {
  const img = item?.face
    ? `<img src="${escapeHtml(item.face)}" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  const letter = item?.className?.[0] || item?.name?.[0] || "✦";
  return `<span class="portrait">${img}${escapeHtml(letter)}</span>`;
}
const stars = (n) => `<span class="stars">${"★".repeat(Math.min(5, n || 0))}</span>`;
export const options = (list, selected) =>
  list
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}" ${String(value) === String(selected) ? "selected" : ""}>${escapeHtml(label)}</option>`,
    )
    .join("");
export const enemyOptions = (classes, selected) =>
  options(
    classes.map((c) => [c, c === "any" ? "Any / mixed" : className(c)]),
    selected,
  );

export function coreTray(servants) {
  return Array.from({ length: 3 }, (_, i) => {
    const servant = servants[i];
    if (!servant) return `<div class="core-slot">＋ Core pick ${i + 1}</div>`;
    return `
      <div class="core-slot filled">
        ${portrait(servant)}
        <div>
          <strong>${escapeHtml(servant.name)}</strong>
          <small>${escapeHtml(servant.className)}</small>
        </div>
        <button data-remove-core="${escapeHtml(servant.id)}"
                aria-label="Remove ${escapeHtml(servant.name)}">×</button>
      </div>`;
  }).join("");
}

export function servantRow(servant, { owned, core, excluded, open, details }) {
  const name = escapeHtml(servant.name);
  const id = escapeHtml(servant.id);
  return `
    <div class="catalog-item">
      ${portrait(servant)}
      <div class="catalog-copy">
        <strong title="${name}">${name}</strong>
        <small>${escapeHtml(servant.className)} · ${stars(servant.rarity)}${excluded ? " · Excluded" : ""}</small>
      </div>
      <div class="item-actions">
        <button class="tiny-btn ${owned ? "on" : ""}" data-own="${id}"
                aria-label="${owned ? "Remove" : "Add"} ${name} ${owned ? "from" : "to"} owned">
          ${owned ? "✓ Own" : "＋ Own"}
        </button>
        <button class="tiny-btn ${core ? "core-on" : ""}" data-core="${id}"
                aria-label="${core ? "Remove" : "Select"} ${name} as core"
                title="Build around">${core ? "★" : "☆"}</button>
        <button class="tiny-btn" data-details="${id}" aria-expanded="${open}"
                aria-label="Levels for ${name}" title="Levels">⋯</button>
      </div>
      ${open ? detailsForm(id, name, excluded, details) : ""}
    </div>`;
}

function detailsForm(id, name, excluded, details) {
  const input = (field, label, value, min, max) => `
    <label>${label}
      <input type="number" data-detail="${id}" data-field="${field}"
             min="${min}" max="${max}" value="${value}">
    </label>`;
  return `
    <div class="details" role="group" aria-label="Levels for ${name}">
      ${input("np", "NP level", details.np, 1, 5)}
      ${details.levels.map((level, i) => input(`skill${i}`, `Skill ${i + 1}`, level, 1, 10)).join("")}
      ${input("append2", "Append 2 (% NP)", details.append2, 0, 20)}
      <label class="check"><input type="checkbox" data-detail="${id}" data-field="append5"
             ${details.append5 ? "checked" : ""}> Append 5</label>
      <label class="check"><input type="checkbox" data-exclude="${id}"
             ${excluded ? "checked" : ""}> Never suggest</label>
    </div>`;
}

export function ceRow(ce, count, mlb) {
  const name = escapeHtml(ce.name);
  const id = escapeHtml(ce.id);
  return `
    <div class="catalog-item">
      ${portrait(ce)}
      <div class="catalog-copy">
        <strong title="${name}">${name}</strong>
        <small>Cost ${ce.cost} · ${stars(ce.rarity)}</small>
      </div>
      <button class="tiny-btn ${mlb ? "core-on" : ""}" data-mlb="${id}"
              aria-pressed="${mlb}" title="Max limit broken"
              aria-label="${name} is max limit broken">MLB</button>
      <div class="quantity">
        <button data-ce="${id}" data-delta="-1" aria-label="Remove one ${name}">−</button>
        <strong>${count}</strong>
        <button data-ce="${id}" data-delta="1" aria-label="Add one ${name}">＋</button>
      </div>
    </div>`;
}

export function wavesForm(waves, classes) {
  return waves
    .map(
      (wave, i) => `
      <div class="wave" role="group" aria-label="Wave ${i + 1}">
        <strong>Wave ${i + 1}</strong>
        <label>Enemies
          <input type="number" min="1" max="6" value="${wave.count}" data-wave="${i}" data-field="count">
        </label>
        <label>Class
          <select data-wave="${i}" data-field="cls">${enemyOptions(classes, wave.cls)}</select>
        </label>
        <label>HP each (optional)
          <input type="number" min="0" step="1000" placeholder="Unknown" value="${wave.hp ?? ""}"
                 data-wave="${i}" data-field="hp">
        </label>
      </div>`,
    )
    .join("");
}

export const excludedChips = (servants) =>
  servants.length
    ? `<span>Never suggested:</span> ${servants
        .map(
          (s) =>
            `<button class="chip" data-include="${escapeHtml(s.id)}" aria-label="Allow ${escapeHtml(s.name)} again">${escapeHtml(s.name)} ×</button>`,
        )
        .join("")}`
    : "";

/* ---------- Team cards ---------- */

const VERDICT = {
  clears: ["Clears (estimate)", "good"],
  loops: ["Loops, damage unknown", "good"],
  damage: ["Short on damage", "warn"],
  np: ["Short on NP", "bad"],
};
const thousands = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));

// "find" looks up Servants and CEs by collection number.
export function teamCard(team, find, { title, tag, buttons = "", editable = false }) {
  const all = [...team.front, ...team.back];
  const servant = (m) =>
    find.servant(m?.no) || { name: `Unknown Servant (No. ${m?.no})`, className: "?" };
  const name = (slot) =>
    slot === "mystic"
      ? "Mystic Code"
      : `${servant(all[slot]).name}${all[slot]?.friend ? " (friend)" : ""}`;
  const member = (m) => {
    const unit = servant(m);
    const ce = m.ce && find.ce(m.ce.no);
    const gear = m.friend
      ? `Friend support${ce ? ` · ${ce.name}${m.ce.mlb ? " (MLB)" : ""}` : ""}`
      : ce
        ? `${ce.name}${m.ce.mlb ? " (MLB)" : ""}`
        : "Any CE";
    const tools =
      editable && !m.friend
        ? `<span class="member-tools">
            <button data-core-add="${escapeHtml(unit.id)}" title="Keep in every suggestion" aria-label="Lock ${escapeHtml(unit.name)}">Lock</button>
            <button data-replace="${escapeHtml(unit.id)}" title="Never suggest, and search again" aria-label="Exclude ${escapeHtml(unit.name)}">Swap</button>
          </span>`
        : "";
    return `
      <div class="team-member">
        ${portrait(unit)}
        <strong title="${escapeHtml(unit.name)}">${escapeHtml(unit.name)}</strong>
        <small title="${escapeHtml(gear)}">${escapeHtml(gear)}</small>
        ${tools}
      </div>`;
  };
  const empty = Array.from(
    { length: Math.max(0, 3 - team.back.length) },
    () =>
      '<div class="team-member"><span class="portrait">＋</span><small>Empty slot</small></div>',
  ).join("");
  const [verdict, tone] = VERDICT[team.verdict] || [`${team.score} points`, "plain"];

  return `
    <article class="suggestion-card ${tag === "BEST MATCH" ? "top" : ""}">
      <div class="suggestion-head">
        <span class="rank">${escapeHtml(tag)}</span>
        <span class="verdict ${tone}">${escapeHtml(verdict)}</span>
      </div>
      <h3>${escapeHtml(title)}</h3>
      <div class="team-label">FRONTLINE</div>
      <div class="team-row">${team.front.map(member).join("")}</div>
      <div class="team-label">BACKLINE</div>
      <div class="team-row">${team.back.map(member).join("")}${empty}</div>
      ${team.waves.length ? turnGuide(team, name) : ""}
      ${
        team.reasons.length
          ? `<div class="team-label">WHY IT WORKS</div>
             <ul class="reason-list">${team.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`
          : ""
      }
      ${notes(team, name, find)}
      <div class="cost-line">Party cost ${team.cost}</div>
      <div class="card-buttons">${buttons}</div>
    </article>`;
}

function turnGuide(team, name) {
  const waves = team.waves.map((wave, i) => {
    const swap =
      team.swap?.wave === i
        ? `<li class="swap">Order Change: ${escapeHtml(name(team.swap.out))} out, ${escapeHtml(name(team.swap.in))} in</li>`
        : "";
    const steps = wave.actions.map((a) => {
      const target =
        a.target !== undefined && a.target !== a.unit ? ` → ${name(a.target)}` : "";
      return {
        after: a.unit === team.swap?.in,
        html: `<li>${escapeHtml(`${name(a.unit)}: ${a.name}${target}`)}</li>`,
      };
    });
    // The swap happens just before the incoming Servant's first skill.
    const at = steps.findIndex((s) => s.after);
    const html = steps.map((s) => s.html);
    if (swap) html.splice(at < 0 ? html.length : at, 0, swap);
    const result = wave.short
      ? `<strong class="bad">${wave.short}% NP short</strong>`
      : `about ${thousands(wave.damage)}${wave.hp ? ` of ${thousands(wave.hp)} HP` : ""} per enemy${wave.refund ? `, ${Math.round(wave.refund)}% NP back` : ""}`;
    return `
      <li>
        <strong>Wave ${i + 1}</strong>
        <ul>${html.join("")}<li class="np">${escapeHtml(name(wave.unit))} NP: ${result}</li></ul>
      </li>`;
  });
  return `<div class="team-label">TURN BY TURN</div><ol class="turns">${waves.join("")}</ol>`;
}

function notes(team, name, find) {
  const out = [];
  const weak = team.waves.find((w) => w.short > 0);
  if (weak && weak.short <= 20)
    out.push(
      `Append 2 on ${name(weak.unit)} (up to 20% starting NP) or a stronger starting-charge CE could close the gap.`,
    );
  else if (weak)
    out.push("Add a Servant who can charge allies, turn on friend support, or add a starting-charge CE.");
  const low = team.waves.find((w) => w.cleared === false);
  if (!weak && low)
    out.push(`${name(low.unit)} needs about ${(low.hp / low.damage).toFixed(1)}x more damage. A higher NP level or class advantage would help most.`);
  const unread = team.unread.map((no) => find.servant(no)?.name).filter(Boolean);
  if (unread.length)
    out.push(`Some NP charge effects of ${[...new Set(unread)].join(" and ")} are not counted, so the real result may be better.`);
  return out.map((n) => `<p class="note">${escapeHtml(n)}</p>`).join("");
}

export function savedTeams(teams, find) {
  if (!teams.length) return "";
  const row = (team, i) => {
    const names = team.front.map((m) => find.servant(m.no)?.name || "Unknown").join(", ");
    return `
      <li>
        <span><strong>${escapeHtml(names)}</strong>
        <small>${escapeHtml(team.goal)} · ${escapeHtml(VERDICT[team.verdict]?.[0] || "Ranked")}</small></span>
        <button class="tiny-btn" data-view-team="${i}">View</button>
        <button class="tiny-btn" data-delete-team="${i}" aria-label="Delete ${escapeHtml(names)}">Delete</button>
      </li>`;
  };
  return `
    <div class="suggestions-header"><h2>Saved teams</h2></div>
    <ul class="saved-list">${teams.map(row).join("")}</ul>`;
}
