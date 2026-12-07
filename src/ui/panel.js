import { EDGE_KINDS } from "../config.js";
import { fetchPlantUses } from "../api/hfClient.js";

const SET_OPTIONS = [
  { id: "gold", label: "Gold 1 (15)" },
  { id: "gold12", label: "Gold 1+2 (30)" },
  { id: "all", label: "All" },
];

export function createPanel({
  onFilterChange,
  onSetChange,
  onSearch,
  onReset,
  onJumpToPlant,
}) {
  const statusEl = document.getElementById("hf-status");
  const setFiltersEl = document.getElementById("set-filters");
  const filtersEl = document.getElementById("edge-filters");
  const searchEl = document.getElementById("search-input");
  const resetEl = document.getElementById("reset-view");
  const panelEl = document.getElementById("plant-panel");
  const placeholderEl = panelEl.querySelector(".panel__placeholder");
  const contentEl = document.getElementById("panel-content");

  const activeKinds = new Set(Object.keys(EDGE_KINDS));

  for (const [kind, info] of Object.entries(EDGE_KINDS)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-pill";
    btn.dataset.kind = kind;
    btn.innerHTML = `<span class="filter-pill__swatch" style="background:${info.color}"></span>${info.label}`;
    btn.addEventListener("click", () => {
      if (activeKinds.has(kind)) activeKinds.delete(kind);
      else activeKinds.add(kind);
      btn.classList.toggle("is-inactive", !activeKinds.has(kind));
      onFilterChange(activeKinds);
    });
    filtersEl.appendChild(btn);
  }

  searchEl.addEventListener("input", (e) => onSearch(e.target.value));
  resetEl.addEventListener("click", () => {
    searchEl.value = "";
    onSearch("");
    onReset();
  });

  function initSetSelector(hasSets, activeSetId = "gold") {
    setFiltersEl.innerHTML = "";
    setFiltersEl.hidden = !hasSets;
    if (!hasSets) return;

    for (const opt of SET_OPTIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill${opt.id === activeSetId ? " is-active" : ""}`;
      btn.textContent = opt.label;
      btn.addEventListener("click", () => {
        for (const child of setFiltersEl.children) child.classList.remove("is-active");
        btn.classList.add("is-active");
        onSetChange(opt.id);
      });
      setFiltersEl.appendChild(btn);
    }
  }

  function setStatus(mode, text) {
    statusEl.className = `status-pill status-pill--${mode}`;
    statusEl.textContent = text;
  }

  async function showPlant(plant, edges, plantsBySym, { liveHf = false } = {}) {
    if (!plant) {
      panelEl.classList.add("panel--empty");
      placeholderEl.hidden = false;
      contentEl.hidden = true;
      contentEl.innerHTML = "";
      return;
    }

    panelEl.classList.remove("panel--empty");
    placeholderEl.hidden = true;
    contentEl.hidden = false;

    const connected = edges.filter((e) => e.from === plant.sym || e.to === plant.sym);

    contentEl.innerHTML = `
      <div class="panel__header">
        <div>
          <h2 class="panel__title">${plant.common_name || plant.sym}</h2>
          <p class="panel__sci">${plant.scientific_name || ""}</p>
        </div>
        <span class="tag">${plant.sym}</span>
      </div>
      <div class="panel__meta">
        ${plant.family ? `<span class="tag">${plant.family}</span>` : ""}
        ${typeof plant.uses_count === "number" ? `<span class="tag">${plant.uses_count} uses</span>` : ""}
      </div>
      <div class="panel__section">
        <h3>Connections (${connected.length})</h3>
        <ul class="edge-list" id="panel-edges"></ul>
      </div>
      <div class="panel__section">
        <h3>Documented Uses</h3>
        <div id="panel-uses" class="panel__hint">${
          liveHf
            ? "Loading from Hugging Face…"
            : "Publish dataset to Hugging Face to load full NAEB rows."
        }</div>
      </div>
    `;

    const edgesUl = document.getElementById("panel-edges");
    for (const edge of connected) {
      const otherSym = edge.from === plant.sym ? edge.to : edge.from;
      const other = plantsBySym.get(otherSym);
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "edge-item";
      btn.innerHTML = `
        <span class="edge-item__kind">${EDGE_KINDS[edge.kind]?.label || edge.kind} · ${edge.label || ""}</span>
        <strong>${other?.common_name || otherSym} (${otherSym})</strong>
      `;
      btn.addEventListener("click", () => onJumpToPlant(otherSym));
      li.appendChild(btn);
      edgesUl.appendChild(li);
    }

    if (liveHf) {
      const usesContainer = document.getElementById("panel-uses");
      try {
        const rows = await fetchPlantUses(plant.sym, { limit: 15 });
        if (!rows.length) {
          usesContainer.textContent = "No documented NAEB uses matched this symbol.";
          return;
        }
        const ul = document.createElement("ul");
        ul.className = "use-list";
        for (const row of rows) {
          const li = document.createElement("li");
          li.className = "use-item";
          li.innerHTML = `
            <div class="use-item__head">${row.category || "Use"}${row.subcategory ? ` · ${row.subcategory}` : ""}</div>
            <div class="use-item__meta">${row.tribe_name || row.tribe_id || ""}</div>
          `;
          ul.appendChild(li);
        }
        usesContainer.replaceWith(ul);
      } catch (err) {
        usesContainer.textContent = `Could not query Hugging Face API (${err.message}).`;
      }
    }
  }

  return { initSetSelector, setStatus, showPlant };
}
