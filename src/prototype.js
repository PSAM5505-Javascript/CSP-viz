import "./styles/main.scss";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { USE_CATEGORIES, fetchDatabase, loadPlantModel } from "./api.js";
import { getThemeColor, pixel } from "./scene.js";

const FEATURED_SYMS = ["ECPU", "IRMI", "YUFI", "PAIN6"];

async function initPrototype() {
  const container = document.getElementById("proto-viewport");
  const switcherEl = document.getElementById("proto-switcher");
  const plateIdEl = document.getElementById("proto-plate-id");
  const commonEl = document.getElementById("proto-common");
  const sciEl = document.getElementById("proto-sci");
  const descEl = document.getElementById("proto-desc");
  const usesEl = document.getElementById("proto-uses");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(getThemeColor("--bg-canvas"));

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(1.85, 0.85, 2.35);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enableZoom = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.35;
  controls.target.set(0, 0.05, 0);

  const hemi = new THREE.HemisphereLight("#f5efe6", "#2a2620", 0.9);
  const key = new THREE.DirectionalLight("#fff7eb", 2.6);
  key.position.set(4, 6, 5);
  const rim = new THREE.DirectionalLight("#d6e6f5", 1.55);
  rim.position.set(-5, 3, -4);
  scene.add(hemi, key, rim);

  const specimenHolder = new THREE.Group();
  scene.add(specimenHolder);

  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
  }

  window.addEventListener("resize", resize);
  resize();

  (function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  })();

  const database = await fetchDatabase();
  const plates = FEATURED_SYMS.filter((sym) => database.plantsBySym.has(sym));

  switcherEl.innerHTML = plates
    .map(
      (sym, idx) =>
        `<button type="button" class="proto-stage__switch-btn${idx === 0 ? " is-active" : ""}" data-sym="${sym}">0${idx + 1} · ${sym}</button>`
    )
    .join("");

  let loadGen = 0;

  async function showSpecimen(sym, plateNumber) {
    const gen = ++loadGen;
    for (const btn of switcherEl.querySelectorAll("[data-sym]")) {
      btn.classList.toggle("is-active", btn.dataset.sym === sym);
    }

    const plant = database.plantsBySym.get(sym);
    const categories = USE_CATEGORIES.filter((cat) => plant.categories.has(cat));

    plateIdEl.textContent = `PLATE 0${plateNumber} · ${sym} · ${plant.family || "BOTANICAL SPECIMEN"}`;
    commonEl.textContent = plant.commonName || sym;
    sciEl.textContent = plant.scientificName || "";
    descEl.textContent = [plant.growthHabit, plant.duration]
      .filter(Boolean)
      .concat([`${plant.useTypeIds.size} documented subcategories across NAEB records`])
      .join(" · ");

    usesEl.innerHTML = categories
      .map(
        (cat) => `
        <span class="proto-stage__use-line">
          <span class="proto-stage__use-dot" style="background: var(--use-${cat.toLowerCase()})"></span>
          ${cat}
        </span>`
      )
      .join("");

    const group = await loadPlantModel(plant.manifestEntry, { preferNode: false });
    if (gen !== loadGen) return;

    while (specimenHolder.children.length) {
      specimenHolder.remove(specimenHolder.children[0]);
    }

    const pivot = new THREE.Group();
    pivot.add(group);
    if (plant.bbox) {
      const [min, max] = plant.bbox;
      const dx = max[0] - min[0];
      const dy = max[1] - min[1];
      const dz = max[2] - min[2];
      const maxSpan = Math.max(0.05, dx, dy, dz);
      const scale = 1.65 / maxSpan;
      pivot.scale.setScalar(scale);
      pivot.position.set(
        (-(min[0] + max[0]) / 2) * scale,
        (-(min[1] + max[1]) / 2) * scale,
        (-(min[2] + max[2]) / 2) * scale
      );
    }
    specimenHolder.add(pivot);
  }

  switcherEl.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-sym]");
    if (!btn) return;
    const sym = btn.dataset.sym;
    const plateNumber = plates.indexOf(sym) + 1;
    showSpecimen(sym, plateNumber);
  });

  if (plates.length) {
    await showSpecimen(plates[0], 1);
  }
}

initPrototype().catch((err) => {
  console.error("[CSP-viz prototype]", err);
});
