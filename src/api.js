import { parquetReadObjects } from "hyparquet";

// --- Config ---

const HF_DATASET = import.meta.env.VITE_HF_DATASET || "larawashington/usda-csp-ethnobotany";
const HF_HUB_BASE = "https://huggingface.co/datasets";
const HF_TOKEN = import.meta.env.VITE_HF_TOKEN || "";

export const RENDERS_BASE = (
  import.meta.env.VITE_RENDERS_BASE_URL ||
  "https://huggingface.co/datasets/larawashington/csp-plant-renders/resolve/main"
).replace(/\/+$/, "");

export const USE_CATEGORIES = ["Drug", "Food", "Fiber", "Dye", "Other"];

let databasePromise = null;
let detailsPromise = null;
const connectionsByPlant = new Map();

// --- Helpers ---

async function fetchParquet(table, columns) {
  const url = `${HF_HUB_BASE}/${HF_DATASET}/resolve/main/data/${table}.parquet`;
  const headers = HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {};
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HF ${table}.parquet HTTP ${res.status}`);
  return parquetReadObjects({ file: await res.arrayBuffer(), columns });
}

function formatCommonName(name) {
  if (!name) return "";
  return String(name)
    .trim()
    .replace(/(^|[\s\-/])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

// --- Fetch Core Database ---

export function fetchDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = Promise.all([
    fetch(`${RENDERS_BASE}/plants.json`).then((res) => {
      if (!res.ok) throw new Error(`HF plants.json HTTP ${res.status}`);
      return res.json();
    }),
    fetchParquet("plant", ["plant_id", "scientific_name", "common_name", "parent_id", "is_csp"]),
    fetchParquet("use_type", ["use_type_id", "category", "subcategory"]),
    fetchParquet("use", ["plant_id", "tribe_id", "use_type_id", "source_id", "pages", "notes"]),
  ])
    .then(([manifest, plantRows, useTypeRows, useRows]) => {
      const manifestEntries = Array.isArray(manifest.plants) ? manifest.plants : [];
      const rawMetaById = new Map(plantRows.map((row) => [row.plant_id, row]));

      const db = {
        tribes: new Map(),
        useTypes: new Map(),
        sources: new Map(),
        states: new Map(),
      };

      for (const row of useTypeRows) {
        const id = Number(row.use_type_id);
        db.useTypes.set(id, { id, category: row.category, subcategory: row.subcategory });
      }

      const rawUsesByPlant = new Map();
      for (const row of useRows) {
        if (!rawUsesByPlant.has(row.plant_id)) rawUsesByPlant.set(row.plant_id, []);
        rawUsesByPlant.get(row.plant_id).push({
          tribeId: Number(row.tribe_id),
          useTypeId: Number(row.use_type_id),
          sourceId: Number(row.source_id),
          pages: row.pages || "",
          notes: row.notes || "",
        });
      }

      const plants = [];
      const plantsBySym = new Map();

      for (const entry of manifestEntries) {
        const sym = entry.sym;
        const meta = rawMetaById.get(sym);
        if (!meta || Number(meta.is_csp) !== 1) continue;

        const directUses = rawUsesByPlant.get(sym) || [];
        const parentId = meta.parent_id || null;
        const parentUses =
          directUses.length === 0 && parentId ? rawUsesByPlant.get(parentId) || [] : [];
        const uses = directUses.length > 0 ? directUses : parentUses;
        const inheritedUses = directUses.length === 0 && parentUses.length > 0;
        const parentScientificName = parentId
          ? rawMetaById.get(parentId)?.scientific_name || parentId
          : null;

        const categories = new Set();
        const tribeIds = new Set();

        for (const use of uses) {
          const useType = db.useTypes.get(use.useTypeId);
          if (useType && USE_CATEGORIES.includes(useType.category)) {
            categories.add(useType.category);
          }
          tribeIds.add(use.tribeId);
          if (!db.tribes.has(use.tribeId)) {
            db.tribes.set(use.tribeId, { id: use.tribeId, name: "" });
          }
        }

        const plant = {
          sym,
          scientificName: meta.scientific_name || "",
          commonName: formatCommonName(meta.common_name) || sym,
          parentScientificName,
          inheritedUses,
          manifestEntry: entry,
          categories,
          tribeIds,
          stateIds: [],
          uses,
        };

        plants.push(plant);
        plantsBySym.set(sym, plant);
      }

      return { db, plants, plantsBySym, manifestEntries };
    })
    .catch((err) => {
      databasePromise = null;
      throw err;
    });

  return databasePromise;
}

// --- Fetch Details ---

export function fetchDetails() {
  if (detailsPromise) return detailsPromise;

  detailsPromise = fetchDatabase()
    .then(async (database) => {
      const { db, plantsBySym } = database;
      const [tribeRows, sourceRows, placeRows, plantPlaceRows] = await Promise.all([
        fetchParquet("tribe", ["tribe_id", "tribe_name"]),
        fetchParquet("source", ["source_id", "citation"]),
        fetchParquet("place", ["place_id", "level", "name"]),
        fetchParquet("plant_place", ["plant_id", "place_id"]),
      ]);

      for (const row of tribeRows) {
        const id = Number(row.tribe_id);
        db.tribes.set(id, { id, name: row.tribe_name || "" });
      }

      for (const row of sourceRows) {
        db.sources.set(Number(row.source_id), row.citation || "");
      }

      for (const row of placeRows) {
        if (row.level === "state") {
          db.states.set(row.place_id, row.name || row.place_id);
        }
      }

      const statesByPlant = new Map();
      for (const row of plantPlaceRows) {
        if (!plantsBySym.has(row.plant_id) || !db.states.has(row.place_id)) continue;
        if (!statesByPlant.has(row.plant_id)) statesByPlant.set(row.plant_id, new Set());
        statesByPlant.get(row.plant_id).add(row.place_id);
      }

      for (const [sym, stateSet] of statesByPlant.entries()) {
        plantsBySym.get(sym).stateIds = Array.from(stateSet).sort((a, b) =>
          db.states.get(a).localeCompare(db.states.get(b))
        );
      }

      return database;
    })
    .catch((err) => {
      detailsPromise = null;
      throw err;
    });

  return detailsPromise;
}

// --- Plant Connections ---

export function getPlantConnections(sym, database) {
  if (connectionsByPlant.has(sym)) return connectionsByPlant.get(sym);

  const source = database.plantsBySym.get(sym);
  if (!source || !source.uses.length) {
    connectionsByPlant.set(sym, []);
    return [];
  }

  const pairKeys = new Set(source.uses.map((u) => `${u.tribeId}|${u.useTypeId}`));
  const edges = [];

  for (const other of database.plants) {
    if (other.sym === sym || !other.uses.length) continue;
    const seen = new Set();
    const pairs = [];

    for (const use of other.uses) {
      const key = `${use.tribeId}|${use.useTypeId}`;
      if (!pairKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      pairs.push({ tribeId: use.tribeId, useTypeId: use.useTypeId });
    }

    if (pairs.length) edges.push({ a: sym, b: other.sym, pairs });
  }

  connectionsByPlant.set(sym, edges);
  return edges;
}
