# CSP-viz

3D web visualization of USDA Culturally Significant Plants and their ethnobotanical connections, connected live to Hugging Face datasets (`larawashington/usda-csp-ethnobotany`) and baked Three.js plant renders (`larawashington/csp-plant-renders`).

## 4-Grain Exploratory UX
1. **Overview** — All 259 rendered CSP plants clustered by primary use category (`Drug`, `Food`, `Fiber`, `Dye`, `Other`), with 25 unrecorded plants arranged on the outer ring and a 5-category filter bar.
2. **Plant Focus** — Clicking any plant frames its full-resolution `.glb` specimen and opens the Plant Card: clickable `Tribes`, grouped clickable `Uses` with expandable `Notes & Sources`, and non-interactive state-level `Place` occurrences (with parent-species inheritance noted when applicable).
3. **Tribe View** — Clicking any `tribe_name` reorganizes all CSP plants documented for that tribe into a foreground cluster.
4. **Use View** — Clicking any use subcategory reorganizes matching CSP plants into a cluster bridged by collapsed `(plant_a, plant_b)` tribe lines with hover tooltips showing the connecting `tribe_name`s.

## Routes
- `/` (`index.html`) — 4-grain 3D ethnobotanical explorer
- `/prototype.html` — High-contrast specimen still study & design system specimen (`Space Grotesk` + `Bodoni Moda`, Botanical Tree of Life palette)

## Project Structure
- `src/api.js` — Relational Hugging Face Parquet (`hyparquet`) & `.glb` (`GLTFLoader` + `MeshoptDecoder`) data model
- `src/scene.js` — `PlantScene` class, dark-ground botanical shader, 4-grain spatial layouts, and Use View line raycasting
- `src/ui.js` — Delegated DOM controller for filters, lens header, Plant Card, and line tooltips
- `src/main.js` — 4-grain state machine entry point
- `src/prototype.js` — Still study & specimen switcher
- `src/styles/main.scss` — Single source of truth for palette tokens, typography hierarchy, and layout styles

## Setup
```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production bundle in dist/
```
