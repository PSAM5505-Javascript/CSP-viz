import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const NODE_HEIGHT = 1.25;
const OVERVIEW_CATEGORIES = ["Drug", "Food", "Fiber", "Dye", "Other"];
const OVERVIEW_CAMERA_POS = new THREE.Vector3(0, 10, 32);
const CURVE_POINTS = 21;

export const PACK = ["edge", "rib", "along", "ink"];

export const pixel = { value: 0.001 };

export function getThemeColor(varName) {
  return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
}

export function getUseColor(category) {
  return getThemeColor(`--use-${String(category || "other").toLowerCase()}`);
}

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

function meshOf(geo, mat) {
  const inst = geo.getAttribute("instanceMatrix");
  if (!inst) return new THREE.Mesh(geo, mat);
  const im = new THREE.InstancedMesh(geo, mat, 0);
  im.instanceMatrix = inst;
  im.count = inst.count;
  return im;
}

export function build(parts) {
  const group = new THREE.Group();
  for (const [role, geo] of Object.entries(parts)) {
    group.add(meshOf(geo, createBotanicalMaterial(role === "blade")));
  }
  return group;
}

export function setGroupOpacity(group, level) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material.opacity = level;
    }
  });
}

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

function fibonacciSpherePoint(index, total, radius) {
  if (total <= 1) return new THREE.Vector3(0, 0, 0);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const t = (index + 0.5) / total;
  const ny = 1 - 2 * t;
  const r = Math.sqrt(Math.max(0, 1 - ny * ny)) * radius;
  const theta = index * goldenAngle;
  return new THREE.Vector3(Math.cos(theta) * r, ny * radius * 0.78, Math.sin(theta) * r);
}

function computeOverviewLayout(plants) {
  const positions = new Map();
  const attractors = new Map();
  const yHeights = [2.4, -2.0, 2.2, -2.4, 0.4];

  OVERVIEW_CATEGORIES.forEach((cat, idx) => {
    const angle = (idx / OVERVIEW_CATEGORIES.length) * Math.PI * 2 - Math.PI / 2;
    attractors.set(
      cat,
      new THREE.Vector3(Math.cos(angle) * 11.5, yHeights[idx], Math.sin(angle) * 11.5)
    );
  });

  const globalCatCounts = new Map(OVERVIEW_CATEGORIES.map((c) => [c, 0]));
  for (const plant of plants) {
    for (const cat of plant.categories) {
      globalCatCounts.set(cat, (globalCatCounts.get(cat) || 0) + 1);
    }
  }

  const ordered = [];
  for (const plant of plants) {
    const rand = hashSeed(plant.sym);
    const pos = new THREE.Vector3();

    if (plant.uses.length > 0 && plant.categories.size > 0) {
      let totalWeight = 0;

      for (const cat of plant.categories) {
        const w = 1 / Math.sqrt(Math.max(1, globalCatCounts.get(cat) || 1));
        pos.addScaledVector(attractors.get(cat), w);
        totalWeight += w;
      }
      if (totalWeight > 0) pos.divideScalar(totalWeight);

      pos.x += (rand() - 0.5) * 6.4;
      pos.y += (rand() - 0.5) * 6.0;
      pos.z += (rand() - 0.5) * 6.4;
    } else {
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const r = 12.6 + rand() * 2.4;
      pos.set(
        Math.sin(phi) * Math.cos(theta) * r,
        Math.cos(phi) * r * 0.58,
        Math.sin(phi) * Math.sin(theta) * r
      );
    }

    ordered.push({ sym: plant.sym, pos });
  }

  const minDist = 1.95;
  const minDistSq = minDist * minDist;
  const delta = new THREE.Vector3();

  for (let step = 0; step < 10; step++) {
    for (let i = 0; i < ordered.length; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        delta.subVectors(ordered[i].pos, ordered[j].pos);
        const dSq = delta.lengthSq();
        if (dSq > 1e-6 && dSq < minDistSq) {
          const d = Math.sqrt(dSq);
          const push = ((minDist - d) / d) * 0.35;
          ordered[i].pos.addScaledVector(delta, push);
          ordered[j].pos.addScaledVector(delta, -push);
        }
      }
    }
  }

  for (const item of ordered) {
    positions.set(item.sym, item.pos);
  }
  return positions;
}

function computeClusterPositions(syms, radiusScale = 1.8) {
  const sorted = Array.from(syms).sort();
  const radius = Math.max(2.6, Math.cbrt(sorted.length) * radiusScale);
  const map = new Map();
  sorted.forEach((sym, idx) => {
    map.set(sym, fibonacciSpherePoint(idx, sorted.length, radius));
  });
  return { map, radius };
}

function outsideShellPos(basePos, shellRadius) {
  if (basePos.length() >= shellRadius) return basePos.clone();
  const dir =
    basePos.lengthSq() > 1e-4 ? basePos.clone().normalize() : new THREE.Vector3(1, 0.2, 0).normalize();
  return dir.multiplyScalar(shellRadius);
}

function writeCurvePositions(attr, start, end) {
  const midX = (start.x + end.x) * 0.5;
  const midZ = (start.z + end.z) * 0.5;
  const dist = start.distanceTo(end);
  const midY = (start.y + end.y) * 0.5 + Math.min(2.0, dist * 0.14);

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
}

export class PlantScene {
  constructor(container, { onSelect, onHoverLine, onClickLine } = {}) {
    this.container = container;
    this.onSelect = onSelect;
    this.onHoverLine = onHoverLine;
    this.onClickLine = onClickLine;
    this.nodes = new Map();
    this.selectedSym = null;
    this.lineEntries = [];
    this.lineMode = null;
    this.baseLineOpacity = 0.52;
    this.hoveredLine = null;
    this.clickedLine = null;
    this.focusPeerSyms = new Set();

    this._bgHex = getThemeColor("--bg-canvas");
    this._inkHex = getThemeColor("--ink-primary");
    this._neutralLineHex = getThemeColor("--ink-secondary");
    this._dotHex = getThemeColor("--ink-muted");

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this._bgHex);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 250);
    this.camera.position.copy(OVERVIEW_CAMERA_POS);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 72;

    this._targetGoal = new THREE.Vector3(0, 0, 0);
    this._cameraGoal = null;

    this.controls.addEventListener("start", () => {
      this._cameraGoal = null;
    });

    const hemi = new THREE.HemisphereLight("#f5efe6", "#3a3630", 0.95);
    const key = new THREE.DirectionalLight("#fff7eb", 2.4);
    key.position.set(8, 14, 10);
    const rim = new THREE.DirectionalLight("#d6e6f5", 1.35);
    rim.position.set(-9, 6, -10);
    this.scene.add(hemi, key, rim);

    this.nodeGroup = new THREE.Group();
    this.lineGroup = new THREE.Group();
    this.scene.add(this.lineGroup, this.nodeGroup);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.575, 48),
      new THREE.MeshBasicMaterial({
        color: this._inkHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.28;
    this.pointer = new THREE.Vector2();
    this._downPos = null;
    this._raf = 0;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => {
      this._downPos = { x: e.clientX, y: e.clientY };
    };
    this._onPointerUp = (e) => {
      if (!this._downPos) return;
      const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
      this._downPos = null;
      if (dist <= 5) this._pick(e);
    };
    this._onPointerMove = (e) => this._hoverLines(e);

    window.addEventListener("resize", this._onResize);
    this.renderer.domElement.addEventListener("pointerdown", this._onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this._onPointerUp);
    this.renderer.domElement.addEventListener("pointermove", this._onPointerMove);

    this.resize();
    this._animate();
  }

  setPlants(plants) {
    this._clearGroup(this.nodeGroup);
    this._clearLines();
    this.nodes.clear();
    this.selectedSym = null;
    this.selectionRing.visible = false;

    const positions = computeOverviewLayout(plants);
    const dotGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const hitGeo = new THREE.SphereGeometry(0.6, 10, 8);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    for (const plant of plants) {
      const basePos = positions.get(plant.sym) || new THREE.Vector3();
      const holder = new THREE.Group();
      holder.position.copy(basePos);

      const overviewOpacity = plant.primaryCategory ? 1 : 0.52;
      const dotMat = new THREE.MeshBasicMaterial({
        color: this._dotHex,
        transparent: true,
        opacity: overviewOpacity * 0.65,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.userData.sym = plant.sym;

      const phase = hashSeed(plant.sym)() * Math.PI * 2;
      holder.add(dot, hit);
      this.nodeGroup.add(holder);
      this.nodes.set(plant.sym, {
        plant,
        holder,
        dot,
        hit,
        model: null,
        modelBaseY: 0,
        phase,
        opacity: overviewOpacity,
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

  _frameCluster(clusterRadius) {
    const dist = clusterRadius * 2.6 + 5.5;
    this._targetGoal.set(0, 0, 0);
    this._cameraGoal = new THREE.Vector3(0, dist * 0.28, dist);
  }

  _buildLines(edges, colorHex, opacity) {
    this._clearLines();
    this.baseLineOpacity = opacity;

    for (const edge of edges) {
      const nodeA = this.nodes.get(edge.a);
      const nodeB = this.nodes.get(edge.b);
      if (!nodeA || !nodeB) continue;

      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(new Float32Array(CURVE_POINTS * 3), 3);
      writeCurvePositions(attr, nodeA.holder.position, nodeB.holder.position);
      geo.setAttribute("position", attr);

      const mat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
      });
      const line = new THREE.Line(geo, mat);
      line.userData = { ...edge };
      this.lineGroup.add(line);
      this.lineEntries.push({ line, attr, ...edge });
    }
  }

  setOverview(categoryFilter = null, categorySyms = null) {
    this._clearLines();
    this.lineMode = null;
    this.selectedSym = null;
    this.focusPeerSyms.clear();
    this.selectionRing.visible = false;

    if (!categoryFilter || !categorySyms) {
      for (const node of this.nodes.values()) {
        node.targetPos.copy(node.basePos);
        this._setNodeOpacity(node, node.plant.primaryCategory ? 1 : 0.52);
      }
      this._targetGoal.set(0, 0, 0);
      this._cameraGoal = OVERVIEW_CAMERA_POS.clone();
      return;
    }

    const { map: clusterMap, radius } = computeClusterPositions(categorySyms, 1.55);
    const shell = radius + 3.8;

    for (const [sym, node] of this.nodes.entries()) {
      if (clusterMap.has(sym)) {
        node.targetPos.copy(clusterMap.get(sym));
        this._setNodeOpacity(node, 1);
      } else {
        node.targetPos.copy(outsideShellPos(node.basePos, shell));
        this._setNodeOpacity(node, 0.1);
      }
    }
    this._frameCluster(radius);
  }

  setPlantFocus(sym, neutralEdges = []) {
    this._clearLines();
    this.selectedSym = sym || null;
    this.focusPeerSyms = new Set(neutralEdges.map((e) => e.b));

    const selectedNode = sym ? this.nodes.get(sym) : null;
    if (!selectedNode) {
      this.selectionRing.visible = false;
      this.lineMode = null;
      return;
    }

    for (const [key, node] of this.nodes.entries()) {
      if (key === sym) {
        this._setNodeOpacity(node, 1);
      } else if (this.focusPeerSyms.has(key)) {
        this._setNodeOpacity(node, 0.36);
      } else {
        this._setNodeOpacity(node, 0.06);
      }
    }

    this.lineMode = "focus";
    this._buildLines(neutralEdges, this._neutralLineHex, 0.24);

    this.selectionRing.position.set(
      selectedNode.holder.position.x,
      selectedNode.holder.position.y - NODE_HEIGHT * 0.35,
      selectedNode.holder.position.z
    );
    this.selectionRing.visible = true;

    const target = selectedNode.targetPos;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0.35, 1);
    dir.normalize();

    this._targetGoal.copy(target);
    this._cameraGoal = target.clone().addScaledVector(dir, 3.8);
    this._cameraGoal.y += 0.45;
  }

  highlightTribeLines(tribeId) {
    if (this.lineMode !== "focus" || !this.selectedSym) return;
    this.clickedLine = null;

    if (tribeId === null || tribeId === undefined) {
      for (const entry of this.lineEntries) {
        entry.line.visible = true;
        entry.line.material.opacity = this.baseLineOpacity;
      }
      for (const [key, node] of this.nodes.entries()) {
        if (key === this.selectedSym) this._setNodeOpacity(node, 1);
        else if (this.focusPeerSyms.has(key)) this._setNodeOpacity(node, 0.36);
        else this._setNodeOpacity(node, 0.06);
      }
      return;
    }

    const activePeers = new Set();
    for (const entry of this.lineEntries) {
      const match = entry.pairs.some((pair) => pair.tribeId === tribeId);
      entry.line.visible = match;
      if (match) {
        entry.line.material.opacity = 0.85;
        activePeers.add(entry.b);
      }
    }

    for (const [key, node] of this.nodes.entries()) {
      if (key === this.selectedSym) this._setNodeOpacity(node, 1);
      else if (activePeers.has(key)) this._setNodeOpacity(node, 0.9);
      else this._setNodeOpacity(node, 0.06);
    }
  }

  clearLineHighlight() {
    this.clickedLine = null;
    for (const entry of this.lineEntries) {
      entry.line.material.opacity = this.baseLineOpacity;
    }
  }

  setTribeView(tribeSyms) {
    this._clearLines();
    this.lineMode = null;
    this.selectedSym = null;
    this.focusPeerSyms.clear();
    this.selectionRing.visible = false;

    const { map: clusterMap, radius } = computeClusterPositions(tribeSyms, 1.65);
    const shell = radius + 3.8;

    for (const [sym, node] of this.nodes.entries()) {
      if (clusterMap.has(sym)) {
        node.targetPos.copy(clusterMap.get(sym));
        this._setNodeOpacity(node, 1);
      } else {
        node.targetPos.copy(outsideShellPos(node.basePos, shell));
        this._setNodeOpacity(node, 0.08);
      }
    }
    this._frameCluster(radius);
  }

  setUseView(useSyms, edges, colorHex = this._inkHex) {
    this._clearLines();
    this.selectedSym = null;
    this.focusPeerSyms.clear();
    this.selectionRing.visible = false;

    const { map: clusterMap, radius } = computeClusterPositions(useSyms, 1.8);
    const shell = radius + 3.8;

    for (const [sym, node] of this.nodes.entries()) {
      if (clusterMap.has(sym)) {
        node.targetPos.copy(clusterMap.get(sym));
        this._setNodeOpacity(node, 1);
      } else {
        node.targetPos.copy(outsideShellPos(node.basePos, shell));
        this._setNodeOpacity(node, 0.08);
      }
    }

    this.lineMode = "use";
    this._buildLines(edges, colorHex, 0.52);
    this._frameCluster(radius);
  }

  _clearLines() {
    this.lineEntries = [];
    this.clickedLine = null;
    if (this.hoveredLine) {
      this.hoveredLine = null;
      this.renderer.domElement.style.cursor = "";
      if (this.onHoverLine) this.onHoverLine(null);
    }
    this._clearGroup(this.lineGroup);
  }

  _hoverLines(event) {
    if (!this.lineEntries.length || this._downPos || event.target !== this.renderer.domElement) {
      if (this.hoveredLine) this._resetHoveredLine();
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const visibleLines = this.lineGroup.children.filter((l) => l.visible);
    const hits = this.raycaster.intersectObjects(visibleLines, false);
    const hitLine = hits[0]?.object || null;

    if (!hitLine) {
      if (this.hoveredLine) this._resetHoveredLine();
      return;
    }

    this.hoveredLine = hitLine;
    this.renderer.domElement.style.cursor = "pointer";

    if (!this.clickedLine) {
      for (const entry of this.lineEntries) {
        if (!entry.line.visible) continue;
        entry.line.material.opacity =
          entry.line === hitLine ? 0.92 : this.lineMode === "use" ? 0.18 : 0.12;
      }
    }

    if (this.lineMode === "use" && this.onHoverLine) {
      this.onHoverLine({
        ...hitLine.userData,
        clientX: event.clientX,
        clientY: event.clientY,
      });
    }
  }

  _resetHoveredLine() {
    this.hoveredLine = null;
    this.renderer.domElement.style.cursor = "";
    if (!this.clickedLine) {
      for (const entry of this.lineEntries) {
        if (entry.line.visible) {
          entry.line.material.opacity = this.baseLineOpacity;
        }
      }
    }
    if (this.lineMode === "use" && this.onHoverLine) {
      this.onHoverLine(null);
    }
  }

  _pick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets = Array.from(this.nodes.values()).map((n) => n.hit);
    const plantHits = this.raycaster.intersectObjects(targets, false);
    const sym = plantHits[0]?.object?.userData?.sym || null;

    if (sym) {
      this.clickedLine = null;
      if (this.onSelect) this.onSelect(this.nodes.get(sym)?.plant || null);
      return;
    }

    if (this.lineEntries.length) {
      const visibleLines = this.lineGroup.children.filter((l) => l.visible);
      const lineHits = this.raycaster.intersectObjects(visibleLines, false);
      const hitLine = lineHits[0]?.object || null;
      if (hitLine) {
        this.clickedLine = hitLine;
        for (const entry of this.lineEntries) {
          if (entry.line.visible) {
            entry.line.material.opacity = entry.line === hitLine ? 1.0 : 0.1;
          }
        }
        if (this.onClickLine) {
          this.onClickLine({
            ...hitLine.userData,
            clientX: event.clientX,
            clientY: event.clientY,
          });
        }
        return;
      }
    }

    if (this.onSelect) this.onSelect(null);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h;
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());

    const time = performance.now() * 0.00055;
    let anyMoved = false;

    for (const [sym, node] of this.nodes.entries()) {
      if (node.holder.position.distanceToSquared(node.targetPos) > 1e-5) {
        node.holder.position.lerp(node.targetPos, 0.09);
        anyMoved = true;
      }
      if (node.model) {
        node.model.position.y =
          sym === this.selectedSym ? node.modelBaseY : node.modelBaseY + Math.sin(time + node.phase) * 0.045;
      }
    }

    if (this.selectionRing.visible && this.selectedSym && this.nodes.has(this.selectedSym)) {
      const pos = this.nodes.get(this.selectedSym).holder.position;
      this.selectionRing.position.set(pos.x, pos.y - NODE_HEIGHT * 0.35, pos.z);
    }

    if (anyMoved && this.lineEntries.length) {
      for (const entry of this.lineEntries) {
        const nodeA = this.nodes.get(entry.a);
        const nodeB = this.nodes.get(entry.b);
        if (nodeA && nodeB) {
          writeCurvePositions(entry.attr, nodeA.holder.position, nodeB.holder.position);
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
      const child = group.children.pop();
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

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.renderer.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this._onPointerUp);
    this.renderer.domElement.removeEventListener("pointermove", this._onPointerMove);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
