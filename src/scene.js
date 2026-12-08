import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RENDERS_BASE, USE_CATEGORIES } from "./api.js";

// --- Constants & Theme ---

const NODE_HEIGHT = 1.25;
const OVERVIEW_CAMERA_POS = new THREE.Vector3(-0.6, 0.3, 25.0);
const CURVE_POINTS = 40;
const PACK = ["edge", "rib", "along", "ink"];
const _tmpStart = new THREE.Vector3();
const _tmpEnd = new THREE.Vector3();

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const nodeModelCache = new Map();
const fullModelCache = new Map();

function getThemeColor(varName) {
  return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
}

// --- Botanical Shader & Model Loader ---

function createBotanicalMaterial(isBlade) {
  const bgColor = new THREE.Color(getThemeColor("--bg-canvas"));
  const ribInk = new THREE.Color(getThemeColor("--rib-ink"));
  const rimTint = new THREE.Color(getThemeColor("--ink-primary"));

  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    toneMapped: false,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uInk = { value: ribInk };
    shader.uniforms.uRimTint = { value: rimTint };
    shader.uniforms.uBg = { value: bgColor };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float edge;\nattribute float rib;\nattribute float along;\nvarying float vEdge;\nvarying float vRib;\nvarying float vAlong;"
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvEdge = edge;\nvRib = rib;\nvAlong = along;"
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 uInk;\nuniform vec3 uRimTint;\nuniform vec3 uBg;\nvarying float vEdge;\nvarying float vRib;\nvarying float vAlong;"
      )
      .replace(
        "#include <opaque_fragment>",
        `
        float lit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333))
                  / max(dot(diffuseColor.rgb, vec3(0.333)), 1e-3);

        float shade = mix(0.62, 1.18, smoothstep(0.18, 1.05, lit));
        vec3 col = clamp(diffuseColor.rgb * shade, vec3(0.0), vec3(1.0));

        float fresnel = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.35);
        vec3 rimColor = mix(min(col * 1.45 + vec3(0.08), vec3(1.0)), uRimTint, 0.24);
        col = mix(col, rimColor, 0.44 * fresnel);

        vec2 px = gl_FragCoord.xy;
        ${
          isBlade
            ? `
        float margin = (1.0 - vEdge) / max(fwidth(vEdge), 1e-5);
        float marginMask = vEdge > 0.5 ? (1.0 - smoothstep(0.55, 1.55, margin)) : 0.0;
        col = mix(col, min(col * 1.38 + vec3(0.12), uRimTint), 0.38 * marginMask);

        float crease = abs(vRib) / max(fwidth(vRib), 1e-5);
        float ribOn = smoothstep(0.04, 0.12, vAlong) * (1.0 - smoothstep(0.82, 0.93, vAlong));
        col = mix(col, uInk, 0.55 * ribOn * (1.0 - smoothstep(0.9, 1.8, crease)));
        `
            : ""
        }

        float grain = fract(sin(dot(floor(px), vec2(12.9898, 78.233))) * 43758.5453);
        col *= (0.98 + 0.03 * grain);

        outgoingLight = mix(uBg, col, clamp(opacity, 0.0, 1.0));
        diffuseColor.a = 1.0;
        #include <opaque_fragment>
        `
      );
  };

  mat.customProgramCacheKey = () => (isBlade ? "csp-dark-blade" : "csp-dark-part");
  return mat;
}

function setGroupOpacity(group, level) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.isMesh && obj.material) obj.material.opacity = level;
  });
}

export function loadPlantModel(entry, { preferNode = true } = {}) {
  const cache = preferNode ? nodeModelCache : fullModelCache;
  if (cache.has(entry.sym)) return cache.get(entry.sym);

  const relUrl = preferNode && entry.node?.url ? entry.node.url : entry.url;
  const modelUrl = new URL(relUrl, `${RENDERS_BASE}/`).href;

  const promise = gltfLoader
    .loadAsync(modelUrl)
    .then((gltf) => {
      const group = new THREE.Group();

      gltf.scene.traverse((obj) => {
        if (!obj.isMesh) return;
        const geo = obj.geometry;
        const packed = geo.getAttribute("_pack");
        if (packed) {
          const ib = new THREE.InterleavedBuffer(packed.array, 4);
          PACK.forEach((name, idx) => {
            geo.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, 1, idx, true));
          });
          geo.deleteAttribute("_pack");
        }

        const mat = createBotanicalMaterial(obj.name === "blade");
        let mesh;
        if (obj.isInstancedMesh) {
          geo.setAttribute("instanceMatrix", obj.instanceMatrix);
          mesh = new THREE.InstancedMesh(geo, mat, 0);
          mesh.instanceMatrix = obj.instanceMatrix;
          mesh.count = obj.count;
        } else {
          mesh = new THREE.Mesh(geo, mat);
        }

        mesh.position.copy(obj.position);
        mesh.quaternion.copy(obj.quaternion);
        mesh.scale.copy(obj.scale);
        group.add(mesh);
      });

      return group;
    })
    .catch((err) => {
      cache.delete(entry.sym);
      throw err;
    });

  cache.set(entry.sym, promise);
  return promise;
}

// --- 3D Layout Helpers ---

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function separateXYWeighted(items, minDist, steps, zWeight = 0.45, zPushScale = 0.3, zLimit = null) {
  const minDistSq = minDist * minDist;
  for (let step = 0; step < steps; step++) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i].pos;
        const b = items[j].pos;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = (a.z - b.z) * zWeight;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > 1e-6 && dSq < minDistSq) {
          const push = ((minDist - Math.sqrt(dSq)) / Math.sqrt(dSq)) * 0.35;
          const zPush = (a.z - b.z) * push * zPushScale;
          a.x += dx * push;
          a.y += dy * push;
          a.z += zPush;
          b.x -= dx * push;
          b.y -= dy * push;
          b.z -= zPush;
        }
      }
    }
    if (zLimit !== null) {
      for (const item of items) {
        item.pos.z = THREE.MathUtils.clamp(item.pos.z, -zLimit, zLimit);
      }
    }
  }
}

function computeOverviewLayout(plants) {
  const attractors = new Map();
  const zOffsets = [1.8, -1.5, 1.4, -1.7, 0.4];

  USE_CATEGORIES.forEach((cat, idx) => {
    const angle = (idx / USE_CATEGORIES.length) * Math.PI * 2 - Math.PI / 2;
    attractors.set(
      cat,
      new THREE.Vector3(Math.cos(angle) * 16.5, Math.sin(angle) * 7.4, zOffsets[idx])
    );
  });

  const globalCatCounts = new Map(USE_CATEGORIES.map((c) => [c, 0]));
  for (const plant of plants) {
    for (const cat of plant.categories) {
      globalCatCounts.set(cat, (globalCatCounts.get(cat) || 0) + 1);
    }
  }

  const usedItems = [];
  const unusedPlants = [];

  for (const plant of plants) {
    if (plant.uses.length > 0 && plant.categories.size > 0) {
      const rand = hashSeed(plant.sym);
      const pos = new THREE.Vector3();
      let totalWeight = 0;

      for (const cat of plant.categories) {
        const w = 1 / Math.sqrt(Math.max(1, globalCatCounts.get(cat) || 1));
        pos.addScaledVector(attractors.get(cat), w);
        totalWeight += w;
      }
      if (totalWeight > 0) pos.divideScalar(totalWeight);

      pos.x += (rand() - 0.5) * 6.8;
      pos.y += (rand() - 0.5) * 4.4;
      pos.z += (rand() - 0.5) * 2.2;
      usedItems.push({ sym: plant.sym, pos });
    } else {
      unusedPlants.push(plant);
    }
  }

  let edgeX = 6.5;
  let edgeY = 3.6;
  if (usedItems.length > 0) {
    const absX = usedItems.map((item) => Math.abs(item.pos.x)).sort((a, b) => a - b);
    const absY = usedItems.map((item) => Math.abs(item.pos.y)).sort((a, b) => a - b);
    const p85Idx = Math.min(usedItems.length - 1, Math.floor(usedItems.length * 0.85));
    edgeX = Math.max(6.5, absX[p85Idx]);
    edgeY = Math.max(3.6, absY[p85Idx]);
  }

  const unusedItems = unusedPlants.map((plant) => {
    const rand = hashSeed(plant.sym);
    const angle = rand() * Math.PI * 2;
    const radialFactor = 0.8 + rand() * 0.34;
    return {
      sym: plant.sym,
      pos: new THREE.Vector3(
        Math.cos(angle) * edgeX * radialFactor,
        Math.sin(angle) * edgeY * radialFactor,
        (rand() - 0.5) * 2.6 - 0.6
      ),
    };
  });

  const ordered = [...usedItems, ...unusedItems];
  separateXYWeighted(ordered, 2.0, 14, 0.45, 0.3, 3.8);

  if (ordered.length > 0) {
    let sumX = 0;
    let sumY = 0;
    for (const item of ordered) {
      sumX += item.pos.x;
      sumY += item.pos.y;
    }
    const meanX = sumX / ordered.length;
    const meanY = sumY / ordered.length;
    for (const item of ordered) {
      item.pos.x -= meanX;
      item.pos.y -= meanY;
    }

    const sortedAbsX = ordered.map((item) => Math.abs(item.pos.x)).sort((a, b) => a - b);
    const sortedAbsY = ordered.map((item) => Math.abs(item.pos.y)).sort((a, b) => a - b);
    const p95Idx = Math.min(ordered.length - 1, Math.floor(ordered.length * 0.95));
    const p95X = Math.max(1e-3, sortedAbsX[p95Idx]);
    const p95Y = Math.max(1e-3, sortedAbsY[p95Idx]);
    const scaleX = 13.2 / p95X;
    const scaleY = 6.3 / p95Y;

    for (const item of ordered) {
      item.pos.x *= scaleX;
      item.pos.y *= scaleY;
    }

    separateXYWeighted(ordered, 1.85, 4, 0.45, 0.3, 3.8);
  }

  return new Map(ordered.map((item) => [item.sym, item.pos]));
}

// --- Connection Curves ---

function getNodeBasePosition(node, out) {
  const pos = node.holder.position;
  return out.set(pos.x, pos.y - NODE_HEIGHT * 0.35 * node.holder.scale.y, pos.z);
}

function writeCurvePositions(attr, geo, start, end) {
  const midX = (start.x + end.x) * 0.5;
  const midZ = (start.z + end.z) * 0.5;
  const midY = (start.y + end.y) * 0.5 - Math.min(0.85, start.distanceTo(end) * 0.085);

  const arr = attr.array;
  for (let i = 0; i < CURVE_POINTS; i++) {
    const t = i / (CURVE_POINTS - 1);
    const omt = 1 - t;
    const w0 = omt * omt;
    const w1 = 2 * omt * t;
    const w2 = t * t;
    const idx = i * 3;
    arr[idx] = w0 * start.x + w1 * midX + w2 * end.x;
    arr[idx + 1] = w0 * start.y + w1 * midY + w2 * end.y;
    arr[idx + 2] = w0 * start.z + w1 * midZ + w2 * end.z;
  }

  attr.needsUpdate = true;
  geo.boundingBox = null;
  geo.boundingSphere = null;
}

// --- PlantScene Class ---

export class PlantScene {
  constructor(container, { onSelect, onHoverPlant, onHoverLine, onClickLine } = {}) {
    this.container = container;
    this.onSelect = onSelect;
    this.onHoverPlant = onHoverPlant;
    this.onHoverLine = onHoverLine;
    this.onClickLine = onClickLine;

    this.nodes = new Map();
    this.selectedSym = null;
    this.lineEntries = [];
    this.hoveredPlantSym = null;
    this.hoveredLine = null;
    this.clickedLine = null;
    this.pinnedTribeId = null;
    this.focusPeerSyms = new Set();

    // Theme colors
    this._inkHex = getThemeColor("--ink-primary");
    this._neutralLineHex = getThemeColor("--ink-secondary");
    const bgHex = getThemeColor("--bg-canvas");
    const dotHex = getThemeColor("--ink-muted");
    this._dotHex = dotHex;

    // Scene, camera, renderer, controls
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(bgHex);

    const initialFraming = this._getOverviewFraming();

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 250);
    this.camera.position.copy(initialFraming.cameraPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 72;
    this.controls.target.copy(initialFraming.target);

    this._targetGoal = initialFraming.target.clone();
    this._cameraGoal = null;
    this.controls.addEventListener("start", () => {
      this._cameraGoal = null;
    });

    // Three-point lighting
    const hemi = new THREE.HemisphereLight("#f5efe6", "#3a3630", 0.95);
    const key = new THREE.DirectionalLight("#fff7eb", 2.4);
    key.position.set(8, 14, 10);
    const rim = new THREE.DirectionalLight("#d6e6f5", 1.35);
    rim.position.set(-9, 6, -10);
    this.scene.add(hemi, key, rim);

    // Groups & selection ring
    this.nodeGroup = new THREE.Group();
    this.lineGroup = new THREE.Group();
    this.scene.add(this.lineGroup, this.nodeGroup);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.135, 0.146, 48),
      new THREE.MeshBasicMaterial({
        color: this._inkHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    // Raycasting & events
    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.32;
    this.pointer = new THREE.Vector2();
    this._downPos = null;

    window.addEventListener("resize", () => this.resize());
    this.renderer.domElement.addEventListener("pointerdown", (e) => {
      this._downPos = { x: e.clientX, y: e.clientY };
    });
    this.renderer.domElement.addEventListener("pointerup", (e) => {
      if (!this._downPos) return;
      const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
      this._downPos = null;
      if (dist <= 5) this._pick(e);
    });
    this.renderer.domElement.addEventListener("pointermove", (e) => this._handleHover(e));

    this.resize();
    this._animate();
  }

  // --- Plant Nodes ---

  setPlants(plants) {
    this._clearGroup(this.nodeGroup);
    this._clearLines();
    this.nodes.clear();
    this.selectedSym = null;
    this.hoveredPlantSym = null;
    this.pinnedTribeId = null;
    this.selectionRing.visible = false;

    const positions = computeOverviewLayout(plants);
    const dotGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const hitGeo = new THREE.SphereGeometry(0.6, 10, 8);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

    for (const plant of plants) {
      const basePos = positions.get(plant.sym) || new THREE.Vector3();
      const holder = new THREE.Group();
      holder.position.copy(basePos);

      const overviewOpacity = plant.categories.size > 0 ? 1 : 0.52;
      const dotMat = new THREE.MeshBasicMaterial({
        color: this._dotHex,
        transparent: true,
        opacity: overviewOpacity * 0.65,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.userData.sym = plant.sym;

      holder.add(dot, hit);
      this.nodeGroup.add(holder);
      this.nodes.set(plant.sym, {
        plant,
        holder,
        dot,
        hit,
        model: null,
        modelBaseY: 0,
        phase: hashSeed(plant.sym)() * Math.PI * 2,
        opacity: overviewOpacity,
        targetScale: 1,
        basePos: basePos.clone(),
        targetPos: basePos.clone(),
      });
    }
  }

  setNodeModel(sym, modelGroup, entry = null) {
    const node = this.nodes.get(sym);
    if (!node) return;
    if (node.model) node.holder.remove(node.model);

    const pivot = new THREE.Group();
    pivot.add(modelGroup);

    if (entry?.bbox) {
      const [min, max] = entry.bbox;
      const dx = max[0] - min[0];
      const dy = max[1] - min[1];
      const dz = max[2] - min[2];
      const across = (dx + dz) / Math.SQRT2;
      const scale = NODE_HEIGHT / Math.max(0.05, dy, across / 1.3);
      const foot = entry.scope === "plant" ? 0 : min[1];
      pivot.scale.setScalar(scale);
      pivot.position.set(
        (-(min[0] + max[0]) / 2) * scale,
        -foot * scale - NODE_HEIGHT * 0.35,
        (-(min[2] + max[2]) / 2) * scale
      );
    }

    node.modelBaseY = pivot.position.y;
    setGroupOpacity(pivot, node.opacity);
    node.dot.visible = false;
    node.model = pivot;
    node.holder.add(pivot);
  }

  _setNodeOpacity(node, level) {
    node.opacity = level;
    setGroupOpacity(node.model, level);
    node.dot.material.opacity = level * 0.65;
  }

  _setFocusOpacities(activePeers = null) {
    for (const [key, node] of this.nodes.entries()) {
      if (key === this.selectedSym) {
        this._setNodeOpacity(node, 1);
      } else if (activePeers && activePeers.has(key)) {
        this._setNodeOpacity(node, 0.88);
      } else if (this.focusPeerSyms.has(key)) {
        this._setNodeOpacity(node, activePeers ? 0.09 : 0.34);
      } else {
        this._setNodeOpacity(node, 0.02);
      }
    }
  }

  _getOverviewFraming() {
    if (window.innerWidth > 780) {
      return {
        target: new THREE.Vector3(-0.6, 0, 0),
        cameraPos: OVERVIEW_CAMERA_POS.clone(),
      };
    }
    return {
      target: new THREE.Vector3(0, 0, 0),
      cameraPos: new THREE.Vector3(0, 0.3, 27.0),
    };
  }

  // --- Overview & Focus Modes ---

  setOverview(categorySyms = null) {
    this._clearLines();
    this.selectedSym = null;
    this.pinnedTribeId = null;
    this.focusPeerSyms.clear();
    this.selectionRing.visible = false;

    for (const [sym, node] of this.nodes.entries()) {
      node.targetPos.copy(node.basePos);
      node.targetScale = 1;
      const opacity = categorySyms
        ? categorySyms.has(sym)
          ? 1
          : 0.08
        : node.plant.categories.size > 0
          ? 1
          : 0.52;
      this._setNodeOpacity(node, opacity);
    }

    const framing = this._getOverviewFraming();
    this._targetGoal.copy(framing.target);
    this._cameraGoal = framing.cameraPos;
  }

  setPlantFocus(sym, neutralEdges = []) {
    this._clearLines();
    this.selectedSym = sym || null;
    this.pinnedTribeId = null;
    this.focusPeerSyms = new Set(neutralEdges.map((e) => e.b));

    const selectedNode = sym ? this.nodes.get(sym) : null;
    if (!selectedNode) {
      this.selectionRing.visible = false;
      return;
    }

    // Layer 1: Hero plant in foreground
    selectedNode.targetPos.set(0, 0, 4.2);
    selectedNode.targetScale = 1.45;

    // Layer 2: Connected plants arranged in concentric midground rings
    const sortedEdges = [...neutralEdges].sort(
      (a, b) =>
        (b.pairs?.length || 0) - (a.pairs?.length || 0) ||
        (a.pairs?.[0]?.tribeId || 0) - (b.pairs?.[0]?.tribeId || 0) ||
        a.b.localeCompare(b.b)
    );

    const peerItems = [];
    let cursor = 0;
    let ringIdx = 0;

    while (cursor < sortedEdges.length) {
      const isFirst = ringIdx === 0;
      const isSecond = ringIdx === 1;
      const extra = Math.max(0, ringIdx - 2);
      const maxCount = isFirst ? 10 : isSecond ? 16 : 20;
      const count = Math.min(maxCount, sortedEdges.length - cursor);
      const rX = isFirst ? 4.6 : isSecond ? 6.8 : 9.0 + extra * 2.4;
      const rY = isFirst ? 3.1 : isSecond ? 4.5 : 6.0 + extra * 1.6;
      const zStart = isFirst ? -1.6 : isSecond ? -3.4 : -5.4 - extra * 1.1;
      const zEnd = isFirst ? -2.8 : isSecond ? -4.6 : -6.4 - extra * 1.1;
      const angleOffset = (ringIdx % 2) * (Math.PI / Math.max(1, count));

      for (let i = 0; i < count; i++) {
        const edge = sortedEdges[cursor++];
        const angle = (i / count) * Math.PI * 2 + angleOffset - Math.PI / 2;
        const z = THREE.MathUtils.lerp(zStart, zEnd, (i % 3) / 2);
        peerItems.push({
          sym: edge.b,
          pos: new THREE.Vector3(Math.cos(angle) * rX, Math.sin(angle) * rY, z),
        });
      }
      ringIdx++;
    }

    separateXYWeighted(peerItems, 1.55, 6, 0.4, 0.25);
    for (const item of peerItems) {
      if (item.pos.z > -1.2) item.pos.z = -1.2;
      const peerNode = this.nodes.get(item.sym);
      if (peerNode) {
        peerNode.targetPos.copy(item.pos);
        peerNode.targetScale = 0.92;
      }
    }

    // Layer 3: Unconnected plants pushed to far background veil
    for (const [key, node] of this.nodes.entries()) {
      if (key === sym || this.focusPeerSyms.has(key)) continue;
      let vx = node.basePos.x * 1.22;
      let vy = node.basePos.y * 1.22;
      const xyLen = Math.hypot(vx, vy);
      if (xyLen < 8.0) {
        const angle = xyLen > 1e-3 ? Math.atan2(vy, vx) : hashSeed(key)() * Math.PI * 2;
        vx = Math.cos(angle) * 8.0;
        vy = Math.sin(angle) * 8.0;
      }
      node.targetPos.set(vx, vy, -13.5 - Math.abs(node.basePos.z) * 0.75);
      node.targetScale = 0.92;
    }

    this._setFocusOpacities();
    this._buildLines(neutralEdges);

    getNodeBasePosition(selectedNode, this.selectionRing.position);
    this.selectionRing.visible = true;

    const offsetX = window.innerWidth > 780 ? 0.65 : 0;
    this._targetGoal.set(offsetX, 0.05, 3.8);
    this._cameraGoal = new THREE.Vector3(offsetX, 0.35, 8.6);
  }

  // --- Connection Lines & Highlighting ---

  _buildLines(edges) {
    this._clearLines();

    for (const edge of edges) {
      const nodeA = this.nodes.get(edge.a);
      const nodeB = this.nodes.get(edge.b);
      if (!nodeA || !nodeB) continue;

      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(new Float32Array(CURVE_POINTS * 3), 3);
      geo.setAttribute("position", attr);
      writeCurvePositions(
        attr,
        geo,
        getNodeBasePosition(nodeA, _tmpStart),
        getNodeBasePosition(nodeB, _tmpEnd)
      );

      const mat = new THREE.LineBasicMaterial({
        color: this._neutralLineHex,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });

      const line = new THREE.Line(geo, mat);
      line.userData = { ...edge };
      this.lineGroup.add(line);
      this.lineEntries.push({ line, attr, geo, ...edge });
    }
  }

  highlightTribeLines(tribeId, { pinned = false } = {}) {
    if (!this.selectedSym) return;
    this.clickedLine = null;
    if (pinned) this.pinnedTribeId = tribeId ?? null;

    const activeTribeId = tribeId ?? this.pinnedTribeId;
    if (activeTribeId === null) {
      for (const entry of this.lineEntries) {
        entry.line.visible = true;
        entry.line.material.opacity = 0.24;
        entry.line.material.color.set(this._neutralLineHex);
      }
      this._setFocusOpacities();
      return;
    }

    const activePeers = new Set();
    for (const entry of this.lineEntries) {
      const match = entry.pairs.some((pair) => pair.tribeId === activeTribeId);
      entry.line.visible = match;
      if (match) {
        entry.line.material.opacity = 0.85;
        entry.line.material.color.set(this._inkHex);
        activePeers.add(entry.b);
      }
    }
    this._setFocusOpacities(activePeers);
  }

  _highlightSingleLine(hitLine, activeOpacity, dimOpacity) {
    for (const entry of this.lineEntries) {
      if (!entry.line.visible) continue;
      const isHit = entry.line === hitLine;
      entry.line.material.opacity = isHit ? activeOpacity : dimOpacity;
      entry.line.material.color.set(isHit ? this._inkHex : this._neutralLineHex);
    }
  }

  _restoreLineState() {
    if (this.selectedSym && this.pinnedTribeId !== null) {
      this.highlightTribeLines(this.pinnedTribeId);
      return;
    }
    for (const entry of this.lineEntries) {
      if (entry.line.visible) {
        entry.line.material.opacity = 0.24;
        entry.line.material.color.set(this._neutralLineHex);
      }
    }
  }

  clearLineHighlight() {
    this.clickedLine = null;
    this._restoreLineState();
  }

  _clearLines() {
    this.lineEntries = [];
    this.clickedLine = null;
    if (this.hoveredLine) {
      this.hoveredLine = null;
      this.renderer.domElement.style.cursor = "";
      this.onHoverLine?.(null);
    }
    this._clearGroup(this.lineGroup);
  }

  // --- Hover & Click Raycasting ---

  _setRayFromEvent(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  _hitVisibleLine() {
    if (!this.lineEntries.length) return null;
    const visibleLines = this.lineGroup.children.filter((l) => l.visible);
    return this.raycaster.intersectObjects(visibleLines, false)[0]?.object || null;
  }

  _handleHover(event) {
    if (this._downPos || event.target !== this.renderer.domElement) {
      if (this.hoveredPlantSym) {
        this.hoveredPlantSym = null;
        this.onHoverPlant?.(null);
      }
      if (this.hoveredLine) this._resetHoveredLine();
      this.renderer.domElement.style.cursor = "";
      return;
    }

    this._setRayFromEvent(event);

    const activeTargets = [];
    for (const node of this.nodes.values()) {
      if (node.opacity > 0.08) activeTargets.push(node.hit);
    }
    const hitSym = this.raycaster.intersectObjects(activeTargets, false)[0]?.object?.userData?.sym;

    if (hitSym) {
      if (this.hoveredLine) this._resetHoveredLine();
      this.hoveredPlantSym = hitSym;
      this.renderer.domElement.style.cursor = "pointer";
      const node = this.nodes.get(hitSym);
      if (node) {
        this.onHoverPlant?.({
          plant: node.plant,
          isSelected: hitSym === this.selectedSym,
          clientX: event.clientX,
          clientY: event.clientY,
        });
      }
      return;
    }

    if (this.hoveredPlantSym) {
      this.hoveredPlantSym = null;
      this.onHoverPlant?.(null);
      if (!this.clickedLine && !this.hoveredLine) this._restoreLineState();
    }

    const hitLine = this._hitVisibleLine();
    if (!hitLine) {
      if (this.hoveredLine) this._resetHoveredLine();
      else this.renderer.domElement.style.cursor = "";
      return;
    }

    this.hoveredLine = hitLine;
    this.renderer.domElement.style.cursor = "pointer";
    if (!this.clickedLine) this._highlightSingleLine(hitLine, 0.95, 0.08);
    this.onHoverLine?.({ ...hitLine.userData, clientX: event.clientX, clientY: event.clientY });
  }

  _resetHoveredLine() {
    this.hoveredLine = null;
    if (!this.hoveredPlantSym) this.renderer.domElement.style.cursor = "";
    if (!this.clickedLine) this._restoreLineState();
    this.onHoverLine?.(null);
  }

  _pick(event) {
    this._setRayFromEvent(event);

    const activeTargets = [];
    const dimTargets = [];
    for (const node of this.nodes.values()) {
      (node.opacity > 0.08 ? activeTargets : dimTargets).push(node.hit);
    }

    const activeSym = this.raycaster.intersectObjects(activeTargets, false)[0]?.object?.userData?.sym;
    if (activeSym) {
      this.clickedLine = null;
      this.onSelect?.(this.nodes.get(activeSym)?.plant || null);
      return;
    }

    const hitLine = this._hitVisibleLine();
    if (hitLine) {
      this.clickedLine = hitLine;
      this._highlightSingleLine(hitLine, 1.0, 0.07);
      this.onClickLine?.({ ...hitLine.userData, clientX: event.clientX, clientY: event.clientY });
      return;
    }

    const dimSym = this.raycaster.intersectObjects(dimTargets, false)[0]?.object?.userData?.sym;
    if (dimSym) {
      this.clickedLine = null;
      this.onSelect?.(this.nodes.get(dimSym)?.plant || null);
      return;
    }

    this.onSelect?.(null);
  }

  // --- Resize & Animation Loop ---

  resize() {
    const w = this.container.clientWidth || window.innerWidth || 1;
    const h = this.container.clientHeight || window.innerHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const time = performance.now() * 0.00028;
    let anyMoved = false;

    for (const node of this.nodes.values()) {
      if (node.holder.position.distanceToSquared(node.targetPos) > 1e-5) {
        node.holder.position.lerp(node.targetPos, 0.09);
        anyMoved = true;
      }
      if (Math.abs(node.holder.scale.x - node.targetScale) > 1e-3) {
        node.holder.scale.setScalar(THREE.MathUtils.lerp(node.holder.scale.x, node.targetScale, 0.1));
        anyMoved = true;
      }
      if (node.model) {
        const targetY =
          !this.selectedSym && node.opacity > 0.2
            ? node.modelBaseY + Math.sin(time + node.phase) * 0.014
            : node.modelBaseY;
        node.model.position.y += (targetY - node.model.position.y) * 0.1;
      }
    }

    if (this.selectionRing.visible && this.selectedSym && this.nodes.has(this.selectedSym)) {
      getNodeBasePosition(this.nodes.get(this.selectedSym), this.selectionRing.position);
    }

    if (anyMoved && this.lineEntries.length) {
      for (const entry of this.lineEntries) {
        const nodeA = this.nodes.get(entry.a);
        const nodeB = this.nodes.get(entry.b);
        if (nodeA && nodeB) {
          writeCurvePositions(
            entry.attr,
            entry.geo,
            getNodeBasePosition(nodeA, _tmpStart),
            getNodeBasePosition(nodeB, _tmpEnd)
          );
        }
      }
    }

    if (this.controls.target.distanceToSquared(this._targetGoal) > 1e-5) {
      this.controls.target.lerp(this._targetGoal, 0.09);
    }

    if (this._cameraGoal) {
      this.camera.position.lerp(this._cameraGoal, 0.075);
      if (this.camera.position.distanceToSquared(this._cameraGoal) < 0.0025) {
        this._cameraGoal = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  _clearGroup(group) {
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
  }
}
