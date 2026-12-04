/**
 * Compute 3D positions for plants. Uses precomputed { x, y, z } when provided by graph.json,
 * otherwise places plants on a deterministic 3D golden-spiral constellation until full
 * build-time force layout coordinates are exported.
 */
export function computeLayout(plants, _edges = []) {
  const positions = new Map();
  const total = Math.max(1, plants.length);
  const radius = Math.max(3.2, Math.cbrt(total) * 2.1);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  plants.forEach((plant, index) => {
    if (typeof plant.x === "number" && typeof plant.y === "number" && typeof plant.z === "number") {
      positions.set(plant.sym, { x: plant.x, y: plant.y, z: plant.z });
      return;
    }

    if (total === 1) {
      positions.set(plant.sym, { x: 0, y: 0, z: 0 });
      return;
    }

    const t = (index + 0.5) / total;
    const y = (1 - 2 * t) * (radius * 0.65);
    const r = Math.sqrt(Math.max(0, 1 - (1 - 2 * t) ** 2)) * radius;
    const theta = index * goldenAngle;

    positions.set(plant.sym, {
      x: Math.cos(theta) * r,
      y,
      z: Math.sin(theta) * r,
    });
  });

  return positions;
}
