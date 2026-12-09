# Culturally Significant Plants - Data Visualization

[![Live Visualization](https://img.shields.io/badge/Live_Site-Launch_3D_Visualization_%E2%86%92-84a96e?style=for-the-badge&labelColor=0e0d0b)](https://psam5505-javascript.github.io/CSP-viz/)

> **Live Demo:** [https://psam5505-javascript.github.io/CSP-viz/](https://psam5505-javascript.github.io/CSP-viz/)

Three.js 3D web visualization of [USDA Culturally Significant Plants (CSP)](https://plants.sc.egov.usda.gov/culturally-significant-plants) and their ethnobotanical connections from the [Native American Ethnobotany database](http://naeb.brit.org/).

This pulls the live dataset created from this [CSP relational database project](https://github.com/larawashington/culturally-significant-plants-db), hosted on Hugging Face (`larawashington/usda-csp-ethnobotany`), and uses baked Three.js plant renders from (`larawashington/csp-plant-renders`).

## Views
1. **Overview** — All rendered CSP plants arranged in a 3D constellation with a 5-category filters (`Drug`, `Food`, `Fiber`, `Dye`, `Other`, plus `All`).
2. **Plant Focus** — Clicking any plant frames its full-resolution `.glb` render, draws curves to connected plants sharing `(tribe, use)`, enables tribe line highlighting, and opens the tabbed Plant Card (`Uses by tribe`, `Plant location`).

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
