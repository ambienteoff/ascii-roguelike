import * as THREE from 'three';

function createCharTexture(chars = ' .·:;i1tfLCG08#%@') {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size * chars.length;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.floor(size * 0.92)}px "Consolas", "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], i * size + size / 2, size / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { texture, charCount: chars.length };
}

export function createAsciiShader(resolution = new THREE.Vector2(1280, 720)) {
  const { texture, charCount } = createCharTexture(' .·:;i1tfLCG08#%@');

  return {
    uniforms: {
      tDiffuse: { value: null },
      tChars: { value: texture },
      uCharCount: { value: charCount },
      uResolution: { value: resolution },
      uCellSize: { value: 6.0 },
      uContrast: { value: 1.35 },
      uEnabled: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D tChars;
      uniform float uCharCount;
      uniform vec2 uResolution;
      uniform float uCellSize;
      uniform float uContrast;
      uniform float uEnabled;
      varying vec2 vUv;

      vec3 linearToSRGB(vec3 c) {
        c = max(c, vec3(0.0));
        vec3 low = c * 12.92;
        vec3 high = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
        return mix(low, high, step(vec3(0.0031308), c));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float sampleLuma(vec2 uv) {
        vec3 c = linearToSRGB(texture2D(tDiffuse, uv).rgb);
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float m = max(max(c.r, c.g), c.b);
        return max(l, m * 0.72);
      }

      void main() {
        vec4 sceneRaw = texture2D(tDiffuse, vUv);
        vec3 sceneColor = linearToSRGB(sceneRaw.rgb);

        if (uEnabled < 0.5) {
          // 3D-режим: мягкая коррекция, чтобы не было пересвета
          vec3 c3d = clamp(sceneColor * 1.08, 0.0, 1.0);
          gl_FragColor = vec4(c3d, 1.0);
          return;
        }

        vec2 cellCount = max(uResolution / uCellSize, vec2(1.0));
        vec2 texel = 1.0 / cellCount;
        vec2 cellCoord = floor(vUv * cellCount);
        vec2 cellUv = cellCoord * texel;
        vec2 localUv = fract(vUv * cellCount);

        // Центр клетки
        vec4 centerRaw = texture2D(tDiffuse, cellUv + texel * 0.5);
        vec3 col = linearToSRGB(centerRaw.rgb);

        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        float maxCh = max(max(col.r, col.g), col.b);

        // Sobel/градиент по соседним клеткам — даёт чёткие контуры
        float lC = max(luma, maxCh * 0.72);
        float lL = sampleLuma(cellUv + vec2(-texel.x, 0.0) + texel * 0.5);
        float lR = sampleLuma(cellUv + vec2( texel.x, 0.0) + texel * 0.5);
        float lU = sampleLuma(cellUv + vec2(0.0,  texel.y) + texel * 0.5);
        float lD = sampleLuma(cellUv + vec2(0.0, -texel.y) + texel * 0.5);

        float edge = clamp(
          (abs(lL - lC) + abs(lR - lC) + abs(lU - lC) + abs(lD - lC)) * 2.4,
          0.0,
          1.0
        );

        // Красные враги
        float redness = clamp((col.r - max(col.g, col.b)) * 3.2, 0.0, 1.0);

        // Базовая яркость: тёмная земля -> 0 (пробелы/точки), объекты -> плотные глифы
        float base = smoothstep(0.12, 0.78, luma);
        base = max(base, smoothstep(0.42, 0.96, maxCh) * 0.9);

        float level = base * 0.88 + edge * 0.85 + redness * 0.55;

        // Контраст-порог (слайдер uContrast)
        level = clamp((level - 0.06) * uContrast, 0.0, 1.0);
        level = pow(level, 0.9);

        // Лёгкий шум, чтобы поверхность не была стерильной
        float jitter = (hash21(cellCoord) - 0.5) * 0.045;
        level = clamp(level + jitter * step(0.02, level), 0.0, 1.0);

        float charIndex = clamp(
          floor(level * (uCharCount - 1.0 + 0.0001)),
          0.0,
          uCharCount - 1.0
        );
        vec2 charUv = vec2((charIndex + localUv.x) / uCharCount, localUv.y);
        float rawMask = texture2D(tChars, charUv).r;
        float mask = smoothstep(0.16, 0.52, rawMask);

        // Цвет глифа: приглушаем зелёный фон, но сохраняем акценты
        vec3 glyphColor = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 0.82);
        glyphColor = mix(glyphColor, vec3(1.0, 0.16, 0.14), redness * 0.88);

        // Тёмный фон клетки — БЕЗ умножения на яркий col, иначе экран шумит
        vec3 darkBg = vec3(0.010, 0.032, 0.027) + col * 0.055;

        // Мягкая виньетка
        float vig = smoothstep(1.15, 0.35, length(vUv - 0.5));
        darkBg *= mix(0.72, 1.0, vig);
        glyphColor *= mix(0.85, 1.0, vig);

        float intensity = 0.72 + mask * 1.35;
        vec3 finalColor = mix(
          darkBg,
          glyphColor * intensity,
          clamp(mask * 1.18, 0.0, 1.0)
        );

        gl_FragColor = vec4(finalColor, 1.0);
      }
    `
  };
}