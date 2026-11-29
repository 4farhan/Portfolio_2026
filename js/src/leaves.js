import { AmbientLight, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import { ASCII } from '../vendor/ascii.js';
import { createLeafGeometry, createLeafModel, leafShapes } from './leaf-model.js';

const canvas = document.getElementById('leaves-canvas');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
// Warm autumn tones with a single olive green, so the page reads as one season.
const palette = ['#d63a1f', '#f06a1a', '#f5a00f', '#efc11a', '#b8401a', '#7fae2a'];
const scene = new Scene();
const camera = new PerspectiveCamera(38, 1, 10, 5000);
scene.background = new Color('#000000');
scene.add(new AmbientLight('#ffffff', 0.35));
// Sky/ground fill keeps faces turned from the sun legible.
scene.add(new HemisphereLight('#fff4e0', '#e8d2b8', 1.1));
const sunlight = new DirectionalLight('#fff6e4', 2.8);
sunlight.position.set(-450, 260, 400);
scene.add(sunlight);
const backlight = new DirectionalLight('#ffe7c9', 1.4);
backlight.position.set(260, -80, -400);
scene.add(backlight);

const geometries = leafShapes.map((shape) => createLeafGeometry(shape));
const templates = [];
palette.forEach((color, index) => {
  templates.push(createLeafModel(geometries[index % geometries.length], color));
});
const leaves = [];
let width = 0;
let height = 0;
let depthRange = 0;
let renderer;
let composer;
let ascii;
let fallbackContext;
let frame = 0;
let previousTime = 0;
let clock = 0;
let surface = canvas;

function setupRenderer() {
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    composer = new EffectComposer(renderer, { multisampling: 0 });
    composer.addPass(new RenderPass(scene, camera));
    ascii = new ASCII({ cellSize: 11 * renderer.getPixelRatio() });
    composer.addPass(new EffectPass(camera, ascii));
    canvas.dataset.renderer = 'webgl-ascii';
  } catch (error) {
    // A software projection of the same curved model keeps leaves visible on
    // browsers or devices where WebGL is unavailable.
    composer?.dispose();
    renderer?.dispose();
    composer = null;
    renderer = null;
    const replacement = canvas.cloneNode();
    canvas.replaceWith(replacement);
    surface = replacement;
    fallbackContext = replacement.getContext('2d');
    replacement.dataset.renderer = 'software-ascii';
    console.info('Using the software ASCII leaf renderer.');
  }
}

const random = (min, max) => min + Math.random() * (max - min);

function resetLeaf(leaf, initial = false) {
  const z = random(-depthRange, depthRange);
  // Nearer leaves fall a little faster, which reads as depth.
  const nearness = depthRange ? z / depthRange : 0;
  leaf.position.set(
    initial ? random(-0.5, 0.5) * (width + 180) : random(-0.4, 0.6) * (width + 180),
    initial ? random(-0.5, 0.5) * (height + 100) : height / 2 + 120,
    z
  );
  const size = width < 640 ? random(38, 50) : random(54, 72);
  leaf.scale.setScalar(size);
  leaf.rotation.set(0, random(0, Math.PI * 2), 0);
  leaf.userData = {
    speed: random(22, 34) * (1 + nearness * 0.35),
    drift: random(-12, -5),
    swing: random(18, 30),
    swingRate: random(0.9, 1.4),
    phase: random(0, Math.PI * 2),
    roll: random(-0.5, 0.5),
    pitch: random(-0.35, 0.35),
    spin: random(0.12, 0.35) * (Math.random() < 0.5 ? -1 : 1)
  };
  applyPose(leaf);
}

// The classic falling-leaf motion: the leaf rocks side to side like a
// pendulum, tilting into each swing and dropping fastest through the middle.
function applyPose(leaf) {
  const { phase, roll, pitch } = leaf.userData;
  leaf.rotation.z = roll + Math.sin(phase) * 0.5;
  leaf.rotation.x = pitch + Math.cos(phase * 0.5) * 0.25;
}

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  camera.aspect = width / height;
  // At z=0, one world unit is one CSS pixel. Nearer leaves appear larger.
  camera.position.z = height / (2 * Math.tan(camera.fov * Math.PI / 360));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  depthRange = Math.min(camera.position.z * 0.4, 320);
  if (composer) {
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    ascii.uniforms.get('uCellSize').value = (width < 640 ? 9 : 11) * renderer.getPixelRatio();
  } else {
    fallbackContext.canvas.width = width;
    fallbackContext.canvas.height = height;
  }
  const count = width < 640 ? 7 : 12;
  while (leaves.length > count) scene.remove(leaves.pop());
  while (leaves.length < count) {
    const leaf = templates[leaves.length % templates.length].clone(true);
    leaves.push(leaf);
    scene.add(leaf);
  }
  leaves.forEach((leaf) => resetLeaf(leaf, true));
}

const point = new Vector3();
const normal = new Vector3();
const softwareLight = sunlight.position.clone().normalize();
const softwareBacklight = backlight.position.clone().normalize();
const shadedColor = new Color();
function renderSoftware() {
  const context = fallbackContext;
  const cell = 5;
  const cells = new Map();
  const characters = '.,:;=+ox%#@';
  context.clearRect(0, 0, width, height);
  scene.updateMatrixWorld(true);
  leaves.forEach((leaf) => {
    const blade = leaf.children[0];
    const positions = blade.geometry.getAttribute('position');
    const normals = blade.geometry.getAttribute('normal');
    const color = blade.material.color;
    for (let index = 0; index < positions.count; index += 1) {
      point.fromBufferAttribute(positions, index).applyMatrix4(leaf.matrixWorld);
      const depth = point.z;
      point.project(camera);
      const x = Math.round((point.x + 1) * width / (2 * cell));
      const y = Math.round((1 - point.y) * height / (2 * cell));
      if (x < 0 || y < 0 || x * cell > width || y * cell > height) continue;
      const key = `${x},${y}`;
      if (!cells.has(key) || cells.get(key).z < depth) {
        normal.fromBufferAttribute(normals, index).transformDirection(leaf.matrixWorld);
        const lighting = Math.min(1, 0.16 + Math.max(0, normal.dot(softwareLight)) * 0.95 + Math.max(0, normal.dot(softwareBacklight)) * 0.35);
        const face = index < positions.count / 2 ? 1 : 0.7;
        const tone = lighting * face;
        cells.set(key, { x, y, z: depth, color: shadedColor.copy(color).multiplyScalar(0.2 + tone * 0.85).getHexString(), character: characters[Math.min(characters.length - 1, Math.floor(tone * (characters.length - 1)))] });
      }
    }
  });
  context.font = 'bold 7px monospace';
  context.textAlign = 'center';
  cells.forEach((glyph) => {
    context.globalAlpha = 0.12;
    context.fillStyle = '#302918';
    context.fillText(glyph.character, glyph.x * cell + 4, glyph.y * cell + 6);
    context.globalAlpha = 0.95;
    context.fillStyle = `#${glyph.color}`;
    context.fillText(glyph.character, glyph.x * cell, glyph.y * cell);
  });
}

function render(time = 0) {
  const elapsed = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
  previousTime = time;
  clock += elapsed;
  // A slow, uneven breeze shared by every leaf.
  const wind = Math.sin(clock * 0.13) * 7 + Math.sin(clock * 0.37 + 1.3) * 4;
  if (!motion.matches) {
    for (const leaf of leaves) {
      const movement = leaf.userData;
      movement.phase += elapsed * movement.swingRate;
      const sway = Math.cos(movement.phase);
      leaf.position.x += (movement.drift + wind + sway * movement.swing) * elapsed;
      leaf.position.y -= movement.speed * (0.7 + 0.5 * Math.abs(sway)) * elapsed;
      leaf.rotation.y += movement.spin * elapsed;
      applyPose(leaf);
      if (leaf.position.y < -height / 2 - 130 || leaf.position.x < -width / 2 - 160 || leaf.position.x > width / 2 + 220) {
        resetLeaf(leaf);
      }
    }
  }
  if (composer) composer.render(elapsed);
  else renderSoftware();
  surface.classList.add('ready');
  if (!motion.matches && !document.hidden) frame = requestAnimationFrame(render);
}

function restart() {
  cancelAnimationFrame(frame);
  previousTime = 0;
  if (!document.hidden) render();
}

setupRenderer();
resize();
restart();
let resizeTimer;
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    // Mobile browsers resize the viewport as the address bar hides; only
    // re-scatter the leaves when the width actually changes.
    if (window.innerWidth !== lastWidth || !composer) {
      lastWidth = window.innerWidth;
      resize();
    } else {
      height = window.innerHeight;
      camera.aspect = width / height;
      camera.position.z = height / (2 * Math.tan(camera.fov * Math.PI / 360));
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
    }
    restart();
  }, 140);
});
motion.addEventListener('change', restart);
document.addEventListener('visibilitychange', restart);
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  cancelAnimationFrame(frame);
});
canvas.addEventListener('webglcontextrestored', restart);
