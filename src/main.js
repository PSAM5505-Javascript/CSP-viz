import "./styles/main.scss";
import { checkDatasetHealth, fetchGraphSnapshot } from "./api/hfClient.js";
import { fetchManifest, loadPlantModel } from "./api/rendersClient.js";
import { computeLayout } from "./graph/layout.js";
import { GraphScene } from "./scene/GraphScene.js";
import { createPanel } from "./ui/panel.js";

function filterBySet(allPlants, allEdges, setId) {
  const plants =
    setId === "gold"
      ? allPlants.filter((p) => p.set === "gold")
      : setId === "gold12"
        ? allPlants.filter((p) => p.set === "gold" || p.set === "gold2")
        : allPlants;
  const keep = new Set(plants.map((p) => p.sym));
  const edges = allEdges.filter((e) => keep.has(e.from) && keep.has(e.to));
  return { plants, edges };
}

async function init() {
  const viewport = document.getElementById("viewport");
  let fullGraph = { plants: [], edges: [], source: "demo" };
  let plantsBySym = new Map();
  let currentEdges = [];
  let manifest = { baseUrl: "", plants: [], ok: false };
  let entriesBySym = new Map();
  let liveHf = false;
  let focusedSym = null;

  const nodeModelCache = new Map();
  const fullModelCache = new Map();

  async function ensureModel(sym, preferNode) {
    const cache = preferNode ? nodeModelCache : fullModelCache;
    if (cache.has(sym)) return cache.get(sym);
    const entry = entriesBySym.get(sym);
    if (!entry) return null;
    const promise = loadPlantModel(entry, manifest.baseUrl, { preferNode });
    cache.set(sym, promise);
    return promise;
  }

  async function focusPlant(plant) {
    const prevSym = focusedSym;
    focusedSym = plant?.sym || null;

    if (prevSym && prevSym !== focusedSym && entriesBySym.has(prevSym)) {
      ensureModel(prevSym, true)
        .then((group) => group && scene.setNodeModel(prevSym, group, entriesBySym.get(prevSym)))
        .catch(() => {});
    }

    if (focusedSym && entriesBySym.has(focusedSym)) {
      const targetSym = focusedSym;
      ensureModel(targetSym, false)
        .then((group) => {
          if (group && focusedSym === targetSym) {
            scene.setNodeModel(targetSym, group, entriesBySym.get(targetSym));
          }
        })
        .catch((err) => console.warn(`[renders] Full model failed for ${targetSym}:`, err));
    }

    await panel.showPlant(plant, currentEdges, plantsBySym, { liveHf });
  }

  const scene = new GraphScene(viewport, {
    onSelect: (plant) => focusPlant(plant),
  });

  function applySet(setId) {
    const { plants, edges } = filterBySet(fullGraph.plants, fullGraph.edges, setId);
    plantsBySym = new Map(plants.map((p) => [p.sym, p]));
    currentEdges = edges;
    focusedSym = null;

    const positions = computeLayout(plants, edges);
    scene.setGraph(plants, edges, positions);
    panel.showPlant(null, currentEdges, plantsBySym, { liveHf });

    const prefix =
      fullGraph.source === "huggingface"
        ? liveHf
          ? "HF live"
          : "HF snapshot"
        : fullGraph.source === "local"
          ? "Gold bake"
          : "Demo";
    panel.setStatus(
      fullGraph.source === "demo" ? "demo" : "live",
      `${prefix} · ${plants.length} plants`
    );

    if (manifest.ok && manifest.plants.length) {
      for (const plant of plants) {
        if (!entriesBySym.has(plant.sym)) continue;
        ensureModel(plant.sym, true)
          .then((group) => {
            if (group && plantsBySym.has(plant.sym) && focusedSym !== plant.sym) {
              scene.setNodeModel(plant.sym, group, entriesBySym.get(plant.sym));
            }
          })
          .catch((err) => console.warn(`[renders] Node model failed for ${plant.sym}:`, err));
      }
    }
  }

  const panel = createPanel({
    onFilterChange: (kinds) => scene.setVisibleKinds(kinds),
    onSetChange: (setId) => applySet(setId),
    onSearch: (query) => scene.setSearchQuery(query),
    onReset: () => {
      scene.resetView();
      focusPlant(null);
    },
    onJumpToPlant: (sym) => {
      scene.selectNode(sym, { focus: true });
      focusPlant(plantsBySym.get(sym) || null);
    },
  });

  const [graph, health, loadedManifest] = await Promise.all([
    fetchGraphSnapshot(),
    checkDatasetHealth(),
    fetchManifest(),
  ]);

  fullGraph = graph;
  manifest = loadedManifest;
  entriesBySym = new Map(manifest.plants.map((entry) => [entry.sym, entry]));
  liveHf = graph.source === "huggingface" && health.ok;

  const hasGoldSet = graph.plants.some((p) => p.set === "gold");
  panel.initSetSelector(hasGoldSet, "gold");
  applySet(hasGoldSet ? "gold" : "all");
}

init().catch((err) => {
  console.error("[CSP-viz] Initialization failed:", err);
});
