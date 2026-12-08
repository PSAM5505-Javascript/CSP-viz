# CSP-viz

3D web visualization of USDA Culturally Significant Plants and their ethnobotanical connections, connected live to Hugging Face datasets (`larawashington/usda-csp-ethnobotany`) and baked Three.js plant renders (`larawashington/csp-plant-renders`).

## Views
1. **Overview** — All rendered CSP plants arranged in a 3D constellation with a 5-category filter bar (`Drug`, `Food`, `Fiber`, `Dye`, `Other`, plus `All`).
2. **Plant Focus** — Clicking any plant frames its full-resolution `.glb` specimen, draws curves to connected plants sharing `(tribe, use)`, enables tribe line highlighting, and opens the tabbed Plant Card (`Uses by tribe`, `Plant location`).

## Project Structure
- `index.html` — Application shell
- `src/api.js` — Hugging Face Parquet (`hyparquet`) data fetching and connection builder
- `src/scene.js` — `PlantScene` class, GLB model loader (`GLTFLoader` + `MeshoptDecoder`), botanical shader, 3D layouts, and raycasting
- `src/ui.js` — DOM controller for category nav, tooltips, and tabbed Plant Card
- `src/main.js` — State, event wiring, and startup orchestration
- `src/styles/main.scss` — Palette tokens, typography, and layout styles

## Setup
```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production bundle in dist/
```
