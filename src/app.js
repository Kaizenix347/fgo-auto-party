import {
  ENEMIES,
  createBackup,
  mergeCollection,
  parseBackup,
  readDetails,
  readSaved,
  readSettings,
  resolveCollection,
  restoreBackup,
  storageKey,
} from "./collection.js";
import { loadCatalog, matches } from "./data.js";
import { suggest } from "./engine.js";
import {
  ceRow,
  coreTray,
  enemyOptions,
  escapeHtml,
  excludedChips,
  options,
  savedTeams,
  servantRow,
  teamCard,
  wavesForm,
} from "./render.js";
import { decodeTeam, encodeTeam, fromPlan, fromRanking, readTeam } from "./team.js";

const getElement = (selector) => document.querySelector(selector);
const EMPTY = { servants: [], ces: [], mysticCodes: [], levelCost: [], rules: {} };
const PAGE = { servants: 12, ces: 8 };
const state = {
  region: "NA",
  status: "loading", // then "live" or "offline"
  ...EMPTY,
  owned: new Set(),
  core: [],
  ceCounts: {},
  hidden: 0,
  ...readSettings({}),
  // The rest is not saved.
  filter: "all",
  classFilter: "",
  rarityFilter: "",
  servantLimit: PAGE.servants,
  ceLimit: PAGE.ces,
  open: null, // Servant whose levels are being edited
  result: null, // { teams } or { error } or { busy }
  viewed: null, // { team, title } from a link or the saved list
};
const SETTINGS = Object.keys(readSettings({}));

/* ---------- Saving ---------- */

// Reading localStorage itself can throw when a browser blocks it, so look it up
// on each call, where the error is handled.
const storage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

function save() {
  // Until the catalog settles we cannot tell which saved entries it knows.
  if (state.status === "loading") return;
  const data = {
    ...mergeCollection(readSaved(storage, state.region), state, state),
    ...Object.fromEntries(SETTINGS.map((name) => [name, state[name]])),
  };
  try {
    localStorage.setItem(storageKey(state.region), JSON.stringify(data));
  } catch (error) {
    // The builder still works when a browser blocks local storage.
    console.warn("Collection could not be saved in this browser:", error);
  }
}
function loadSaved() {
  const data = readSaved(storage, state.region);
  Object.assign(state, resolveCollection(data, state), readSettings(data));
  state.teams = state.teams.flatMap((team) => {
    try {
      return [readTeam(team)];
    } catch {
      return [];
    }
  });
}

/* ---------- Rendering ---------- */

const byId = (id) => state.servants.find((s) => s.id === String(id));
const find = {
  servant: byId,
  ce: (no) => state.ces.find((c) => c.id === String(no)),
};

function renderSettings() {
  const farming = state.goal === "farming";
  getElement("#goal").value = state.goal;
  getElement("#friend").checked = state.friend;
  getElement("#cost").value = state.cost;
  getElement("#enemy").innerHTML = enemyOptions(ENEMIES, state.enemy);
  getElement("#mystic").innerHTML = options(
    [[0, "None"], ...state.mysticCodes.map((m) => [m.id, m.name.replace("Mystic Code: ", "")])],
    state.mysticCode,
  );
  getElement("#waves").innerHTML = farming ? wavesForm(state.waves, ENEMIES) : "";
  getElement("#enemy-field").hidden = farming;
  getElement("#mystic-field").hidden = !farming;
  getElement("#excluded").innerHTML = excludedChips(state.excluded.map(byId).filter(Boolean));
}

function filteredServants() {
  const query = getElement("#servant-search").value;
  return state.servants.filter(
    (s) =>
      matches(s, query) &&
      (state.filter === "all" || state.owned.has(s.id) === (state.filter === "owned")) &&
      (!state.classFilter || s.className === state.classFilter) &&
      (state.rarityFilter === "" || s.rarity === Number(state.rarityFilter)),
  );
}

function renderServants() {
  const list = filteredServants().sort(
    (a, b) =>
      Number(state.core.includes(b.id)) - Number(state.core.includes(a.id)) ||
      Number(state.owned.has(b.id)) - Number(state.owned.has(a.id)) ||
      a.name.localeCompare(b.name),
  );
  getElement("#core-count").textContent = `${state.core.length} / 3 selected`;
  getElement("#core-tray").innerHTML = coreTray(state.core.map(byId));
  getElement("#servant-list").innerHTML =
    list
      .slice(0, state.servantLimit)
      .map((s) =>
        servantRow(s, {
          owned: state.owned.has(s.id),
          core: state.core.includes(s.id),
          excluded: state.excluded.includes(s.id),
          open: state.open === s.id,
          details: readDetails(state.details[s.id] || {}),
        }),
      )
      .join("") || '<div class="empty-state">No Servants match your search.</div>';
  getElement("#servant-page-status").textContent =
    `Showing ${Math.min(list.length, state.servantLimit)} of ${list.length}`;
  getElement("#servant-more").hidden = list.length <= state.servantLimit;
  const own = list.filter((s) => state.owned.has(s.id)).length;
  const add = getElement("#own-shown");
  add.textContent = `Add all ${list.length - own} matching`;
  add.hidden = own === list.length;
  const remove = getElement("#disown-shown");
  remove.textContent = `Remove all ${own} matching`;
  remove.hidden = own === 0;
  getElement("#servant-count").textContent = `${state.owned.size} owned`;
  getElement("#stat-servants").textContent = state.owned.size;
  getElement("#stat-core").textContent = `${state.core.length} / 3`;
}

function renderCEs() {
  const query = getElement("#ce-search").value;
  const list = state.ces
    .filter((ce) => matches(ce, query))
    .sort(
      (a, b) =>
        (state.ceCounts[b.id] || 0) - (state.ceCounts[a.id] || 0) || a.name.localeCompare(b.name),
    );
  getElement("#ce-list").innerHTML =
    list
      .slice(0, state.ceLimit)
      .map((ce) => ceRow(ce, state.ceCounts[ce.id] || 0, state.limitBroken.includes(ce.id)))
      .join("") || '<div class="empty-state">No Craft Essences match your search.</div>';
  const total = Object.values(state.ceCounts).reduce((a, b) => a + b, 0);
  getElement("#ce-count").textContent = `${total} copies owned`;
  getElement("#stat-ces").textContent = total;
  getElement("#ce-page-status").textContent =
    `Showing ${Math.min(list.length, state.ceLimit)} of ${list.length}`;
  getElement("#ce-more").hidden = list.length <= state.ceLimit;
}

function renderClassFilter() {
  const classes = [...new Set(state.servants.map((s) => s.className))].sort();
  getElement("#class-filter").innerHTML = options(
    [["", "Any class"], ...classes.map((c) => [c, c])],
    state.classFilter,
  );
}

const GOAL_NAMES = { farming: "3-turn farming", boss: "boss", survival: "survival" };
function assumptions() {
  if (state.goal !== "farming")
    return "Points compare these parties with each other. Skills are assumed 10/10/10 at NP1 unless you set levels.";
  const code = state.mysticCodes.find((m) => m.id === state.mysticCode);
  return `Estimates at the lowest damage roll, without critical hits or event bonuses. Assumes 10/10/10 skills and NP1 unless you set levels, ${
    code ? `${code.name.replace("Mystic Code: ", "")} at level 10` : "no Mystic Code"
  }, and a friend with 10/10/10 skills.`;
}

function renderResults(scroll = false) {
  const target = getElement("#suggestions");
  const { result } = state;
  if (!result) target.innerHTML = "";
  else if (result.busy)
    target.innerHTML = '<div class="empty-state" role="status"><strong>Planning…</strong>Trying skill orders for your best parties.</div>';
  else if (result.error)
    target.innerHTML = `<div class="empty-state" role="alert"><strong>Couldn’t make a party yet</strong>${escapeHtml(result.error)}</div>`;
  else {
    const titles = ["Recommended party", "Alternate lineup", "Another option"];
    target.innerHTML = `
      <div class="suggestions-header">
        <div>
          <h2>Suggested lineups</h2>
          <p>Ranked for ${GOAL_NAMES[state.goal]}. ${escapeHtml(assumptions())}</p>
        </div>
      </div>
      <div class="suggestion-grid">
        ${result.teams
          .map((team, i) =>
            teamCard(team, find, {
              title: titles[i],
              tag: i ? `OPTION ${i + 1}` : "BEST MATCH",
              editable: true,
              buttons: `
                <button class="tiny-btn" data-save-team="${i}">Save team</button>
                <button class="tiny-btn" data-share-team="${i}">Copy link</button>`,
            }),
          )
          .join("")}
      </div>`;
  }
  if (scroll && result) target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderTeams() {
  getElement("#teams").innerHTML = savedTeams(state.teams, find);
  const { viewed } = state;
  if (viewed?.error) {
    getElement("#viewed").innerHTML =
      `<div class="empty-state" role="alert"><strong>Couldn’t open this team</strong>${escapeHtml(viewed.error)}</div>`;
    return;
  }
  getElement("#viewed").innerHTML = viewed
    ? `<div class="suggestion-grid">${teamCard(viewed.team, find, {
        title: viewed.title,
        tag: `${viewed.team.region} · ${GOAL_NAMES[viewed.team.goal]}`,
        buttons: '<button class="tiny-btn" data-close-team>Close</button>',
      })}</div>`
    : "";
}

function render() {
  renderSettings();
  renderClassFilter();
  renderServants();
  renderCEs();
  renderResults();
  renderTeams();
}
// Any change makes the current suggestions out of date.
function changed(...renderers) {
  latestPlan += 1;
  state.result = null;
  save();
  renderers.forEach((draw) => draw());
  renderResults();
}

/* ---------- Generating ---------- */

let latestPlan = 0;
let worker = null;
function planInWorker(input) {
  return new Promise((resolve, reject) => {
    worker ??= new Worker("/worker.js", { type: "module" });
    const id = latestPlan;
    const listen = ({ data }) => {
      if (data.id !== id) return;
      worker.removeEventListener("message", listen);
      data.failed ? reject(new Error(data.failed)) : resolve(data.outcome);
    };
    worker.addEventListener("message", listen);
    worker.onerror = () => {
      worker = null;
      reject(new Error("The planner could not start."));
    };
    worker.postMessage({ id, region: state.region, input });
  });
}

async function generate() {
  latestPlan += 1;
  const plan = latestPlan;
  if (state.goal !== "farming") {
    const outcome = suggest({
      ...state,
      ces: state.ces
        .filter((ce) => state.ceCounts[ce.id])
        .map((ce) => ({
          ...ce,
          quantity: state.ceCounts[ce.id],
          mlb: state.limitBroken.includes(ce.id),
        })),
      costLimit: state.cost,
    });
    state.result = outcome.error
      ? outcome
      : { teams: outcome.results.map((p) => fromRanking(p, state.region, state.goal)) };
    renderResults(true);
    return;
  }
  const { region } = state;
  const input = {
    owned: [...state.owned].map(Number),
    core: state.core.map(Number),
    excluded: state.excluded.map(Number),
    details: state.details,
    ces: Object.entries(state.ceCounts)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({ no: Number(id), count, mlb: state.limitBroken.includes(id) })),
    friend: state.friend,
    mysticCode: state.mysticCode,
    costLimit: state.cost,
    waves: state.waves,
  };
  state.result = { busy: true };
  renderResults(true);
  let result;
  try {
    const outcome = await planInWorker(input);
    result = outcome.error
      ? outcome
      : { teams: outcome.results.map((p) => fromPlan(p, region)) };
  } catch (error) {
    result = { error: `Planning failed. ${error.message}` };
  }
  // Ignore an answer to a question the user has since changed.
  if (plan !== latestPlan) return;
  state.result = result;
  renderResults(true);
}

/* ---------- Events ---------- */

function toggle(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}
function setCore(id) {
  if (state.core.includes(id) || state.core.length < 3) state.core = toggle(state.core, id);
}

async function share(team, button) {
  const url = `${location.origin}${location.pathname}#team=${encodeTeam(team)}`;
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = "Link copied";
  } catch {
    prompt("Copy this link:", url);
  }
}

// Buttons share one listener so newly rendered ones work immediately. Each
// handler receives the value of its data attribute and the button.
const clicks = {
  own(id) {
    state.owned.has(id) ? state.owned.delete(id) : state.owned.add(id);
    changed(renderServants);
  },
  core(id) {
    setCore(id);
    changed(renderServants);
  },
  removeCore(id) {
    setCore(id);
    changed(renderServants);
  },
  details(id) {
    state.open = state.open === id ? null : id;
    renderServants();
  },
  include(id) {
    state.excluded = state.excluded.filter((x) => x !== id);
    changed(renderSettings, renderServants);
  },
  ce(id, button) {
    const count = (state.ceCounts[id] || 0) + Number(button.dataset.delta);
    state.ceCounts[id] = Math.max(0, Math.min(6, count));
    changed(renderCEs);
  },
  mlb(id) {
    state.limitBroken = toggle(state.limitBroken, id);
    changed(renderCEs);
  },
  filter(value, button) {
    state.filter = value;
    document
      .querySelectorAll(".filter")
      .forEach((x) => x.classList.toggle("active", x === button));
    state.servantLimit = PAGE.servants;
    renderServants();
  },
  coreAdd(id, button) {
    if (!state.core.includes(id)) setCore(id);
    button.textContent = state.core.includes(id) ? "Locked" : "Core is full";
    save();
    renderServants();
  },
  replace(id) {
    state.core = state.core.filter((x) => x !== id);
    state.excluded = [...new Set([...state.excluded, id])];
    changed(renderSettings, renderServants);
    generate();
  },
  saveTeam(index, button) {
    state.teams = [...state.teams, state.result.teams[index]];
    save();
    renderTeams();
    button.textContent = "Saved";
    button.disabled = true;
  },
  shareTeam(index, button) {
    share(state.result.teams[index], button);
  },
  viewTeam(index) {
    state.viewed = { team: state.teams[index], title: "Saved team" };
    renderTeams();
    getElement("#viewed").scrollIntoView({ behavior: "smooth", block: "start" });
  },
  deleteTeam(index) {
    if (!confirm("Delete this saved team?")) return;
    state.teams = state.teams.filter((_, i) => i !== Number(index));
    save();
    renderTeams();
  },
  closeTeam() {
    state.viewed = null;
    if (location.hash.startsWith("#team=")) history.replaceState(null, "", location.pathname);
    renderTeams();
  },
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  for (const [name, handle] of Object.entries(clicks))
    if (button.dataset[name] !== undefined) return void handle(button.dataset[name], button);
});

document.addEventListener("change", ({ target }) => {
  const { detail, exclude, wave, field } = target.dataset || {};
  if (detail !== undefined) {
    const next = readDetails(state.details[detail] || {});
    const skill = field.match(/^skill(\d)$/);
    if (skill) next.levels[skill[1]] = target.value;
    else next[field] = target.type === "checkbox" ? target.checked : target.value;
    state.details[detail] = readDetails(next);
    // Show the corrected number if it was out of range.
    if (skill) target.value = state.details[detail].levels[skill[1]];
    else if (target.type !== "checkbox") target.value = state.details[detail][field];
    changed();
  } else if (exclude !== undefined) {
    state.excluded = toggle(state.excluded, exclude);
    changed(renderSettings, renderServants);
  } else if (wave !== undefined) {
    const waves = state.waves.map((w, i) =>
      i === Number(wave) ? { ...w, [field]: target.value } : w,
    );
    state.waves = readSettings({ waves }).waves;
    target.value = state.waves[wave][field] ?? "";
    changed();
  }
});

function onChange(id, update, ...renderers) {
  getElement(`#${id}`).addEventListener("change", (event) => {
    update(event.target);
    changed(...renderers);
  });
}
onChange("goal", (input) => (state.goal = input.value), renderSettings);
onChange("enemy", (input) => (state.enemy = input.value));
onChange("mystic", (input) => (state.mysticCode = Number(input.value)));
onChange("friend", (input) => (state.friend = input.checked));
onChange("cost", (input) => (state.cost = Math.max(0, Number(input.value) || 0)));
onChange("master-level", (input) => {
  if (!Number(input.value)) return;
  const level = Math.max(1, Math.min(state.levelCost.length, Math.round(Number(input.value))));
  input.value = level;
  state.cost = state.levelCost[level - 1] ?? state.cost;
  getElement("#cost").value = state.cost;
});
for (const [id, name] of [
  ["class-filter", "classFilter"],
  ["rarity-filter", "rarityFilter"],
])
  getElement(`#${id}`).addEventListener("change", (event) => {
    state[name] = event.target.value;
    state.servantLimit = PAGE.servants;
    renderServants();
  });

function setAllShown(own) {
  const list = filteredServants().filter((s) => state.owned.has(s.id) !== own);
  const question = own
    ? `Mark ${list.length} Servants as owned?`
    : `Remove ${list.length} Servants from your collection?`;
  if ((!own || list.length > 20) && !confirm(question)) return;
  for (const { id } of list) own ? state.owned.add(id) : state.owned.delete(id);
  changed(renderServants);
}
getElement("#own-shown").onclick = () => setAllShown(true);
getElement("#disown-shown").onclick = () => setAllShown(false);
getElement("#servant-more").onclick = () => {
  state.servantLimit += 20;
  renderServants();
};
getElement("#ce-more").onclick = () => {
  state.ceLimit += 20;
  renderCEs();
};
getElement("#servant-search").oninput = () => {
  state.servantLimit = PAGE.servants;
  renderServants();
};
getElement("#ce-search").oninput = () => {
  state.ceLimit = PAGE.ces;
  renderCEs();
};
getElement("#generate").onclick = generate;
getElement("#generate-mobile").onclick = generate;

/* ---------- Backups ---------- */

function backupStatus(message) {
  getElement("#backup-status").textContent = message;
}
getElement("#export-backup").onclick = () => {
  const url = URL.createObjectURL(
    new Blob([createBackup(storage)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `chaldea-party-lab-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupStatus("Backup exported.");
};
getElement("#import-backup").onclick = () => getElement("#backup-file").click();
getElement("#backup-file").onchange = async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    const regions = parseBackup(await file.text());
    const names = Object.keys(regions).join(" and ");
    if (!confirm(`Replace your saved ${names} collection with this backup?`)) return;
    restoreBackup(storage, regions);
    latestPlan += 1;
    state.result = null;
    loadSaved();
    render();
    backupStatus(`Restored your ${names} collection.`);
  } catch (error) {
    backupStatus(`Import failed. ${error.message}`);
  } finally {
    // Allow the same file to be chosen again.
    event.target.value = "";
  }
};

/* ---------- Starting up ---------- */

function setStatus(status) {
  state.status = status;
  // Nothing can be edited or saved safely without the catalog.
  getElement(".content-grid").inert = status !== "live";
  getElement("#generate-mobile").disabled = status !== "live";
}
let latestLoad = 0;
async function switchRegion(region) {
  const load = ++latestLoad;
  latestPlan += 1;
  Object.assign(state, EMPTY, {
    region,
    result: null,
    open: null,
    classFilter: "",
    servantLimit: PAGE.servants,
    ceLimit: PAGE.ces,
  });
  getElement("#region").value = region;
  setStatus("loading");
  loadSaved();
  render();
  getElement("#data-status").textContent = `Loading ${region} catalog…`;
  try {
    const catalog = await loadCatalog(region);
    if (load !== latestLoad) return;
    Object.assign(state, catalog);
    loadSaved();
    setStatus("live");
    getElement("#data-status").textContent =
      `${region} · ${state.servants.length} Servants · data from ${catalog.date}`;
    save();
    render();
  } catch (error) {
    if (load !== latestLoad) return;
    setStatus("offline");
    getElement("#data-status").textContent =
      "Game data could not be loaded. Your collection is safe; reload to try again.";
    console.warn("Catalog unavailable:", error);
  }
}
getElement("#region").onchange = (event) => {
  state.viewed = null;
  switchRegion(event.target.value);
};

function openLink() {
  if (!location.hash.startsWith("#team=")) return false;
  try {
    const team = decodeTeam(location.hash.slice("#team=".length));
    state.viewed = { team, title: "Shared team" };
    if (team.region !== state.region || state.status === "loading") switchRegion(team.region);
    else renderTeams();
    getElement("#viewed").scrollIntoView({ block: "start" });
    return true;
  } catch (error) {
    state.viewed = { error: error.message };
    renderTeams();
    return false;
  }
}
window.addEventListener("hashchange", openLink);
if (!openLink()) switchRegion("NA");
