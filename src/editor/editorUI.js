export function createEditorUI({ asciiPass, onToggleAscii, onModelFile, onTransformChange, onConfigImport }) {
  const panel = document.createElement('aside');
  panel.id = 'editor-panel';
  panel.style.cssText = `
    position: fixed;
    top: 12px;
    right: 12px;
    width: 290px;
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    background: rgba(5, 18, 14, 0.94);
    border: 1px solid #2dd4bf;
    padding: 12px;
    font-size: 12px;
    color: #d1fae5;
    display: none;
    z-index: 20;
  `;

  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <strong>РЕДАКТОР [F2]</strong>
      <button id="ed-close" style="padding:2px 8px;">X</button>
    </div>

    <div style="margin-bottom:10px;">
      <label>Размер клетки ASCII: <span id="ed-cell-val"></span></label>
      <input id="ed-cell" type="range" min="2" max="24" step="1" style="width:100%;" />
    </div>

    <div style="margin-bottom:10px;">
      <label>Контраст ASCII: <span id="ed-contrast-val"></span></label>
      <input id="ed-contrast" type="range" min="0.5" max="2.5" step="0.05" style="width:100%;" />
    </div>

    <div style="margin-bottom:12px;">
      <button id="ed-toggle-3d" style="width:100%;">Переключить 3D / ASCII</button>
    </div>

    <hr style="border-color:#1f5f4a;margin:10px 0;" />

    <div style="margin-bottom:10px;">
      <div style="margin-bottom:4px;">Модель игрока (.glb / .gltf):</div>
      <input id="ed-model-file" type="file" accept=".glb,.gltf" style="width:100%;font-size:11px;" />
      <div id="ed-dropzone" style="margin-top:6px;padding:10px;border:1px dashed #2dd4bf;text-align:center;opacity:0.85;">
        Перетащи .glb сюда
      </div>
    </div>

    <div style="margin-bottom:8px;">
      <label>Масштаб: <span id="ed-scale-val"></span></label>
      <input id="ed-scale" type="range" min="0.2" max="3" step="0.05" style="width:100%;" />
    </div>

    <div style="margin-bottom:8px;">
      <label>Высота Y: <span id="ed-y-val"></span></label>
      <input id="ed-y" type="range" min="-2" max="3" step="0.05" style="width:100%;" />
    </div>

    <div style="margin-bottom:12px;">
      <label>Поворот Y: <span id="ed-rot-val"></span></label>
      <input id="ed-rot" type="range" min="-3.14" max="3.14" step="0.02" style="width:100%;" />
    </div>

    <hr style="border-color:#1f5f4a;margin:10px 0;" />

    <div style="display:flex;gap:6px;">
      <button id="ed-export" style="flex:1;">Сохранить JSON</button>
      <button id="ed-import-btn" style="flex:1;">Загрузить JSON</button>
      <input id="ed-import-file" type="file" accept=".json" style="display:none;" />
    </div>
  `;

  document.body.appendChild(panel);

  const state = {
    modelUrl: '/models/player.glb',
    scale: 1,
    offsetY: 0,
    rotY: 0
  };

  const cellInput = panel.querySelector('#ed-cell');
  const cellVal = panel.querySelector('#ed-cell-val');
  const contrastInput = panel.querySelector('#ed-contrast');
  const contrastVal = panel.querySelector('#ed-contrast-val');
  const scaleInput = panel.querySelector('#ed-scale');
  const scaleVal = panel.querySelector('#ed-scale-val');
  const yInput = panel.querySelector('#ed-y');
  const yVal = panel.querySelector('#ed-y-val');
  const rotInput = panel.querySelector('#ed-rot');
  const rotVal = panel.querySelector('#ed-rot-val');

  function syncInputs() {
    cellInput.value = String(asciiPass.uniforms.uCellSize.value);
    cellVal.textContent = `${cellInput.value}px`;
    contrastInput.value = String(asciiPass.uniforms.uContrast.value);
    contrastVal.textContent = Number(contrastInput.value).toFixed(2);
    scaleInput.value = String(state.scale);
    scaleVal.textContent = state.scale.toFixed(2);
    yInput.value = String(state.offsetY);
    yVal.textContent = state.offsetY.toFixed(2);
    rotInput.value = String(state.rotY);
    rotVal.textContent = state.rotY.toFixed(2);
  }

  syncInputs();

  cellInput.addEventListener('input', () => {
    asciiPass.uniforms.uCellSize.value = Number(cellInput.value);
    syncInputs();
  });

  contrastInput.addEventListener('input', () => {
    asciiPass.uniforms.uContrast.value = Number(contrastInput.value);
    syncInputs();
  });

  panel.querySelector('#ed-toggle-3d').addEventListener('click', onToggleAscii);

  function emitTransform() {
    onTransformChange?.({ ...state });
  }

  scaleInput.addEventListener('input', () => {
    state.scale = Number(scaleInput.value);
    syncInputs();
    emitTransform();
  });

  yInput.addEventListener('input', () => {
    state.offsetY = Number(yInput.value);
    syncInputs();
    emitTransform();
  });

  rotInput.addEventListener('input', () => {
    state.rotY = Number(rotInput.value);
    syncInputs();
    emitTransform();
  });

  const fileInput = panel.querySelector('#ed-model-file');
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) {
      state.modelUrl = `/models/${file.name}`;
      onModelFile?.(file);
    }
    fileInput.value = '';
  });

  const dropzone = panel.querySelector('#ed-dropzone');
  ['dragenter', 'dragover'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.style.background = 'rgba(45, 212, 191, 0.14)';
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      if (ev === 'drop') e.preventDefault();
      dropzone.style.background = 'transparent';
    });
  });
  window.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.name.endsWith('.json')) {
      file.text().then((txt) => applyConfig(JSON.parse(txt)));
      return;
    }
    if (/\.(glb|gltf)$/i.test(file.name)) {
      state.modelUrl = `/models/${file.name}`;
      onModelFile?.(file);
    }
  });

  panel.querySelector('#ed-export').addEventListener('click', () => {
    const cfg = {
      ascii: {
        enabled: asciiPass.uniforms.uEnabled.value > 0.5,
        cellSize: asciiPass.uniforms.uCellSize.value,
        contrast: asciiPass.uniforms.uContrast.value
      },
      playerModel: state
    };
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scene.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  const importInput = panel.querySelector('#ed-import-file');
  panel.querySelector('#ed-import-btn').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    if (!file) return;
    file.text().then((txt) => applyConfig(JSON.parse(txt)));
    importInput.value = '';
  });

  function applyConfig(cfg) {
    if (cfg?.ascii) {
      asciiPass.uniforms.uEnabled.value = cfg.ascii.enabled ? 1.0 : 0.0;
      if (typeof cfg.ascii.cellSize === 'number') asciiPass.uniforms.uCellSize.value = cfg.ascii.cellSize;
      if (typeof cfg.ascii.contrast === 'number') asciiPass.uniforms.uContrast.value = cfg.ascii.contrast;
    }
    if (cfg?.playerModel) {
      Object.assign(state, cfg.playerModel);
      emitTransform();
    }
    syncInputs();
    onConfigImport?.(cfg);
  }

  function toggle() {
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  }

  panel.querySelector('#ed-close').addEventListener('click', toggle);

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.code === 'F2') {
      e.preventDefault();
      toggle();
    }
  });

  return { toggle, applyConfig, getState: () => ({ ...state }) };
}