import "./styles/main.scss";
import { USE_CATEGORIES, fetchDatabase, fetchDetails, getPlantConnections } from "./api.js";
import { PlantScene, loadPlantModel } from "./scene.js";
import { createUI } from "./ui.js";

// --- State ---

let database = null;
let detailsReady = false;
let activeCategory = null;
let selectedSym = null;
let lineTooltipOpen = false;
let selectionGen = 0;

// --- Helpers ---

function swapNodeModel(sym, preferNode, expectedGen = null) {
  const plant = sym ? database?.plantsBySym.get(sym) : null;
  if (!plant?.manifestEntry) return;
  loadPlantModel(plant.manifestEntry, { preferNode })
    .then((group) => {
      const stillValid = preferNode
        ? selectedSym !== sym
        : expectedGen === selectionGen && selectedSym === sym;
      if (stillValid) scene.setNodeModel(sym, group, plant.manifestEntry);
    })
    .catch(() => {});
}

function formatLineTooltip(info) {
  if (!selectedSym || !info?.pairs) return null;

  const catOrder = new Map(USE_CATEGORIES.map((c, idx) => [c, idx]));
  const byTribe = new Map();
  for (const pair of info.pairs) {
    const tribeName = database.db.tribes.get(pair.tribeId)?.name || `Tribe ${pair.tribeId}`;
    const ut = database.db.useTypes.get(pair.useTypeId);
    if (!byTribe.has(tribeName)) byTribe.set(tribeName, new Map());
    if (ut) {
      byTribe.get(tribeName).set(ut.id, { category: ut.category, subcategory: ut.subcategory });
    }
  }

  return {
    groups: Array.from(byTribe.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tribeName, usesMap]) => ({
        tribeName,
        uses: Array.from(usesMap.values()).sort(
          (a, b) =>
            (catOrder.get(a.category) ?? 99) - (catOrder.get(b.category) ?? 99) ||
            a.subcategory.localeCompare(b.subcategory)
        ),
      })),
    connectedPlant: database.plantsBySym.get(info.b)?.commonName || info.b,
    clientX: info.clientX,
    clientY: info.clientY,
  };
}

async function runWithConcurrency(items, limit, worker) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) await worker(items[cursor++]);
  });
  await Promise.all(workers);
}

// --- Scene & UI Wiring ---

const scene = new PlantScene(document.getElementById("viewport"), {
  onSelect: (plant) => {
    if (plant) return enterPlantFocus(plant.sym);
    if (lineTooltipOpen) {
      lineTooltipOpen = false;
      ui.showLineTooltip(null);
      scene.clearLineHighlight();
      return;
    }
    if (selectedSym) enterOverview(activeCategory);
  },
  onHoverPlant: (info) => {
    ui.showPlantTooltip(info);
    if (info && !lineTooltipOpen) ui.showLineTooltip(null);
  },
  onHoverLine: (info) => {
    if (!info || !database) {
      if (!lineTooltipOpen) ui.showLineTooltip(null);
      return;
    }
    ui.showPlantTooltip(null);
    if (lineTooltipOpen) return;
    const payload = formatLineTooltip(info);
    if (payload) ui.showLineTooltip(payload);
  },
  onClickLine: (info) => {
    if (!info || !database) return;
    const payload = formatLineTooltip(info);
    if (!payload) return;
    lineTooltipOpen = true;
    ui.showPlantTooltip(null);
    ui.showLineTooltip(payload);
  },
});

const ui = createUI({
  onGoHome: () => enterOverview(null),
  onToggleCategory: (category) => {
    const next = !selectedSym && activeCategory === category ? null : category;
    enterOverview(next);
  },
  onPinTribe: (tribeId) => {
    if (!selectedSym) return;
    lineTooltipOpen = false;
    ui.showLineTooltip(null);
    scene.highlightTribeLines(tribeId, { pinned: true });
  },
  onHoverTribe: (tribeId) => {
    if (!selectedSym) return;
    if (lineTooltipOpen) {
      lineTooltipOpen = false;
      ui.showLineTooltip(null);
    }
    scene.highlightTribeLines(tribeId, { pinned: false });
  },
  onCloseCard: () => enterOverview(activeCategory),
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") enterOverview(null);
});

// --- View Transitions ---

function enterOverview(category = null) {
  if (!database) return;
  const prevSym = selectedSym;
  selectedSym = null;
  lineTooltipOpen = false;
  selectionGen++;
  swapNodeModel(prevSym, true);

  activeCategory = category;
  const categorySyms = category
    ? new Set(database.plants.filter((p) => p.categories.has(category)).map((p) => p.sym))
    : null;

  scene.setOverview(categorySyms);
  ui.setActiveCategory(category);
  ui.setView(false);
  ui.showLineTooltip(null);
}

async function enterPlantFocus(sym) {
  const plant = database?.plantsBySym.get(sym);
  if (!plant) return;

  const prevSym = selectedSym;
  selectedSym = sym;
  lineTooltipOpen = false;
  const gen = ++selectionGen;
  if (prevSym && prevSym !== sym) swapNodeModel(prevSym, true);

  scene.setPlantFocus(sym, getPlantConnections(sym, database));
  ui.setView(true);
  ui.showLineTooltip(null);
  ui.showPlantCard(plant, database.db, { loadingDetails: !detailsReady });

  swapNodeModel(sym, false, gen);

  try {
    await fetchDetails();
    detailsReady = true;
    if (gen === selectionGen && selectedSym === sym) {
      ui.showPlantCard(plant, database.db, { loadingDetails: false });
    }
  } catch (err) {
    if (gen === selectionGen && selectedSym === sym) {
      ui.showError(`Unable to load plant details: ${err.message}`);
    }
  }
}

// --- Startup ---

async function start() {
  try {
    database = await fetchDatabase();
    scene.setPlants(database.plants);
    ui.setView(false);

    fetchDetails()
      .then(() => {
        detailsReady = true;
      })
      .catch(() => {});

    await runWithConcurrency(database.manifestEntries, 10, async (entry) => {
      try {
        const group = await loadPlantModel(entry, { preferNode: true });
        if (selectedSym !== entry.sym) scene.setNodeModel(entry.sym, group, entry);
      } catch (err) {
        console.warn(`[CSP-viz] Render skipped for ${entry.sym}:`, err.message);
      }
    });
  } catch (err) {
    ui.showError(`Failed to load Hugging Face botanical data: ${err.message}`);
  }
}

start();
