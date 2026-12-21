import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
let manifestPromise = null;

export async function loadModelManifest() {
  if (manifestPromise) return manifestPromise;
  manifestPromise = fetch('/config/models.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return manifestPromise;
}

// Поднимаем тёмные линейные цвета из GLB, чтобы они читались и в 3D, и в ASCII
function liftLinear(c) {
  const v = Math.pow(Math.max(c, 0), 0.62) * 1.35;
  return Math.min(1.0, v);
}

function bakeMaterialColorToVertexColors(geo, material) {
  if (geo.attributes.color) return;
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);

  let r = 1;
  let g = 1;
  let b = 1;
  if (material && material.color) {
    r = liftLinear(material.color.r);
    g = liftLinear(material.color.g);
    b = liftLinear(material.color.b);
  }

  for (let i = 0; i < count; i++) {
    colors[i * 3 + 0] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function mergeSceneGeometries(root) {
  root.updateMatrixWorld(true);
  const items = [];
  const maps = new Set();

  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;

    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);

    bakeMaterialColorToVertexColors(g, mat);

    const hasMap = Boolean(mat?.map && g.attributes.uv);
    if (hasMap) maps.add(mat.map);

    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'uv') {
        g.deleteAttribute(name);
      }
    }
    if (!g.attributes.normal) g.computeVertexNormals();

    items.push({ g, hasMap, map: mat?.map || null });
  });

  if (!items.length) return { geometry: null, map: null };

  // Оставляем UV/текстуру только если она одна и есть у всех мешей.
  // Иначе убираем UV у всех, чтобы mergeGeometries не падал на разных наборах атрибутов.
  let sharedMap = null;
  const allHaveMap = items.every((it) => it.hasMap);
  if (allHaveMap && maps.size === 1) {
    sharedMap = Array.from(maps)[0];
  } else {
    for (const it of items) {
      if (it.g.attributes.uv) it.g.deleteAttribute('uv');
    }
  }

  const geos = items.map((it) => it.g);
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());

  return { geometry: merged, map: sharedMap };
}

export function normalizeGeometry(geo, targetHeight = 1) {
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const h = size.y || 1;
  const s = targetHeight / h;
  geo.scale(s, s, s);

  geo.computeBoundingBox();
  geo.translate(-center.x * s, -geo.boundingBox.min.y, -center.z * s);
  return geo;
}

export async function loadMergedGeometry(role, targetHeight, fallbackFactory) {
  const manifest = await loadModelManifest();
  const file = manifest?.[role];

  if (file) {
    try {
      const gltf = await loader.loadAsync(`/models/${file}`);
      const { geometry, map } = mergeSceneGeometries(gltf.scene);
      if (geometry) {
        const normalized = normalizeGeometry(geometry, targetHeight);
        if (map) normalized.userData.map = map;
        return normalized;
      }
    } catch (e) {
      console.warn(`[models] не удалось загрузить роль "${role}" (${file}), fallback`, e);
    }
  }

  return normalizeGeometry(fallbackFactory(), targetHeight);
}