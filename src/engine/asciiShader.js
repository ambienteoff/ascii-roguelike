import * as THREE from 'three';

const GLYPH_CANDIDATES =
  ' .,:;!|/\\()[]{}<>iIlLtfjrxyvuzcnseaopqbdhk0123456789*+-=_~^?%#@&MW';

function createCharTexture() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size * GLYPH_CANDIDATES.length;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Не удалось создать Canvas 2D-контекст для ASCII-атласа.');
  }

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Измеряем фактическую плотность каждого символа в текущем браузерном шрифте.
  // Это сохраняет правильный порядок глифов даже при fallback на другой monospace.
  const glyphs = Array.from(GLYPH_CANDIDATES, (char, index) => {
    const x = index * size;
    ctx.fillText(char, x + size / 2, size / 2 + 1);

    const pixels = ctx.getImageData(x, 0, size, size).data;
    let coverage = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      coverage += pixels[i] / 255;
    }

    return { char, coverage: coverage / (size * size) };
  }).sort((a, b) => a.coverage - b.coverage);

  // Перестраиваем атлас от самого разреженного символа к самому плотному.
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';

  glyphs.forEach(({ char }, index) => {
    ctx.fillText(char, index * size + size / 2, size / 2 + 1);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, charCount: glyphs.length };
}

export function createAsciiShader(resolution = new THREE.Vector2(1280, 720)) {
  const { texture, charCount } = createCharTexture();

  return {
    uniforms: {
      tDiffuse: { value: null },
      tChars: { value: texture },
      uCharCount: { value: charCount },
      uResolution: { value: resolution },
      uCellSize: { value: 6.0 },
      uContrast: { value: 1.35 },
      uEdgeStrength: { value: 0.85 },
      uColorStrength: { value: 1.0 },
      uDitherStrength: { value: 0.018 },
      uEnabled: { value: 1.0 }
    },
    vertexShader: \`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader: \`
      uniform sampler2D tDiffuse;
      uniform sampler2D tChars;
      uniform float uCharCount;
      uniform vec2 uResolution;
      uniform float uCellSize;
      uniform float uContrast;
      uniform float uEdgeStrength;
      uniform float uColorStrength;
      uniform float uDitherStrength;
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
        float luma = dot(c, vec3(0.299, 0.587, 0.114));
        float highlight = max(max(c.r, c.g), c.b);
        return max(luma, highlight * 0.38);
      }

      vec3 sampleCellColor(vec2 center, vec2 texel) {
        // Несколько точек внутри клетки уменьшают мерцание цвета на мелких деталях.
        vec3 color = texture2D(tDiffuse, center).rgb * 0.40;
        color += texture2D(tDiffuse, center + vec2(texel.x * 0.22, 0.0)).rgb * 0.15;
        color += texture2D(tDiffuse, center - vec2(texel.x * 0.22, 0.0)).rgb * 0.15;
        color += texture2D(tDiffuse, center + vec2(0.0, texel.y * 0.22)).rgb * 0.15;
        color += texture2D(tDiffuse, center - vec2(0.0, texel.y * 0.22)).rgb * 0.15;
        return linearToSRGB(color);
      }

      void main() {
        vec3 sceneColor = linearToSRGB(texture2D(tDiffuse, vUv).rgb);

        if (uEnabled < 0.5) {
          // Чистый 3D-режим остаётся доступен для проверки моделей и материалов.
          gl_FragColor = vec4(clamp(sceneColor * 1.04, 0.0, 1.0), 1.0);
          return;
        }

        vec2 cellCount = max(uResolution / max(uCellSize, 1.0), vec2(1.0));
        vec2 texel = 1.0 / cellCount;
        vec2 cellCoord = floor(vUv * cellCount);
        vec2 cellCenter = (cellCoord + 0.5) * texel;
        vec2 localUv = fract(vUv * cellCount);

        vec3 col = sampleCellColor(cellCenter, texel);
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        float maxCh = max(max(col.r, col.g), col.b);
        float minCh = min(min(col.r, col.g), col.b);
        float chroma = maxCh - minCh;

        // Сравниваем соседние клетки, чтобы сохранить силуэты моделей и окружения.
        float lL = sampleLuma(cellCenter - vec2(texel.x, 0.0));
        float lR = sampleLuma(cellCenter + vec2(texel.x, 0.0));
        float lU = sampleLuma(cellCenter + vec2(0.0, texel.y));
        float lD = sampleLuma(cellCenter - vec2(0.0, texel.y));
        float edge = clamp(
          (abs(lL - lR) + abs(lU - lD)) * 1.65 * uEdgeStrength,
          0.0,
          1.0
        );

        // Яркость задаёт плотность символа, контуры добавляют читаемость формы.
        float base = smoothstep(0.075, 0.82, luma);
        base = max(base, smoothstep(0.58, 0.98, maxCh) * 0.45);
        float level = base * 0.88 + edge * 0.46 + chroma * 0.12;
        level = clamp((level - 0.045) * uContrast, 0.0, 1.0);
        level = pow(level, 0.9);

        float jitter = (hash21(cellCoord) - 0.5) * uDitherStrength;
        level = clamp(level + jitter * step(0.025, level), 0.0, 1.0);

        // Атлас отсортирован по измеренной плотности: от пробела до самого плотного глифа.
        float charIndex = floor(level * (uCharCount - 1.0) + 0.5);

        // Внутренний отступ защищает выборку от соседнего символа в атласе.
        vec2 glyphLocalUv = mix(vec2(0.08), vec2(0.92), localUv);
        vec2 glyphUv = vec2(
          (charIndex + glyphLocalUv.x) / uCharCount,
          glyphLocalUv.y
        );
        float glyphValue = texture2D(tChars, glyphUv).r;
        float glyphMask = smoothstep(0.18, 0.52, glyphValue);

        // Сила цвета регулируется отдельно от контраста и плотности символов.
        vec3 gray = vec3(luma);
        vec3 glyphColor = clamp(gray + (col - gray) * uColorStrength, 0.0, 1.0);
        glyphColor *= 0.84 + glyphMask * 0.20;

        vec3 darkBg = vec3(0.007, 0.014, 0.012) + col * 0.045;
        float vignette = smoothstep(1.12, 0.34, length(vUv - 0.5));
        darkBg *= mix(0.76, 1.0, vignette);
        glyphColor *= mix(0.88, 1.0, vignette);

        float glyphOpacity = clamp(glyphMask * 1.12, 0.0, 1.0);
        vec3 finalColor = mix(darkBg, glyphColor, glyphOpacity);
        gl_FragColor = vec4(finalColor, 1.0);
      }
    \`
  };
}
