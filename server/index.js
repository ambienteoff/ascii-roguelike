import express from 'express';
import http from 'http';
import { Server } from 'socket.io';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = 3001;
const players = new Map();
const COLORS = ['#e2e8f0', '#38bdf8', '#facc15', '#4ade80', '#f472b6', '#fb923c'];

let wave = 1;
let killCount = 0;
let nextEnemyId = 1;
const enemies = new Map();

// Маяки — источник правды сервер
const BEACONS = [
  { id: 'b1', x: -22, z: -16, active: false, activatedBy: null },
  { id: 'b2', x: 24, z: -12, active: false, activatedBy: null },
  { id: 'b3', x: 6, z: 26, active: false, activatedBy: null }
];

const BEACON_RADIUS = 3.2;
const BEACON_XP = 30;

// Валидация
const WORLD_HALF = 70;
const ENEMY_HIT_RANGE = 25;
const HIT_COOLDOWN_MS = 200;
const MOVE_MIN_INTERVAL_MS = 30;

function spawnEnemy() {
  const angle = Math.random() * Math.PI * 2;
  const dist = 16 + Math.random() * 14;
  const id = `e_${nextEnemyId++}`;
  const hp = 25 + wave * 8;
  enemies.set(id, {
    id,
    x: Math.cos(angle) * dist,
    z: Math.sin(angle) * dist,
    hp,
    maxHp: hp,
    speed: 3.1 + Math.min(wave * 0.25, 2.2),
    attackCooldown: 0
  });
}

function enemyTargetCount() {
  return 8 + wave * 2;
}

for (let i = 0; i < 10; i++) spawnEnemy();

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function publicPlayer(p) {
  return {
    id: p.id,
    x: p.x,
    y: p.y,
    z: p.z,
    rotY: p.rotY,
    hp: p.hp,
    maxHp: p.maxHp,
    xp: p.xp,
    color: p.color
  };
}

function publicEnemy(e) {
  return { id: e.id, x: e.x, z: e.z, hp: e.hp, maxHp: e.maxHp };
}

io.on('connection', (socket) => {
  const color = COLORS[players.size % COLORS.length];
  const spawn = {
    id: socket.id,
    x: (Math.random() - 0.5) * 4,
    y: 0,
    z: (Math.random() - 0.5) * 4,
    rotY: 0,
    hp: 100,
    maxHp: 100,
    xp: 0,
    invulnUntil: 0,
    color,
    lastMoveAt: 0,
    lastHitAt: 0
  };
  players.set(socket.id, spawn);

  socket.emit('init', {
    selfId: socket.id,
    wave,
    players: Array.from(players.values()).map(publicPlayer),
    enemies: Array.from(enemies.values()).map(publicEnemy),
    beacons: BEACONS
  });

  socket.broadcast.emit('playerJoined', publicPlayer(spawn));

  socket.on('move', (data) => {
    const p = players.get(socket.id);
    if (!p) return;
    const now = performance.now();
    if (now - p.lastMoveAt < MOVE_MIN_INTERVAL_MS) return;
    p.lastMoveAt = now;

    p.x = clamp(Number(data.x) || 0, -WORLD_HALF, WORLD_HALF);
    p.y = clamp(Number(data.y) || 0, -10, 20);
    p.z = clamp(Number(data.z) || 0, -WORLD_HALF, WORLD_HALF);
    p.rotY = Number(data.rotY) || 0;

    socket.broadcast.emit('playerMoved', publicPlayer(p));
  });

  socket.on('hitEnemy', ({ enemyId, damage }) => {
    const p = players.get(socket.id);
    if (!p) return;
    const now = performance.now();
    if (now - p.lastHitAt < HIT_COOLDOWN_MS) return;
    p.lastHitAt = now;

    const e = enemies.get(enemyId);
    if (!e) return;

    const dist = Math.hypot(p.x - e.x, p.z - e.z);
    if (dist > ENEMY_HIT_RANGE) return;

    const dmg = Math.max(1, Math.min(Number(damage) || 0, 100));
    e.hp -= dmg;
    if (e.hp <= 0) {
      enemies.delete(enemyId);
      p.xp += 15;
      killCount += 1;

      io.emit('enemyDied', {
        enemyId,
        killerId: socket.id,
        xp: p.xp
      });

      if (killCount > 0 && killCount % 10 === 0) {
        wave += 1;
        io.emit('waveChanged', { wave });
        const target = enemyTargetCount();
        while (enemies.size < target) spawnEnemy();
      } else {
        spawnEnemy();
      }
    }
  });

  socket.on('activateBeacon', ({ beaconId }) => {
    const p = players.get(socket.id);
    if (!p) return;
    const b = BEACONS.find((x) => x.id === beaconId);
    if (!b || b.active) return;

    const dist = Math.hypot(p.x - b.x, p.z - b.z);
    if (dist > BEACON_RADIUS) return;

    b.active = true;
    b.activatedBy = socket.id;
    p.xp += BEACON_XP;

    io.emit('beaconActivated', {
      beaconId: b.id,
      activatedBy: socket.id,
      xp: p.xp
    });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('playerLeft', socket.id);
  });
});

// Серверный тик врагов (20 Гц)
setInterval(() => {
  if (players.size === 0) return;

  const now = performance.now();
  const playerList = Array.from(players.values());
  const dt = 0.05;

  for (const e of enemies.values()) {
    e.attackCooldown = Math.max(0, e.attackCooldown - dt);

    let nearest = playerList[0];
    let bestDist = Infinity;
    for (const p of playerList) {
      const d = Math.hypot(p.x - e.x, p.z - e.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = p;
      }
    }
    if (!nearest) continue;

    const dx = nearest.x - e.x;
    const dz = nearest.z - e.z;
    const dist = Math.hypot(dx, dz) || 1;

    if (dist > 1.15) {
      e.x += (dx / dist) * e.speed * dt;
      e.z += (dz / dist) * e.speed * dt;
    }

    if (dist < 1.35 && e.attackCooldown <= 0 && now >= nearest.invulnUntil) {
      const dmg = 8 + Math.floor(wave * 1.5);
      nearest.hp = Math.max(0, nearest.hp - dmg);
      nearest.invulnUntil = now + 750;
      e.attackCooldown = 1.0;

      io.emit('playerDamaged', {
        playerId: nearest.id,
        hp: nearest.hp,
        damage: dmg
      });

      if (nearest.hp <= 0) {
        nearest.hp = nearest.maxHp;
        nearest.x = (Math.random() - 0.5) * 4;
        nearest.z = (Math.random() - 0.5) * 4;
        nearest.invulnUntil = now + 1500;
        io.emit('playerRespawned', {
          playerId: nearest.id,
          hp: nearest.hp,
          x: nearest.x,
          z: nearest.z
        });
      }
    }
  }

  io.emit('enemiesTick', Array.from(enemies.values()).map(publicEnemy));
}, 50);

server.listen(PORT, () => {
  console.log(`Сервер рогалика: http://localhost:${PORT}`);
});