import * as THREE from 'three';
import { createEngine } from './engine/scene.js';
import { connectNetwork } from './network/client.js';
import { createFallbackPlayerMesh, loadGltfFromFile, loadGltfFromUrl } from './game/assets.js';
import { createEditorUI } from './editor/editorUI.js';

const { scene, camera, composer, asciiPass, camOffset, beacons } = await createEngine();

const modeLabel = document.getElementById('mode-label');
const netStatus = document.getElementById('net-status');
const playerCountEl = document.getElementById('player-count');
const waveEl = document.getElementById('wave-val');
const xpEl = document.getElementById('xp-val');
const hpEl = document.getElementById('hp-val');
const beaconsEl = document.getElementById('beacons-val');
const autofireBtn = document.getElementById('toggle-autofire');

let autoFire = true;
let mouseDown = false;
let xp = 0;
let hp = 100;
let dashCooldown = 0;
let fireCooldown = 0;

function syncModeLabel() {
  modeLabel.textContent = asciiPass.uniforms.uEnabled.value > 0.5 ? 'ASCII' : '3D';
}

function toggleAscii() {
  asciiPass.uniforms.uEnabled.value = asciiPass.uniforms.uEnabled.value > 0.5 ? 0.0 : 1.0;
  syncModeLabel();
}

function toggleAutofire() {
  autoFire = !autoFire;
  autofireBtn.textContent = `[F] Автоогонь: ${autoFire ? 'ВКЛ' : 'ВЫКЛ'}`;
  autofireBtn.classList.toggle('active', autoFire);
}

document.getElementById('toggle-ascii').addEventListener('click', toggleAscii);
autofireBtn.addEventListener('click', toggleAutofire);
window.addEventListener('mousedown', () => (mouseDown = true));
window.addEventListener('mouseup', () => (mouseDown = false));

let keys = {};
window.addEventListener('blur', () => {
  keys = {};
});

const camForwardXZ = new THREE.Vector3();
const camRightXZ = new THREE.Vector3();
const moveDir = new THREE.Vector3();

function computeCameraMoveDir(inputX, inputZ, out) {
  camera.getWorldDirection(camForwardXZ);
  camForwardXZ.y = 0;
  if (camForwardXZ.lengthSq() < 1e-6) camForwardXZ.set(0, 0, -1);
  camForwardXZ.normalize();

  camRightXZ.crossVectors(camForwardXZ, camera.up).normalize();

  out.set(0, 0, 0);
  out.addScaledVector(camForwardXZ, -inputZ);
  out.addScaledVector(camRightXZ, inputX);
  if (out.lengthSq() > 1e-6) out.normalize();
  return out;
}

function isInputTarget(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
}

window.addEventListener('keydown', (e) => {
  const inInput = isInputTarget(e);
  keys[e.code] = true;

  if (e.code === 'F1' && !inInput) {
    e.preventDefault();
    toggleAscii();
  }
  if (e.code === 'KeyF' && !inInput) toggleAutofire();
  if (e.code === 'Space' && !inInput && dashCooldown <= 0) {
    dashCooldown = 1.1;
    const selfEntry = selfId ? playersState.get(selfId) : null;
    if (selfEntry) {
      let ix = 0;
      let iz = 0;
      if (keys['KeyW'] || keys['ArrowUp']) iz -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) iz += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) ix += 1;

      if (ix !== 0 || iz !== 0) {
        computeCameraMoveDir(ix, iz, moveDir);
      } else {
        moveDir.set(Math.sin(selfEntry.group.rotation.y), 0, Math.cos(selfEntry.group.rotation.y));
      }
      selfEntry.group.position.x += moveDir.x * 5.2;
      selfEntry.group.position.z += moveDir.z * 5.2;
    }
  }
});
window.addEventListener('keyup', (e) => (keys[e.code] = false));

const playersState = new Map();
const enemyMeshes = new Map();
const projectiles = [];
let selfId = null;
let customModelTemplate = null;
let playerTransform = { scale: 1, offsetY: 0, rotY: 0 };

const beaconRequestAt = {};

function applyTransformToSlot(slot, tr) {
  if (!slot) return;
  slot.scale.setScalar(tr.scale);
  slot.position.y = tr.offsetY;
  slot.rotation.y = tr.rotY;
}

function rebuildPlayerSlot(entry) {
  if (entry.modelSlot) entry.group.remove(entry.modelSlot);
  const slot = new THREE.Group();
  const content = customModelTemplate
    ? customModelTemplate.clone(true)
    : createFallbackPlayerMesh(entry.color);
  slot.add(content);
  applyTransformToSlot(slot, playerTransform);
  entry.group.add(slot);
  entry.modelSlot = slot;
}

function ensurePlayer(p) {
  if (playersState.has(p.id)) return playersState.get(p.id);
  const group = new THREE.Group();
  group.position.set(p.x, p.y || 0, p.z);
  group.rotation.y = p.rotY || 0;
  scene.add(group);
  const entry = { id: p.id, color: p.color || '#e2e8f0', group, modelSlot: null };
  rebuildPlayerSlot(entry);
  playersState.set(p.id, entry);
  playerCountEl.textContent = String(playersState.size);
  return entry;
}

function flashPlayer(entry) {
  if (!entry?.modelSlot) return;
  entry.modelSlot.scale.setScalar(playerTransform.scale * 1.18);
  setTimeout(() => {
    if (entry.modelSlot) entry.modelSlot.scale.setScalar(playerTransform.scale);
  }, 110);
}

function syncEnemies(list) {
  const seen = new Set();
  for (const e of list) {
    seen.add(e.id);
    let mesh = enemyMeshes.get(e.id);
    if (!mesh) {
                  mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.45, 0.85, 4, 8),
        new THREE.MeshStandardMaterial({
          color: 0xff3030,
          emissive: 0xff1515,
          emissiveIntensity: 1.25,
          roughness: 0.35,
          metalness: 0.05
        })
      );
      mesh.position.y = 0.9;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      enemyMeshes.set(e.id, mesh);
    }
    mesh.position.x = e.x;
    mesh.position.z = e.z;
  }
  for (const [id, mesh] of enemyMeshes.entries()) {
    if (!seen.has(id)) {
      scene.remove(mesh);
      enemyMeshes.delete(id);
    }
  }
}

function syncBeacons(serverBeacons) {
  if (!Array.isArray(serverBeacons)) return;
  for (const sb of serverBeacons) {
    const local = beacons.find((b) => b.id === sb.id);
    if (local) {
      local.active = !!sb.active;
      local.ring.material.color.setHex(sb.active ? 0xfacc15 : 0x34d399);
    }
  }
  updateBeaconDisplay();
}

function updateBeaconDisplay() {
  const activeCount = beacons.filter((b) => b.active).length;
  beaconsEl.textContent = `${activeCount}/${beacons.length}`;
}

const editor = createEditorUI({
  asciiPass,
  onToggleAscii: toggleAscii,
  async onModelFile(file) {
    customModelTemplate = await loadGltfFromFile(file);
    for (const entry of playersState.values()) rebuildPlayerSlot(entry);
  },
  onTransformChange(tr) {
    playerTransform = tr;
    for (const entry of playersState.values()) {
      applyTransformToSlot(entry.modelSlot, playerTransform);
    }
  },
  async onConfigImport(cfg) {
    syncModeLabel();
    if (cfg?.playerModel?.modelUrl) {
      try {
        customModelTemplate = await loadGltfFromUrl(cfg.playerModel.modelUrl);
        for (const entry of playersState.values()) rebuildPlayerSlot(entry);
      } catch {}
    }
  }
});
document.getElementById('toggle-editor').addEventListener('click', () => editor.toggle());

const net = connectNetwork({
  onStatus(s) {
    netStatus.textContent = s;
  },
  onInit({ selfId: id, wave, players, enemies, beacons: serverBeacons }) {
    selfId = id;
    waveEl.textContent = String(wave ?? 1);
    syncBeacons(serverBeacons || []);
    for (const p of players) {
      ensurePlayer(p);
      if (p.id === selfId) {
        if (typeof p.hp === 'number') {
          hp = p.hp;
          hpEl.textContent = String(hp);
        }
        if (typeof p.xp === 'number') {
          xp = p.xp;
          xpEl.textContent = String(xp);
        }
      }
    }
    syncEnemies(enemies || []);
  },
  onPlayerJoined(p) {
    ensurePlayer(p);
  },
  onPlayerMoved(p) {
    const entry = playersState.get(p.id);
    if (entry && p.id !== selfId) {
      entry.group.position.set(p.x, p.y || 0, p.z);
      entry.group.rotation.y = p.rotY || 0;
    }
  },
  onPlayerLeft(id) {
    const entry = playersState.get(id);
    if (entry) {
      scene.remove(entry.group);
      playersState.delete(id);
      playerCountEl.textContent = String(playersState.size);
    }
  },
  onEnemiesTick(enemies) {
    syncEnemies(enemies || []);
  },
  onEnemyDied({ enemyId, killerId, xp: serverXp }) {
    const mesh = enemyMeshes.get(enemyId);
    if (mesh) {
      scene.remove(mesh);
      enemyMeshes.delete(enemyId);
    }
    if (killerId === selfId && typeof serverXp === 'number') {
      xp = serverXp;
      xpEl.textContent = String(xp);
    }
  },
  onPlayerDamaged({ playerId, hp: serverHp }) {
    const entry = playersState.get(playerId);
    flashPlayer(entry);
    if (playerId === selfId) {
      hp = serverHp;
      hpEl.textContent = String(hp);
    }
  },
  onPlayerRespawned({ playerId, hp: serverHp, x, z }) {
    const entry = playersState.get(playerId);
    if (entry) {
      entry.group.position.x = x;
      entry.group.position.z = z;
    }
    if (playerId === selfId) {
      hp = serverHp;
      hpEl.textContent = String(hp);
    }
  },
  onWaveChanged({ wave }) {
    waveEl.textContent = String(wave ?? 1);
  },
  onBeaconActivated({ beaconId, activatedBy, xp: serverXp }) {
    const local = beacons.find((b) => b.id === beaconId);
    if (local) {
      local.active = true;
      local.ring.material.color.setHex(0xfacc15);
    }
    updateBeaconDisplay();
    if (activatedBy === selfId && typeof serverXp === 'number') {
      xp = serverXp;
      xpEl.textContent = String(xp);
    }
  }
});

const clock = new THREE.Clock();
let sendTimer = 0;

function spawnProjectile(origin, targetPos) {
  const dir = new THREE.Vector3().subVectors(targetPos, origin);
  dir.y = 0;
  if (dir.lengthSq() < 0.001) return;
  dir.normalize();

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  mesh.position.set(origin.x, 1.1, origin.z);
  scene.add(mesh);
  projectiles.push({ mesh, vx: dir.x * 24, vz: dir.z * 24, life: 1.0 });
}

function tryActivateBeacons(pos) {
  const now = performance.now();
  for (const b of beacons) {
    if (b.active) continue;
    const dist = Math.hypot(pos.x - b.x, pos.z - b.z);
    if (dist > 3.2) continue;
    const last = beaconRequestAt[b.id] ?? 0;
    if (now - last < 500) continue;
    beaconRequestAt[b.id] = now;
    net.sendActivateBeacon(b.id);
  }
}

function collidesWithEnemy(x, z) {
  const R2 = 1.1 * 1.1;
  for (const em of enemyMeshes.values()) {
    const dx = em.position.x - x;
    const dz = em.position.z - z;
    if (dx * dx + dz * dz < R2) return true;
  }
  return false;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  dashCooldown = Math.max(0, dashCooldown - dt);
  fireCooldown = Math.max(0, fireCooldown - dt);

  const selfEntry = selfId ? playersState.get(selfId) : null;
  if (selfEntry) {
    const g = selfEntry.group;
    let ix = 0;
    let iz = 0;
    if (keys['KeyW'] || keys['ArrowUp']) iz -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) iz += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) ix += 1;

    if (ix !== 0 || iz !== 0) {
      computeCameraMoveDir(ix, iz, moveDir);
      const speed = 7.8;
      const nextX = g.position.x + moveDir.x * speed * dt;
      const nextZ = g.position.z + moveDir.z * speed * dt;
      if (!collidesWithEnemy(nextX, nextZ)) {
        g.position.x = nextX;
        g.position.z = nextZ;
      }
      g.rotation.y = Math.atan2(moveDir.x, moveDir.z);
    }

    camera.position.set(g.position.x + camOffset.x, camOffset.y, g.position.z + camOffset.z);
    camera.lookAt(g.position.x, 0, g.position.z);

    tryActivateBeacons(g.position);

    if ((autoFire || mouseDown) && fireCooldown <= 0 && enemyMeshes.size > 0) {
      let nearestPos = null;
      let best = 16;
      for (const em of enemyMeshes.values()) {
        const d = Math.hypot(em.position.x - g.position.x, em.position.z - g.position.z);
        if (d < best) {
          best = d;
          nearestPos = em.position;
        }
      }
      if (nearestPos) {
        fireCooldown = 0.28;
        spawnProjectile(g.position, nearestPos);
      }
    }

    sendTimer += dt;
    if (sendTimer >= 0.05) {
      sendTimer = 0;
      net.sendMove(g.position.x, g.position.y, g.position.z, g.rotation.y);
    }
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.z += p.vz * dt;

    let hit = false;
    for (const [id, em] of enemyMeshes.entries()) {
      if (Math.hypot(em.position.x - p.mesh.position.x, em.position.z - p.mesh.position.z) < 1.1) {
        em.scale.setScalar(1.25);
        setTimeout(() => em.scale.setScalar(1), 70);
        net.sendHitEnemy(id, 12);
        hit = true;
        break;
      }
    }

    if (hit || p.life <= 0) {
      scene.remove(p.mesh);
      projectiles.splice(i, 1);
    }
  }

  composer.render();
}

animate();