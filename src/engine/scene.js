import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createAsciiShader } from './asciiShader.js';
import { loadMergedGeometry } from '../game/modelLibrary.js';

function createForestNoiseTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Крупные пятна мха/земли + слабый средний шум (без高频 «снега»)
      const patch1 = Math.sin(x * 0.022) * Math.cos(y * 0.022);
      const patch2 = Math.sin((x + y) * 0.055) * 0.45;
      const patch3 = Math.cos((x - y) * 0.09) * 0.25;
      const rnd = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;

      const v = Math.max(
        0,
        Math.min(1, 0.36 + patch1 * 0.2 + patch2 * 0.14 + patch3 * 0.08 + (rnd - 0.5) * 0.08)
      );

      const idx = (y * size + x) * 4;
      // Тёмная изумрудная палитра: земля не светится
      img.data[idx] = Math.floor(7 + v * 18);
      img.data[idx + 1] = Math.floor(24 + v * 42);
      img.data[idx + 2] = Math.floor(22 + v * 34);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  return tex;
}

function bakeColorToGeometry(geo, hexColor) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();

  const color = new THREE.Color(hexColor);
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3 + 0] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function createProceduralGrassGeometry() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.ConeGeometry(0.075, 0.7, 3);
    g.rotateZ((i - 1) * 0.35);
    g.translate((i - 1) * 0.16, 0.35, (i % 2) * 0.1);
    parts.push(bakeColorToGeometry(g, 0x17614c));
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createProceduralBushGeometry() {
  const parts = [];
  const offsets = [
    [0, 0.42, 0],
    [0.38, 0.32, 0.15],
    [-0.36, 0.3, -0.12],
    [0.05, 0.34, -0.36]
  ];
  for (const [x, y, z] of offsets) {
    const g = new THREE.IcosahedronGeometry(0.42, 0);
    g.scale(1, 0.78, 1);
    g.translate(x, y, z);
    parts.push(bakeColorToGeometry(g, 0x1d6f57));
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createProceduralRockGeometry() {
  const g = new THREE.IcosahedronGeometry(0.45, 0);
  g.scale(1.1, 0.75, 0.95);
  g.translate(0, 0.32, 0);
  return bakeColorToGeometry(g, 0x526b7c);
}

function createProceduralTreeGeometry() {
  const parts = [];

  const trunk = new THREE.CylinderGeometry(0.11, 0.17, 1.25, 6);
  trunk.translate(0, 0.62, 0);
  parts.push(bakeColorToGeometry(trunk, 0x4d301d));

  const c1 = new THREE.ConeGeometry(1.05, 2.0, 6);
  c1.translate(0, 1.85, 0);
  parts.push(bakeColorToGeometry(c1, 0x1b604b));

  const c2 = new THREE.ConeGeometry(0.82, 1.7, 6);
  c2.translate(0, 2.75, 0);
  parts.push(bakeColorToGeometry(c2, 0x23765c));

  const c3 = new THREE.ConeGeometry(0.55, 1.3, 6);
  c3.translate(0, 3.55, 0);
  parts.push(bakeColorToGeometry(c3, 0x2d8b6e));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

export async function createEngine() {
  const scene = new THREE.Scene();

  // Тёмный глубокий изумруд — база референса
  const fogColor = 0x061511;
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, 0.014);

  const frustum = 18;
  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.OrthographicCamera(
    (-frustum * aspect) / 2,
    (frustum * aspect) / 2,
    frustum / 2,
    -frustum / 2,
    0.1,
    220
  );
  const camOffset = new THREE.Vector3(14, 20, 14);
  camera.position.copy(camOffset);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  // Свет: локальный ключевой, без заливки всего экрана
  const hemi = new THREE.HemisphereLight(0x8be9d0, 0x04110e, 0.42);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0x164e40, 0.18);
  scene.add(ambient);

  const dirLight = new THREE.DirectionalLight(0xd9fff4, 1.85);
  dirLight.position.set(22, 38, 16);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.left = -55;
  dirLight.shadow.camera.right = 55;
  dirLight.shadow.camera.top = 55;
  dirLight.shadow.camera.bottom = -55;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 150;
  dirLight.shadow.bias = -0.0006;
  dirLight.shadow.normalBias = 0.04;
  scene.add(dirLight);
  scene.add(dirLight.target);

  const fillLight = new THREE.DirectionalLight(0x2b8ea8, 0.28);
  fillLight.position.set(-24, 18, -20);
  scene.add(fillLight);

  const forestTex = createForestNoiseTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({
      map: forestTex,
      roughness: 0.96,
      metalness: 0.02,
      emissive: 0x020e0b,
      emissiveIntensity: 0.25
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const beaconDefs = [
    { id: 'b1', x: -22, z: -16 },
    { id: 'b2', x: 24, z: -12 },
    { id: 'b3', x: 6, z: 26 }
  ];

  const [treeGeo, bushGeo, rockGeo, grassGeo] = await Promise.all([
    loadMergedGeometry('tree', 3.8, createProceduralTreeGeometry),
    loadMergedGeometry('bush', 1.25, createProceduralBushGeometry),
    loadMergedGeometry('rock', 0.85, createProceduralRockGeometry),
    loadMergedGeometry('grass', 0.7, createProceduralGrassGeometry)
  ]);

  function buildMaterial(baseOpts, geo) {
    const params = { ...baseOpts };

    if (geo.attributes.color) {
      params.vertexColors = true;
      params.color = 0xffffff;
    }

    if (geo.userData?.map) {
      params.map = geo.userData.map;
      params.color = new THREE.Color(0xcfe9df);
      params.emissiveMap = geo.userData.map;
      params.emissive = new THREE.Color(0x6fb89d);
      params.emissiveIntensity = 0.18;
    }

    return new THREE.MeshStandardMaterial(params);
  }

  const treeMat = buildMaterial(
    {
      color: 0x2b7f63,
      emissive: 0x031c16,
      emissiveIntensity: 0.18,
      roughness: 0.9,
      metalness: 0.02
    },
    treeGeo
  );

  const bushMat = buildMaterial(
    {
      color: 0x1d6f57,
      emissive: 0x04241c,
      emissiveIntensity: 0.2,
      roughness: 0.92,
      metalness: 0.02
    },
    bushGeo
  );

  const rockMat = buildMaterial(
    {
      color: 0x526b7c,
      emissive: 0x0a1820,
      emissiveIntensity: 0.18,
      roughness: 0.86,
      metalness: 0.06
    },
    rockGeo
  );

  const grassMat = buildMaterial(
    {
      color: 0x17614c,
      emissive: 0x031a14,
      emissiveIntensity: 0.14,
      roughness: 0.96,
      metalness: 0.0
    },
    grassGeo
  );

  // Группы-рощи: деревья кучками, с полянами и проходами
  const groves = [
    [-30, -20],
    [28, -24],
    [-14, 32],
    [34, 22],
    [-38, 16],
    [12, -38],
    [44, -6],
    [-44, -34]
  ];

  function nearBeacon(x, z, pad) {
    return beaconDefs.some((b) => Math.hypot(x - b.x, z - b.z) < pad);
  }

  function scatterGroves(geo, mat, grovesList, perGrove, spread, opts = {}) {
    const {
      minCenter = 8,
      avoidBeacons = 5.5,
      scaleMin = 0.68,
      scaleMax = 1.05,
      castShadow = true,
      receiveShadow = true,
      extraRandom = 0,
      area = 118
    } = opts;

    const maxInstances = grovesList.length * perGrove + extraRandom + 8;
    const mesh = new THREE.InstancedMesh(geo, mat, maxInstances);
    const dummy = new THREE.Object3D();
    let placed = 0;

    function tryPlace(x, z) {
      if (placed >= maxInstances) return;
      if (Math.hypot(x, z) < minCenter) return;
      if (nearBeacon(x, z, avoidBeacons)) return;

      const s = scaleMin + Math.random() * (scaleMax - scaleMin);
      dummy.position.set(x, 0, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.updateMatrix();
      mesh.setMatrixAt(placed++, dummy.matrix);
    }

    for (const [gx, gz] of grovesList) {
      for (let i = 0; i < perGrove; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.pow(Math.random(), 0.65) * spread;
        tryPlace(gx + Math.cos(a) * r, gz + Math.sin(a) * r);
      }
    }

    for (let i = 0; i < extraRandom; i++) {
      tryPlace((Math.random() - 0.5) * area, (Math.random() - 0.5) * area);
    }

    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  // Деревья: рощи + немного одиночных
  scatterGroves(treeGeo, treeMat, groves, 8, 11, {
    minCenter: 11,
    avoidBeacons: 6.5,
    scaleMin: 0.65,
    scaleMax: 1.0,
    extraRandom: 10,
    area: 122
  });

  // Кусты: около рощ и просто по лесу
  scatterGroves(bushGeo, bushMat, groves, 12, 12, {
    minCenter: 7,
    avoidBeacons: 4.5,
    scaleMin: 0.65,
    scaleMax: 1.15,
    extraRandom: 22
  });

  // Камни
  scatterGroves(rockGeo, rockMat, groves, 5, 10, {
    minCenter: 6,
    avoidBeacons: 4.0,
    scaleMin: 0.55,
    scaleMax: 1.25,
    extraRandom: 35
  });

  // Трава: немного и тёмная, чтобы не создавать «ковёр шума»
  scatterGroves(grassGeo, grassMat, groves, 22, 13, {
    minCenter: 4,
    avoidBeacons: 3.0,
    scaleMin: 0.55,
    scaleMax: 1.1,
    castShadow: false,
    receiveShadow: true,
    extraRandom: 120
  });

  // Светлячки — редкие яркие акценты
  function scatterFireflies(colorHex, count) {
    const geo = new THREE.OctahedronGeometry(0.085, 0);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 110;
      const z = (Math.random() - 0.5) * 110;
      const y = 0.45 + Math.random() * 2.8;
      const s = 0.55 + Math.random() * 0.85;

      dummy.position.set(x, y, z);
      dummy.scale.setScalar(s);
      dummy.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  scatterFireflies(0xbef7e6, 55);
  scatterFireflies(0xfef08a, 16);

  // Маяки
  const beacons = [];
  for (const bd of beaconDefs) {
    const group = new THREE.Group();

    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 28),
      new THREE.MeshBasicMaterial({ color: 0x0a2d25 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.015;
    group.add(pad);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.5, 4.2, 6),
      new THREE.MeshStandardMaterial({
        color: 0xa9c4d2,
        emissive: 0x1a8f7e,
        emissiveIntensity: 0.6,
        roughness: 0.65,
        metalness: 0.1
      })
    );
    pole.position.y = 2.1;
    pole.castShadow = true;
    pole.receiveShadow = true;

    const cap = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0x5eead4 })
    );
    cap.position.y = 4.55;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.12, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x34d399 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.1;

    group.add(pole, cap, ring);
    group.position.set(bd.x, 0, bd.z);
    scene.add(group);

    beacons.push({ id: bd.id, x: bd.x, z: bd.z, active: false, ring, cap });
  }

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const asciiPass = new ShaderPass(
    createAsciiShader(new THREE.Vector2(window.innerWidth, window.innerHeight))
  );
  composer.addPass(asciiPass);

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const asp = w / h;

    camera.left = (-frustum * asp) / 2;
    camera.right = (frustum * asp) / 2;
    camera.top = frustum / 2;
    camera.bottom = -frustum / 2;
    camera.updateProjectionMatrix();

    const pr = Math.min(window.devicePixelRatio, 1.5);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    asciiPass.uniforms.uResolution.value.set(w, h);
  });

  return { scene, camera, renderer, composer, asciiPass, camOffset, beacons };
}