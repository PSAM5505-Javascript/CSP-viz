import { CONFIG } from "../config.js";

const DEMO_GRAPH = {
  version: 1,
  source: "demo",
  plants: [
    {
      sym: "ACMI2",
      scientific_name: "Achillea millefolium",
      common_name: "Common yarrow",
      family: "Asteraceae",
      uses_count: 344,
    },
    {
      sym: "ASTU",
      scientific_name: "Asclepias tuberosa",
      common_name: "Butterfly milkweed",
      family: "Apocynaceae",
      uses_count: 58,
    },
    {
      sym: "ECPU",
      scientific_name: "Echinacea purpurea",
      common_name: "Eastern purple coneflower",
      family: "Asteraceae",
      uses_count: 14,
    },
    {
      sym: "SAAL5",
      scientific_name: "Sassafras albidum",
      common_name: "Sassafras",
      family: "Lauraceae",
      uses_count: 62,
    },
    {
      sym: "YUFI",
      scientific_name: "Yucca filamentosa",
      common_name: "Adam's needle",
      family: "Asparagaceae",
      uses_count: 19,
    },
  ],
  edges: [
    {
      id: "e1",
      from: "ACMI2",
      to: "ECPU",
      kind: "shared_use",
      label: "Cold remedy (same tribe)",
    },
    {
      id: "e2",
      from: "ACMI2",
      to: "ECPU",
      kind: "family",
      label: "Asteraceae",
    },
    {
      id: "e3",
      from: "ASTU",
      to: "SAAL5",
      kind: "shared_use",
      label: "Respiratory / tonic",
    },
    {
      id: "e4",
      from: "ECPU",
      to: "ASTU",
      kind: "region",
      label: "Eastern North America",
    },
    {
      id: "e5",
      from: "SAAL5",
      to: "YUFI",
      kind: "co_ingredient",
      label: "Prepared together",
    },
  ],
};

function authHeaders() {
  return CONFIG.hfToken ? { Authorization: `Bearer ${CONFIG.hfToken}` } : {};
}

/**
 * Fetch the pre-exported graph.json snapshot from the Hugging Face Dataset repo.
 * Falls back cleanly to a 5-plant demo graph until the HF dataset is published.
 */
export async function fetchGraphSnapshot() {
  const url = `${CONFIG.hfHubBase}/${CONFIG.hfDataset}/resolve/main/graph.json`;
  try {
    const res = await fetch(url, { headers: authHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.plants) || !Array.isArray(data.edges)) {
      throw new Error("Invalid graph.json shape");
    }
    return { ...data, source: "huggingface" };
  } catch (err) {
    console.info(`[hfClient] Using local demo graph (${err.message})`);
    return DEMO_GRAPH;
  }
}

/**
 * Check whether the Hugging Face Dataset Viewer API is serving the configured dataset.
 */
export async function checkDatasetHealth() {
  const params = new URLSearchParams({ dataset: CONFIG.hfDataset });
  try {
    const res = await fetch(`${CONFIG.hfDatasetsServer}/splits?${params}`, {
      headers: authHeaders(),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json();
    return { ok: true, splits: data.splits || [] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Fetch live documented ethnobotanical uses for one plant symbol via HF Dataset Viewer /filter.
 */
export async function fetchPlantUses(sym, { config = "use", split = "train", limit = 25 } = {}) {
  const safeSym = String(sym).replace(/[^A-Za-z0-9_-]/g, "");
  const params = new URLSearchParams({
    dataset: CONFIG.hfDataset,
    config,
    split,
    where: `plant_id='${safeSym}'`,
    offset: "0",
    length: String(limit),
  });
  const res = await fetch(`${CONFIG.hfDatasetsServer}/filter?${params}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`HF filter HTTP ${res.status}`);
  const data = await res.json();
  return (data.rows || []).map((item) => item.row);
}

/**
 * Full-text search over the HF dataset via Dataset Viewer /search.
 */
export async function searchUses(query, { config = "use", split = "train", limit = 25 } = {}) {
  const params = new URLSearchParams({
    dataset: CONFIG.hfDataset,
    config,
    split,
    query: String(query),
    offset: "0",
    length: String(limit),
  });
  const res = await fetch(`${CONFIG.hfDatasetsServer}/search?${params}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`HF search HTTP ${res.status}`);
  const data = await res.json();
  return (data.rows || []).map((item) => item.row);
}
