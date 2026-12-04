import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { EDGE_KINDS } from "../config.js";
import { pixel } from "./looks.js";

export class GraphScene {
  constructor(container, { onSelect } = {}) {
    this.container = container;
    this.onSelect = onSelect;
    this.nodes = new Map();
    this.edges = [];
    this.visibleKinds = new Set(Object.keys(EDGE_KINDS));
    this.selectedSym = null;
    this.searchQuery = "";

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#ebe5d6");

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(7.5, 4.2, 8.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.style.position = "fixed";
    this.labelRenderer.domElement.style.inset = "0";
    this.labelRenderer.domElement.style.pointerEvents = "none";
    container.appendChild(this.labelRenderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    const hemi = new THREE.HemisphereLight("#fff6e8", "#8a7a60", 0.75);
    const sun = new THREE.DirectionalLight("#fff1dc", 2.0);
    sun.position.set(6, 10, 5);
    this.scene.add(hemi, sun);

    this.nodeGroup = new THREE.Group();
    this.edgeGroup = new THREE.Group();
    this.labelGroup = new THREE.Group();
    this.scene.add(this.edgeGroup, this.nodeGroup, this.labelGroup);

    this.raycaster = new THREE.Raycaster();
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

    window.addEventListener("resize", this._onResize);
    this.renderer.domElement.addEventListener("pointerdown", this._onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this._onPointerUp);

    this.resize();
    this._animate();
  }

  setGraph(plants, edges, positions) {
    this._clearGroup(this.nodeGroup);
    this._clearGroup(this.edgeGroup);
    this._clearLabels();
    this.nodes.clear();
    this.edges = edges;

    const markerGeo = new THREE.SphereGeometry(0.24, 18, 14);
    const ringGeo = new THREE.RingGeometry(0.32, 0.37, 28);

    for (const plant of plants) {
      const pos = positions.get(plant.sym) || { x: 0, y: 0, z: 0 };
      const holder = new THREE.Group();
      holder.position.set(pos.x, pos.y, pos.z);
      holder.userData.sym = plant.sym;

      const markerMat = new THREE.MeshStandardMaterial({
        color: "#4c6b48",
        roughness: 0.72,
      });
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.userData.sym = plant.sym;

      const ringMat = new THREE.MeshBasicMaterial({
        color: "#2a2620",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.25,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;

      const tagEl = document.createElement("div");
      tagEl.className = "edge-label";
      tagEl.textContent = plant.sym;
      const tag = new CSS2DObject(tagEl);
      tag.position.set(0, 0.42, 0);

      holder.add(marker, ring, tag);
      this.nodeGroup.add(holder);
      this.nodes.set(plant.sym, { plant, holder, marker, ring, model: null });
    }

    this._rebuildEdges();
  }

  /**
   * Swap a placeholder marker for a loaded Three.js plant group once a .glb render finishes loading.
   */
  setNodeModel(sym, modelGroup) {
    const node = this.nodes.get(sym);
    if (!node) return;
    if (node.model) node.holder.remove(node.model);
    node.marker.visible = false;
    node.model = modelGroup;
    node.holder.add(modelGroup);
  }

  setVisibleKinds(kinds) {
    this.visibleKinds = new Set(kinds);
    this._rebuildEdges();
  }

  setSearchQuery(query) {
    this.searchQuery = query.trim().toLowerCase();
    for (const { plant, marker } of this.nodes.values()) {
      const hay =
        `${plant.sym} ${plant.scientific_name || ""} ${plant.common_name || ""} ${plant.family || ""}`.toLowerCase();
      const match = !this.searchQuery || hay.includes(this.searchQuery);
      marker.material.opacity = match ? 1 : 0.2;
      marker.material.transparent = !match;
    }
  }

  selectNode(sym, { focus = true } = {}) {
    this.selectedSym = sym;
    for (const [key, node] of this.nodes.entries()) {
      const selected = key === sym;
      node.ring.material.opacity = selected ? 0.9 : 0.25;
      node.ring.scale.setScalar(selected ? 1.45 : 1);
      node.marker.material.color.set(selected ? "#a65437" : "#4c6b48");
    }
    this._rebuildEdges();
    if (focus && sym && this.nodes.has(sym)) {
      const pos = this.nodes.get(sym).holder.position;
      this.controls.target.copy(pos);
    }
  }

  resetView() {
    this.selectNode(null, { focus: false });
    this.camera.position.set(7.5, 4.2, 8.5);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  _rebuildEdges() {
    this._clearGroup(this.edgeGroup);
    this._clearLabels();

    const showAllLabels = this.nodes.size <= 12 && !this.selectedSym;

    for (const edge of this.edges) {
      if (!this.visibleKinds.has(edge.kind)) continue;
      const fromNode = this.nodes.get(edge.from);
      const toNode = this.nodes.get(edge.to);
      if (!fromNode || !toNode) continue;

      const touchesSelected =
        this.selectedSym && (edge.from === this.selectedSym || edge.to === this.selectedSym);
      const dimmed = Boolean(this.selectedSym && !touchesSelected);

      const geom = new THREE.BufferGeometry().setFromPoints([
        fromNode.holder.position,
        toNode.holder.position,
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: EDGE_KINDS[edge.kind]?.color || "#6a6255",
        transparent: true,
        opacity: dimmed ? 0.14 : 0.85,
      });
      this.edgeGroup.add(new THREE.Line(geom, mat));

      if ((touchesSelected || showAllLabels) && edge.label) {
        const el = document.createElement("div");
        el.className = "edge-label";
        el.textContent = edge.label;
        const obj = new CSS2DObject(el);
        obj.position.copy(fromNode.holder.position).add(toNode.holder.position).multiplyScalar(0.5);
        this.labelGroup.add(obj);
      }
    }
  }

  _pick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets = Array.from(this.nodes.values()).map((n) => n.marker);
    const hits = this.raycaster.intersectObjects(targets, false);
    const sym = hits[0]?.object?.userData?.sym || null;
    this.selectNode(sym, { focus: Boolean(sym) });
    if (this.onSelect) {
      this.onSelect(sym ? this.nodes.get(sym)?.plant : null);
    }
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.labelRenderer.setSize(w, h);
    pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h;
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  _clearGroup(group) {
    while (group.children.length) {
      const child = group.children.pop();
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
  }

  _clearLabels() {
    while (this.labelGroup.children.length) {
      const child = this.labelGroup.children.pop();
      this.labelGroup.remove(child);
      if (child.element?.parentNode) child.element.parentNode.removeChild(child.element);
    }
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.renderer.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this._onPointerUp);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
