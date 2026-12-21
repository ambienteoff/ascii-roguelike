import { io } from 'socket.io-client';

export function connectNetwork(callbacks) {
  const socket = io();

  socket.on('connect', () => {
    callbacks.onStatus?.('онлайн');
  });

  socket.on('disconnect', () => {
    callbacks.onStatus?.('отключено');
  });

  socket.on('init', (data) => {
    callbacks.onInit?.(data);
  });

  socket.on('playerJoined', (player) => {
    callbacks.onPlayerJoined?.(player);
  });

  socket.on('playerMoved', (player) => {
    callbacks.onPlayerMoved?.(player);
  });

  socket.on('playerLeft', (id) => {
    callbacks.onPlayerLeft?.(id);
  });

  socket.on('enemiesTick', (enemies) => {
    callbacks.onEnemiesTick?.(enemies);
  });

  socket.on('enemyDied', (data) => {
    callbacks.onEnemyDied?.(data);
  });

  socket.on('playerDamaged', (data) => {
    callbacks.onPlayerDamaged?.(data);
  });

  socket.on('playerRespawned', (data) => {
    callbacks.onPlayerRespawned?.(data);
  });

  socket.on('waveChanged', (data) => {
    callbacks.onWaveChanged?.(data);
  });

  socket.on('beaconActivated', (data) => {
    callbacks.onBeaconActivated?.(data);
  });

  return {
    sendMove(x, y, z, rotY) {
      socket.emit('move', { x, y, z, rotY });
    },
    sendHitEnemy(enemyId, damage) {
      socket.emit('hitEnemy', { enemyId, damage });
    },
    sendActivateBeacon(beaconId) {
      socket.emit('activateBeacon', { beaconId });
    }
  };
}