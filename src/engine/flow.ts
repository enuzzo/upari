import {
  BufferAttribute, ClampToEdgeWrapping, CustomBlending, DataTexture, FloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Matrix4, MaxEquation, Mesh, NearestFilter, NoBlending, OneFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RGBAFormat,
  RepeatWrapping, Scene, ShaderMaterial, Texture, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';

// Winds and currents as threads of light. Every thread is a particle carried by the real field,
// drawn as a ribbon through the places it has just been: its width is counted in pixels of the
// screen, so it stays thin and smooth from orbit to the eye of a storm. (Until 1.7.1 the trails
// were painted on a map of the whole planet, whose texels, 20 km wide, showed from close by.)

export interface FlowStyle {
  /** Field encoding scale (m/s at full channel). */
  scale: number;
  /** Time-lapse factor applied to the real speed. */
  speed: number;
  /** Speed (m/s) that maps to the top of the palette. */
  vmax: number;
  /** Colours from calm to fast, linear RGB (HDR allowed). */
  colors: [number, number, number][];
  /** Seconds a thread lives, and seconds of its past that stay lit. */
  life: number;
  trail: number;
  intensity: number;
  /** Width in CSS pixels. */
  width: number;
  /** Brightness by speed: floor and gamma. */
  curve?: [number, number];
  /** Per-place brightness, 0..1 (see coherenceTexture). */
  weight?: Texture;
}

/**
 * How organised the flow is around each place: |mean velocity| / mean speed over a
 * box of `radius` texels. A steady current scores near 1; eddies, whose velocities
 * cancel, score low. Used to calm the eddies without hiding them.
 */
export function coherenceTexture(img: CanvasImageSource & { width: number; height: number }, radius: number): DataTexture {
  const W = img.width, H = img.height;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data;
  const n = W * H;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)]; // u, v, speed, valid
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 2] < 128) continue;
    const u = px[i * 4] / 255 - 0.5, v = px[i * 4 + 1] / 255 - 0.5;
    ch[0][i] = u; ch[1][i] = v; ch[2][i] = Math.hypot(u, v); ch[3][i] = 1;
  }
  // Separable box sums; longitude wraps, latitude clamps.
  const tmp = new Float32Array(n);
  for (const a of ch) {
    for (let y = 0; y < H; y++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += a[y * W + ((k % W) + W) % W];
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = s;
        s += a[y * W + (x + radius + 1) % W] - a[y * W + ((x - radius) % W + W) % W];
      }
    }
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        let s = 0;
        for (let k = Math.max(0, y - radius); k <= Math.min(H - 1, y + radius); k++) s += tmp[k * W + x];
        a[y * W + x] = s;
      }
    }
  }
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const k = ch[2][i] > 1e-6 ? Math.hypot(ch[0][i], ch[1][i]) / ch[2][i] : 0;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = Math.round(Math.min(1, k) * 255);
    out[i * 4 + 3] = 255;
  }
  // Rows go south to north in WebGL, like the field texture once flipped.
  const flipped = new Uint8Array(n * 4);
  for (let y = 0; y < H; y++) flipped.set(out.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4);
  const t = new DataTexture(flipped, W, H, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
white.needsUpdate = true;

/** Threads at most (on a screen of 1600 × 1000 filled by the planet) and points along each. */
const COLS = 128, ROWS = 72, COUNT = COLS * ROWS, PAST = 32;

const quadVertex = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const sphereGLSL = /* glsl */ `
const float PI = 3.141592653589793;
vec3 onGlobe(vec2 uv) {
  float lon = (uv.x - 0.5) * 2.0 * PI, lat = (uv.y - 0.5) * PI;
  return vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
}
`;

// State of a thread: where it is (longitude and latitude as 0..1), its age and its life in seconds.
const updateFragment = /* glsl */ `
precision highp float;
uniform sampler2D uState, uField;
uniform float uDt, uTime, uScale, uSpeed, uLife;
uniform mat4 uView, uBack;
uniform vec3 uEye;
varying vec2 vUv;
${sphereGLSL}
float rnd(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(443.897, 441.423, 437.195));
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}
vec2 stepOf(vec2 p) {
  vec2 v = (texture2D(uField, p).rg - 0.5) * 2.0 * uScale;
  float lat = (p.y - 0.5) * PI;
  return vec2(v.x / (2.0 * PI * 6371000.0 * max(cos(lat), 0.05)), v.y / (PI * 6371000.0)) * uSpeed * uDt;
}
void main() {
  vec4 s = texture2D(uState, vUv);
  vec2 seed = vUv + fract(uTime * vec2(0.7331, 0.3917));
  if (s.z >= s.w) {
    // Born again at a random point of the screen, if the planet is there: the threads are as
    // dense from close by as from afar. Not all at once, so the field fills up softly.
    gl_FragColor = vec4(s.xy, 0.0, 0.0);
    if (rnd(seed + 3.7) > uDt * 2.5) return;
    vec4 far = uBack * vec4((vec2(rnd(seed), rnd(seed + 1.3)) * 2.0 - 1.0) * 1.08, 0.5, 1.0);
    vec3 d = normalize(far.xyz / far.w - uEye);
    float b = dot(uEye, d), h = b * b - dot(uEye, uEye) + 1.0;
    if (h < 0.0 || b > 0.0) return;
    vec3 n = normalize(uEye + d * (-b - sqrt(h)));
    vec2 p = vec2(atan(-n.z, n.x) / (2.0 * PI) + 0.5, asin(clamp(n.y, -1.0, 1.0)) / PI + 0.5);
    if (texture2D(uField, p).b < 0.5 || p.y < 0.015 || p.y > 0.985) return;
    gl_FragColor = vec4(p, 0.0, uLife * (0.55 + 0.9 * rnd(seed + 5.1)));
    return;
  }
  // Carried by the field, sampled halfway along the step so that spirals stay closed.
  vec2 p = s.xy + stepOf(s.xy + stepOf(s.xy) * 0.5);
  float age = s.z + uDt, life = s.w;
  vec3 n = onGlobe(p);
  vec4 c = uView * vec4(n, 1.0);
  bool gone = texture2D(uField, p).b < 0.5 || p.y < 0.015 || p.y > 0.985
    || dot(n, normalize(uEye - n)) < 0.0 || max(abs(c.x), abs(c.y)) > c.w * 1.3;
  if (gone) { p = s.xy; life = min(life, age + 0.6); }
  gl_FragColor = vec4(fract(p.x), p.y, age, life);
}
`;

const copyFragment = /* glsl */ `
precision highp float;
uniform sampler2D uState;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(uState, vUv); }
`;

const ribbonVertex = /* glsl */ `
precision highp float;
uniform sampler2D uState, uPast, uField, uWeight;
uniform float uWhen[${PAST}];
uniform float uHead, uScale, uVmax, uWidth, uTrail, uShare;
uniform vec2 uRes, uCalm;
attribute vec3 thread; // its place in the state texture, and its rank 0..1
varying float vSide, vSpeed, vAlpha, vAlong;
${sphereGLSL}
// The k-th point back in time; w is 1 while it belongs to the same life of the thread.
vec4 pointAt(float k, vec4 now, out float age) {
  if (k < 0.5) { age = now.z; return vec4(now.xy, 0.0, 1.0); }
  float slab = mod(uHead - (k - 1.0) + ${PAST}.0, ${PAST}.0);
  vec4 s = texture2D(uPast, vec2(thread.x, (slab + thread.y) / ${PAST}.0));
  float since = uWhen[int(slab + 0.5)];
  age = s.z;
  return vec4(s.xy, since, abs(now.z - s.z - since) < 0.02 && s.w > 0.0 ? 1.0 : 0.0);
}
void main() {
  vec4 now = texture2D(uState, thread.xy);
  float shown = clamp((uShare - thread.z) * 12.0, 0.0, 1.0);
  float age, other;
  vec4 at = pointAt(position.x, now, age);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vSide = position.y; vSpeed = 0.0; vAlpha = 0.0; vAlong = 0.0;
  if (now.w <= 0.0 || at.w < 0.5 || shown <= 0.0) { if (now.w <= 0.0 || shown <= 0.0) return; at = vec4(now.xy, uTrail, 0.0); }
  vec4 a = pointAt(max(position.x - 1.0, 0.0), now, other), b = pointAt(min(max(position.x, 1.0) + 1.0, ${PAST}.0), now, other);
  if (a.w < 0.5) a = at;
  if (b.w < 0.5) b = at;
  vec3 n = onGlobe(at.xy);
  mat4 m = projectionMatrix * viewMatrix;
  vec4 c = m * vec4(n * 1.0015, 1.0), ca = m * vec4(onGlobe(a.xy) * 1.0015, 1.0), cb = m * vec4(onGlobe(b.xy) * 1.0015, 1.0);
  if (c.w <= 0.0) return;
  vec2 dir = (ca.xy / ca.w - cb.xy / cb.w) * uRes;
  dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
  float past = clamp(at.z / uTrail, 0.0, 1.0);
  vAlong = past;
  c.xy += vec2(-dir.y, dir.x) * position.y * uWidth * mix(1.0, 0.45, past) / uRes * c.w;
  gl_Position = c;
  vSpeed = clamp(length((texture2D(uField, at.xy).rg - 0.5) * 2.0 * uScale) / uVmax, 0.0, 1.0);
  float calm = mix(uCalm.y, 1.0, smoothstep(uCalm.x * 0.35, uCalm.x, texture2D(uWeight, at.xy).r));
  // It lights up where it is born, fades along its past, and dims before it dies.
  vAlpha = at.w * pow(1.0 - past, 1.4) * smoothstep(0.0, 0.5, age) * smoothstep(0.0, 0.6, now.w - now.z)
    * smoothstep(0.02, 0.25, dot(n, normalize(cameraPosition - n))) * calm * shown;
}
`;

const ribbonFragment = /* glsl */ `
precision highp float;
uniform vec3 uColors[5];
uniform float uIntensity, uOpacity;
uniform vec2 uCurve; // x: floor, y: gamma
varying float vSide, vSpeed, vAlpha, vAlong;
void main() {
  float speed = clamp(vSpeed, 0.0, 0.9999), x = speed * 4.0; // interpolated: it may stray a hair below 0
  int i = int(floor(x));
  vec3 c = mix(uColors[i], uColors[i + 1], fract(x));
  float body = exp(-vSide * vSide * 3.2) * (1.0 - smoothstep(0.8, 1.0, abs(vSide)));
  float head = 1.0 + 0.9 * exp(-vAlong * 14.0);
  gl_FragColor = vec4(c * uIntensity * (uCurve.x + 1.1 * pow(speed, uCurve.y)) * body * head * vAlpha * uOpacity, 1.0);
}
`;

export class FlowField {
  readonly mesh: Mesh;
  private state: WebGLRenderTarget[];
  private past: WebGLRenderTarget;
  private cur = 0;
  private scene = new Scene();
  private cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: Mesh;
  private updateMat: ShaderMaterial;
  private copyMat: ShaderMaterial;
  private ribbon: ShaderMaterial;
  private threads: InstancedBufferGeometry;
  private written = new Float32Array(PAST).fill(-1e3);
  private slab = 0;
  private fresh = true;
  private share = 0;
  private time = 0;

  constructor(private renderer: WebGLRenderer, field: Texture, private style: FlowStyle) {
    field.magFilter = field.minFilter = LinearFilter;
    field.wrapS = RepeatWrapping;
    field.wrapT = ClampToEdgeWrapping;
    field.generateMipmaps = false;
    field.needsUpdate = true;
    const target = (h: number) => new WebGLRenderTarget(COLS, h, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
    this.state = [target(ROWS), target(ROWS)];
    this.past = target(ROWS * PAST);
    this.past.scissorTest = true;

    const pass = { vertexShader: quadVertex, blending: NoBlending, depthTest: false, depthWrite: false } as const;
    this.updateMat = new ShaderMaterial({
      ...pass, fragmentShader: updateFragment,
      uniforms: {
        uState: { value: null }, uField: { value: field }, uDt: { value: 0 }, uTime: { value: 0 }, uScale: { value: style.scale },
        uSpeed: { value: style.speed }, uLife: { value: style.life }, uView: { value: new Matrix4() }, uBack: { value: new Matrix4() }, uEye: { value: new Vector3() },
      },
    });
    this.copyMat = new ShaderMaterial({ ...pass, fragmentShader: copyFragment, uniforms: { uState: { value: null } } });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.updateMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    // One strip per thread: x is the point along it (0 is the head), y the side.
    const strip = new Float32Array((PAST + 1) * 2 * 3), index: number[] = [];
    for (let i = 0; i <= PAST; i++) {
      strip.set([i, -1, 0, i, 1, 0], i * 6);
      if (i < PAST) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const thread = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) thread.set([((i % COLS) + 0.5) / COLS, (Math.floor(i / COLS) + 0.5) / ROWS, i / COUNT], i * 3);
    this.threads = new InstancedBufferGeometry();
    this.threads.setAttribute('position', new BufferAttribute(strip, 3));
    this.threads.setAttribute('thread', new InstancedBufferAttribute(thread, 3));
    this.threads.setIndex(index);
    const colors = style.colors.map((c) => new Vector3(...c));
    while (colors.length < 5) colors.push(colors[colors.length - 1].clone());
    this.ribbon = new ShaderMaterial({
      uniforms: {
        uState: { value: null }, uPast: { value: this.past.texture }, uField: { value: field }, uWeight: { value: style.weight ?? white },
        uCalm: { value: new Vector2(0.8, style.weight ? 0.22 : 1) }, uWhen: { value: new Float32Array(PAST) }, uHead: { value: 0 },
        uScale: { value: style.scale }, uVmax: { value: style.vmax }, uWidth: { value: style.width }, uTrail: { value: style.trail }, uShare: { value: 0 },
        uRes: { value: new Vector2(1, 1) }, uColors: { value: colors.slice(0, 5) }, uIntensity: { value: style.intensity }, uOpacity: { value: 0 },
        uCurve: { value: new Vector2(...(style.curve ?? [0.15, 1.3])) },
      },
      vertexShader: ribbonVertex, fragmentShader: ribbonFragment, depthTest: false, depthWrite: false, transparent: true,
      // The brightest wins: added up, the threads that meet in the eye of a storm would burn it white.
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
    });
    this.mesh = new Mesh(this.threads, this.ribbon);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Carry the threads for `dt` seconds, as seen by the camera, and show them at this opacity. */
  step(dt: number, camera: PerspectiveCamera, opacity: number) {
    const r = this.renderer, u = this.updateMat.uniforms, m = this.ribbon.uniforms;
    const target = r.getRenderTarget(), autoClear = r.autoClear;
    r.autoClear = false;
    const pass = (material: ShaderMaterial, to: WebGLRenderTarget) => {
      this.quad.material = material;
      r.setRenderTarget(to);
      r.render(this.scene, this.cam);
    };
    if (this.fresh) {
      for (const t of this.state) { r.setRenderTarget(t); r.clear(); }
      this.written.fill(-1e3);
      this.fresh = false;
    }
    const h = Math.min(dt, 1 / 20);
    this.time += h;
    camera.updateMatrixWorld();
    const eye = u.uEye.value.setFromMatrixPosition(camera.matrixWorld) as Vector3;
    u.uView.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uBack.value.copy(u.uView.value).invert();
    // Close to the ground the time-lapse slows down, or the threads would be a blur.
    u.uSpeed.value = this.style.speed * Math.min(1, Math.max(0.05, (eye.length() - 1) / 0.8));
    u.uState.value = this.state[this.cur].texture;
    u.uDt.value = h;
    u.uTime.value = this.time % 1000;
    this.cur = 1 - this.cur;
    pass(this.updateMat, this.state[this.cur]);

    // Every so often each thread leaves a point behind.
    if (this.time - this.written[this.slab] >= this.style.trail / (PAST - 1)) {
      this.slab = (this.slab + 1) % PAST;
      this.written[this.slab] = this.time;
      this.past.viewport.set(0, this.slab * ROWS, COLS, ROWS);
      this.past.scissor.copy(this.past.viewport);
      this.copyMat.uniforms.uState.value = this.state[this.cur].texture;
      pass(this.copyMat, this.past);
    }
    r.setRenderTarget(target);
    r.autoClear = autoClear;

    // As many threads as the planet's part of the screen can hold; a little denser on a phone.
    const share = Math.min(1, this.cover(eye, u.uBack.value) * (innerWidth * innerHeight / 1.6e6) ** 0.75);
    this.share += (share - this.share) * Math.min(1, dt * 3);
    this.threads.instanceCount = Math.ceil(COUNT * this.share);
    m.uShare.value = this.share + 1 / 12;
    m.uState.value = this.state[this.cur].texture;
    m.uHead.value = this.slab;
    for (let i = 0; i < PAST; i++) m.uWhen.value[i] = this.time - this.written[i];
    m.uRes.value.set(innerWidth, innerHeight);
    m.uOpacity.value = opacity;
    this.mesh.visible = opacity > 0.002;
  }

  /** The part of the screen that the planet fills, 0..1, from a grid of rays. */
  private cover(eye: Vector3, back: Matrix4): number {
    const N = 12, d = new Vector3();
    let hits = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      d.set((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1, 0.5).applyMatrix4(back).sub(eye).normalize();
      const b = eye.dot(d);
      if (b < 0 && b * b - eye.lengthSq() + 1 >= 0) hits++;
    }
    return hits / (N * N);
  }

  /** Forget the threads: the next time the field fills up anew. */
  clear() { this.fresh = true; this.mesh.visible = false; }

  dispose() {
    [...this.state, this.past].forEach((t) => t.dispose());
    this.updateMat.dispose(); this.copyMat.dispose(); this.ribbon.dispose(); this.threads.dispose();
  }
}
