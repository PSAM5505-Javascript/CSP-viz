import { USE_CATEGORIES } from "./api.js";

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createUI({
  onToggleCategory,
  onSelectTribe,
  onHoverTribe,
  onSelectUse,
  onCloseCard,
  onClearLens,
}) {
  const navEl = document.getElementById("use-filters");
  const lensEl = document.getElementById("lens-header");
  const cardEl = document.getElementById("plant-card");
  const tooltipEl = document.getElementById("line-tooltip");
  const errorEl = document.getElementById("load-error");

  let cardState = {
    plant: null,
    db: null,
    byTribe: new Map(),
    loadingDetails: false,
    activeTab: "tribes",
    activeUseTypeId: null,
  };
  let hoveredTribeId = null;

  navEl.innerHTML = USE_CATEGORIES.map(
    (cat) => `<button type="button" class="use-nav__item" data-category="${cat}">${cat}</button>`
  ).join("");

  navEl.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-category]");
    if (btn) onToggleCategory(btn.dataset.category);
  });

  lensEl.addEventListener("click", (event) => {
    if (event.target.closest('[data-action="clear-lens"]')) {
      onClearLens();
    }
  });

  cardEl.addEventListener("click", (event) => {
    if (event.target.closest('[data-action="close"]')) {
      onCloseCard();
      return;
    }

    const tabBtn = event.target.closest("[data-tab]");
    if (tabBtn) {
      cardState.activeTab = tabBtn.dataset.tab;
      if (hoveredTribeId !== null) {
        hoveredTribeId = null;
        onHoverTribe(null);
      }
      renderCardBody();
      return;
    }

    const openUseBtn = event.target.closest('[data-action="open-use-view"]');
    if (openUseBtn) {
      onSelectUse(Number(openUseBtn.dataset.useTypeId));
      return;
    }

    const tribeBtn = event.target.closest("[data-tribe-id]");
    if (tribeBtn) {
      onSelectTribe(Number(tribeBtn.dataset.tribeId));
      return;
    }

    const useTag = event.target.closest("[data-use-type-id]");
    if (useTag) {
      const id = Number(useTag.dataset.useTypeId);
      cardState.activeUseTypeId = cardState.activeUseTypeId === id ? null : id;
      renderCardBody();
    }
  });

  cardEl.addEventListener("pointerover", (event) => {
    if (cardState.activeTab !== "tribes") return;
    const row = event.target.closest("[data-tribe-id]");
    if (!row) return;
    const id = Number(row.dataset.tribeId);
    if (id === hoveredTribeId) return;
    hoveredTribeId = id;
    onHoverTribe(id);
  });

  cardEl.addEventListener("pointerout", (event) => {
    if (cardState.activeTab !== "tribes") return;
    const leaving = event.target.closest("[data-tribe-id]");
    if (!leaving) return;
    const entering = event.relatedTarget?.closest?.("[data-tribe-id]");
    if (entering === leaving) return;
    hoveredTribeId = null;
    onHoverTribe(null);
  });

  function setActiveCategory(category) {
    for (const btn of navEl.querySelectorAll("[data-category]")) {
      btn.classList.toggle("is-active", btn.dataset.category === category);
    }
  }

  function setGrainUI(grain, lensInfo = null) {
    navEl.hidden = grain !== "overview";
    if (grain !== "plant") {
      hoveredTribeId = null;
      cardEl.hidden = true;
      cardEl.innerHTML = "";
    }
    if (grain !== "use" && grain !== "plant") {
      tooltipEl.hidden = true;
    }

    if (grain === "tribe" && lensInfo) {
      lensEl.hidden = false;
      lensEl.style.removeProperty("--lens-accent");
      lensEl.innerHTML = `
        <div class="lens-header__text">
          <span class="lens-header__kicker">Tribe</span>
          <span class="lens-header__label">${escapeHtml(lensInfo.name)} · ${lensInfo.count} plants</span>
        </div>
        <button type="button" class="lens-header__clear" data-action="clear-lens">Clear</button>
      `;
    } else if (grain === "use" && lensInfo) {
      lensEl.hidden = false;
      lensEl.style.setProperty("--lens-accent", `var(--use-${lensInfo.category.toLowerCase()})`);
      lensEl.innerHTML = `
        <div class="lens-header__text">
          <span class="lens-header__kicker">${escapeHtml(lensInfo.category)}</span>
          <span class="lens-header__label">${escapeHtml(lensInfo.subcategory)} · ${lensInfo.count} plants</span>
        </div>
        <button type="button" class="lens-header__clear" data-action="clear-lens">Clear</button>
      `;
    } else {
      lensEl.hidden = true;
      lensEl.innerHTML = "";
    }
  }

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
  }

  function renderTribesTab() {
    const { plant, db, byTribe, loadingDetails } = cardState;
    if (!plant.uses.length) {
      return `<p class="plant-card__status">No recorded uses from NAEB</p>`;
    }
    if (loadingDetails && Array.from(plant.tribeIds).some((id) => !db.tribes.get(id)?.name)) {
      return `<p class="plant-card__status">Loading tribes…</p>`;
    }

    const tribes = Array.from(plant.tribeIds)
      .map((id) => ({
        tribe: db.tribes.get(id),
        linkedCount: byTribe.get(id)?.size || 0,
      }))
      .filter((item) => item.tribe)
      .sort(
        (a, b) =>
          b.linkedCount - a.linkedCount || a.tribe.name.localeCompare(b.tribe.name)
      );

    return `
      <ul class="tribe-list">
        ${tribes
          .map(
            ({ tribe, linkedCount }) => `
          <li>
            <button type="button" class="tribe-row" data-tribe-id="${tribe.id}">
              <span class="tribe-row__name">${escapeHtml(tribe.name || `Tribe ${tribe.id}`)}</span>
              <span class="tribe-row__count">${linkedCount} linked ${linkedCount === 1 ? "plant" : "plants"}</span>
            </button>
          </li>`
          )
          .join("")}
      </ul>
    `;
  }

  function renderUseNotes() {
    const { plant, db, loadingDetails, activeUseTypeId } = cardState;
    if (!activeUseTypeId) return "";
    const ut = db.useTypes.get(activeUseTypeId);
    if (!ut) return "";

    const rows = plant.uses
      .filter((u) => u.useTypeId === activeUseTypeId)
      .map((u) => ({
        use: u,
        tribeName: db.tribes.get(u.tribeId)?.name || `Tribe ${u.tribeId}`,
        citation: db.sources.get(u.sourceId)?.citation || "",
      }))
      .sort((a, b) => a.tribeName.localeCompare(b.tribeName));

    const bodyHtml = loadingDetails
      ? `<p class="plant-card__status">Loading notes…</p>`
      : `<ul class="provenance-list">
          ${rows
            .map(({ use, tribeName, citation }) => {
              const cite = citation ? `${citation}${use.pages ? ` (p. ${use.pages})` : ""}` : "";
              return `
                <li class="provenance-item">
                  <div class="provenance-item__meta">${escapeHtml(tribeName)}</div>
                  ${use.notes ? `<p class="provenance-item__notes">${escapeHtml(use.notes)}</p>` : ""}
                  ${cite ? `<p class="provenance-item__cite">${escapeHtml(cite)}</p>` : ""}
                </li>
              `;
            })
            .join("")}
        </ul>`;

    return `
      <div class="use-notes" data-category="${ut.category}">
        <div class="use-notes__head">
          <h4 class="use-notes__title">${escapeHtml(ut.subcategory)}</h4>
          <button type="button" class="use-notes__action" data-action="open-use-view" data-use-type-id="${ut.id}">
            View ${ut.plantIds.size} plants in 3D
          </button>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  function renderUsesTab() {
    const { plant, db, activeUseTypeId } = cardState;
    if (!plant.uses.length) {
      return `<p class="plant-card__status">No recorded uses from NAEB</p>`;
    }

    const grouped = new Map(USE_CATEGORIES.map((cat) => [cat, []]));
    for (const id of plant.useTypeIds) {
      const ut = db.useTypes.get(id);
      if (ut) grouped.get(ut.category)?.push(ut);
    }

    const groupsHtml = Array.from(grouped.entries())
      .filter(([, items]) => items.length > 0)
      .map(([category, items]) => {
        items.sort((a, b) => a.subcategory.localeCompare(b.subcategory));
        return `
          <div class="use-group" data-category="${category}">
            <h4 class="use-group__label">${category}</h4>
            <div class="use-chip-list">
              ${items
                .map(
                  (ut) => `
                <button
                  type="button"
                  class="use-chip${ut.id === activeUseTypeId ? " is-active" : ""}"
                  data-use-type-id="${ut.id}"
                >
                  <span class="use-chip__name">${escapeHtml(ut.subcategory)}</span>
                </button>`
                )
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");

    return `<div class="plant-card__groups">${groupsHtml}</div>${renderUseNotes()}`;
  }

  function renderPlaceTab() {
    const { plant, db, loadingDetails } = cardState;
    if (loadingDetails && !plant.stateIds.length) {
      return `<p class="plant-card__status">Loading places…</p>`;
    }
    const names = plant.stateIds.map((id) => db.states.get(id)?.name).filter(Boolean);
    if (!names.length) {
      return `<p class="plant-card__status">No state-level occurrence recorded.</p>`;
    }
    return `
      <ul class="place-list">
        ${names.map((name) => `<li class="place-list__item">${escapeHtml(name)}</li>`).join("")}
      </ul>
    `;
  }

  function renderCardBody() {
    const { plant, activeTab } = cardState;
    if (!plant) return;

    const tabs = [
      { id: "tribes", label: "Tribes" },
      { id: "uses", label: "Uses" },
      { id: "place", label: "Place" },
    ];

    const panelHtml =
      activeTab === "uses"
        ? renderUsesTab()
        : activeTab === "place"
          ? renderPlaceTab()
          : renderTribesTab();

    cardEl.innerHTML = `
      <header class="plant-card__header">
        <div>
          <h2 class="plant-card__title">${escapeHtml(plant.commonName || plant.sym)}</h2>
          ${plant.scientificName ? `<p class="plant-card__sci">${escapeHtml(plant.scientificName)}</p>` : ""}
          ${
            plant.inheritedUses
              ? `<p class="plant-card__inherited">Uses inherited from ${escapeHtml(plant.parentScientificName)}</p>`
              : ""
          }
        </div>
        <button type="button" class="plant-card__close" data-action="close" aria-label="Close plant card">&times;</button>
      </header>
      <nav class="card-tabs" role="tablist" aria-label="Plant card sections">
        ${tabs
          .map(
            (t) => `
          <button
            type="button"
            role="tab"
            class="card-tabs__btn${t.id === activeTab ? " is-active" : ""}"
            aria-selected="${t.id === activeTab}"
            data-tab="${t.id}"
          >${t.label}</button>`
          )
          .join("")}
      </nav>
      <div class="plant-card__body">${panelHtml}</div>
    `;
  }

  function showPlantCard(plant, db, { byTribe = new Map(), loadingDetails = false } = {}) {
    hoveredTribeId = null;
    if (!plant) {
      cardState = {
        plant: null,
        db: null,
        byTribe: new Map(),
        loadingDetails: false,
        activeTab: "tribes",
        activeUseTypeId: null,
      };
      cardEl.hidden = true;
      cardEl.innerHTML = "";
      return;
    }

    const isNewPlant = cardState.plant?.sym !== plant.sym;
    cardState = {
      plant,
      db,
      byTribe,
      loadingDetails,
      activeTab: isNewPlant ? "tribes" : cardState.activeTab,
      activeUseTypeId: isNewPlant ? null : cardState.activeUseTypeId,
    };
    cardEl.hidden = false;
    renderCardBody();
  }

  function showLineTooltip(info) {
    if (!info) {
      tooltipEl.hidden = true;
      tooltipEl.innerHTML = "";
      return;
    }

    const groupsHtml = info.groups
      .map(
        (g) => `
        <div class="line-tooltip__group">
          <div class="line-tooltip__tribe">${escapeHtml(g.tribeName)}</div>
          <div class="line-tooltip__use">${escapeHtml(g.subcategories.join(" · "))}</div>
        </div>`
      )
      .join("");

    tooltipEl.hidden = false;
    tooltipEl.innerHTML = `
      ${groupsHtml}
      <div class="line-tooltip__plant">${escapeHtml(info.connectedPlant)}</div>
    `;

    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    const x = Math.min(window.innerWidth - rect.width - pad, info.clientX + pad);
    const y = Math.min(window.innerHeight - rect.height - pad, info.clientY + pad);
    tooltipEl.style.left = `${Math.max(pad, x)}px`;
    tooltipEl.style.top = `${Math.max(pad, y)}px`;
  }

  return {
    setActiveCategory,
    setGrainUI,
    showError,
    showPlantCard,
    showLineTooltip,
  };
}
