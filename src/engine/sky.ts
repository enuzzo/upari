import { PIXEL } from './pixel';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, Mesh, Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, BackSide,
} from 'three';
import { noiseGLSL } from './glsl';
import { getBuffer } from './fresh';

/** Blackbody approximation, temperature (K) to linear RGB. */
function kelvin(t: number): [number, number, number] {
  t = Math.max(1000, Math.min(40000, t)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (x: number) => Math.pow(Math.max(0, Math.min(255, x)) / 255, 2.2);
  return [c(r), c(g), c(b)];
}

export async function createSky(): Promise<{ group: Group; setOpacity: (v: number, open?: number) => void }> {
  const group = new Group();
  // Without the catalogue of the stars the sky is dark, and the planet still opens.
  const buf = await getBuffer('sky/stars.bin').catch(() => new ArrayBuffer(0));
  const data = new Float32Array(buf, 0, Math.floor(buf.byteLength / 16) * 4);
  const n = data.length / 4;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  const R = 300;
  for (let i = 0; i < n; i++) {
    const ra = data[i * 4], dec = data[i * 4 + 1], mag = data[i * 4 + 2], temp = data[i * 4 + 3];
    pos.set([Math.cos(dec) * Math.cos(ra) * R, Math.sin(dec) * R, -Math.cos(dec) * Math.sin(ra) * R], i * 3);
    const [r, g, b] = kelvin(temp);
    // Mildly desaturate: real stars look whiter than pure blackbody colours.
    const l = (r + g + b) / 3;
    // The eye, and a long exposure, narrow the span between the brightest and the faintest: with the true
    // one (0.4 a magnitude) a screen shows a dozen stars and a black sky.
    const flux = Math.pow(10, -0.27 * (mag - 1.0));
    col.set([(r * 0.6 + l * 0.4) * flux, (g * 0.6 + l * 0.4) * flux, (b * 0.6 + l * 0.4) * flux], i * 3);
    size[i] = Math.max(2.2, 4.8 - mag * 0.52);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('size', new BufferAttribute(size, 1));
  const starMat = new ShaderMaterial({
    uniforms: { uOpacity: { value: 1 }, uPixelRatio: PIXEL },
    vertexShader: /* glsl */ `
      attribute vec3 color; attribute float size;
      uniform float uPixelRatio;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_Position.z = gl_Position.w * 0.99999;
        gl_PointSize = size * uPixelRatio;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        float core = exp(-r * r * 4.0) * (1.0 - smoothstep(0.85, 1.0, r));
        gl_FragColor = vec4(vColor * core * uOpacity * 3.2, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, transparent: true,
  });
  const stars = new Points(geo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -2;
  group.add(stars);

  // The Milky Way: a faint band along the galactic plane with dust lanes.
  // Galactic north pole and centre in equatorial coordinates (J2000).
  const eq = (raDeg: number, decDeg: number) => {
    const ra = raDeg * Math.PI / 180, dec = decDeg * Math.PI / 180;
    return new Vector3(Math.cos(dec) * Math.cos(ra), Math.sin(dec), -Math.cos(dec) * Math.sin(ra));
  };
  const milky = new ShaderMaterial({
    uniforms: { uPole: { value: eq(192.859, 27.128) }, uCenter: { value: eq(266.405, -28.936) }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      ${noiseGLSL}
      uniform vec3 uPole; uniform vec3 uCenter; uniform float uOpacity;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float b = asin(clamp(dot(d, uPole), -1.0, 1.0));
        float toCenter = dot(normalize(d - uPole * dot(d, uPole)), uCenter);
        float core = 0.55 + 0.45 * smoothstep(-0.2, 1.0, toCenter);
        float band = exp(-pow(b / 0.16, 2.0)) * core;
        float glow = exp(-pow(b / 0.45, 2.0)) * 0.25 * core;
        // Star clouds: broad and soft, with a grain of stars too many to tell apart. Not smoke.
        float n = fbm(d * 5.0) * 0.55 + fbm(d * 34.0) * 0.45;
        float wander = (fbm(d * 4.0 + 7.7) - 0.47) * 0.16;
        float dust = smoothstep(0.40, 0.62, fbm(d * vec3(17.0) + 3.1)) * exp(-pow((b - wander) / 0.045, 2.0));
        float clumps = smoothstep(0.30, 0.72, n) * 0.6 + 0.8 * pow(vnoise(d * 330.0), 7.0) + 0.6 * pow(vnoise(d * 610.0 + 9.0), 8.0);
        vec3 tint = mix(vec3(0.55, 0.62, 0.85), vec3(0.95, 0.88, 0.78), smoothstep(0.2, 1.0, toCenter));
        float I = (band * (0.35 + 0.9 * clumps) * (1.0 - dust * 0.85) + glow * 0.3) * 0.045;
        gl_FragColor = vec4(tint * I * uOpacity, 1.0);
      }`,
    side: BackSide, depthWrite: false, blending: AdditiveBlending, transparent: true,
  });
  const dome = new Mesh(new SphereGeometry(320, 64, 32), milky);
  dome.renderOrder = -3;
  dome.frustumCulled = false;
  group.add(dome);

  return {
    group,
    /** `open`: 0 with the Sun or a studio light in the picture, 1 in the full night, when the sky comes out. */
    setOpacity(v: number, open = 0) {
      starMat.uniforms.uOpacity.value = v * (0.45 + 1.35 * open);
      milky.uniforms.uOpacity.value = v * (0.4 + 1.7 * open);
    },
  };
}

/** Half the side of the quads of the Sun, at a distance of 150: its disc, and its glare. */
const DISC_QUAD = 3, GLARE_QUAD = 74;
const degrees = (half: number) => (Math.atan(half / 150) * 180 / Math.PI).toFixed(3);

const sunVertex = /* glsl */ `
  varying vec2 vUv; varying vec3 vWorld; varying float vRise;
  void main() {
    vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
    // How many degrees the Sun stands above the edge of the Earth, seen from the camera.
    float far = max(length(cameraPosition), 1.0001);
    vec3 down = -cameraPosition / far, to = normalize(modelMatrix[3].xyz - cameraPosition);
    vRise = degrees(acos(clamp(dot(down, to), -1.0, 1.0)) - asin(1.0 / far));
    gl_Position = projectionMatrix * viewMatrix * w; }`;

/**
 * The Sun as a camera in orbit meets it. Two things, drawn apart:
 * - its disc, far away in its true direction, hidden by the planet by an exact ray test per pixel
 *   (not by the depth buffer), so it sets behind the limb as a disc, red and flattened by the air;
 * - its glare, which is born in the lens: it falls over the dark Earth as well as the sky, is white
 *   where it burns, then gold, then ember (blue light spreads the least), and grows as the disc
 *   comes clear. It goes on top of the picture after the bloom, whose blur would make it square.
 */
export function createSun() {
  const material = (fragmentShader: string) => new ShaderMaterial({
    uniforms: {}, vertexShader: sunVertex, fragmentShader,
    blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const disc = material(/* glsl */ `
    varying vec2 vUv; varying vec3 vWorld; varying float vRise;
    void main() {
      vec2 q = (vUv - 0.5) * 2.0;
      // Closest approach of the line of sight to the centre of the Earth, in planet radii.
      vec3 d = normalize(vWorld - cameraPosition);
      float t = -dot(cameraPosition, d);
      float miss = t > 0.0 ? length(cameraPosition + d * t) : length(cameraPosition);
      float deg = length(q) * ${degrees(DISC_QUAD)};
      vec3 tint = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.9, 0.74), smoothstep(1.0, 1.03, miss));
      gl_FragColor = vec4(tint * smoothstep(0.4, 0.3, deg) * 1.25 * smoothstep(1.0, 1.004, miss), 1.0);
    }`);
  const glare = material(/* glsl */ `
    varying vec2 vUv; varying float vRise;
    float hash(float n) { return fract(sin(n * 91.7) * 4375.85); }
    void main() {
      vec2 q = (vUv - 0.5) * 2.0;
      float r = length(q), deg = r * ${degrees(GLARE_QUAD)};
      float seen = smoothstep(-0.38, 0.5, vRise);
      if (seen <= 0.0 || r >= 1.0) discard;
      float high = smoothstep(0.2, 5.0, vRise);
      // How far each colour spreads: through the thick air near the edge little but red is left.
      vec3 wide = mix(vec3(2.05, 1.12, 0.56), vec3(2.15, 1.62, 1.12), high);
      vec3 light = 7.0 * exp(-deg / (wide * 0.3)) + 0.95 * exp(-deg / wide) + 0.075 * exp(-deg / (wide * 3.2));
      // The needles a closed aperture adds around a point of light: thin, each of its own length.
      float a = atan(q.y, q.x) / 6.2831853 * 22.0 + 0.31, k = floor(a);
      float off = (fract(a) - 0.5 + (hash(k) - 0.5) * 0.45) / 22.0 * 6.2831853;
      float across = deg * abs(off), len = 1.0 + 2.6 * hash(k + 40.0) * hash(k + 7.0);
      float needle = exp(-pow(across / (0.035 + 0.012 * deg), 2.0)) * exp(-deg / len) * smoothstep(0.2, 1.0, deg);
      light += needle * mix(vec3(0.7, 0.3, 0.1), vec3(0.95, 0.78, 0.56), high) * mix(0.5, 1.0, high);
      gl_FragColor = vec4(light * seen * smoothstep(1.0, 0.55, r), 1.0);
    }`);
  // Camera-facing quads.
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  const discMesh = new Mesh(geo, disc), glareMesh = new Mesh(geo, glare);
  discMesh.renderOrder = -1;
  discMesh.scale.setScalar(DISC_QUAD); glareMesh.scale.setScalar(GLARE_QUAD);
  discMesh.frustumCulled = glareMesh.frustumCulled = false;
  const over = new Scene();
  over.add(glareMesh);
  return {
    disc: discMesh,
    /** The glare, to be drawn over the finished picture. */
    over,
    /** Degrees of the Sun above the edge of the Earth, from the camera (180 is straight overhead). */
    rise(dir: Vector3, camera: { position: Vector3 }) {
      const far = Math.max(camera.position.length(), 1.0001), rad = 180 / Math.PI;
      const down = -camera.position.dot(dir) / far;
      return (Math.acos(Math.max(-1, Math.min(1, down))) - Math.asin(1 / far)) * rad;
    },
    /** In its direction from wherever the camera is: the Sun is at infinity. */
    place(dir: Vector3, camera: { position: Vector3; quaternion: Quaternion }, visible: boolean) {
      for (const m of [discMesh, glareMesh]) {
        m.visible = visible;
        m.position.copy(dir).multiplyScalar(150).add(camera.position);
        m.quaternion.copy(camera.quaternion);
      }
    },
  };
}
