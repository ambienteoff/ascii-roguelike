import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

function normalizeModel(gltfScene) {
  const box = new THREE.Box3().setFromObject(gltfScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxSide = Math.max(size.x, size.y, size.z) || 1;
  const normScale = 1.8 / maxSide;

  gltfScene.scale.setScalar(normScale);
  gltfScene.position.set(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);

  const wrapper = new THREE.Group();
  wrapper.add(gltfScene);
  wrapper.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return wrapper;
}

export async function loadGltfFromUrl(url) {
  if (cache.has(url)) {
    return cache.get(url).clone(true);
  }
  const gltf = await loader.loadAsync(url);
  const normalized = normalizeModel(gltf.scene);
  cache.set(url, normalized);
  return normalized.clone(true);
}

export async function loadGltfFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const gltf = await loader.loadAsync(url);
    return normalizeModel(gltf.scene);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createFallbackPlayerMesh(color) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.45, 1.0, 6, 12),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      roughness: 0.4
    })
  );
  body.position.y = 0.95;
  body.castShadow = true;

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.24, 0.35),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x67e8f9,
      emissiveIntensity: 1.1
    })
  );
  visor.position.set(0, 1.32, 0.38);

  group.add(body, visor);
  return group;
}