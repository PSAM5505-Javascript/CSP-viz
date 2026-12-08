import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { parquetReadObjects } from "hyparquet";
import { PACK, build } from "./scene.js";

const HF_DATASET = import.meta.env.VITE_HF_DATASET || "larawashington/usda-csp-ethnobotany";
const HF_HUB_BASE = "https://huggingface.co/datasets";
const RENDERS_BASE = (
  import.meta.env.VITE_RENDERS_BASE_URL ||
  "https://huggingface.co/datasets/larawashington/csp-plant-renders/resolve/main"
).replace(/\/+$/, "");
const HF_TOKEN = import.meta.env.VITE_HF_TOKEN || "";

export const USE_CATEGORIES = ["Drug", "Food", "Fiber", "Dye", "Other"];

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function authHeaders() {
  return HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {};
}

async function fetchParquet(table, columns) {
  const url = `${HF_HUB_BASE}/${HF_DATASET}/resolve/main/data/${table}.parquet`;
  const res = await fetch(url, { headers: authHeaders() });
  if (!res.ok) throw new Error(`HF ${table}.parquet HTTP ${res.status}`);
  const file = await res.arrayBuffer();
  return parquetReadObjects({ file, columns });
}

let databasePromise = null;
let detailsPromise = null;

function pickPrimaryCategory(uses, useTypes) {
  if (!uses.length) return null;
  const counts = new Map();
  for (const use of uses) {
    const cat = useTypes.get(use.useTypeId)?.category;
    if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  let bestCat = null;
  let bestCount = 0;
  for (const cat of USE_CATEGORIES) {
    const count = counts.get(cat) || 0;
    if (count > bestCount) {
      bestCount = count;
      bestCat = cat;
    }
  }
  return bestCat;
}

export function fetchDatabase() {
  if (!databasePromise) {
    databasePromise = Promise.all([
      fetch(`${RENDERS_BASE}/plants.json`).then((res) => {
        if (!res.ok) throw new Error(`HF plants.json HTTP ${res.status}`);
        return res.json();
      }),
      fetchParquet("plant", [
        "plant_id",
        "scientific_name",
        "common_name",
        "family",
        "parent_id",
        "growth_habit",
        "duration",
        "is_csp",
      ]),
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
          db.useTypes.set(id, {
            id,
            category: row.category,
            subcategory: row.subcategory,
            plantIds: new Set(),
          });
        }

        const rawUsesByPlant = new Map();
        for (const row of useRows) {
          if (!rawUsesByPlant.has(row.plant_id)) {
            rawUsesByPlant.set(row.plant_id, []);
          }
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
          const useTypeIds = new Set();
          const tribeIds = new Set();

          for (const use of uses) {
            const useType = db.useTypes.get(use.useTypeId);
            if (useType) {
              categories.add(useType.category);
              useType.plantIds.add(sym);
            }
            useTypeIds.add(use.useTypeId);
            tribeIds.add(use.tribeId);

            if (!db.tribes.has(use.tribeId)) {
              db.tribes.set(use.tribeId, {
                id: use.tribeId,
                name: "",
                nation: "",
                plantIds: new Set(),
              });
            }
            db.tribes.get(use.tribeId).plantIds.add(sym);
          }

          const plant = {
            sym,
            scientificName: meta.scientific_name || "",
            commonName: meta.common_name || sym,
            family: meta.family || "",
            parentId,
            parentScientificName,
            inheritedUses,
            growthHabit: meta.growth_habit || "",
            duration: meta.duration || "",
            glbUrl: entry.url,
            nodeUrl: entry.node?.url || null,
            bbox: entry.bbox || null,
            scope: entry.scope || "plant",
            bytes: entry.bytes || 0,
            manifestEntry: entry,
            primaryCategory: pickPrimaryCategory(uses, db.useTypes),
            categories,
            useTypeIds,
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
  }
  return databasePromise;
}

export function fetchDetails() {
  if (!detailsPromise) {
    detailsPromise = fetchDatabase()
      .then(async (database) => {
        const { db, plantsBySym } = database;
        const [tribeRows, sourceRows, placeRows, plantPlaceRows] = await Promise.all([
          fetchParquet("tribe", ["tribe_id", "tribe_name", "nation"]),
          fetchParquet("source", ["source_id", "citation", "authors", "year", "title"]),
          fetchParquet("place", ["place_id", "level", "name", "country"]),
          fetchParquet("plant_place", ["plant_id", "place_id"]),
        ]);

        for (const row of tribeRows) {
          const id = Number(row.tribe_id);
          const existing = db.tribes.get(id);
          if (existing) {
            existing.name = row.tribe_name || "";
            existing.nation = row.nation || "";
          } else {
            db.tribes.set(id, {
              id,
              name: row.tribe_name || "",
              nation: row.nation || "",
              plantIds: new Set(),
            });
          }
        }

        for (const row of sourceRows) {
          const id = Number(row.source_id);
          db.sources.set(id, {
            id,
            citation: row.citation || "",
            authors: row.authors || "",
            year: Number(row.year) || null,
            title: row.title || "",
          });
        }

        for (const row of placeRows) {
          if (row.level !== "state") continue;
          db.states.set(row.place_id, {
            id: row.place_id,
            name: row.name || row.place_id,
            country: row.country || "",
          });
        }

        const statesByPlant = new Map();
        for (const row of plantPlaceRows) {
          if (!plantsBySym.has(row.plant_id) || !db.states.has(row.place_id)) continue;
          if (!statesByPlant.has(row.plant_id)) {
            statesByPlant.set(row.plant_id, new Set());
          }
          statesByPlant.get(row.plant_id).add(row.place_id);
        }

        for (const [sym, stateSet] of statesByPlant.entries()) {
          const plant = plantsBySym.get(sym);
          plant.stateIds = Array.from(stateSet).sort((a, b) =>
            db.states.get(a).name.localeCompare(db.states.get(b).name)
          );
        }

        return database;
      })
      .catch((err) => {
        detailsPromise = null;
        throw err;
      });
  }
  return detailsPromise;
}

const edgesByUseType = new Map();
const connectionsByPlant = new Map();

export function getPlantConnections(sym, database) {
  if (connectionsByPlant.has(sym)) return connectionsByPlant.get(sym);

  const source = database.plantsBySym.get(sym);
  if (!source || !source.uses.length) {
    const empty = { edges: [], byTribe: new Map() };
    connectionsByPlant.set(sym, empty);
    return empty;
  }

  const pairKeys = new Map();
  const byTribe = new Map();

  for (const use of source.uses) {
    if (!byTribe.has(use.tribeId)) byTribe.set(use.tribeId, new Set());
    const key = `${use.tribeId}|${use.useTypeId}`;
    if (!pairKeys.has(key)) pairKeys.set(key, { tribeId: use.tribeId, useTypeId: use.useTypeId });
  }

  const edgesByPeer = new Map();

  for (const other of database.plants) {
    if (other.sym === sym || !other.uses.length) continue;
    const seen = new Set();

    for (const use of other.uses) {
      const key = `${use.tribeId}|${use.useTypeId}`;
      if (!pairKeys.has(key) || seen.has(key)) continue;
      seen.add(key);

      if (!edgesByPeer.has(other.sym)) {
        edgesByPeer.set(other.sym, { a: sym, b: other.sym, pairs: [] });
      }
      edgesByPeer.get(other.sym).pairs.push({ tribeId: use.tribeId, useTypeId: use.useTypeId });
      byTribe.get(use.tribeId)?.add(other.sym);
    }
  }

  const result = { edges: Array.from(edgesByPeer.values()), byTribe };
  connectionsByPlant.set(sym, result);
  return result;
}

export function getUseViewEdges(useTypeId, database) {
  if (edgesByUseType.has(useTypeId)) return edgesByUseType.get(useTypeId);

  const byTribe = new Map();
  for (const plant of database.plants) {
    if (!plant.useTypeIds.has(useTypeId)) continue;
    for (const use of plant.uses) {
      if (use.useTypeId !== useTypeId) continue;
      if (!byTribe.has(use.tribeId)) byTribe.set(use.tribeId, new Set());
      byTribe.get(use.tribeId).add(plant.sym);
    }
  }

  const pairMap = new Map();
  for (const [tribeId, symSet] of byTribe.entries()) {
    const syms = Array.from(symSet).sort();
    for (let i = 0; i < syms.length; i++) {
      for (let j = i + 1; j < syms.length; j++) {
        const key = `${syms[i]}|${syms[j]}`;
        if (!pairMap.has(key)) {
          pairMap.set(key, { a: syms[i], b: syms[j], tribeIds: [] });
        }
        pairMap.get(key).tribeIds.push(tribeId);
      }
    }
  }

  const edges = Array.from(pairMap.values());
  edgesByUseType.set(useTypeId, edges);
  return edges;
}

const nodeModelCache = new Map();
const fullModelCache = new Map();

export function loadPlantModel(entry, { preferNode = true } = {}) {
  const cache = preferNode ? nodeModelCache : fullModelCache;
  if (cache.has(entry.sym)) return cache.get(entry.sym);

  const relUrl = preferNode && entry.node?.url ? entry.node.url : entry.url;
  const modelUrl = new URL(relUrl, `${RENDERS_BASE}/`).href;

  const promise = gltfLoader
    .loadAsync(modelUrl)
    .then((gltf) => {
      const parts = {};
      const nodePlace = new Map();

      gltf.scene.traverse((obj) => {
        if (!obj.isMesh) return;
        const geo = obj.geometry;
        const packed = geo.getAttribute("_pack");
        if (packed) {
          const ib = new THREE.InterleavedBuffer(packed.array, 4);
          PACK.forEach((name, idx) => {
            geo.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, 1, idx, true));
          });
          geo.deleteAttribute("_pack");
        }
        if (obj.isInstancedMesh) {
          geo.setAttribute("instanceMatrix", obj.instanceMatrix);
        }
        parts[obj.name] = geo;
        nodePlace.set(geo, obj);
      });

      const group = build(parts);
      group.traverse((obj) => {
        if (!obj.isMesh) return;
        const sourceNode = nodePlace.get(obj.geometry);
        if (sourceNode) {
          obj.position.copy(sourceNode.position);
          obj.quaternion.copy(sourceNode.quaternion);
          obj.scale.copy(sourceNode.scale);
        }
      });

      return group;
    })
    .catch((err) => {
      cache.delete(entry.sym);
      throw err;
    });

  cache.set(entry.sym, promise);
  return promise;
}

export async function runWithConcurrency(items, limit, worker) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      await worker(item);
    }
  });
  await Promise.all(workers);
}
