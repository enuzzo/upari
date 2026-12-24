import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, IcosahedronGeometry, Mesh, Points, Quaternion, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
  type Camera, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEG, gmst, sunDirection, vecToLonLat } from './astro';
import { noiseGLSL } from './glsl';
import type { Shot } from './camera';

// An asteroid passing by, as it really goes: its path around the Earth for three days before
// and after the closest approach, and the Moon's orbit for scale, both from JPL Horizons
// (geocentric, equatorial). They live in the frame of the stars, turned like the sky.
// The camera travels with the asteroid: the rock keeps to its path, at the point beside the camera,
// so that moving away from the Earth along the path is moving with it through the hours. Earth,
// Moon, orbit and path are to scale; the rock, metres across, is drawn as large as it takes to be
// seen, and the Moon never smaller than a few pixels, like the Earth's miniature (ring.ts).

export interface Track { start: string; stepHours: number; xyz: [number, number, number][] }

const REDUCE = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** Equatorial (x to the equinox, z north) to the scene's axes (north up). */
const scene = ([x, y, z]: [number, number, number], out = new Vector3()) => out.set(x, z, -y);

/** A smooth curve through the hours of a track, `per` points for each of its steps. */
function smooth(points: Vector3[], per: number) {
  const out: Vector3[] = [], n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(n - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const f = k / per, f2 = f * f, f3 = f2 * f;
      out.push(new Vector3()
        .addScaledVector(a, -0.5 * f3 + f2 - 0.5 * f).addScaledVector(b, 1.5 * f3 - 2.5 * f2 + 1)
        .addScaledVector(c, -1.5 * f3 + 2 * f2 + 0.5 * f).addScaledVector(d, 0.5 * f3 - 0.5 * f2));
    }
  }
  out.push(points[n - 1].clone());
  return out;
}

/** A line of light in space: a thin core of constant width on the screen in a soft halo, bright
 *  where it runs near the camera, faint where it is far. */
function thread(points: Vector3[], color: [number, number, number], opts: { halo: number; near: number; far: number; fade: number; end?: boolean; over?: number }) {
  const n = points.length;
  const pos = new Float32Array(n * 6), dir = new Float32Array(n * 6), side = new Float32Array(n * 2), along = new Float32Array(n * 2);
  const index: number[] = [], v = new Vector3();
  points.forEach((p, i) => {
    v.copy(points[Math.min(n - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
    for (const k of [0, 1]) {
      pos.set([p.x, p.y, p.z], (i * 2 + k) * 3);
      dir.set([v.x, v.y, v.z], (i * 2 + k) * 3);
      side[i * 2 + k] = k * 2 - 1;
      along[i * 2 + k] = i / Math.max(1, n - 1);
    }
    if (i < n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('dir', new BufferAttribute(dir, 3));
  geo.setAttribute('side', new BufferAttribute(side, 1));
  geo.setAttribute('along', new BufferAttribute(along, 1));
  geo.setIndex(index);
  const material = new ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 }, uPixel: { value: 0.0005 }, uHead: { value: -1 }, uRock: { value: 2 }, uLeg: { value: 1 }, uEnd: { value: 1 }, uOver: { value: opts.over ?? 0.05 }, uStone: { value: new Vector4(0, 0, 0, 1e-4) }, uFar: { value: opts.end ? 1 : 0 }, uCore: { value: opts.end ? 1.1 : 2.4 },
      uColor: { value: new Vector3(...color) }, uHalo: { value: opts.halo }, uDepth: { value: new Vector3(opts.near, opts.far, opts.fade) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 dir; attribute float side, along;
      uniform float uPixel, uHalo;
      uniform vec4 uStone;
      varying float vSide, vPx, vAlong, vDist, vStone;
      void main() {
        vec3 w = (modelMatrix * vec4(position, 1.0)).xyz, to = w - cameraPosition;
        float dist = max(length(to), 1e-4);
        vec3 s = cross(mat3(modelMatrix) * dir, to / dist);
        float l = length(s);
        s = l > 1e-4 ? s / l : vec3(0.0);
        vSide = side; vAlong = along; vDist = dist; vPx = uHalo; vStone = length(w - uStone.xyz) / max(uStone.w, 1e-4);
        gl_Position = projectionMatrix * viewMatrix * vec4(w + s * side * uHalo * uPixel * dist, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uHead, uRock, uEnd, uOver, uLeg, uFar, uCore; uniform vec3 uColor, uDepth;
      varying float vSide, vPx, vAlong, vDist, vStone;
      void main() {
        float px = abs(vSide) * vPx;
        float core = exp(-px * px * uCore), halo = exp(-px / (vPx * 0.24)) * (1.0 - smoothstep(0.6, 1.0, abs(vSide)));
        float near = exp(-vDist / uDepth.z);
        float light = mix(uDepth.y, uDepth.x, near);
        // Brighter on the side of the rock toward the Earth (uLeg: 1 when it is going away, -1 when it is coming).
        float past = smoothstep(0.004, -0.004, (vAlong - uRock) * uLeg);
        light *= mix(0.3 * smoothstep(1.5, 6.0, vStone), smoothstep(0.9, 1.5, vStone), past);
        // A glint runs along the whole path, the way the asteroid goes.
        float behind = uHead - vAlong;
        float glint = uHead < 0.0 ? 0.0 : behind > 0.0 ? exp(-behind * 26.0) : exp(behind * 400.0);
        light = light * (1.0 + 1.2 * glint) + 0.5 * glint * (0.3 + 0.7 * near);
        // The far leg goes out before the place where the pull of the Earth, which bends the path by a
        // couple of degrees, would show as a hook at the end of the perspective.
        light *= 1.0 - uFar * max(smoothstep(130.0, 250.0, vDist), smoothstep(uEnd * 0.45, uEnd, (uRock - vAlong) * uLeg));
        light *= smoothstep(0.0, uOver, vAlong) * smoothstep(1.0, 1.0 - uOver, vAlong);
        gl_FragColor = vec4(uColor * light * (core + halo * (0.1 + 0.22 * near)) * uOpacity, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, transparent: true, side: 2,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

/** A boulder in space: a lump longer than wide, broken along a few planes, with worn craters.
 *  No picture of these asteroids exists, only a point of light: the shape is an idea of one. */
function boulder() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const any = () => { const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); return new Vector3(r * Math.cos(a), z, r * Math.sin(a)); };
  const waves = Array.from({ length: 26 }, (_, i) => { const f = 1.3 + (i / 25) ** 1.4 * 9; return { k: any().multiplyScalar(f), p: rnd() * 6.283, a: 0.1 / f ** 0.95 }; });
  const cuts = Array.from({ length: 11 }, () => ({ n: any(), d: 0.76 + rnd() * 0.2 }));
  const pits = Array.from({ length: 30 }, () => { const s = 0.07 + 0.34 * rnd() ** 2.6; return { c: any(), s, h: s * 0.2 }; });
  const geo = mergeVertices(new IcosahedronGeometry(1, 56).deleteAttribute('normal').deleteAttribute('uv'), 1e-5);
  const p = geo.getAttribute('position') as BufferAttribute, v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const w of waves) r += w.a * Math.sin(v.dot(w.k) + w.p);
    // Each plane takes the edge off softly, as dust would leave it.
    for (const c of cuts) { const t = v.dot(c.n); if (t > 0.2) { const q = c.d / t, k = 0.05, h = Math.max(0, Math.min(1, 0.5 + (0.5 * (q - r)) / k)); r = q * (1 - h) + r * h - k * h * (1 - h); } }
    for (const c of pits) {
      const a = Math.acos(Math.max(-1, Math.min(1, v.dot(c.c)))) / c.s;
      if (a < 1.6) r += a < 1 ? -c.h * (1 - a * a) + c.h * 0.22 * a ** 4 : c.h * 0.22 * Math.max(0, 1 - (a - 1) / 0.6) ** 2;
    }
    p.setXYZ(i, v.x * r * 1.28, v.y * r * 0.84, v.z * r * 0.95);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The outline of a solid, softened over a pixel (the picture is drawn without multisampling). */
const rimGLSL = /* glsl */ `
  float rim(float facing) { return clamp(facing / max(fwidth(facing), 1e-4), 0.0, 1.0); }`;

const litVertex = /* glsl */ `
  varying vec3 vN, vP, vW, vO;
  void main() {
    vP = position; vO = normal; vN = mat3(modelMatrix) * normal;
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

function rockMaterial() {
  return new ShaderMaterial({
    uniforms: { uSun: { value: new Vector3(1, 0, 0) }, uOpacity: { value: 0 } },
    vertexShader: litVertex,
    fragmentShader: /* glsl */ `
      ${noiseGLSL}
      ${rimGLSL}
      uniform vec3 uSun; uniform float uOpacity;
      varying vec3 vN, vP, vW, vO;
      uniform mat4 modelMatrix;
      // Gravel and dust, three sizes of it; the finest goes where the rock is too small to show it.
      float grain(vec3 p, float fine) { return vnoise(p * 5.0) * 0.5 + vnoise(p * 11.7 + 3.0) * 0.27 + vnoise(p * 27.0 + 9.0) * 0.17 * fine; }
      void main() {
        vec3 to = normalize(cameraPosition - vW), o = normalize(vO);
        float fine = 1.0 - smoothstep(0.012, 0.03, length(fwidth(vP)));
        // The slope of the grain turns the light: it is taken on the stone itself, not on the screen.
        const vec2 E = vec2(0.012, 0.0);
        float h = grain(vP, fine);
        vec3 g = (vec3(grain(vP + E.xyy, fine), grain(vP + E.yxy, fine), grain(vP + E.yyx, fine)) - h) / E.x;
        g -= o * dot(g, o);
        vec3 n = normalize(mat3(modelMatrix) * (o - g * 0.17));
        float l = dot(n, uSun), lit = max(l, 0.0);
        float tone = fbm(vP * 2.3 + 7.0);
        vec3 stone = mix(vec3(0.22, 0.19, 0.165), vec3(0.46, 0.40, 0.335), smoothstep(0.3, 0.7, tone)) * (0.62 + 0.75 * h) * mix(1.0, 0.72 + 0.56 * vnoise(vP * 41.0), fine);
        // Rough ground lit from behind the viewer stays bright to its edge; the night side keeps
        // the light of the stars, so its outline can be read.
        float view = max(dot(n, to), 0.0);
        vec3 light = vec3(1.0, 0.95, 0.87) * lit * 1.55;
        vec3 night = vec3(0.13, 0.17, 0.25) * (0.42 + 1.1 * pow(1.0 - view, 3.0));
        gl_FragColor = vec4(stone * (light + night), uOpacity * rim(dot(normalize(vN), to)));
      }`,
    transparent: true,
  });
}

/** A camera on the way: where it is, how it is turned, and what it sees of a point (in screens,
 *  from the top left; null behind it). It looks at the Earth, as the rig does. */
function eye(at: Vector3, roll: number, view: { tan: number; aspect: number; cx: number; cy: number }) {
  const out = at.clone().normalize(), east = new Vector3(out.z, 0, -out.x).normalize(), north = new Vector3().crossVectors(out, east);
  const up = north.multiplyScalar(Math.cos(roll * DEG)).addScaledVector(east, Math.sin(roll * DEG));
  const fwd = out.clone().negate(), right = new Vector3().crossVectors(fwd, up);
  return {
    fwd, up, right,
    see(p: Vector3) {
      const d = p.clone().sub(at), z = d.dot(fwd);
      return z < 1e-3 ? null : { x: view.cx + d.dot(right) / z / view.tan / view.aspect / 2, y: view.cy - d.dot(up) / z / view.tan / 2, z };
    },
  };
}

export function createFlyby(path: Track, moon: Track) {
  const group = new Group();
  group.visible = false;
  const PER = 8;
  const way = smooth(path.xyz.map((p) => scene(p)), PER);
  const rockLine = thread(way, [1.0, 0.56, 0.2], { halo: 11, near: 1.5, far: 0.34, fade: 70, end: true });
  // One turn of the Moon (27.3 days) and two days more: it never closes quite on itself, so the end
  // fades out while the beginning fades in beside it.
  const day = 24 / moon.stepHours, turn = Math.min(moon.xyz.length, Math.round(29.3 * day) + 1), from = Math.floor((moon.xyz.length - turn) / 2);
  const orbit = thread(smooth(moon.xyz.slice(from, from + turn).map((p) => scene(p)), 6), [0.72, 0.82, 1.0], { halo: 4, near: 1.3, far: 0.16, fade: 75, over: (2 * day) / turn });
  for (const m of [orbit, rockLine]) m.material.uniforms.uRock.value = 2;

  // The Moon, where it is now, lit by the Sun.
  const moonMat = new ShaderMaterial({
    uniforms: { uSun: { value: new Vector3(1, 0, 0) }, uOpacity: { value: 0 } },
    vertexShader: litVertex,
    fragmentShader: /* glsl */ `
      ${noiseGLSL}
      ${rimGLSL}
      uniform vec3 uSun; uniform float uOpacity; varying vec3 vN, vP, vW;
      void main() {
        vec3 n = normalize(vN);
        float l = pow(max(dot(n, uSun), 0.0), 0.7), seas = smoothstep(0.42, 0.62, fbm(normalize(vP) * 2.1 + 4.0));
        gl_FragColor = vec4(vec3(0.74, 0.72, 0.68) * (1.0 - 0.5 * seas) * (0.03 + 1.15 * l), uOpacity * rim(dot(n, normalize(cameraPosition - vW))));
      }`,
    transparent: true,
  });
  // The air of the Earth, seen from so far that the planet is a marble: a faint blue light around it.
  const haloMat = new ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uSize: { value: 40 }, uDisc: { value: 0.3 }, uSun: { value: new Vector3(1, 0, 0) } },
    vertexShader: /* glsl */ `
      uniform float uSize; uniform vec3 uSun; varying vec3 vSun;
      void main() { vSun = (viewMatrix * vec4(uSun, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uDisc; varying vec3 vSun;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
        float r = length(p), off = max(r - uDisc, 0.0) / max(1.0 - uDisc, 0.01);
        // On the side of the day.
        float day = clamp(0.3 + 0.35 * vSun.z + 0.75 * dot(p / max(r, 0.01), vSun.xy), 0.0, 1.0);
        gl_FragColor = vec4(vec3(0.24, 0.5, 1.0) * (0.3 * exp(-off * 11.0) + 0.05 * exp(-off * 3.5)) * day * (1.0 - smoothstep(0.6, 1.0, r)) * uOpacity, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, transparent: true,
  });
  const halo = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3), 3)), haloMat);
  const MOON = 0.2727;
  const moonBall = new Mesh(new SphereGeometry(1, 48, 24), moonMat);
  const rockMat = rockMaterial(), rock = new Mesh(boulder(), rockMat);
  moonBall.frustumCulled = rock.frustumCulled = halo.frustumCulled = false;
  // The solids first, then the light over them where nothing hides it.
  rock.renderOrder = moonBall.renderOrder = 1;
  orbit.mesh.renderOrder = rockLine.mesh.renderOrder = halo.renderOrder = 2;
  group.add(orbit.mesh, rockLine.mesh, moonBall, rock, halo);

  const at = (track: Track, time: number) => {
    const k = (time - Date.parse(track.start)) / (track.stepHours * 3600e3);
    const i = Math.max(0, Math.min(track.xyz.length - 2, Math.floor(k))), f = Math.max(0, Math.min(1, k - i));
    const a = scene(track.xyz[i]), b = scene(track.xyz[i + 1]);
    return a.lerp(b, f);
  };
  /** The point of closest approach, in the frame of the stars. */
  let nearest = 0;
  way.forEach((p, i) => { if (p.length() < way[nearest].length()) nearest = i; });
  const closest = way[nearest];

  /** Which point of the path is beside this one (an index with its fraction). */
  const beside = (p: Vector3) => {
    // First by the hour, then among its neighbours.
    let best = 0, d = Infinity;
    const look = (i: number) => { const q = way[i].distanceToSquared(p); if (q < d) { d = q; best = i; } };
    for (let i = 0; i < way.length; i += PER) look(i);
    for (let i = Math.max(0, best - PER), end = Math.min(way.length - 1, best + PER); i <= end; i++) look(i);
    const a = way[Math.max(0, best - 1)], b = way[Math.min(way.length - 1, best + 1)];
    const ab = b.clone().sub(a), f = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return Math.max(0, best - 1) + f * (Math.min(way.length - 1, best + 1) - Math.max(0, best - 1));
  };
  const along = (i: number, out = new Vector3()) => {
    i = Math.max(0, Math.min(way.length - 1.001, i));
    const k = Math.floor(i);
    return out.copy(way[k]).lerp(way[k + 1], i - k);
  };

  // The rock stands on the path where the camera sees it at the angle from the Earth that the two shots
  // of the story ask for (on the plane of the pass), and a little wider between the two, clear of the Earth:
  // so it stays in sight all along the flight.
  type Lead = { d: number; angle: number }[];
  let lead: Lead = [], reached = 1;
  const plane = new Vector3().crossVectors(way[Math.max(0, nearest - 40 * PER)], way[Math.min(way.length - 1, nearest + 40 * PER)]);
  if (plane.lengthSq() < 1e-6) plane.set(0, 1, 0);
  plane.normalize();
  const fwd = new Vector3(), across = new Vector3(), to = new Vector3();
  const face = (c: Vector3) => { fwd.copy(c).negate().normalize(); across.crossVectors(plane, c); if (across.lengthSq() < 1e-9) across.set(1, 0, 0); across.normalize(); };
  const angleOf = (p: Vector3, c: Vector3) => { to.copy(p).sub(c); const z = to.dot(fwd); return z > 0.05 ? Math.atan2(to.dot(across), z) : null; };
  const place = (c: Vector3, l: Lead) => {
    if (l.length < 2 || c.length() < l[0].d - 3) return beside(c);
    const [a, b] = l, f = Math.max(0, Math.min(1, Math.log(c.length() / a.d) / Math.max(1e-3, Math.log(b.d / a.d)))), want = (a.angle + (b.angle - a.angle) * f) * (1 + 0.55 * Math.sin(Math.PI * f));
    face(c);
    let best = -1, d = Infinity;
    const look = (i: number) => { const t = angleOf(way[i], c); if (t !== null && Math.abs(t - want) < d) { d = Math.abs(t - want); best = i; } };
    for (let i = 0; i < way.length; i += PER) look(i);
    if (best < 0) return beside(c);
    for (let i = Math.max(0, best - PER), end = Math.min(way.length - 1, best + PER); i <= end; i++) look(i);
    // Between two points of the path, so that it glides.
    const here = angleOf(way[best], c)!;
    for (const k of [-1, 1]) {
      const next = way[best + k] ? angleOf(way[best + k], c) : null;
      if (next !== null && (want - here) * (next - here) > 0) return best + k * Math.min(1, (want - here) / (next - here));
    }
    return best;
  };
  const size = new Vector2(), eyeAt = new Vector3(), rockAt = new Vector3();
  let date = new Date(0), spin = 0, last = -1;

  /** Everything that depends on the camera, just before it is drawn. */
  const follow = (renderer: WebGLRenderer, _s: unknown, camera: Camera) => {
    const cam = camera as PerspectiveCamera;
    renderer.getSize(size);
    const pixel = (2 * Math.tan((cam.fov * DEG) / 2)) / Math.max(1, size.y);
    rockLine.material.uniforms.uPixel.value = orbit.material.uniforms.uPixel.value = pixel;
    eyeAt.copy(cam.position);
    group.worldToLocal(eyeAt);
    // The Earth's light, about three times as wide as the Earth.
    const away = Math.max(1, eyeAt.length()), disc = 1 / (away * pixel), wideness = Math.max(26, disc * 3.2);
    haloMat.uniforms.uSize.value = wideness * 2 * renderer.getPixelRatio();
    haloMat.uniforms.uDisc.value = Math.min(0.9, disc / wideness);
    haloMat.uniforms.uOpacity.value = moonMat.uniforms.uOpacity.value * Math.min(1, Math.max(0, (away - 25) / 60));
    // The Moon.
    moonBall.scale.setScalar(Math.max(MOON, 7.5 * pixel * moonBall.position.distanceTo(eyeAt)));
    moonBall.updateMatrixWorld(true);
    // The asteroid.
    const i = place(eyeAt, lead);
    along(i, rockAt);
    rockLine.material.uniforms.uRock.value = i / (way.length - 1);
    // The path is whole beside the Earth; from afar it goes out at the closest point.
    const done = Math.min(1, Math.abs(i - nearest) / reached);
    rockLine.material.uniforms.uEnd.value = Math.abs(i - nearest) / (way.length - 1) + 0.6 * (1 - done) + 0.001;
    const d = rockAt.distanceTo(eyeAt);
    rock.position.copy(rockAt);
    // About as large on the screen wherever the camera flies beside it, a grain when it is left behind.
    rock.scale.setScalar(Math.max(0.02, Math.min(d, 45) * pixel * Math.min(size.x, size.y) * 0.105));
    rock.rotation.set(0.5 + spin * 0.6, spin, 0.3);
    rock.updateMatrixWorld(true);
    rockLine.material.uniforms.uStone.value.set(rock.matrixWorld.elements[12], rock.matrixWorld.elements[13], rock.matrixWorld.elements[14], rock.scale.x);
  };
  for (const m of [orbit.mesh, rockLine.mesh, moonBall, rock, halo]) m.onBeforeRender = follow;

  const turned = (v: Vector3) => v.clone().applyAxisAngle(new Vector3(0, 1, 0), -gmst(date));

  /**
   * The two shots of the story: beside the asteroid at its closest, the Earth beyond it; then
   * farther along its path, looking back, with the whole orbit of the Moon. Every asteroid comes
   * from its own side and the Moon is somewhere else each night: the way the camera is turned
   * and its distance are those that keep the Moon and its name clear of the words and the edges.
   */
  function shots(now: Date, camera: PerspectiveCamera, portrait: boolean, shift: { near: number; wide: number }) {
    date = now;
    const tan = Math.tan((camera.fov * DEG) / 2), aspect = camera.aspect;
    const view = (s: number) => ({ tan, aspect, cx: portrait ? 0.5 : 0.5 + s, cy: portrait ? 0.5 - Math.abs(s) * 1.25 : 0.5 });
    const moonAt = at(moon, now.getTime());
    // The Sun, in the frame of the stars, and how much the Moon's orbit is seen from above.
    const sun = sunDirection(now).applyAxisAngle(new Vector3(0, 1, 0), gmst(now));
    const pole = scene(moon.xyz[0]).cross(scene(moon.xyz[Math.min(moon.xyz.length - 1, Math.round((7 * 24) / moon.stepHours))])).normalize();
    // Where the camera has to be for the rock to be seen at this place of the screen, this far.
    const stand = (r: Vector3, x: number, y: number, far: number, roll: number, v: ReturnType<typeof view>) => {
      const c = r.clone().setLength(r.length() + far);
      for (let k = 0; k < 12; k++) {
        const e = eye(c, roll, v);
        c.copy(r).addScaledVector(e.fwd, -far).addScaledVector(e.right, -(x - v.cx) * 2 * tan * aspect * far).addScaledVector(e.up, (y - v.cy) * 2 * tan * far);
      }
      return c;
    };
    const free = portrait ? { x0: 0.05, x1: 0.95, y0: 0.1, y1: 0.5 } : { x0: 0.04, x1: 0.96, y0: 0.12, y1: 0.82 };
    // How far outside the free part of the screen a label at this point would be.
    const out = (p: { x: number; y: number } | null, w: number) => {
      if (!p) return 3;
      const left = p.x + w > free.x1;
      const x0 = left ? p.x - w : p.x, x1 = left ? p.x : p.x + w;
      let o = Math.max(0, free.x0 - x0) + Math.max(0, x1 - free.x1) + Math.max(0, free.y0 - p.y) + Math.max(0, p.y + 0.05 - free.y1);
      if (!portrait && p.y > 0.32) o += Math.max(0, 0.4 - x0);
      return o;
    };
    const wide = view(shift.wide), near = view(shift.near);
    const gap = (a: { x: number; y: number } | null, bx: number, by: number, min: number) => (a ? Math.max(0, min - Math.hypot((a.x - bx) * aspect, a.y - by)) * 4 : 0);
    type View = { cost: number; c: Vector3; roll: number; i: number; leg: number };
    const wides: View[] = [], nears: View[] = [];
    for (const leg of [1, -1]) for (const f of [130, 145, 160, 180, 205]) {
      const far = Math.max(f, closest.length() * (0.9 + f / 400));
      let i = nearest;
      while (i > 1 && i < way.length - 2 && way[i].length() < far) i += leg;
      for (const [x, y] of portrait ? [[0.24, 0.19], [0.76, 0.19], [0.76, 0.43], [0.24, 0.43]] : [[0.82, 0.66], [0.82, 0.32], [0.5, 0.29]]) for (let roll = -180; roll < 180; roll += 15) {
        const c = stand(way[i], x, y, 11, roll, wide), e = eye(c, roll, wide), m = e.see(moonAt), t = e.see(closest);
        // The Moon in sight, and if possible the closest point; one clear of the other, of the rock and of the Earth.
        // The path in sight, clear of the Earth and of the Moon's name.
        const name = m && { x: m.x + (m.x + (portrait ? 0.42 : 0.17) > free.x1 ? -1 : 1) * (portrait ? 0.28 : 0.09), y: m.y + 0.02 };
        let line = 0;
        for (let h = 4; h < 40; h += 2) { const p = e.see(way[Math.max(0, Math.min(way.length - 1, i - leg * h * PER))]); line = Math.max(line, gap(p, wide.cx, wide.cy, 0.09), name ? gap(p, name.x, name.y, 0.08) * 0.5 : 0); }
        // The Sun behind the camera and to one side, so that rock, Earth and Moon have their light; the orbit
        // of the Moon open; the path crossing the picture and not running away from the eye.
        const lit = -e.fwd.dot(sun), open = Math.abs(e.fwd.dot(pole)), run = way[Math.min(way.length - 1, i + PER)].clone().sub(way[Math.max(0, i - PER)]).normalize();
        const light = Math.max(0, 0.25 - lit) * 4 + Math.max(0, lit - 0.8) * 2 + Math.max(0, 0.3 - open) * 5 + Math.max(0, Math.abs(run.dot(e.fwd)) - 0.96) * 30;
        wides.push({ c, roll, i, leg, cost: light + (leg < 0 ? 0.3 : 0) + line + out(m, portrait ? 0.42 : 0.17) * 5 + out(t, 0.02) * 1.5 + far / 400 + gap(m, x, y, 0.24) + gap(m, wide.cx, wide.cy, 0.12) + gap(t, wide.cx, wide.cy, 0.14) });
      }
    }
    for (const [x, y] of portrait ? [[0.7, 0.42], [0.3, 0.42], [0.3, 0.2], [0.7, 0.2]] : [[0.8, 0.62], [0.8, 0.34]]) for (let roll = -180; roll < 180; roll += 15) {
      const c = stand(closest, x, y, 4, roll, near), b = eye(c, roll, near).see(way[Math.max(0, nearest - PER)]);
      const slope = b ? Math.atan2(b.y - y, (b.x - x) * aspect) : 0;
      // The path leaves the frame slantwise, clear of the Earth.
      const miss = Math.abs((near.cx - x) * aspect * Math.sin(slope) - (near.cy - y) * Math.cos(slope));
      nears.push({ c, roll, i: nearest, leg: 1, cost: 0.5 * Math.abs(Math.cos(2 * slope)) + Math.max(0, 0.13 - miss) * 12 });
    }
    // The pair whose flight is the smoothest: little turning, and the rock in sight all the way,
    // off the words and off the Earth.
    wides.sort((a, b) => a.cost - b.cost);
    let best = { cost: Infinity, near: nears[0], wide: wides[0] };
    const lean = (v: View): Lead[number] => { face(v.c); return { d: v.c.length(), angle: angleOf(way[v.i], v.c) ?? 0 }; };
    const leans = nears.map(lean), q = new Quaternion(), axis = new Vector3();
    for (const w of wides.slice(0, 24)) {
      const by = lean(w), wd = w.c.length(), wu = w.c.clone().divideScalar(wd);
      nears.forEach((n, k) => {
        const turnBy = ((w.roll - n.roll + 540) % 360) - 180, nd = n.c.length(), nu = n.c.clone().divideScalar(nd);
        let cost = w.cost + n.cost + Math.abs(turnBy) / 90;
        if (cost >= best.cost) return;
        const l: Lead = [leans[k], by], ang = Math.acos(Math.max(-1, Math.min(1, nu.dot(wu))));
        axis.crossVectors(nu, wu);
        if (axis.lengthSq() < 1e-10) return;
        axis.normalize();
        for (const f of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
          const c = nu.clone().applyQuaternion(q.setFromAxisAngle(axis, ang * f)).multiplyScalar(nd * (wd / nd) ** f);
          const s = eye(c, n.roll + turnBy * f, near).see(along(place(c, l)));
          if (!s) { cost += 4; continue; }
          cost += (Math.max(0, 0.06 - s.x) + Math.max(0, s.x - 0.94) + Math.max(0, 0.16 - s.y) + Math.max(0, s.y - free.y1)) * 2 + gap(s, near.cx, near.cy, 0.2) * 0.4;
          if (!portrait && s.y > 0.28) cost += Math.max(0, 0.46 - s.x) * 4;
        }
        if (cost < best.cost) best = { cost, near: n, wide: w };
      });
    }
    const first = best.near, last = best.wide;
    lead = [lean(first), lean(last)];
    reached = Math.max(1, Math.abs(last.i - nearest));
    rockLine.material.uniforms.uLeg.value = last.leg;
    const shot = (c: Vector3, roll: number): Required<Pick<Shot, 'lon' | 'lat' | 'dist' | 'heading' | 'tilt'>> => ({ ...vecToLonLat(turned(c)), dist: c.length() - 1, tilt: 0, heading: roll });
    // The name stands clear of the rock: over or under it, away from the Earth; beside it on a phone.
    const e = eye(first.c, first.roll, near), seen = e.see(closest)!, reach = 0.105 * 1.5 * 2 * tan * Math.min(aspect, 1) * seen.z;
    const edge = closest.clone().addScaledVector(portrait ? e.right : e.up, (portrait ? seen.x < 0.5 : seen.y < near.cy) ? reach : -reach);
    return { near: shot(first.c, first.roll), wide: shot(last.c, last.roll), name: turned(edge), moon: turned(moonAt) };
  }

  return {
    group,
    /** Points in the Earth-fixed frame (for labels): the Moon now, the closest approach; and the shots. */
    fixed(now: Date) {
      date = now;
      return { moon: turned(at(moon, now.getTime())), closest: turned(closest), shots: shots.bind(null, now) };
    },
    update(now: Date, sun: Vector3, opacity: number, clock: number) {
      group.visible = opacity > 0.003;
      if (!group.visible) { last = -1; return; }
      date = now;
      group.rotation.y = -gmst(now);
      group.updateMatrixWorld(true);
      moonBall.position.copy(at(moon, now.getTime()));
      // Normals are taken to the scene's frame in the shader: the Sun as the globe has it.
      for (const m of [moonMat, rockMat, haloMat]) m.uniforms.uSun.value.copy(sun);
      for (const m of [moonMat, rockMat, orbit.material, rockLine.material]) m.uniforms.uOpacity.value = opacity;
      // The six days of the pass run along the path in a few seconds, then again.
      rockLine.material.uniforms.uHead.value = clock * 1.15 - 0.05;
      // It tumbles slowly, as most of them do; slower still for who asks for less motion.
      if (last >= 0) spin += ((clock - last + 1) % 1) * 20 * 0.09 * (REDUCE?.matches ? 0.25 : 1);
      last = clock;
    },
  };
}
