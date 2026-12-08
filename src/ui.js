import { USE_CATEGORIES } from "./api.js";

// --- Helpers ---

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function addToSetMap(map, key, val) {
  if (!map.has(key)) map.set(key, new Set());
  if (val !== undefined && val !== null) map.get(key).add(val);
}

// --- UI Controller ---

export function createUI({ onGoHome, onToggleCategory, onHoverTribe, onPinTribe, onCloseCard }) {
  const homeResetEl = document.getElementById("home-reset");
  const navEl = document.getElementById("use-filters");
  const cardEl = document.getElementById("plant-card");
  const plantTooltipEl = document.getElementById("plant-tooltip");
  const lineTooltipEl = document.getElementById("line-tooltip");
  const errorEl = document.getElementById("load-error");

  let cardState = {
    plant: null,
    db: null,
    loadingDetails: false,
    activeTab: "tribes",
    activeTribeId: null,
    sourcesExpanded: false,
  };
  let hoveredTribeId = null;
  let pointerOverCard = false;

  homeResetEl.addEventListener("click", onGoHome);

  cardEl.addEventListener("pointerenter", () => {
    pointerOverCard = true;
    plantTooltipEl.hidden = true;
    lineTooltipEl.hidden = true;
  });

  cardEl.addEventListener("pointerleave", () => {
    pointerOverCard = false;
  });

  navEl.innerHTML = [
    ...USE_CATEGORIES.map(
      (cat) => `<button type="button" class="use-nav__item" data-category="${cat}">${cat}</button>`
    ),
    `<button type="button" class="use-nav__item use-nav__item--all is-active" data-category="__all__">All</button>`,
  ].join("");

  navEl.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-category]");
    if (!btn) return;
    const cat = btn.dataset.category;
    if (cat === "__all__") onGoHome();
    else onToggleCategory(cat);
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
      if (cardState.activeTribeId !== null) {
        cardState.activeTribeId = null;
        onPinTribe(null);
      }
      renderCardBody();
      return;
    }

    if (event.target.closest('[data-action="toggle-sources"]')) {
      cardState.sourcesExpanded = !cardState.sourcesExpanded;
      renderCardBody();
      return;
    }

    const tribeBtn = event.target.closest(".tribe-row[data-tribe-id]");
    if (tribeBtn) {
      const id = Number(tribeBtn.dataset.tribeId);
      cardState.activeTribeId = cardState.activeTribeId === id ? null : id;
      onPinTribe(cardState.activeTribeId);
      renderCardBody();
    }
  });

  cardEl.addEventListener("pointerover", (event) => {
    if (cardState.activeTab !== "tribes") return;
    const row = event.target.closest(".tribe-row[data-tribe-id]");
    if (!row) return;
    const id = Number(row.dataset.tribeId);
    if (id === hoveredTribeId) return;
    hoveredTribeId = id;
    onHoverTribe(id);
  });

  cardEl.addEventListener("pointerout", (event) => {
    if (cardState.activeTab !== "tribes") return;
    const leaving = event.target.closest(".tribe-row[data-tribe-id]");
    if (!leaving || event.relatedTarget?.closest?.(".tribe-row[data-tribe-id]") === leaving) return;
    hoveredTribeId = null;
    onHoverTribe(null);
  });

  // --- Navigation & Tooltips ---

  function setActiveCategory(category) {
    const activeVal = category ?? "__all__";
    for (const btn of navEl.querySelectorAll("[data-category]")) {
      btn.classList.toggle("is-active", btn.dataset.category === activeVal);
    }
  }

  function setView(isPlant) {
    navEl.classList.toggle("is-legend", isPlant);
    navEl.querySelector('[data-category="__all__"]').hidden = isPlant;
    showPlantTooltip(null);

    if (!isPlant) {
      hoveredTribeId = null;
      pointerOverCard = false;
      cardEl.hidden = true;
      cardEl.innerHTML = "";
      lineTooltipEl.hidden = true;
    }
  }

  function showError(message) {
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
  }

  function positionTooltip(el, clientX, clientY) {
    const pad = 14;
    const rect = el.getBoundingClientRect();
    let x = clientX + pad;
    let y = clientY + pad;

    if (!cardEl.hidden) {
      const cardRect = cardEl.getBoundingClientRect();
      const insideCard =
        clientX >= cardRect.left &&
        clientX <= cardRect.right &&
        clientY >= cardRect.top &&
        clientY <= cardRect.bottom;
      if (insideCard) {
        el.hidden = true;
        return;
      }

      if (cardRect.left > window.innerWidth * 0.4 && x + rect.width > cardRect.left - pad) {
        x = Math.min(clientX - rect.width - pad, cardRect.left - rect.width - pad);
      } else if (cardRect.top > window.innerHeight * 0.35 && y + rect.height > cardRect.top - pad) {
        y = Math.min(clientY - rect.height - pad, cardRect.top - rect.height - pad);
      }
    }

    el.style.left = `${Math.max(pad, Math.min(window.innerWidth - rect.width - pad, x))}px`;
    el.style.top = `${Math.max(pad, Math.min(window.innerHeight - rect.height - pad, y))}px`;
  }

  function showPlantTooltip(info) {
    if (!info || info.isSelected || !info.plant || pointerOverCard) {
      plantTooltipEl.hidden = true;
      plantTooltipEl.innerHTML = "";
      return;
    }

    const common = info.plant.commonName || info.plant.sym;
    const sci = info.plant.scientificName || "";
    plantTooltipEl.hidden = false;
    plantTooltipEl.innerHTML = `
      <div class="plant-tooltip__common">${escapeHtml(common)}</div>
      ${sci ? `<div class="plant-tooltip__sci">${escapeHtml(sci)}</div>` : ""}
    `;
    positionTooltip(plantTooltipEl, info.clientX, info.clientY);
  }

  function showLineTooltip(info) {
    if (!info || pointerOverCard) {
      lineTooltipEl.hidden = true;
      lineTooltipEl.innerHTML = "";
      return;
    }

    const groupsHtml = info.groups
      .map(
        (g) => `
        <div class="line-tooltip__group">
          <div class="line-tooltip__tribe">${escapeHtml(g.tribeName)}</div>
          <ul class="line-tooltip__uses">
            ${g.uses
              .map(
                (u) =>
                  `<li class="line-tooltip__use" data-category="${escapeHtml(u.category)}">${escapeHtml(u.subcategory)}</li>`
              )
              .join("")}
          </ul>
        </div>`
      )
      .join("");

    lineTooltipEl.hidden = false;
    lineTooltipEl.innerHTML = `${groupsHtml}<div class="line-tooltip__plant">${escapeHtml(info.connectedPlant)}</div>`;
    positionTooltip(lineTooltipEl, info.clientX, info.clientY);
  }

  // --- Plant Card Rendering ---

  function renderTribeDrawer(tribe) {
    const { plant, db, loadingDetails } = cardState;
    if (loadingDetails) return `<div class="tribe-drawer"><p class="plant-card__status">Loading uses…</p></div>`;

    const usesByType = new Map();
    for (const u of plant.uses) {
      if (u.tribeId !== tribe.id) continue;
      addToSetMap(usesByType, u.useTypeId, (u.notes || "").trim() || null);
    }

    const catOrder = new Map(USE_CATEGORIES.map((c, idx) => [c, idx]));
    const usesHtml = Array.from(usesByType.entries())
      .map(([id, notes]) => ({ ut: db.useTypes.get(id), notes: Array.from(notes) }))
      .filter((item) => item.ut)
      .sort(
        (a, b) =>
          (catOrder.get(a.ut.category) ?? 99) - (catOrder.get(b.ut.category) ?? 99) ||
          a.ut.subcategory.localeCompare(b.ut.subcategory)
      )
      .map(
        ({ ut, notes }) => `
          <div class="tribe-drawer__use" data-category="${ut.category}">
            <div class="tribe-drawer__sub">${escapeHtml(ut.subcategory)}</div>
            ${notes.map((n) => `<p class="tribe-drawer__notes">${escapeHtml(n)}</p>`).join("")}
          </div>`
      )
      .join("");

    return `<div class="tribe-drawer">${usesHtml || `<p class="plant-card__status">No detailed notes recorded.</p>`}</div>`;
  }

  function renderSourcesSection() {
    const { plant, db, loadingDetails, sourcesExpanded } = cardState;
    if (!plant.uses.length) return "";

    const byTribe = new Map();
    for (const u of plant.uses) {
      const citation = db.sources.get(u.sourceId);
      if (!citation) continue;
      const tribeName = db.tribes.get(u.tribeId)?.name || `Tribe ${u.tribeId}`;
      const sub = db.useTypes.get(u.useTypeId)?.subcategory || "";
      const fullCite = `${citation}${u.pages ? ` (p. ${u.pages})` : ""}`;

      if (!byTribe.has(tribeName)) byTribe.set(tribeName, new Map());
      const citeMap = byTribe.get(tribeName);
      addToSetMap(citeMap, fullCite, sub || null);
    }

    if (!loadingDetails && byTribe.size === 0) return "";

    let bodyHtml = "";
    if (sourcesExpanded) {
      if (loadingDetails && byTribe.size === 0) {
        bodyHtml = `<div class="sources-drawer"><p class="plant-card__status">Loading sources…</p></div>`;
      } else {
        const tribeBlocks = Array.from(byTribe.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([tribeName, citeMap]) => {
            const entriesHtml = Array.from(citeMap.entries())
              .sort((a, b) => a[0].localeCompare(b[0]))
              .map(([cite, subs]) => {
                const usesLine = Array.from(subs).sort().join(" · ");
                return `
                  <div class="sources-entry">
                    ${usesLine ? `<div class="sources-entry__uses">${escapeHtml(usesLine)}</div>` : ""}
                    <div class="sources-entry__cite">${escapeHtml(cite)}</div>
                  </div>`;
              })
              .join("");

            return `<div class="sources-tribe"><div class="sources-tribe__name">${escapeHtml(tribeName)}</div>${entriesHtml}</div>`;
          })
          .join("");

        bodyHtml = `<div class="sources-drawer">${tribeBlocks}</div>`;
      }
    }

    return `
      <div class="sources-section">
        <button type="button" class="sources-toggle" data-action="toggle-sources" aria-expanded="${sourcesExpanded}">
          <span class="sources-toggle__label">Sources</span>
          <span class="sources-toggle__icon" aria-hidden="true">${sourcesExpanded ? "−" : "+"}</span>
        </button>
        ${bodyHtml}
      </div>`;
  }

  function renderTribesTab() {
    const { plant, db, loadingDetails, activeTribeId } = cardState;
    if (!plant.uses.length) return `<p class="plant-card__status">No recorded uses from NAEB</p>`;
    if (loadingDetails && Array.from(plant.tribeIds).some((id) => !db.tribes.get(id)?.name)) {
      return `<p class="plant-card__status">Loading tribes…</p>`;
    }

    const useTypesByTribe = new Map();
    for (const u of plant.uses) addToSetMap(useTypesByTribe, u.tribeId, u.useTypeId);

    const tribes = Array.from(plant.tribeIds)
      .map((id) => ({ tribe: db.tribes.get(id), useCount: useTypesByTribe.get(id)?.size || 0 }))
      .filter((item) => item.tribe)
      .sort((a, b) => b.useCount - a.useCount || a.tribe.name.localeCompare(b.tribe.name));

    return `
      <ul class="tribe-list">
        ${tribes
          .map(({ tribe, useCount }) => {
            const isOpen = tribe.id === activeTribeId;
            return `
              <li class="tribe-item${isOpen ? " is-open" : ""}">
                <button type="button" class="tribe-row" data-tribe-id="${tribe.id}" aria-expanded="${isOpen}">
                  <span class="tribe-row__name">${escapeHtml(tribe.name || `Tribe ${tribe.id}`)}</span>
                  <span class="tribe-row__meta">
                    <span class="tribe-row__count">${useCount} ${useCount === 1 ? "use" : "uses"}</span>
                    <span class="tribe-row__toggle" aria-hidden="true">${isOpen ? "−" : "+"}</span>
                  </span>
                </button>
                ${isOpen ? renderTribeDrawer(tribe) : ""}
              </li>`;
          })
          .join("")}
      </ul>
      ${renderSourcesSection()}`;
  }

  function renderPlaceTab() {
    const { plant, db, loadingDetails } = cardState;
    if (loadingDetails && !plant.stateIds.length) {
      return `<p class="plant-card__status">Loading locations…</p>`;
    }
    const names = plant.stateIds.map((id) => db.states.get(id)).filter(Boolean);
    if (!names.length) return `<p class="plant-card__status">No state-level occurrence recorded.</p>`;

    return `<ul class="place-list">${names.map((name) => `<li class="place-list__item">${escapeHtml(name)}</li>`).join("")}</ul>`;
  }

  function renderCardBody() {
    const { plant, activeTab } = cardState;
    if (!plant) return;

    const tabs = [
      { id: "tribes", label: "Uses by tribe" },
      { id: "place", label: "Plant location" },
    ];

    cardEl.innerHTML = `
      <header class="plant-card__header">
        <div>
          <h2 class="plant-card__title">${escapeHtml(plant.commonName || plant.sym)}</h2>
          ${plant.scientificName ? `<p class="plant-card__sci">${escapeHtml(plant.scientificName)}</p>` : ""}
          ${plant.inheritedUses ? `<p class="plant-card__inherited">Uses inherited from ${escapeHtml(plant.parentScientificName)}</p>` : ""}
        </div>
        <button type="button" class="plant-card__close" data-action="close" aria-label="Close plant card">&times;</button>
      </header>
      <nav class="card-tabs" role="tablist" aria-label="Plant card sections">
        ${tabs
          .map(
            (t) =>
              `<button type="button" role="tab" class="card-tabs__btn${t.id === activeTab ? " is-active" : ""}" aria-selected="${t.id === activeTab}" data-tab="${t.id}">${t.label}</button>`
          )
          .join("")}
      </nav>
      <div class="plant-card__body">${activeTab === "place" ? renderPlaceTab() : renderTribesTab()}</div>
    `;
  }

  function showPlantCard(plant, db, { loadingDetails = false } = {}) {
    hoveredTribeId = null;
    const isNewPlant = cardState.plant?.sym !== plant.sym;
    cardState = {
      plant,
      db,
      loadingDetails,
      activeTab: isNewPlant ? "tribes" : cardState.activeTab,
      activeTribeId: isNewPlant ? null : cardState.activeTribeId,
      sourcesExpanded: isNewPlant ? false : cardState.sourcesExpanded,
    };
    cardEl.hidden = false;
    renderCardBody();
  }

  return {
    setActiveCategory,
    setView,
    showError,
    showPlantCard,
    showPlantTooltip,
    showLineTooltip,
  };
}
