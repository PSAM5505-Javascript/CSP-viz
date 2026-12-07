import * as THREE from "three";

const INK = new THREE.Color("#2a2620");

/**
 * Runtime watercolour + ink shader ported from CSP-3D/src/looks.ts so baked .glb models
 * render identically in CSP-viz without importing studio source files.
 */
export const PACK = ["edge", "rib", "along", "ink"];

/** World units per CSS pixel at distance 1, updated per viewport resize. */
export const pixel = { value: 0.001 };

const LINE = { flower: 0.5, spine: 0, leafspot: 0, fiber: 0, skirt: 0.4, node: 0 };

const isLeaf = (role) => role === "blade";

function drawn(margins) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, toneMapped: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.ink = { value: INK };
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
        "#include <common>\nuniform vec3 ink;\nvarying float vEdge;\nvarying float vRib;\nvarying float vAlong;"
      )
      .replace(
        "#include <opaque_fragment>",
        `
        float lit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 1e-3);
        vec3 col = diffuseColor.rgb * (lit > 0.5 ? 1.0 : 0.85);
        col = mix(col, min(col * 1.12, vec3(1.0)), smoothstep(0.75, 1.1, lit));
        vec2 px = gl_FragCoord.xy;
        col = mix(col, ink, 0.4 * smoothstep(0.42, 0.22, lit) * step(fract((px.x + px.y) / 5.0), 0.3));
        ${
          margins
            ? `float margin = (1.0 - vEdge) / max(fwidth(vEdge), 1e-5);
        col = mix(col, ink, vEdge > 0.5 ? 0.9 * (1.0 - smoothstep(0.6, 1.6, margin)) : 0.0);
        float crease = abs(vRib) / max(fwidth(vRib), 1e-5);
        float ribOn = smoothstep(0.04, 0.12, vAlong) * (1.0 - smoothstep(0.82, 0.93, vAlong));
        col = mix(col, ink, 0.9 * ribOn * (1.0 - smoothstep(0.9, 1.8, crease)));`
            : ""
        }
        float grain = fract(sin(dot(floor(px), vec2(12.9898, 78.233))) * 43758.5453);
        outgoingLight = col * (0.97 + 0.05 * grain);
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => String(margins);
  return mat;
}

function outline(px, ink = INK) {
  const mat = new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide, toneMapped: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.pixel = pixel;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float pixel;\nattribute float ink;")
      .replace(
        "#include <project_vertex>",
        `
      vec4 mvPosition = vec4(transformed, 1.0);
      vec3 outN = normal;
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        outN = mat3(instanceMatrix) * outN;
      #endif
      mvPosition = modelViewMatrix * mvPosition;
      mvPosition.xyz += normalize(normalMatrix * outN) * ${px.toFixed(2)} * ink * pixel * -mvPosition.z;
      gl_Position = projectionMatrix * mvPosition;`
      );
  };
  mat.customProgramCacheKey = () => String(px);
  return mat;
}

function paleInk(geo) {
  const colorAttr = geo.getAttribute("color");
  if (!colorAttr || !colorAttr.count) return undefined;
  const mean = new THREE.Color(0, 0, 0);
  const step = Math.max(1, Math.floor(colorAttr.count / 400));
  let count = 0;
  for (let i = 0; i < colorAttr.count; i += step) {
    mean.r += colorAttr.getX(i);
    mean.g += colorAttr.getY(i);
    mean.b += colorAttr.getZ(i);
    count++;
  }
  mean.multiplyScalar(1 / count);
  const hsl = mean.getHSL({ h: 0, s: 0, l: 0 }, THREE.LinearSRGBColorSpace);
  return hsl.l > 0.7 ? mean.clone().offsetHSL(0, 0, -0.45).lerp(INK, 0.25) : undefined;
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
    const leaf = isLeaf(role);
    const fill = meshOf(geo, drawn(leaf));
    fill.castShadow = true;
    fill.receiveShadow = true;
    group.add(fill);
    const width = leaf ? 0 : (LINE[role] ?? 0.8);
    const pale = role === "flower" ? paleInk(geo) : undefined;
    if (width) {
      group.add(meshOf(geo, pale ? outline(0.6 * width, pale) : outline(width)));
    }
  }
  return group;
}
