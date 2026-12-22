import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const KEY = "chaldea-party-lab:NA";
const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const catalog = JSON.parse(readFileSync(new URL("../src/data/NA.json", import.meta.url)));
const saved = {
  ownedServants: [
    { id: "284", name: "Altria Caster", className: "Caster" },
    { id: "9999", name: "Not in this catalog", className: "Archer" },
  ],
};

function page(store) {
  const elements = {};
  const requests = [];
  const listeners = {};
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => store[key] ?? null,
      setItem: (key, value) => {
        store[key] = value;
      },
    },
  });
  globalThis.window = { addEventListener() {} };
  globalThis.location = { hash: "" };
  globalThis.document = {
    addEventListener: (type, listener) => (listeners[type] = listener),
    querySelectorAll: () => [],
    querySelector: (selector) => {
      if (selector.startsWith("#"))
        assert.ok(html.includes(`id="${selector.slice(1)}"`), `${selector} is in the page`);
      return (elements[selector] ??= {
        value: "",
        listeners: {},
        addEventListener(type, listener) {
          this.listeners[type] = listener;
        },
        scrollIntoView() {},
      });
    },
  };
  globalThis.fetch = () =>
    new Promise((resolve, reject) => requests.push({ resolve, reject }));
  console.warn = () => {};
  return {
    elements,
    answer: async () => {
      requests.shift().resolve({ ok: true, json: async () => structuredClone(catalog) });
      await new Promise((r) => setTimeout(r, 20));
    },
    fail: async () => {
      requests.shift().reject(new Error("offline"));
      await new Promise((r) => setTimeout(r, 20));
    },
    setGoal: (value) => elements["#goal"].listeners.change({ target: { value } }),
    click: (dataset) =>
      listeners.click({ target: { closest: () => ({ dataset }) } }),
  };
}

test("nothing is saved while the catalog loads, and nothing is lost if it fails", async () => {
  const store = { [KEY]: JSON.stringify(saved) };
  const app = page(store);
  await import("../src/app.js?fails");
  app.setGoal("boss");
  assert.equal(store[KEY], JSON.stringify(saved));
  assert.equal(app.elements[".content-grid"].inert, true);
  assert.equal(app.elements["#generate-mobile"].disabled, true);
  await app.fail();
  assert.match(app.elements["#data-status"].textContent, /collection is safe/);
  app.setGoal("survival");
  assert.deepEqual(JSON.parse(store[KEY]).ownedServants, saved.ownedServants);
});

test("a loaded page saves changes and keeps entries it does not know", async () => {
  const store = { [KEY]: JSON.stringify(saved) };
  const app = page(store);
  await import("../src/app.js?works");
  await app.answer();
  assert.equal(app.elements[".content-grid"].inert, false);
  assert.equal(app.elements["#generate-mobile"].disabled, false);
  assert.match(app.elements["#data-status"].textContent, /422 Servants/);
  app.click({ own: "16" });
  const names = JSON.parse(store[KEY]).ownedServants.map((s) => s.name);
  assert.deepEqual(names, ["Altria Caster", "Arash", "Not in this catalog"]);
});

test("the app still starts when the browser blocks storage", async () => {
  const app = page({});
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("blocked");
    },
  });
  await import("../src/app.js?blocked");
  await app.answer();
  assert.match(app.elements["#data-status"].textContent, /422 Servants/);
});
