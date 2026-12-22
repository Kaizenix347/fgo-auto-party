import test from "node:test";
import assert from "node:assert/strict";

const KEY = "chaldea-party-lab:NA";
const saved = {
  ownedServants: [
    { id: "284", name: "Altria Caster", className: "Caster" },
    { id: "12", name: "Gilgamesh", className: "Archer" },
  ],
};

test("the collection survives an offline visit", async () => {
  const store = { [KEY]: JSON.stringify(saved) };
  const elements = {};
  const requests = [];
  globalThis.localStorage = {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => {
      store[key] = value;
    },
  };
  globalThis.document = {
    addEventListener() {},
    querySelectorAll: () => [],
    querySelector: (selector) =>
      (elements[selector] ??= {
        value: "",
        listeners: {},
        addEventListener(type, listener) {
          this.listeners[type] = listener;
        },
        scrollIntoView() {},
      }),
  };
  globalThis.fetch = () =>
    new Promise((_, reject) => requests.push({ reject }));
  console.warn = () => {};

  await import("../src/app.js");
  const setGoal = (value) =>
    elements["#goal"].listeners.change({ target: { value } });

  setGoal("boss");
  assert.equal(store[KEY], JSON.stringify(saved), "no writes while loading");
  assert.equal(elements[".content-grid"].inert, true);

  requests.forEach(({ reject }) => reject(new Error("offline")));
  await new Promise(setImmediate);
  assert.equal(elements[".content-grid"].inert, false);
  assert.match(elements["#data-status"].textContent, /1 saved Servant hidden/);

  setGoal("farming");
  const after = JSON.parse(store[KEY]);
  assert.equal(after.goal, "farming");
  assert.deepEqual(after.ownedServants, saved.ownedServants);
});

test("the app still starts when the browser blocks storage", async () => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("blocked");
    },
  });
  await import("../src/app.js?blocked-storage");
  await new Promise(setImmediate);
  assert.equal(
    document.querySelector("#data-status").textContent,
    "Loading NA catalog…",
  );
});
