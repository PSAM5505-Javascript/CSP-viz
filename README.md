# CSP-viz

3D web visualization of USDA Culturally Significant Plants and their ethnobotanical, botanical, and ecological connections.

## Stack & DevOps Workflow
- **Vite + ES6 Modules + SCSS + Three.js** (`npm run dev` on port `3000`, `npm run build` → `dist/`)
- **GitHub Actions CI** ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs `npm ci` and builds `dist/` on every push/PR to `main`.

## Setup

```bash
npm install
cp .env.example .env.local   # configure HF dataset + renders URL when ready
npm run dev                  # starts dev server at http://localhost:3000
```

## Scripts
- `npm run dev` — start Vite dev server on port `3000`
- `npm run build` — build production bundle into `dist/`
- `npm run preview` — preview the built `dist/` bundle locally

## Data & Renders Architecture
- **Connections & ethnobotany data:** Loaded from a public Hugging Face Dataset (`VITE_HF_DATASET`). `graph.json` provides the full node/edge graph on startup, and the Hugging Face Dataset Viewer API (`datasets-server.huggingface.co`) serves live plant use records and search. Falls back to a local 5-plant demo graph until the dataset is published.
- **3D plant models:** Loaded from `VITE_RENDERS_BASE_URL` (`plants.json` manifest + meshopt-compressed `.glb` models rendered with the `CSP-3D` watercolour/ink shader in `src/scene/looks.js`).

## Sharing / Team Checklist
Share only source and config files (`src/`, `index.html`, `vite.config.js`, `package.json`, `package-lock.json`, `.env.example`). Never commit `node_modules/`, `dist/`, `.env.local`, or `public/renders/`.
