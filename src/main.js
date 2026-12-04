import "./styles/main.scss";
import { checkDatasetHealth, fetchGraphSnapshot } from "./api/hfClient.js";
import { fetchManifest, loadPlantModel } from "./api/rendersClient.js";
import { computeLayout } from "./graph/layout.js";
import { GraphScene } from "./scene/GraphScene.js";
import { createPanel } from "./ui/panel.js";

async function init() {
  const viewport = document.getElementById("viewport");
  let plantsBySym = new Map();
  let currentEdges = [];
  let liveHf = false;

  const scene = new GraphScene(viewport, {
    onSelect: (plant) => panel.showPlant(plant, currentEdges, plantsBySym, { liveHf }),
  });

  const panel = createPanel({
    onFilterChange: (kinds) => scene.setVisibleKinds(kinds),
    onSearch: (query) => scene.setSearchQuery(query),
    onReset: () => {
      scene.resetView();
      panel.showPlant(null, currentEdges, plantsBySym, { liveHf });
    },
    onJumpToPlant: (sym) => {
      scene.selectNode(sym, { focus: true });
      panel.showPlant(plantsBySym.get(sym) || null, currentEdges, plantsBySym, { liveHf });
    },
  });

  const [graph, health, manifest] = await Promise.all([
    fetchGraphSnapshot(),
    checkDatasetHealth(),
    fetchManifest(),
  ]);

  liveHf = graph.source === "huggingface" && health.ok;
  if (liveHf) {
    panel.setStatus("live", `HF live · ${graph.plants.length} plants`);
  } else if (graph.source === "huggingface") {
    panel.setStatus("live", `HF snapshot · ${graph.plants.length} plants`);
  } else {
    panel.setStatus("demo", `Demo graph · ${graph.plants.length} plants`);
  }

  plantsBySym = new Map(graph.plants.map((p) => [p.sym, p]));
  currentEdges = graph.edges;

  const positions = computeLayout(graph.plants, graph.edges);
  scene.setGraph(graph.plants, graph.edges, positions);

  // If baked renders manifest is published, progressively replace matching placeholder nodes.
  if (manifest.ok && manifest.plants.length) {
    const entries = new Map(manifest.plants.map((entry) => [entry.sym, entry]));
    for (const plant of graph.plants) {
      const entry = entries.get(plant.sym);
      if (!entry) continue;
      loadPlantModel(entry, manifest.baseUrl, { preferNode: true })
        .then((group) => scene.setNodeModel(plant.sym, group))
        .catch((err) => console.warn(`[renders] Failed to load ${plant.sym}:`, err));
    }
  }
}

init().catch((err) => {
  console.error("[CSP-viz] Initialization failed:", err);
});
