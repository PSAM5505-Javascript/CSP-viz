import "./styles/main.scss";
import {
  fetchDatabase,
  fetchDetails,
  getPlantConnections,
  getUseViewEdges,
  loadPlantModel,
  runWithConcurrency,
} from "./api.js";
import { PlantScene, getUseColor } from "./scene.js";
import { createUI } from "./ui.js";

async function init() {
  const viewport = document.getElementById("viewport");
  let database = null;
  let detailsReady = false;
  let grain = "overview";
  let activeCategory = null;
  let activeUseTypeId = null;
  let selectedSym = null;
  let lineTooltipOpen = false;
  let selectionGen = 0;

  function downgradeSelectedModel(sym) {
    if (!sym || !database) return;
    const prevPlant = database.plantsBySym.get(sym);
    if (!prevPlant?.manifestEntry) return;
    loadPlantModel(prevPlant.manifestEntry, { preferNode: true })
      .then((group) => {
        if (selectedSym !== sym) {
          scene.setNodeModel(sym, group, prevPlant.manifestEntry);
        }
      })
      .catch(() => {});
  }

  function formatUseViewTooltip(info) {
    const ut = database.db.useTypes.get(activeUseTypeId);
    const useLabel = ut ? `${ut.category} · ${ut.subcategory}` : "Shared use";
    const tribeNames = info.tribeIds
      .map((id) => database.db.tribes.get(id)?.name || `Tribe ${id}`)
      .sort();
    const plantA = database.plantsBySym.get(info.a)?.commonName || info.a;
    const plantB = database.plantsBySym.get(info.b)?.commonName || info.b;
    return {
      groups: tribeNames.map((tribeName) => ({ tribeName, subcategories: [useLabel] })),
      connectedPlant: `${plantA} — ${plantB}`,
      clientX: info.clientX,
      clientY: info.clientY,
    };
  }

  function formatFocusTooltip(info) {
    const byTribe = new Map();
    for (const pair of info.pairs) {
      const tribeName = database.db.tribes.get(pair.tribeId)?.name || `Tribe ${pair.tribeId}`;
      const sub = database.db.useTypes.get(pair.useTypeId)?.subcategory;
      if (!byTribe.has(tribeName)) byTribe.set(tribeName, new Set());
      if (sub) byTribe.get(tribeName).add(sub);
    }

    const groups = Array.from(byTribe.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tribeName, subs]) => ({
        tribeName,
        subcategories: Array.from(subs).sort(),
      }));

    return {
      groups,
      connectedPlant: database.plantsBySym.get(info.b)?.commonName || info.b,
      clientX: info.clientX,
      clientY: info.clientY,
    };
  }

  const scene = new PlantScene(viewport, {
    onSelect: (plant) => {
      if (plant) {
        enterPlantFocus(plant.sym);
        return;
      }
      if (lineTooltipOpen) {
        lineTooltipOpen = false;
        ui.showLineTooltip(null);
        scene.clearLineHighlight();
        return;
      }
      if (grain === "plant") {
        enterOverview(activeCategory);
      }
    },
    onHoverLine: (info) => {
      if (!info || !database) {
        if (!lineTooltipOpen) ui.showLineTooltip(null);
        return;
      }
      if (grain === "use") {
        ui.showLineTooltip(formatUseViewTooltip(info));
      }
    },
    onClickLine: (info) => {
      if (!info || !database) return;
      lineTooltipOpen = true;
      if (grain === "plant" && info.pairs) {
        ui.showLineTooltip(formatFocusTooltip(info));
      } else if (grain === "use" && info.tribeIds) {
        ui.showLineTooltip(formatUseViewTooltip(info));
      }
    },
  });

  const ui = createUI({
    onToggleCategory: (category) => {
      const next = activeCategory === category ? null : category;
      enterOverview(next);
    },
    onSelectTribe: (tribeId) => enterTribeView(tribeId),
    onHoverTribe: (tribeId) => {
      if (grain !== "plant") return;
      if (lineTooltipOpen) {
        lineTooltipOpen = false;
        ui.showLineTooltip(null);
      }
      scene.highlightTribeLines(tribeId);
    },
    onSelectUse: (useTypeId) => enterUseView(useTypeId),
    onCloseCard: () => enterOverview(activeCategory),
    onClearLens: () => enterOverview(null),
  });

  function enterOverview(category = null) {
    if (!database) return;
    const prevSym = selectedSym;
    selectedSym = null;
    lineTooltipOpen = false;
    activeUseTypeId = null;
    selectionGen++;
    downgradeSelectedModel(prevSym);

    grain = "overview";
    activeCategory = category;

    const categorySyms = category
      ? new Set(database.plants.filter((p) => p.categories.has(category)).map((p) => p.sym))
      : null;

    scene.setOverview(category, categorySyms);
    ui.setActiveCategory(category);
    ui.setGrainUI("overview");
    ui.showLineTooltip(null);
  }

  async function enterPlantFocus(sym) {
    if (!database) return;
    const plant = database.plantsBySym.get(sym);
    if (!plant) return;

    const prevSym = selectedSym;
    selectedSym = sym;
    lineTooltipOpen = false;
    activeUseTypeId = null;
    const gen = ++selectionGen;
    if (prevSym && prevSym !== sym) {
      downgradeSelectedModel(prevSym);
    }

    grain = "plant";
    const connections = getPlantConnections(sym, database);
    scene.setPlantFocus(sym, connections.edges);
    ui.setGrainUI("plant");
    ui.showLineTooltip(null);
    ui.showPlantCard(plant, database.db, {
      byTribe: connections.byTribe,
      loadingDetails: !detailsReady,
    });

    loadPlantModel(plant.manifestEntry, { preferNode: false })
      .then((group) => {
        if (gen === selectionGen && selectedSym === sym) {
          scene.setNodeModel(sym, group, plant.manifestEntry);
        }
      })
      .catch(() => {});

    try {
      await fetchDetails();
      detailsReady = true;
      if (gen === selectionGen && selectedSym === sym && grain === "plant") {
        ui.showPlantCard(plant, database.db, {
          byTribe: connections.byTribe,
          loadingDetails: false,
        });
      }
    } catch (err) {
      if (gen === selectionGen && grain === "plant") {
        ui.showError(`Unable to load plant details: ${err.message}`);
      }
    }
  }

  async function enterTribeView(tribeId) {
    if (!database) return;
    const prevSym = selectedSym;
    selectedSym = null;
    lineTooltipOpen = false;
    activeUseTypeId = null;
    const gen = ++selectionGen;
    downgradeSelectedModel(prevSym);

    activeCategory = null;
    ui.setActiveCategory(null);
    ui.showLineTooltip(null);
    grain = "tribe";

    try {
      await fetchDetails();
      detailsReady = true;
      if (gen !== selectionGen || grain !== "tribe") return;

      const tribe = database.db.tribes.get(tribeId);
      if (!tribe) return;

      scene.setTribeView(tribe.plantIds);
      ui.setGrainUI("tribe", {
        name: tribe.name || `Tribe ${tribe.id}`,
        count: tribe.plantIds.size,
      });
    } catch (err) {
      ui.showError(`Unable to load tribe view: ${err.message}`);
    }
  }

  async function enterUseView(useTypeId) {
    if (!database) return;
    const prevSym = selectedSym;
    selectedSym = null;
    lineTooltipOpen = false;
    activeUseTypeId = useTypeId;
    const gen = ++selectionGen;
    downgradeSelectedModel(prevSym);

    activeCategory = null;
    ui.setActiveCategory(null);
    ui.showLineTooltip(null);
    grain = "use";

    try {
      await fetchDetails();
      detailsReady = true;
      if (gen !== selectionGen || grain !== "use") return;

      const useType = database.db.useTypes.get(useTypeId);
      if (!useType) return;

      const edges = getUseViewEdges(useTypeId, database);
      scene.setUseView(useType.plantIds, edges, getUseColor(useType.category));
      ui.setGrainUI("use", {
        category: useType.category,
        subcategory: useType.subcategory,
        count: useType.plantIds.size,
      });
    } catch (err) {
      ui.showError(`Unable to load use view: ${err.message}`);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      enterOverview(null);
    }
  });

  try {
    database = await fetchDatabase();
    scene.setPlants(database.plants);
    ui.setGrainUI("overview");

    fetchDetails()
      .then(() => {
        detailsReady = true;
      })
      .catch(() => {});

    await runWithConcurrency(database.manifestEntries, 10, async (entry) => {
      try {
        const group = await loadPlantModel(entry, { preferNode: true });
        if (selectedSym !== entry.sym) {
          scene.setNodeModel(entry.sym, group, entry);
        }
      } catch (err) {
        console.warn(`[CSP-viz] Render skipped for ${entry.sym}:`, err.message);
      }
    });
  } catch (err) {
    ui.showError(`Failed to load Hugging Face botanical data: ${err.message}`);
  }
}

init();
