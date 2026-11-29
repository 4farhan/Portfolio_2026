/*!
 * ASCII effect adapted from https://github.com/isladjan/ascii
 * Upstream commit: bc53507c6d4ccadf23721d1c415d019ad1294c03
 * Copyright (c) 2024 isladjan. MIT License; see THIRD_PARTY_LICENSES.md.
 * Adaptations: shape-aware glyph selection on edges (after Alex Harri, "ASCII
 * characters are not pixels") with a brightness ramp inside, the rendered scene's colors composited on white, and a soft
 * cast shadow.
 */
import { CanvasTexture, ClampToEdgeWrapping, Color, LinearFilter, LinearMipmapLinearFilter, Uniform, Vector3 } from 'three';
import { BlendFunction, Effect } from 'postprocessing';

// Glyph atlas layout: 16 x 16 square cells. Each glyph is drawn centered in its
// cell; only its advance-width box is sampled, so screen cells are text-shaped.
const ATLAS = 1024;
const PER_ROW = 16;
const ATLAS_CELL = ATLAS / PER_ROW;

// Six sampling circles per cell, as fractions of the glyph box (y down):
// two staggered columns of three, so a cell vector captures where ink sits.
const CIRCLES = [
  [0.3, 0.27], [0.7, 0.21],
  [0.3, 0.54], [0.7, 0.48],
  [0.3, 0.81], [0.7, 0.75]
];
// Radius as a fraction of the box height.
const RADIUS = 0.15;

const fragment = (count) => `
  #define GLYPHS ${count}
  uniform sampler2D uCharacters;
  uniform float uCellSize;
  uniform float uCellAspect;
  uniform vec3 uBackground;
  uniform float uOpacity;
  uniform vec3 uShapeA[GLYPHS];
  uniform vec3 uShapeB[GLYPHS];

  const float PER_ROW = ${PER_ROW}.0;
  const float RADIUS = ${RADIUS};
  // Raises each cell's shape vector to sharpen edges (global contrast).
  const float CONTRAST = 2.2;
  // Interior cells shade with the ramp at atlas slots 3-10 ("-" to "@"); the
  // faintest glyphs are skipped so shaded faces keep the leaf's silhouette.
  const float RAMP_START = 3.0;
  const float RAMP = 8.0;

  // Ink is how much glyph a sample wants: zero off the leaf, more on lit faces.
  vec4 tap(vec2 uv) {
    vec3 color = texture2D(inputBuffer, uv).rgb;
    float peak = max(max(color.r, color.g), color.b);
    float leaf = smoothstep(0.004, 0.03, peak);
    return vec4(color, leaf * (0.42 + 0.58 * pow(clamp(peak, 0.0, 1.0), 0.75)));
  }

  float leafMask(vec2 uv) {
    vec3 color = texture2D(inputBuffer, uv).rgb;
    return smoothstep(0.004, 0.03, max(max(color.r, color.g), color.b));
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 cell = vec2(uCellSize * uCellAspect, uCellSize);
    vec2 pixel = uv * resolution;
    vec2 origin = floor(pixel / cell) * cell;
    vec2 local = (pixel - origin) / cell;
    // Glyph-box coordinates run top to bottom.
    vec2 glyphLocal = vec2(local.x, 1.0 - local.y);

    // Soft cast shadow down and to the right of each leaf.
    vec2 shadowUV = uv + vec2(-1.1, 1.5) * cell / resolution;
    vec2 spread = cell * 0.9 / resolution;
    float shadow = (
      leafMask(shadowUV) +
      leafMask(shadowUV + vec2(spread.x, 0.0)) +
      leafMask(shadowUV - vec2(spread.x, 0.0)) +
      leafMask(shadowUV + vec2(0.0, spread.y)) +
      leafMask(shadowUV - vec2(0.0, spread.y))
    ) * 0.2;
    vec3 paper = mix(uBackground, vec3(0.16, 0.12, 0.08), shadow * 0.07);

    // Sample the six circles: a centre tap plus four around it.
    vec2 offset = vec2(RADIUS * 0.55 / uCellAspect, RADIUS * 0.55);
    float v[6];
    vec3 colorSum = vec3(0.0);
    float weight = 0.0;
    float total = 0.0;
    ${CIRCLES.map(([x, y], index) => `
    {
      vec2 c = vec2(${x.toFixed(3)}, ${y.toFixed(3)});
      vec4 s0 = tap((origin + vec2(c.x, 1.0 - c.y) * cell) / resolution);
      vec4 s1 = tap((origin + vec2(c.x + offset.x, 1.0 - c.y - offset.y) * cell) / resolution);
      vec4 s2 = tap((origin + vec2(c.x - offset.x, 1.0 - c.y - offset.y) * cell) / resolution);
      vec4 s3 = tap((origin + vec2(c.x + offset.x, 1.0 - c.y + offset.y) * cell) / resolution);
      vec4 s4 = tap((origin + vec2(c.x - offset.x, 1.0 - c.y + offset.y) * cell) / resolution);
      v[${index}] = (s0.a + s1.a + s2.a + s3.a + s4.a) * 0.2;
      colorSum += s0.rgb * s0.a + s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a + s4.rgb * s4.a;
      weight += s0.a + s1.a + s2.a + s3.a + s4.a;
    }`).join('')}

    float peakInk = max(max(max(v[0], v[1]), max(v[2], v[3])), max(v[4], v[5]));
    if (peakInk < 0.02) {
      outputColor = vec4(paper, 1.0);
      return;
    }

    float lowInk = min(min(min(v[0], v[1]), min(v[2], v[3])), min(v[4], v[5]));
    float meanInk = (v[0] + v[1] + v[2] + v[3] + v[4] + v[5]) / 6.0;
    float glyph = 0.0;
    if (lowInk > peakInk * 0.8) {
      // Evenly covered interior: shade by brightness, so lit faces read dense.
      float level = clamp((meanInk - 0.42) / 0.58, 0.0, 0.999);
      glyph = RAMP_START + floor(level * RAMP);
    } else {
      // Edge: pick the glyph whose ink layout best matches the cell.
      for (int i = 0; i < 6; i++) v[i] = pow(v[i] / peakInk, CONTRAST) * peakInk;
      vec3 a = vec3(v[0], v[1], v[2]);
      vec3 b = vec3(v[3], v[4], v[5]);
      float best = 1e9;
      for (int i = 0; i < GLYPHS; i++) {
        vec3 da = a - uShapeA[i];
        vec3 db = b - uShapeB[i];
        float d = dot(da, da) + dot(db, db);
        if (d < best) {
          best = d;
          glyph = float(i);
        }
      }
    }

    // Read the glyph's box from the atlas, with mip filtering chosen per cell
    // (fract() seams would confuse automatic derivatives).
    vec2 slot = vec2(mod(glyph, PER_ROW), floor(glyph / PER_ROW));
    vec2 atlasLocal = vec2(0.5 + (glyphLocal.x - 0.5) * uCellAspect, glyphLocal.y);
    vec2 atlasUV = (slot + atlasLocal) / PER_ROW;
    float lod = max(0.0, log2(${ATLAS_CELL}.0 / uCellSize));
    float coverage = textureLod(uCharacters, vec2(atlasUV.x, 1.0 - atlasUV.y), lod).a;

    vec3 color = colorSum / max(weight, 0.0001);
    float peak = max(max(color.r, color.g), color.b);
    vec3 tint = color / max(peak, 0.001) * (0.18 + 0.82 * pow(clamp(peak, 0.0, 1.0), 0.65));
    // A whisper of the leaf's color beneath its glyphs keeps the shape whole.
    vec3 base = mix(paper, tint, 0.07 * smoothstep(0.05, 0.5, peakInk));
    outputColor = vec4(mix(base, tint, coverage * uOpacity), 1.0);
  }
`;

export class ASCII extends Effect {
  constructor({ font = '"SF Mono", ui-monospace, Menlo, Consolas, monospace', characters = ' .:-=+*o%#@,;\'`"^_~<>/\\()cvx&0O8', fontSize = 54, cellSize = 11, opacity = 1, background = '#ffffff' } = {}) {
    const { texture, shapes, aspect } = ASCII.createAtlas(characters, font, fontSize);
    const uniforms = new Map([
      ['uCharacters', new Uniform(texture)],
      ['uCellSize', new Uniform(cellSize)],
      ['uCellAspect', new Uniform(aspect)],
      ['uBackground', new Uniform(new Color(background))],
      ['uOpacity', new Uniform(opacity)],
      ['uShapeA', new Uniform(shapes.map((s) => new Vector3(s[0], s[1], s[2])))],
      ['uShapeB', new Uniform(shapes.map((s) => new Vector3(s[3], s[4], s[5])))]
    ]);
    super('ASCII', fragment(shapes.length), { uniforms, blendFunction: BlendFunction.NORMAL });
  }

  // Draws the glyph atlas and measures each glyph's six-circle shape vector
  // from the same pixels, normalized per component across the set.
  static createAtlas(characters, font, fontSize) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ATLAS;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.font = `700 ${fontSize}px ${font}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#fff';
    const advance = Math.min(ATLAS_CELL, Math.ceil(context.measureText('M').width));
    const glyphs = [...characters];
    glyphs.forEach((character, index) => {
      const x = index % PER_ROW;
      const y = Math.floor(index / PER_ROW);
      context.fillText(character, x * ATLAS_CELL + ATLAS_CELL / 2, y * ATLAS_CELL + ATLAS_CELL / 2 + fontSize * 0.04);
    });

    const pixels = context.getImageData(0, 0, ATLAS, ATLAS).data;
    const radius = RADIUS * ATLAS_CELL;
    const raw = glyphs.map((_, index) => {
      const left = (index % PER_ROW) * ATLAS_CELL + (ATLAS_CELL - advance) / 2;
      const top = Math.floor(index / PER_ROW) * ATLAS_CELL;
      return CIRCLES.map(([cx, cy]) => {
        const centerX = left + cx * advance;
        const centerY = top + cy * ATLAS_CELL;
        let ink = 0;
        let samples = 0;
        for (let py = Math.floor(centerY - radius); py <= Math.ceil(centerY + radius); py += 1) {
          for (let px = Math.floor(centerX - radius); px <= Math.ceil(centerX + radius); px += 1) {
            if ((px - centerX) ** 2 + (py - centerY) ** 2 > radius * radius) continue;
            ink += pixels[(py * ATLAS + px) * 4 + 3] / 255;
            samples += 1;
          }
        }
        return samples ? ink / samples : 0;
      });
    });
    const max = CIRCLES.map((_, component) => Math.max(...raw.map((shape) => shape[component])) || 1);
    const shapes = raw.map((shape) => shape.map((value, component) => value / max[component]));

    const texture = new CanvasTexture(canvas, undefined, ClampToEdgeWrapping, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter);
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return { texture, shapes, aspect: advance / ATLAS_CELL };
  }
}

