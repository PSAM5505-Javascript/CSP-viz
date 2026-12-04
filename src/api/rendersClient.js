import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as THREE from "three";
import { CONFIG } from "../config.js";
import { PACK, build } from "../scene/looks.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/**
 * Fetch the baked plants.json release manifest from VITE_RENDERS_BASE_URL.
 * Returns an empty manifest when renders have not been uploaded yet.
 */
export async function fetchManifest() {
  const baseUrl = CONFIG.rendersBaseUrl.replace(/\/+$/, "");
  const manifestUrl = `${baseUrl}/plants.json`;
  try {
    const res = await fetch(manifestUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { baseUrl, plants: Array.isArray(data.plants) ? data.plants : [], ok: true };
  } catch (err) {
    console.info(`[rendersClient] Manifest unavailable (${err.message})`);
    return { baseUrl, plants: [], ok: false };
  }
}

/**
 * Load one baked meshopt .glb (preferring tiny .node.glb when available) and wrap it in the
 * CSP-3D illustration shader from src/scene/looks.js, preserving dequantizing node transforms.
 */
export async function loadPlantModel(entry, baseUrl, { preferNode = true } = {}) {
  const relUrl = preferNode && entry.node?.url ? entry.node.url : entry.url;
  const modelUrl = new URL(relUrl, `${baseUrl}/`).href;
  const gltf = await loader.loadAsync(modelUrl);

  const parts = {};
  const place = new Map();

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    const packed = geo.getAttribute("_pack");
    if (packed) {
      const ib = new THREE.InterleavedBuffer(packed.array, 4);
      PACK.forEach((name, index) => {
        geo.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, 1, index, true));
      });
      geo.deleteAttribute("_pack");
    }
    if (obj.isInstancedMesh) {
      geo.setAttribute("instanceMatrix", obj.instanceMatrix);
    }
    parts[obj.name] = geo;
    place.set(geo, obj);
  });

  const plantGroup = build(parts);
  plantGroup.traverse((obj) => {
    if (!obj.isMesh) return;
    const node = place.get(obj.geometry);
    if (node) {
      obj.position.copy(node.position);
      obj.quaternion.copy(node.quaternion);
      obj.scale.copy(node.scale);
    }
  });

  return plantGroup;
}
