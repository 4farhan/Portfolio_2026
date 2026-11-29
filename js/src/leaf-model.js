import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, TubeGeometry, Vector3 } from 'three';

// Reusable leaf meshes: two curved surfaces, a raised midrib, side veins and a
// stem. Coordinates are model space; the scene scales and rotates each copy.
// t runs from the stem (0) to the tip (1); side runs across the blade (-1..1).

// Half-width of the blade along its length, per leaf shape.
const outlines = {
  // Beech-like: widest just below the middle, with a fine serrated edge.
  ovate: (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.82)), 0.8) * 0.74 * (1 + 0.03 * Math.sin(t * Math.PI * 22)),
  // Oak-like: rounded lobes that swell out of a narrower blade.
  lobed: (t) => {
    const blade = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.9)), 0.9);
    const lobes = 0.7 + 0.3 * Math.pow(Math.abs(Math.sin(t * Math.PI * 3.5)), 0.6);
    return blade * lobes * 0.86;
  }
};

export const leafShapes = Object.keys(outlines);

export function leafSurface(shape, t, side) {
  const halfWidth = outlines[shape](t);
  const profile = Math.pow(Math.sin(Math.PI * t), 0.78);
  return new Vector3(
    side * halfWidth,
    -1 + t * 2.25,
    // A raised central fold, dropped edges, a curled tip and soft ripples give
    // the ASCII pass a range of surface normals instead of a flat blade.
    0.34 * profile * (1 - Math.pow(Math.abs(side), 0.65))
      - 0.25 * side * side * profile
      + 0.42 * Math.pow(t, 3)
      + 0.05 * Math.sin(t * Math.PI * 6 + side) * Math.abs(side) * profile
  );
}

export function createLeafGeometry(shape) {
  const rows = 40;
  const columns = 18;
  const positions = [];
  const colors = [];
  const indices = [];
  const layerSize = (rows + 1) * (columns + 1);

  for (let layer = 0; layer < 2; layer += 1) {
    for (let row = 0; row <= rows; row += 1) {
      for (let column = 0; column <= columns; column += 1) {
        const point = leafSurface(shape, row / rows, column / columns * 2 - 1);
        positions.push(point.x, point.y, point.z + (layer === 0 ? 0.012 : -0.012));
        // The reverse is slightly darker; both faces keep the seasonal hue.
        const tone = layer === 0 ? 1 : 0.7;
        colors.push(tone, tone, tone);
      }
    }
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const a = layer * layerSize + row * (columns + 1) + column;
        const b = a + 1;
        const c = a + columns + 1;
        const d = c + 1;
        if (layer === 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
  }

  // Join both edges of the blade so it remains a solid object when tumbling.
  for (let row = 0; row < rows; row += 1) {
    for (const column of [0, columns]) {
      const a = row * (columns + 1) + column;
      const b = a + columns + 1;
      if (column === 0) indices.push(a, a + layerSize, b, b, a + layerSize, b + layerSize);
      else indices.push(a, b, a + layerSize, b, b + layerSize, a + layerSize);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.userData.shape = shape;
  return geometry;
}

export function createLeafModel(geometry, color) {
  const shape = geometry.userData.shape;
  const group = new Group();
  const bladeMaterial = new MeshStandardMaterial({ color, vertexColors: true, roughness: 0.55, metalness: 0 });
  const veinMaterial = new MeshStandardMaterial({ color, roughness: 0.9 });
  veinMaterial.color.multiplyScalar(0.6);
  group.add(new Mesh(geometry, bladeMaterial));

  const vein = (points, radius) => {
    const curve = new CatmullRomCurve3(points);
    group.add(new Mesh(new TubeGeometry(curve, 20, radius, 4, false), veinMaterial));
  };

  // Stem and midrib.
  vein([
    new Vector3(-0.1, -1.5, 0.01),
    new Vector3(0, -1, 0.02),
    ...[0.15, 0.35, 0.55, 0.75, 0.97].map((t) => leafSurface(shape, t, 0).add(new Vector3(0, 0, 0.027)))
  ], 0.024);

  for (const t of [0.2, 0.36, 0.52, 0.68, 0.8]) {
    for (const side of [-1, 1]) {
      vein([
        leafSurface(shape, t, 0).add(new Vector3(0, 0, 0.025)),
        leafSurface(shape, t + 0.05, side * 0.45).add(new Vector3(0, 0, 0.02)),
        leafSurface(shape, Math.min(t + 0.12, 0.96), side * 0.85).add(new Vector3(0, 0, 0.018))
      ], 0.01);
    }
  }
  return group;
}
