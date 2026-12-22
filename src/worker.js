// Runs the farming search away from the page, so it stays responsive.
import { loadCatalog } from "./data.js";
import { planFarming } from "./planner.js";

const catalogs = new Map();
onmessage = async ({ data: { id, region, input } }) => {
  try {
    if (!catalogs.has(region)) catalogs.set(region, await loadCatalog(region));
    const { data } = catalogs.get(region);
    const outcome = planFarming({ ...input, data });
    // The replay data is only needed by tests.
    outcome.results?.forEach((party) => delete party.replay);
    postMessage({ id, outcome });
  } catch (error) {
    postMessage({ id, failed: error.message });
  }
};
