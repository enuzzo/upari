import { ACESFilmicToneMapping, Box3, DirectionalLight, Group, HemisphereLight, Mesh, PCFSoftShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer, type Object3D } from 'three';
import { t } from '../i18n';

// The spacecraft themselves, large and alone in the dark: NASA's 3D models of the probes that are
// leaving the Sun behind. Each keeps its dish towards home, the point of light far behind it, and
// sways slowly around that line (the Voyagers do not spin: they hold themselves by the stars), lit only by that Sun and by the stars. They float on the sky of the
// globe, with no window around them. A click shows the next one (Voyager 1, Voyager 2, Pioneer 10);
// a drag turns it, then it finds home again. Its own little renderer, drawing only while it is shown.

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
/** Where the shot of the story puts the Sun: how far the centre of the view is moved (camera.ts, setFrameShift). */
export const HOME = { frameShift: -0.02, portraitShift: 0.3 };
const $ = (id: string) => document.getElementById(id)!;
/** `dish`: which way the antenna looks in each model; `roll`: the side it shows, around that line;
 *  `body`: how far the centre goes from the middle of the box towards the body, when a boom is long. */
const MODELS = [
  { file: 'models/voyager.glb', caption: () => t.voyager.modelV1, probe: 'v1', dish: new Vector3(0, 1, 0), roll: 0.55, body: 0 },
  { file: 'models/voyager-b.glb', caption: () => t.voyager.modelV2, probe: 'v2', dish: new Vector3(0, 1, 0), roll: 0.55, body: 0.4 },
  { file: 'models/pioneer10.glb', caption: () => t.voyager.modelPioneer, probe: '', dish: new Vector3(0, 0, -1), roll: 3.5, body: 0.7 },
];
let renderer: WebGLRenderer | null = null;
let scene: Scene | null = null, camera: PerspectiveCamera | null = null, model: Object3D | null = null;
let loading: Promise<void> | null = null;
let shown = false, last = 0, which = 0, spin = 0, side = 0, since = 0, yaw = 0, pitch = 0, drag: { x: number; y: number; moved: boolean } | null = null;
const cache = new Map<string, Promise<Object3D>>();
/** The probe: turned so that its axis looks home; inside it, the model that rolls. */
const ship = new Group(), home = new Vector3(-0.88, -0.2, -0.36).normalize(), UP = new Vector3(0, 1, 0);

async function loadModel({ file, dish, body }: (typeof MODELS)[number]): Promise<Object3D> {
  let p = cache.get(file);
  if (!p) {
    p = (async () => {
      const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/loaders/DRACOLoader.js'),
      ]);
      const draco = new DRACOLoader().setDecoderPath('draco/');
      const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(file);
      draco.dispose();
      const m = gltf.scene;
      m.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
      // Centred, a size the camera frames.
      const box = new Box3().setFromObject(m), size = box.getSize(new Vector3()), c = box.getCenter(new Vector3());
      // Most of the points are in the body: their middle is about there.
      const mid = new Vector3(), v = new Vector3();
      let n = 0;
      m.updateMatrixWorld(true);
      m.traverse((o) => { if (o instanceof Mesh) { const p = o.geometry.getAttribute('position'); for (let i = 0; i < p.count; i += 7) { mid.add(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); n++; } } });
      if (n) c.lerp(mid.divideScalar(n), body);
      m.position.sub(c);
      const k = 2 / Math.max(size.x, size.y, size.z);
      m.scale.setScalar(k);
      m.position.multiplyScalar(k);
      // The dish along the axis that will look home; around it, a second group for the sway.
      const turned = new Group(), roll = new Group();
      turned.quaternion.setFromUnitVectors(dish, UP);
      turned.add(m);
      roll.add(turned);
      return roll;
    })();
    cache.set(file, p);
  }
  return p;
}

async function show(i: number) {
  which = i;
  const m = MODELS[i], canvas = $('probe-canvas');
  const loading = loadModel(m).catch(() => null);
  // One goes out before the next comes in.
  if (model) { canvas.classList.add('away'); await new Promise((r) => setTimeout(r, 700)); }
  const next = await loading;
  if (which !== i) return;
  $('probe-caption').textContent = `${m.caption()} · ${t.voyager.modelHint}`;
  document.body.dataset.probe = m.probe;
  if (next) { if (model) ship.remove(model); model = next; side = m.roll; ship.add(model); }
  canvas.classList.remove('away');
}

async function build() {
  const canvas = $('probe-canvas') as HTMLCanvasElement;
  renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  scene = new Scene();
  camera = new PerspectiveCamera(24, 1, 0.1, 100);
  scene.add(ship);
  // The Sun, from home; the stars, a breath of cold light from the viewer's side, so that the shape can be read.
  const sun = new DirectionalLight(0xffeeda, 6.5), stars = new DirectionalLight(0xc3cfe6, 0.2);
  // A little more to the side than it is, so that its light also draws the parts that face us.
  sun.position.set(-1, 0.42, 0.2).multiplyScalar(10);
  stars.position.set(4, 5, 7);
  scene.add(sun, stars, new HemisphereLight(0xa4b2cc, 0x14171e, 0.16));
  // The dish and the body throw their shadows on what is behind them.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.006;
  Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 6, far: 15 });
  renderer.toneMapping = ACESFilmicToneMapping;
  camera.position.set(0, 0, 5.1);
  // A click shows the next probe; a drag turns this one.
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !model) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    yaw += dx * 0.008;
    pitch = Math.max(-1.2, Math.min(1.2, pitch + dy * 0.008));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  canvas.addEventListener('pointerup', () => { if (drag && !drag.moved) void show((which + 1) % MODELS.length); drag = null; });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void show((which + 1) % MODELS.length); } });
  await show(0);
}

/** The sky the probe has for itself: the right of the screen above the diagram; on a phone the
 *  upper part, above the diagram and the caption. */
function place() {
  const box = $('probe-window'), canvas = $('probe-canvas'), cap = $('probe-caption');
  const W = innerWidth, H = innerHeight, portrait = W < H * 0.8;
  box.style.setProperty('--sun-x', `${portrait ? 50 : 50 + HOME.frameShift * 100}%`);
  box.style.setProperty('--sun-y', `${portrait ? 50 - HOME.portraitShift * 125 : 50}%`);
  // Down to the top of the diagram, which is half as high as it is wide (styles.css).
  const above = H - 166 - 0.5 * Math.min(680, W * 0.47, H * 0.63);
  const x = portrait ? 0 : W * 0.44, y = portrait ? 40 : 0, w = W - x, h = portrait ? H * 0.33 : above * 1.08;
  Object.assign(canvas.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.round(w)}px`, height: `${Math.round(h)}px` });
  const gutter = parseFloat(getComputedStyle(box).getPropertyValue('--gutter')) || 40;
  Object.assign(cap.style, { right: `${gutter}px`, top: '76px', maxWidth: '260px' });
}

const aim = new Quaternion(), turn = new Quaternion();

function frame(now: number) {
  if (!shown || !renderer || !scene || !camera) return;
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0, still = REDUCE.matches;
  last = now;
  since += dt;
  if (!still) spin += dt;
  // Let go, it turns its dish towards home again.
  if (!drag) { const back = Math.exp(-dt * 0.9); yaw *= back; pitch *= back; }
  if (model) model.rotation.y = side + 0.4 * Math.sin(spin / 15);
  aim.setFromUnitVectors(UP, home);
  ship.quaternion.copy(turn.setFromAxisAngle(UP, yaw)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch)).multiply(aim);
  // It passes near and goes on its way, always more slowly to the eye.
  const gone = still ? 1 : 1 - Math.exp(-since / 9), sway = still ? 0 : Math.sin(now / 5200) * 0.012;
  ship.position.set(-0.34 * (1 - gone), 0.05 * (1 - gone) + sway, 1.15 * (1 - gone));
  const canvas = renderer.domElement, w = canvas.clientWidth, h = canvas.clientHeight, dpr = renderer.getPixelRatio();
  if (w && h && (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener('resize', () => { if (shown) place(); });

/** Show the window with the spacecraft, or hide it. */
export function showProbe(on: boolean) {
  const box = $('probe-window');
  if (on === shown) return;
  shown = on;
  box.classList.toggle('on', on);
  if (!on) { delete document.body.dataset.probe; return; }
  place();
  loading ??= build().catch(() => { box.classList.remove('on'); });
  void loading.then(() => { last = since = yaw = pitch = 0; if (model) document.body.dataset.probe = MODELS[which].probe; requestAnimationFrame(frame); });
}
