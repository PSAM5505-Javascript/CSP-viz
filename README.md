# CSP-viz

3D web visualization of USDA Culturally Significant Plants and their ethnobotanical connections, connected live to Hugging Face datasets (`larawashington/usda-csp-ethnobotany`) and baked Three.js plant renders (`larawashington/csp-plant-renders`).

## 4-Grain Exploratory UX
1. **Overview** — All 259 rendered CSP plants arranged in a continuous 3D botanical constellation with a 5-category filter bar (`Drug`, `Food`, `Fiber`, `Dye`, `Other`).
2. **Plant Focus** — Clicking any plant frames its full-resolution `.glb` specimen, draws neutral lines to connected plants sharing `(tribe, use)`, and opens the tabbed Plant Card (`Tribes`, `Uses`, `Place`).
3. **Tribe View** — Clicking any tribe reorganizes all CSP plants documented for that tribe into a foreground cluster.
4. **Use View** — Clicking `View N plants in 3D` from a use tag reorganizes matching CSP plants into a cluster bridged by collapsed `(plant_a, plant_b)` tribe lines.

## Project Structure
- `index.html` — Application shell
- `src/api.js` — Relational Hugging Face Parquet (`hyparquet`) & `.glb` (`GLTFLoader` + `MeshoptDecoder`) data model
- `src/scene.js` — `PlantScene` class, dark-ground botanical shader, 4-grain spatial layouts, and line raycasting
- `src/ui.js` — Delegated DOM controller for filters, lens header, tabbed Plant Card, and connection tooltips
- `src/main.js` — 4-grain state machine entry point
- `src/styles/main.scss` — Single source of truth for palette tokens, typography hierarchy, and layout styles

## Setup
```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production bundle in dist/
```
