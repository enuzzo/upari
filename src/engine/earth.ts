import {
  DataTexture, Mesh, ShaderMaterial, SphereGeometry, Texture, Vector2, Vector3, Vector4, RGBAFormat, LinearFilter,
} from 'three';
import { atmosphereGLSL, bicubicGLSL, noiseGLSL } from './glsl';

const blank = (() => {
  const t = new DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1, RGBAFormat);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
})();

/** Height in km from the relief texture (signed square root; 0.502 is sea level). */
export const heightGLSL = /* glsl */ `
float decodeHeight(float e) {
  float s = (e * 255.0 - 128.0);
  return s >= 0.0 ? pow(s / 127.0, 2.0) * 8.8 : -pow(-s / 128.0, 2.0) * 11.0; // km
}
`;

/** How far a point of the sphere is pushed out: the relief exaggerated, or its country's number. */
export const liftGLSL = /* glsl */ `
${heightGLSL}
uniform sampler2D uRelief;
uniform float uExag;         // vertical exaggeration (times), 0: a smooth sphere
uniform sampler2D uAtlasId;
uniform sampler2D uAtlasValues;
uniform float uAtlasLift;    // height of the tallest country, planet radii (0: flat)
uniform float uAtlasYear;
uniform float uAtlasYears;
uniform vec3 uAtlasRange;
int slotAt(ivec2 p, ivec2 size) {
  vec4 id = texelFetch(uAtlasId, clamp(p, ivec2(0), size - 1), 0);
  return id.g > 0.98 ? int(id.r * 255.0 + 0.5) : -1; // -1: a border, ask the neighbours
}
float slotLift(ivec2 p, ivec2 size) {
  int slot = slotAt(p, size);
  for (int k = 0; k < 4 && slot < 0; k++) {
    ivec2 d = k == 0 ? ivec2(4, 0) : k == 1 ? ivec2(-4, 0) : k == 2 ? ivec2(0, 4) : ivec2(0, -4);
    slot = slotAt(p + d, size);
  }
  if (slot <= 0) return 0.0;
  int y0 = int(floor(uAtlasYear)), y1 = min(y0 + 1, int(uAtlasYears) - 1);
  vec2 v0 = texelFetch(uAtlasValues, ivec2(slot, y0), 0).rg, v1 = texelFetch(uAtlasValues, ivec2(slot, y1), 0).rg;
  float span = max(uAtlasRange.y - uAtlasRange.x, 1e-4);
  float a = v0.g > 0.5 ? pow(clamp((v0.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z) : 0.0;
  float b = v1.g > 0.5 ? pow(clamp((v1.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z) : 0.0;
  return 0.03 + mix(a, b, fract(uAtlasYear));
}
float atlasH = 0.0; // the country's share of the lift at this vertex: 0 at sea, about 1 at the top of the scale
float liftAt(vec2 uv) {
  float lift = 0.0;
  if (uExag > 0.0) lift += decodeHeight(textureLod(uRelief, uv, 3.0).r) * uExag / 6371.0;
  if (uAtlasLift > 0.0) {
    // A country's number, softened over about half a degree (one step of the mesh) so that
    // coasts and borders are clean bevelled walls instead of saw teeth.
    ivec2 size = textureSize(uAtlasId, 0), p = ivec2(uv * vec2(size));
    float h = slotLift(p, size) * 4.0
      + (slotLift(p + ivec2(6, 0), size) + slotLift(p - ivec2(6, 0), size) + slotLift(p + ivec2(0, 6), size) + slotLift(p - ivec2(0, 6), size)) * 2.0
      + slotLift(p + ivec2(4, 4), size) + slotLift(p + ivec2(-4, 4), size) + slotLift(p + ivec2(4, -4), size) + slotLift(p - ivec2(4, 4), size);
    atlasH = h / 16.0;
    lift += atlasH * uAtlasLift;
  }
  return lift;
}
`;

export const earthVertex = /* glsl */ `
${liftGLSL}
varying vec3 vPos;
varying vec2 vUv;
varying float vAtlasH;
void main() {
  vUv = uv;
  vec3 p = position;
  if (uExag > 0.0 || uAtlasLift > 0.0) p *= 1.0 + liftAt(uv);
  vAtlasH = atlasH;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const earthFragment = /* glsl */ `
precision highp float;
${atmosphereGLSL}
${bicubicGLSL}
${noiseGLSL}

uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform sampler2D uRelief;
uniform sampler2D uWind;
uniform vec2 uReliefSize;
uniform vec3 uSun;
uniform float uSunPower;
uniform float uAtmoPower;
uniform float uHaze;
uniform float uGlint;
uniform float uGlintWaves;
uniform float uTime;
uniform float uCloudOpacity;
uniform float uCloudFlow;
uniform float uCloudDetail; // 0 from afar, 1 close to the ground
uniform float uNightGain;
uniform float uReliefGain;
uniform float uBaseDim;
uniform float uBaseDesat;

uniform sampler2D uData;
uniform sampler2D uData2;
uniform sampler2D uPalette;
uniform vec2 uDataSize;
uniform float uDataBlend;
uniform sampler2D uConf;   // coverage, when a series keeps it apart from the value
uniform sampler2D uConf2;
uniform float uDataSplit;
uniform float uDataMix;
uniform vec4 uDataStyle; // x: lit, y: glow, z: mask (0 any, 1 ocean, 2 land), w: above clouds
uniform vec2 uDataRange;
uniform float uDataFx;   // 1: rain, drawn as falling streaks; 2: forest loss, year by year; 3: aurora, only in the dark; 4: heat in the water; 5: dust in the wind; 6: a map whose edges fade; 7: ice; 8: snow
uniform float uLossYear; // forest loss: years since 2000 on screen, fractional

// Atlas: countries coloured by a statistic, year by year.
uniform sampler2D uAtlasId;      // red: country slot; green 0 on borders
uniform sampler2D uAtlasValues;  // x: slot, y: year; red value, green 1 where there is one
uniform sampler2D uAtlasPalette;
uniform float uAtlasMix;
uniform float uAtlasYear;        // years since the first, fractional between two years
uniform float uAtlasYear2;       // the other year, right of the comparison line
uniform float uSplit;            // comparison line, drawing-buffer x (negative: no comparison)
uniform float uAtlasYears;
uniform vec3 uAtlasRange;        // min, max, curve
uniform float uAtlasHover;
uniform float uAtlasFill;


uniform float uAirglow;  // the faint light of the night air
uniform vec4 uMoon;      // xyz: direction, w: moonlight at the ground
uniform vec4 uPin;       // xyz: direction, w: intensity
uniform float uPinScale; // shrinks the pulse as the camera comes down
uniform vec3 uPinColor;

#ifdef TILE
uniform sampler2D uTile;
uniform float uTileMix;   // Blue Marble → Sentinel-2, by altitude
uniform float uTileAlpha; // fade over the parent tile
uniform vec4 uTileEdge;   // mip bias towards coarser neighbours: west, east, south, north
varying vec2 vTileUv;
#endif

varying vec3 vPos;
varying vec2 vUv;

${heightGLSL}
uniform float uHypso;      // 0..1: the land and the sea floor coloured by height, the water gone
uniform float uBlueprint;  // 0..1: the planet as a drawing: coasts, contours and the grid
uniform float uAtlasLift;
uniform float uAtlasGlass; // 0..1: the sea turns to dark glass under the raised countries (see blocks.ts)
#ifdef TILE
#define vAtlasH 0.0
#else
varying float vAtlasH;
#endif
// The height of the country under a texel of the atlas, as the vertices raise it: 0 at sea,
// -1 on a border line.
float prismAt(ivec2 p, ivec2 size) {
  vec4 id = texelFetch(uAtlasId, clamp(p, ivec2(0), size - 1), 0);
  if (id.g < 0.98) return -1.0;
  int slot = int(id.r * 255.0 + 0.5);
  if (slot <= 0) return 0.0;
  int y0 = int(floor(uAtlasYear)), y1 = min(y0 + 1, int(uAtlasYears) - 1);
  vec2 v0 = texelFetch(uAtlasValues, ivec2(slot, y0), 0).rg, v1 = texelFetch(uAtlasValues, ivec2(slot, y1), 0).rg;
  float span = max(uAtlasRange.y - uAtlasRange.x, 1e-4);
  float a = v0.g > 0.5 ? pow(clamp((v0.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z) : 0.0;
  float b = v1.g > 0.5 ? pow(clamp((v1.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z) : 0.0;
  return 0.03 + mix(a, b, fract(uAtlasYear));
}

// Height as colour: the sea floor from the pale shelf to the trenches, the land from the
// plains to the ice of the highest ranges.
vec3 hypsoColor(float km, float land) {
  vec3 sea = mix(vec3(0.20, 0.52, 0.58), vec3(0.07, 0.30, 0.46), smoothstep(0.0, 0.25, -km));
  sea = mix(sea, vec3(0.03, 0.13, 0.30), smoothstep(0.2, 3.2, -km));
  sea = mix(sea, vec3(0.012, 0.045, 0.15), smoothstep(3.0, 5.6, -km));
  sea = mix(sea, vec3(0.03, 0.01, 0.07), smoothstep(5.6, 9.5, -km));
  vec3 gnd = mix(vec3(0.13, 0.22, 0.11), vec3(0.33, 0.35, 0.17), smoothstep(0.0, 0.5, km));
  gnd = mix(gnd, vec3(0.52, 0.40, 0.21), smoothstep(0.4, 1.5, km));
  gnd = mix(gnd, vec3(0.44, 0.27, 0.17), smoothstep(1.4, 3.2, km));
  gnd = mix(gnd, vec3(0.74, 0.70, 0.66), smoothstep(3.2, 5.2, km));
  gnd = mix(gnd, vec3(0.97), smoothstep(5.0, 7.0, km));
  return mix(sea, gnd, land);
}
/** A line of constant value, about a pixel and a half wide whatever the zoom. */
float isoline(float v) {
  float w = max(fwidth(v), 1e-6);
  return (1.0 - smoothstep(0.0, 1.4, abs(fract(v - 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.25, 0.7, w));
}

// Slanted dashes that slide along themselves: the map sign for rain. Their size is
// held at a few pixels on screen, blending two octaves so zooming never pops.
float rainDashes(vec2 km, float t) {
  float pxKm = max(length(fwidth(vPos)) * 6371.0, 1e-3);
  float level = log2(pxKm * 14.0);
  float l0 = floor(level);
  float s = 0.0;
  for (int k = 0; k < 2; k++) {
    float period = exp2(l0 + float(k));
    vec2 q = mat2(0.906, -0.423, 0.423, 0.906) * km / period;
    float col = floor(q.x);
    float line = 1.0 - smoothstep(0.06, 0.2, abs(fract(q.x) - 0.5));
    float y = fract(q.y * 0.3 + fract(sin(col * 91.7) * 4375.85) * 7.0 + t);
    float dash = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.42, 0.58, y));
    s += line * dash * (k == 0 ? 1.0 - fract(level) : fract(level));
  }
  return s;
}

// Value noise with each octave rotated, so no grid shows through in cloud edges.
float cloudFbm(vec3 p) {
  const mat3 R = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = R * p * 2.07; a *= 0.5; }
  return s / 0.9375;
}

vec3 desaturate(vec3 c, float k) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(c, vec3(l), k);
}

void main() {
  vec3 N = normalize(vPos);
  vec3 L = normalize(uSun);
  vec3 V = normalize(cameraPosition - vPos);
  vec2 uv = vUv;
  float lat = asin(clamp(N.y, -1.0, 1.0));
  float cosLat = max(cos(lat), 0.02);
  vec3 east = normalize(vec3(N.z, 0.0, -N.x) + vec3(1e-6, 0.0, 0.0));
  vec3 north = cross(N, east);

  // ---- Relief: normals from the elevation model, grazing light reveals mountains.
  vec2 texel = 1.0 / uReliefSize;
  float hc = texture(uRelief, uv).r;
  float hE = decodeHeight(texture(uRelief, uv + vec2(texel.x, 0.0)).r);
  float hW = decodeHeight(texture(uRelief, uv - vec2(texel.x, 0.0)).r);
  float hN = decodeHeight(texture(uRelief, uv + vec2(0.0, texel.y)).r);
  float hS = decodeHeight(texture(uRelief, uv - vec2(0.0, texel.y)).r);
  float kmX = 2.0 * PI * 6371.0 * texel.x * cosLat, kmY = PI * 6371.0 * texel.y;
  // At the poles a texel is a needle: its slope from west to east is noise, drawn as spokes.
  float poleFade = smoothstep(0.05, 0.25, cosLat);
  float land = smoothstep(0.500, 0.507, hc);
  // With the water gone (or drawn as lines) the sea floor has its relief too.
  float bare = max(uHypso, uBlueprint);
  vec2 slope = vec2((hE - hW) * poleFade / (2.0 * kmX), (hN - hS) / (2.0 * kmY)) * uReliefGain * max(land, bare * 0.55);
  vec3 n = normalize(N - slope.x * east - slope.y * north);

  // ---- Albedo.
  vec3 albedo = texture(uDay, uv).rgb;
  albedo = pow(albedo, vec3(2.2)); // to linear
#ifdef TILE
  // Next to a coarser tile, blur towards its resolution so the seam disappears.
  vec2 tu = vTileUv;
  float bias = max(max(uTileEdge.x * (1.0 - smoothstep(0.0, 0.3, tu.x)), uTileEdge.y * (1.0 - smoothstep(0.0, 0.3, 1.0 - tu.x))),
                   max(uTileEdge.z * (1.0 - smoothstep(0.0, 0.3, tu.y)), uTileEdge.w * (1.0 - smoothstep(0.0, 0.3, 1.0 - tu.y))));
  vec3 s2 = pow(texture(uTile, tu, bias).rgb, vec3(2.2));
  // Sentinel-2 cloudless graded to Blue Marble (per-channel quantile fit on land), so the hand-over has no colour jump.
  vec3 tileC = vec3(0.55, 0.47, 0.86) * pow(max(s2 - vec3(0.005, 0.0175, 0.02), 0.0), vec3(0.82, 0.76, 1.2));
  albedo = mix(albedo, tileC, uTileMix);
  // Sentinel-2 knows the coastline better than the 5 km relief: dark, blue-dominant pixels are water.
  float tileWater = smoothstep(0.004, 0.016, s2.b - max(s2.r, s2.g)) * (1.0 - smoothstep(0.08, 0.16, s2.b));
  land = mix(land, min(land, 1.0 - tileWater), uTileMix);
#endif
  float depth = clamp((0.502 - hc) / 0.502, 0.0, 1.0);
  float shelf = (1.0 - smoothstep(0.0, 0.16, depth)) * (1.0 - land);
#ifdef TILE
  shelf *= 1.0 - uTileMix; // Sentinel-2 shows the real shallows
#endif
  albedo = mix(albedo, albedo * vec3(0.7, 1.35, 1.45) + vec3(0.0, 0.012, 0.018), shelf * 0.75);
  float heightKm = decodeHeight(hc);
  if (uHypso > 0.001) {
    vec3 hy = hypsoColor(heightKm, land);
    // A faint line every kilometre of height, every two of depth.
    hy *= 1.0 - 0.22 * isoline(heightKm / (land > 0.5 ? 1.0 : 2.0));
    albedo = mix(albedo, hy, uHypso);
  }
  albedo = desaturate(albedo, uBaseDesat) * (1.0 - uBaseDim);

  // ---- Clouds, advected by today's winds (two-phase flow map).
  vec2 w = (texture(uWind, uv).rg - 0.5) * 2.0 * 40.0; // m/s
  vec2 flow = vec2(w.x / (2.0 * PI * 6371000.0 * cosLat), w.y / (PI * 6371000.0)) * 2400.0 * uCloudFlow;
  float period = 24.0;
  float ph0 = fract(uTime / period), ph1 = fract(uTime / period + 0.5);
  float wgt = 1.0 - abs(1.0 - 2.0 * ph0);
  // The clouds float about 10 km up: seen at a slant they are not over the ground point but
  // where the line of sight crosses their height. Close to the planet they shift against the
  // ground and their shadows fall beside them; from afar nothing changes.
  vec2 lift = vec2(0.0);
  {
    vec3 C = cameraPosition, d = normalize(vPos - C);
    float b = dot(C, d), R = 1.0 + 10.0 / 6371.0;
    float disc = b * b - (dot(C, C) - R * R);
    if (disc > 0.0) {
      vec3 Q = normalize(C + d * (-b - sqrt(disc)));
      vec2 q = vec2(atan(-Q.z, Q.x) / (2.0 * PI) + 0.5, asin(clamp(Q.y, -1.0, 1.0)) / PI + 0.5);
      lift = vec2(fract(q.x - uv.x + 0.5) - 0.5, q.y - uv.y);
      lift *= step(length(lift), 0.02); // only the slant of a nearby view
    }
  }
  vec2 uv0 = uv - flow * ph0 * period + lift, uv1 = uv - flow * ph1 * period + lift;
  float c0 = texture(uClouds, uv0).r;
  float c1 = texture(uClouds, uv1).r;
  float cloudBase = mix(c1, c0, wgt);
  float cloud = cloudBase;
  vec2 shadowShift = vec2(dot(L, east) / (2.0 * PI * cosLat), dot(L, north) / PI) * 0.0035;
  float cloudShade = 1.0;
  if (uCloudDetail > 0.001 && uCloudOpacity > 0.001 && cloudBase > 0.02) {
    // The cloud map has 5 km pixels. Close up, break the edges into cumulus-like texture
    // (moving with the clouds) where there already is cloud, without adding any.
    // Noise on the sphere itself (features of about 5 km), carried along by the cloud drift.
    vec2 a0 = vec2((uv0.x - 0.5) * 2.0 * PI, (uv0.y - 0.5) * PI), a1 = vec2((uv1.x - 0.5) * 2.0 * PI, (uv1.y - 0.5) * PI);
    vec3 p0 = vec3(cos(a0.y) * cos(a0.x), sin(a0.y), -cos(a0.y) * sin(a0.x)) * 1274.0;
    vec3 p1 = vec3(cos(a1.y) * cos(a1.x), sin(a1.y), -cos(a1.y) * sin(a1.x)) * 1274.0;
    float d = wgt > 0.97 ? cloudFbm(p0) : wgt < 0.03 ? cloudFbm(p1 + 17.0) : mix(cloudFbm(p1 + 17.0), cloudFbm(p0), wgt);
    // Erode only: gaps open inside thin and broken cloud, solid decks stay solid, clear sky stays clear.
    float body = smoothstep(0.12, 0.45, cloudBase) * (1.0 - smoothstep(0.7, 0.98, cloudBase));
    cloud = cloudBase * (1.0 - smoothstep(0.36, 0.72, 1.0 - d) * 0.55 * body * uCloudDetail);
    // Sides turned away from the Sun fall into their own shadow.
    float toSun = mix(texture(uClouds, uv1 + shadowShift * 0.35).r, texture(uClouds, uv0 + shadowShift * 0.35).r, wgt);
    cloudShade = 1.0 - 0.45 * clamp((toSun - cloudBase) * 4.0, 0.0, 1.0) * uCloudDetail;
  }
  // Relief of the cloud tops from the gradient of their density: slopes facing the Sun light
  // up, the lee side falls into shade. It shows most near the terminator, as in photographs.
  vec2 ct = vec2(1.6 / 8192.0, 1.6 / 4096.0);
  float gx = texture(uClouds, uv0 + vec2(ct.x, 0.0)).r - texture(uClouds, uv0 - vec2(ct.x, 0.0)).r;
  float gy = texture(uClouds, uv0 + vec2(0.0, ct.y)).r - texture(uClouds, uv0 - vec2(0.0, ct.y)).r;
  vec3 cn = normalize(N - (gx * east + gy * north) * 2.2);
  float cloudRelief = clamp(1.0 + (dot(cn, L) - dot(N, L)) * 2.8, 0.5, 1.35);
  // Thick decks are brighter than thin veils.
  float cloudAlbedo = mix(0.46, 0.66, smoothstep(0.25, 0.95, cloudBase));
  // Thin haze in a 5 km map reads as fog from close by: let it clear as the camera comes down.
  cloud = smoothstep(0.08 + 0.2 * uCloudDetail, 0.95, cloud) * uCloudOpacity;
  // The shadow on the ground: the cloud above this point, displaced along the Sun's direction.
  float cloudShadow = smoothstep(0.08, 0.95, texture(uClouds, uv0 - lift + shadowShift).r) * uCloudOpacity;

  // ---- Sunlight at the ground, reddened near the terminator by the atmosphere.
  vec3 sunT = sunTransmittance(N * 1.0005, L);
  float nl = max(dot(n, L), 0.0);
  float NL = dot(N, L);
  vec3 sky = vec3(0.03, 0.06, 0.12) * smoothstep(-0.25, 0.3, NL) + vec3(0.004, 0.006, 0.011);
  // Twilight: past the terminator the sky still lights the ground, warm at first, then blue.
  float below = max(-NL, 0.0);
  sky += mix(vec3(0.15, 0.085, 0.06), vec3(0.025, 0.04, 0.10), smoothstep(0.0, 0.07, below)) * exp(-pow((NL + 0.012) / 0.055, 2.0)) * 0.8; // smooth: a cusp here draws a crease along the terminator
  // Moonlight, from the real Moon and its phase; drawn cool, as the eye sees the night.
  float night = smoothstep(0.06, -0.12, NL);
  vec3 moonC = vec3(0.62, 0.74, 1.0) * uMoon.w * night;
  // Without the Sun the clouds still show, grey-blue, by the light of the stars and of the air itself.
  sky += vec3(0.42, 0.55, 0.80) * uAirglow * 1.8 * night;
  vec3 surface = albedo * (sunT * nl * (1.0 - cloudShadow * 0.55) * uSunPower + sky + moonC * max(dot(n, uMoon.xyz), 0.0) * (1.0 - cloudShadow * 0.5));

  // Ocean glint.
  vec3 H = normalize(L + V);
  // Clamped on both sides: straight under the camera dot(N, V) rounds to a hair above 1, and pow() of a
  // negative number is not a number. The glow then spread that one pixel into a black square (until 1.7.2).
  float grazing = clamp(1.0 - dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(grazing, 5.0);
  // The Sun on the water: a small hot heart in a wide sheet of light, uneven as the sea is, with its
  // slicks and its streams. An even disc is a grey ball, not a sea.
  float nh = max(dot(N, H), 0.0);
  float glint = pow(nh, 420.0) * 0.55 + pow(nh, 70.0) * 0.13 + pow(nh, 16.0) * 0.012;
  if (glint * uGlint > 0.004) {
    float streams = fbm(vec3(N.x * 14.0, N.y * 34.0, N.z * 14.0) + fbm(N * 9.0) * 2.2);
    glint *= 0.35 + 1.5 * smoothstep(0.25, 0.75, streams);
  }
  // Seen from near the ground the glint fills the sea: let waves break it up, as in photographs from orbit.
  // The pattern runs downwind with today's wind, a little faster where it blows harder.
  if (glint * uGlint > 0.002 && uGlintWaves > 0.001) {
    vec3 drift = (east * w.x + north * w.y) * uTime * 0.0006;
    float waves = fbm(N * vec3(520.0, 900.0, 520.0) - drift * 520.0 + vec3(0.0, 0.0, uTime * 0.01));
    float chop = fbm(N * vec3(1900.0, 2600.0, 1900.0) - drift * 1900.0 + vec3(uTime * 0.03, 0.0, 0.0));
    glint *= mix(1.0, 0.25 + 1.1 * smoothstep(0.2, 0.85, waves) * (0.6 + 0.6 * chop), uGlintWaves);
  }
  surface += (1.0 - land) * sunT * vec3(1.0, 0.93, 0.80) * glint * (1.0 - cloud) * uSunPower * (1.0 - uBaseDim) * uGlint * (1.0 - bare);
  surface += (1.0 - land) * fres * vec3(0.10, 0.18, 0.32) * smoothstep(-0.2, 0.4, NL) * 0.35 * (1.0 - uBaseDim) * (1.0 - bare);
  vec3 Hm = normalize(uMoon.xyz + V);
  float mh = max(dot(N, Hm), 0.0), moonPath = pow(mh, 300.0) * 0.8 + pow(mh, 60.0) * 0.12;
  if (moonPath * uMoon.w > 0.0005) moonPath *= 0.15 + 1.8 * smoothstep(0.3, 0.75, fbm(vec3(N.x * 40.0, N.y * 95.0, N.z * 40.0) + fbm(N * 22.0) * 2.2));
  // The Moon on the water, and the deep blue the sea gives back of a moonlit sky.
  surface += (1.0 - land) * moonC * vec3(0.30, 0.55, 1.0) * 0.035 * smoothstep(-0.1, 0.7, dot(N, uMoon.xyz)) * (1.0 - bare);
  surface += (1.0 - land) * moonC * moonPath * (1.0 - cloud) * uGlint * (1.0 - bare);

  // ---- The planet as a drawing: coasts, lines of equal height, the grid of the globe.
  if (uBlueprint > 0.001) {
    float emboss = clamp((dot(n, L) - dot(N, L)) * 2.6, -0.5, 0.5);
    vec3 bp = mix(vec3(0.003, 0.008, 0.016), vec3(0.010, 0.034, 0.052), land);
    bp += vec3(0.06, 0.20, 0.25) * emboss * mix(0.35, 1.0, land);
    float coast = 1.0 - smoothstep(0.0, 1.5, abs(hc - 0.5035) / max(fwidth(hc), 1e-6));
    float contour = isoline(heightKm / (land > 0.5 ? 1.0 : 2.0));
    // Meridians and parallels every 15 degrees; the meridians stop short of the poles.
    vec2 g = vec2(uv.x * 24.0, uv.y * 12.0);
    vec2 gw = max(fwidth(g), vec2(1e-6));
    vec2 gl = 1.0 - smoothstep(vec2(0.0), vec2(1.3), abs(fract(g - 0.5) - 0.5) / gw);
    float grid = max(gl.x * smoothstep(0.985, 0.9, abs(N.y)), gl.y);
    // The equator, the tropics and the polar circles, warmer: where the Sun's year draws its lines.
    float latDeg = degrees(lat), lw = max(fwidth(latDeg), 1e-6);
    float sunLines = 1.0 - smoothstep(0.0, 1.4, min(abs(latDeg), min(abs(abs(latDeg) - 23.44), abs(abs(latDeg) - 66.56))) / lw);
    vec3 ink = vec3(0.32, 0.86, 1.0);
    bp += ink * (coast * 0.85 + contour * mix(0.05, 0.13, land) + grid * 0.085) + vec3(1.0, 0.72, 0.38) * sunLines * 0.3;
    surface = mix(surface, bp, uBlueprint);
  }

  // ---- Data layer below the clouds.
  vec4 dataColor = vec4(0.0);
  if (uDataMix > 0.001) {
    // Comparing: the first frame left of the line, the last one right of it.
    float blend = uSplit > 0.0 ? step(uSplit, gl_FragCoord.x) : uDataBlend;
    vec4 d1 = textureBicubic(uData, uv, uDataSize);
    vec4 d = d1;
    if (blend > 0.0) d = mix(d1, textureBicubic(uData2, uv, uDataSize), blend);
    if (uDataSplit > 0.5) d.g = mix(texture(uConf, uv).r, texture(uConf2, uv).r, blend);
    if (uDataFx > 5.5 && uDataFx < 6.5) {
      // Where the polar night begins the satellite's passes end one by one, in steps like a saw:
      // the map fades out over a few degrees instead.
      float seen = 0.0;
      for (int k = 0; k < 14; k++) {
        float at = float(k) * 0.8976 + (k < 7 ? 0.0 : 0.4488), far = k < 7 ? 0.05 : 0.11;
        vec3 p = normalize(N + (east * cos(at) + north * sin(at)) * far);
        vec2 q = vec2(atan(-p.z, p.x) / (2.0 * PI) + 0.5, asin(clamp(p.y, -1.0, 1.0)) / PI + 0.5);
        seen += uDataSplit > 0.5 ? mix(textureLod(uConf, q, 0.0).r, textureLod(uConf2, q, 0.0).r, blend)
                                 : mix(textureLod(uData, q, 0.0).g, textureLod(uData2, q, 0.0).g, blend);
      }
      d.g *= smoothstep(0.45, 1.0, seen / 14.0);
    }
    float v = clamp((d.r - uDataRange.x) / max(uDataRange.y - uDataRange.x, 1e-4), 0.0, 1.0);
    vec4 pal = texture(uPalette, vec2(v, 0.5));
    pal.rgb *= pal.rgb;
    float mask = uDataStyle.z < 0.5 ? 1.0 : (uDataStyle.z < 1.5 ? 1.0 - land : land);
    float a = clamp(d.g * 1.15, 0.0, 1.0) * pal.a * mask * uDataMix;
    if (uDataFx > 2.5 && uDataFx < 3.5) {
      // Aurora: light of its own, seen only where it is dark, with curtains that shimmer.
      float night = smoothstep(0.1, -0.14, NL);
      // It breathes slowly along the oval.
      float sheet = 0.85 + 0.15 * sin(uTime * 0.6 + uv.x * 12.0 + sin(uTime * 0.21) * 2.0);
      a *= night * sheet * 0.25;
    } else if (uDataFx > 1.5 && uDataFx < 2.5) {
      // Forest loss: the year of loss is a code, never blended between neighbours.
      vec4 f = texelFetch(uData, ivec2(uv * uDataSize), 0);
      float year = floor(f.r * 25.5 + 0.5);
      float age = uLossYear - year;
      float shown = year > 0.5 ? smoothstep(-0.6, 0.0, age) : 0.0;
      // Fresh loss glows like embers, then cools to a dark scar.
      vec3 fresh = vec3(1.0, 0.42, 0.16), scar = vec3(0.32, 0.07, 0.05);
      float k = exp(-max(age, 0.0) / 2.5);
      pal = vec4(mix(scar, fresh, k), 1.0);
      a = shown * clamp(f.g * 1.4, 0.0, 1.0) * (0.55 + 0.45 * k) * mask * uDataMix;
    } else if (uDataFx > 0.5 && uDataFx < 1.5) {
      float dashes = rainDashes(vec2(uv.x * 40075.0 * cosLat, uv.y * 20004.0), uTime * 0.8);
      a *= 0.55 + 0.6 * dashes;
      pal.rgb *= 0.75 + 0.7 * dashes;
    }
    float light = mix(1.0, 0.25 + 0.75 * smoothstep(-0.15, 0.35, NL), uDataStyle.x);
    if (uDataFx > 7.5) {
      // Snow takes the light like the ground it covers: slopes in the sun, blue hollows in the shade.
      vec2 slope = vec2((hE - hW) * poleFade / (2.0 * kmX), (hN - hS) / (2.0 * kmY)) * 16.0;
      float up = clamp((dot(normalize(N - slope.x * east - slope.y * north), L) - NL) * 1.7, -0.42, 0.25);
      light *= 0.70 + up + 0.16 * (vnoise(N * 70.0) - 0.5);
      pal.rgb *= mix(vec3(0.66, 0.81, 1.0), vec3(1.0), smoothstep(-0.25, 0.2, up));
    } else if (uDataFx > 6.5) {
      // Ice is not white paint: plates of slightly different age, blue where they part.
      vec3 q = N * 46.0 + fbm(N * 18.0) * 1.6;
      float plates = vnoise(q), parting = 1.0 - smoothstep(0.0, 0.05, abs(fbm(q * 1.4 + 3.0) - 0.47));
      light *= 0.60 + 0.26 * plates;
      pal.rgb *= mix(vec3(1.0), vec3(0.42, 0.66, 0.86), parting * 0.55 + (1.0 - v) * 0.35);
    } else if (uDataFx > 3.5 && uDataFx < 5.5) {
      // Dust and smoke hang in the air in wisps: the haze keeps its amount and takes the grain of the
      // wind that carries it (stretched along it, drifting with it).
      if (uDataFx > 4.5) {
        vec3 along = normalize(east * w.x + north * w.y + N * 1e-3), across = cross(N, along);
        float t0 = fract(uTime / 40.0), t1 = fract(uTime / 40.0 + 0.5);
        vec3 q0 = N - along * (t0 - 0.5) * 0.06, q1 = N - along * (t1 - 0.5) * 0.06;
        float wisp = mix(fbm(q1 * 26.0 + fbm(q1 * 11.0) * 2.4), fbm(q0 * 26.0 + fbm(q0 * 11.0) * 2.4), 1.0 - abs(1.0 - 2.0 * t0));
        float body = smoothstep(0.28, 0.72, wisp);
        a = clamp(a * (0.45 + 1.1 * body), 0.0, 1.0);
        light *= 0.82 + 0.36 * body;
      } else {
        // Heat in the water: the light that waves gather and scatter, slow, over the same colour.
        vec3 q = N * 17.0 + vec3(uTime * 0.012, 0.0, -uTime * 0.009);
        vec2 warp = vec2(fbm(q), fbm(q + 5.2));
        float ridge = 1.0 - abs(2.0 * fbm(N * 38.0 + vec3(warp, warp.x) * 3.4) - 0.93) * 2.6;
        light *= 0.74 + 0.75 * pow(clamp(ridge, 0.0, 1.0), 3.0);
      }
    }
    if (uDataFx < 0.5 || uDataFx > 3.5 && uDataFx < 7.5) {
      // A map with a body: the sea floor and the mountains show through as a faint relief, and the
      // ball turns away at the edges. Little enough that a colour still says its number.
      vec2 bump = vec2((hE - hW) * poleFade / (2.0 * kmX), (hN - hS) / (2.0 * kmY)) * mix(7.0, 5.0, land);
      vec3 nb = normalize(N - bump.x * east - bump.y * north);
      light *= 1.0 + clamp((dot(nb, L) - NL) * 0.9, -0.2, 0.2);
      light *= 0.80 + 0.24 * smoothstep(0.0, 0.75, dot(N, V));
    }
    dataColor = vec4(pal.rgb * light, a);
    if (uDataStyle.w < 0.5) {
      surface = mix(surface, dataColor.rgb, a);
      surface += pal.rgb * a * uDataStyle.y;
    }
  }

  // ---- Cloud layer.
  vec3 cloudLight = sunT * (smoothstep(-0.12, 0.6, NL) * 0.92 + 0.04) * uSunPower + sky * 0.6 + moonC * (smoothstep(-0.2, 0.6, dot(N, uMoon.xyz)) * 0.9 + 0.1);
  // Shaded cloud sides take the blue of the sky above them.
  float lit = cloudShade * cloudRelief;
  vec3 cloudCol = cloudAlbedo * cloudLight * mix(vec3(0.78, 0.86, 1.0), vec3(1.0), smoothstep(0.6, 1.05, lit)) * lit;
  vec3 col = mix(surface, cloudCol * (1.0 - uBaseDim * 0.6), cloud);

  if (uDataMix > 0.001 && uDataStyle.w > 0.5) {
    col = mix(col, dataColor.rgb, dataColor.a);
    col += dataColor.rgb * dataColor.a * uDataStyle.y;
  }

  // ---- Atlas: countries as light.
  if (uAtlasMix > 0.001) {
    vec4 idp = texelFetch(uAtlasId, ivec2(uv * vec2(textureSize(uAtlasId, 0))), 0);
    float border = 1.0 - idp.g;
    int slot = int(idp.r * 255.0 + 0.5);
    float hover = slot > 0 && slot == int(uAtlasHover + 0.5) ? 1.0 : 0.0;
    if (slot > 0 && uAtlasFill > 0.5) {
      float yr = uSplit > 0.0 && gl_FragCoord.x > uSplit ? uAtlasYear2 : uAtlasYear;
      int y0 = int(floor(yr)), y1 = min(y0 + 1, int(uAtlasYears) - 1);
      vec2 v0 = texelFetch(uAtlasValues, ivec2(slot, y0), 0).rg, v1 = texelFetch(uAtlasValues, ivec2(slot, y1), 0).rg;
      // Colours move between two years; the numbers are never interpolated.
      vec4 c0 = vec4(0.5, 0.52, 0.56, 0.12), c1 = c0;
      float span = max(uAtlasRange.y - uAtlasRange.x, 1e-4);
      if (v0.g > 0.5) { vec4 p = texture(uAtlasPalette, vec2(pow(clamp((v0.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z), 0.5)); c0 = vec4(p.rgb * p.rgb, 1.0); }
      if (v1.g > 0.5) { vec4 p = texture(uAtlasPalette, vec2(pow(clamp((v1.r - uAtlasRange.x) / span, 0.0, 1.0), uAtlasRange.z), 0.5)); c1 = vec4(p.rgb * p.rgb, 1.0); }
      vec4 c = mix(c0, c1, fract(yr));
      c.rgb *= 1.0 + hover * 0.6;
      col = mix(col, c.rgb * 0.9, c.a * 0.82 * uAtlasMix);
      col += c.rgb * c.a * 0.22 * uAtlasMix;
    } else if (slot > 0) {
      col += vec3(1.0, 0.85, 0.62) * hover * 0.08 * uAtlasMix;
    }
    // Borders and coasts as fine threads of warm light.
    col += vec3(1.0, 0.86, 0.66) * border * (0.16 + 0.3 * uAtlasFill) * uAtlasMix;
  }

  // Countries raised as prisms, like a model on a table of dark glass: walls lit from the
  // side and coloured by their height, a notch at every tenth of the scale, a bright lip at
  // the top, and the shade of the tall ones on the sea and on their lower neighbours.
  if (uAtlasGlass > 0.0005 && uAtlasLift < 0.0005) {
    ivec2 gsz = textureSize(uAtlasId, 0);
    float gown = prismAt(ivec2(uv * vec2(gsz)), gsz);
    vec2 gg0 = vec2(uv.x * 36.0, uv.y * 18.0);
    vec2 gl0 = 1.0 - smoothstep(vec2(0.0), vec2(1.2), abs(fract(gg0 - 0.5) - 0.5) / max(fwidth(gg0), vec2(1e-6)));
    float grat0 = max(gl0.x * smoothstep(0.985, 0.9, abs(N.y)), gl0.y);
    vec3 glass0 = col * 0.34 + vec3(0.002, 0.005, 0.011) + vec3(0.35, 0.62, 0.82) * grat0 * 0.03;
    col = mix(col, glass0, (gown == 0.0 ? 1.0 : 0.0) * uAtlasGlass);
  }
  if (uAtlasLift > 0.0005) {
    float on = smoothstep(0.0, 0.02, uAtlasLift);
    vec3 gn = normalize(cross(dFdx(vPos), dFdy(vPos)));
    if (dot(gn, V) < 0.0) gn = -gn;
    float tilt = 1.0 - abs(dot(gn, N));
    float wall = smoothstep(0.08, 0.5, tilt);
    ivec2 asz = textureSize(uAtlasId, 0), ap = ivec2(uv * vec2(asz));
    float own = prismAt(ap, asz);
    float ground = max(max(own, 0.0), vAtlasH);
    float occ = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.7853982;
      occ += max(prismAt(ap + ivec2(round(vec2(cos(a), sin(a)) * 14.0)), asz) - ground, 0.0);
    }
    occ = clamp(occ * 0.5, 0.0, 1.0);
    float sea = (own == 0.0 || (own < 0.0 && vAtlasH < 0.01)) ? 1.0 - wall : 0.0;
    vec2 gg = vec2(uv.x * 36.0, uv.y * 18.0);
    vec2 gl2 = 1.0 - smoothstep(vec2(0.0), vec2(1.2), abs(fract(gg - 0.5) - 0.5) / max(fwidth(gg), vec2(1e-6)));
    float grat = max(gl2.x * smoothstep(0.985, 0.9, abs(N.y)), gl2.y);
    vec3 glass = col * 0.34 + vec3(0.002, 0.005, 0.011) + vec3(0.35, 0.62, 0.82) * grat * 0.03;
    col = mix(col, glass, sea * on);
    col *= 1.0 - occ * 0.62 * (1.0 - wall) * on;
    float hN = clamp(vAtlasH - 0.03, 0.0, 1.0);
    vec3 pw = texture(uAtlasPalette, vec2(hN, 0.5)).rgb;
    pw *= pw;
    float tv = pow(hN, 1.0 / max(uAtlasRange.z, 0.05)) * 10.0;
    float tick = (1.0 - smoothstep(0.0, 1.4, abs(fract(tv + 0.5) - 0.5) / max(fwidth(tv), 1e-5))) * step(0.5, tv);
    float side = 0.36 + 0.64 * max(dot(gn, normalize(L + V * 0.7)), 0.0);
    vec3 wallCol = (pw * 0.6 + vec3(0.010, 0.012, 0.018)) * side * mix(0.4, 1.0, smoothstep(0.0, 0.3, hN)) + (pw * 0.7 + vec3(0.06, 0.05, 0.04)) * tick;
    col = mix(col, wallCol, wall * on);
    float lip = smoothstep(0.03, 0.09, tilt) * (1.0 - smoothstep(0.09, 0.3, tilt));
    col += (pw * 0.55 + vec3(0.06, 0.052, 0.04)) * lip * on * smoothstep(0.02, 0.12, hN);
  }

  // ---- City lights on the night side.
  float lights = max(texture(uNight, uv).r - 0.165, 0.0) / 0.835; // Black Marble keeps a faint land base
  float dark = smoothstep(0.08, -0.18, NL);
  vec3 sodium = vec3(1.0, 0.6, 0.26);
  // Steep, so that they are networks and not blobs: amber at the edges, almost white where they are densest.
  float city = pow(lights, 2.5) * uNightGain * 2.6;
  if (city * dark > 0.002) {
    // The map has 5 km pixels: close up, streets and quarters break the light into grains.
    float pxKm = length(fwidth(vPos)) * 6371.0, fine = smoothstep(7.0, 2.0, pxKm);
    float grains = vnoise(N * 2400.0) * vnoise(N * 1100.0 + 9.0);
    city *= mix(1.0, 0.25 + 3.0 * smoothstep(0.08, 0.62, grains), fine);
    vec3 warm = mix(sodium, vec3(1.0, 0.86, 0.66), smoothstep(0.5, 3.5, city));
    col += warm * city / (1.0 + 0.28 * city) * dark * (1.0 - cloud * 0.75);
  }

  // ---- Pin: a soft pulse that draws the eye to a place.
  if (uPin.w > 0.001) {
    float ang = length(N - normalize(uPin.xyz)); // chord: acos is too coarse at these tiny angles
    float r = fract(uTime * 0.45) * 0.09 * uPinScale;
    float ring = exp(-pow((ang - r) / (0.004 * uPinScale), 2.0)) * (1.0 - fract(uTime * 0.45));
    float dot0 = exp(-pow(ang / (0.0045 * uPinScale), 2.0));
    col += uPinColor * (ring * 1.6 + dot0 * 2.5) * uPin.w;
  }

  // ---- Aerial perspective: camera → surface through the atmosphere.
  vec3 rd = -V;
  float tHit = length(cameraPosition - vPos);
  vec3 trans;
  vec3 inscatter = scatter(cameraPosition, rd, tHit, L, 10, trans);
  float haze = uHaze * (1.0 - 0.9 * uBlueprint);
  col = col * mix(vec3(1.0), trans, haze) + inscatter * uAtmoPower * haze;
  // By night the Moon lights the air too: a blue breath towards the edge.
  col += moonC * vec3(0.20, 0.42, 0.85) * pow(grazing, 3.0) * 0.5 * smoothstep(-0.3, 0.5, dot(N, uMoon.xyz)) * haze;
  // A drawing has no air: a thin glow at the edge holds the sphere together.
  col += vec3(0.10, 0.42, 0.56) * pow(grazing, 3.2) * 0.5 * uBlueprint;

#ifdef TILE
  gl_FragColor = vec4(col, uTileAlpha);
#else
  gl_FragColor = vec4(col, 1.0);
#endif
}
`;

export interface EarthTextures {
  day: Texture;
  night: Texture;
  clouds: Texture;
  relief: Texture;
}

export function earthUniforms(t: EarthTextures) {
  return {
    uDay: { value: t.day },
    uNight: { value: t.night },
    uClouds: { value: t.clouds },
    uRelief: { value: t.relief },
    uWind: { value: blank as Texture },
    uReliefSize: { value: new Vector2(4096, 2048) },
    uSun: { value: new Vector3(1, 0, 0) },
    uSunPower: { value: 1.55 },
    uAtmoPower: { value: 5 },
    uHaze: { value: 0.6 },
    uLimb: { value: 2 },
    uGlint: { value: 1 },
    uGlintWaves: { value: 0 },
    uTime: { value: 0 },
    uCloudOpacity: { value: 1 },
    uCloudFlow: { value: 1 },
    uCloudDetail: { value: 0 },
    uNightGain: { value: 3.2 },
    uReliefGain: { value: 9 },
    uBaseDim: { value: 0 },
    uBaseDesat: { value: 0 },
    uData: { value: blank as Texture },
    uData2: { value: blank as Texture },
    uPalette: { value: blank as Texture },
    uDataSize: { value: new Vector2(1, 1) },
    uDataBlend: { value: 0 },
    uConf: { value: blank as Texture },
    uConf2: { value: blank as Texture },
    uDataSplit: { value: 0 },
    uDataMix: { value: 0 },
    uDataStyle: { value: new Vector4(0, 0, 1, 0) },
    uDataRange: { value: new Vector2(0, 1) },
    uDataFx: { value: 0 },
    uLossYear: { value: 24 },
    uAtlasId: { value: blank as Texture },
    uAtlasValues: { value: blank as Texture },
    uAtlasPalette: { value: blank as Texture },
    uAtlasMix: { value: 0 },
    uAtlasYear: { value: 0 },
    uAtlasYear2: { value: 0 },
    uSplit: { value: -1 },
    uAtlasYears: { value: 1 },
    uAtlasRange: { value: new Vector3(0, 1, 1) },
    uAtlasHover: { value: -1 },
    uAtlasFill: { value: 1 },
    uMoon: { value: new Vector4(1, 0, 0, 0) },
    uAirglow: { value: 0 },
    uPin: { value: new Vector4(1, 0, 0, 0) },
    uPinColor: { value: new Vector3(1, 0.85, 0.6) },
    uPinScale: { value: 1 },
    uHypso: { value: 0 },
    uBlueprint: { value: 0 },
    uExag: { value: 0 },
    uAtlasLift: { value: 0 },
    uAtlasGlass: { value: 0 },
  };
}

export type EarthUniforms = ReturnType<typeof earthUniforms>;

export function createEarth(uniforms: EarthUniforms): Mesh {
  const material = new ShaderMaterial({ uniforms, vertexShader: earthVertex, fragmentShader: earthFragment });
  const mesh = new Mesh(new SphereGeometry(1, 768, 384), material);
  mesh.name = 'earth';
  return mesh;
}

export const atmosphereFragment = /* glsl */ `
precision highp float;
${atmosphereGLSL}
${noiseGLSL}
uniform vec3 uSun;
uniform float uAtmoPower;
uniform float uLimb;
uniform float uAirglow;
varying vec3 vPos;
void main() {
  vec3 rd = normalize(vPos - cameraPosition);
  vec2 tp = raySphere(cameraPosition, rd, R_PLANET);
  if (tp.x > 0.0 && tp.x < 1e8) discard; // the planet is in front (a miss returns 1e9)
  vec3 L = normalize(uSun);
  vec3 trans;
  vec3 c = scatter(cameraPosition, rd, 1e9, L, 16, trans) * uAtmoPower * uLimb;
  vec3 pc = cameraPosition + rd * max(-dot(cameraPosition, rd), 0.0);
  float hT = length(pc) - R_PLANET;
  // Seen from over the night the edge is exposed as in photographs from orbit: it burns towards the
  // place where the Sun is, the light bent forwards by the dust of the lowest air.
  float dark = smoothstep(0.05, -0.3, dot(normalize(cameraPosition), L));
  if (dark > 0.0) {
    float mu = max(dot(rd, L), 0.0);
    c *= 1.0 + dark * (0.35 + 1.0 * pow(mu, 22.0));
    // The last kilometres are cloud tops against the light: a broken line of ember.
    float low = exp(-pow(max(hT, 0.0) / (7.0 / 6371.0 * ATM_SCALE), 2.0)) * dark;
    if (low > 0.01) {
      vec3 at = normalize(pc);
      float tops = smoothstep(0.4, 0.62, fbm(at * vec3(70.0, 160.0, 70.0)));
      c = mix(c, c * vec3(0.5, 0.2, 0.12), low * tops * 0.85);
      c += vec3(0.9, 0.2, 0.03) * low * (1.0 - tops) * pow(mu, 14.0) * smoothstep(-0.35, -0.12, dot(at, L) - 0.12) * 0.5 * min(uAtmoPower, 5.0) / 5.0;
    }
  }
  // Airglow: oxygen near 90 km glows faintly green all night. Seen edge-on it is a thread of light
  // above the dark air, never thinner than a pixel (and then fainter by as much), with a veil below.
  float line = 5.0 / 6371.0 * ATM_SCALE, wide = max(line, length(vec2(dFdx(hT), dFdy(hT))) * 0.75);
  float over = (hT - 88.0 / 6371.0 * ATM_SCALE) / wide;
  float glow = exp(-over * over) * 1.5 * clamp(1.6 * line / wide - 0.35, 0.0, 1.0) + 0.10 * smoothstep(6.0, 1.5, wide / line) * smoothstep(0.0, 88.0, hT / ATM_SCALE * 6371.0) * step(over, 0.0);
  c += vec3(0.42, 0.8, 0.40) * glow * smoothstep(0.05, -0.25, dot(normalize(pc), L)) * uAirglow;
  gl_FragColor = vec4(c, 1.0);
}
`;

export function createAtmosphere(uniforms: EarthUniforms): Mesh {
  const material = new ShaderMaterial({
    uniforms: { uSun: uniforms.uSun, uAtmoPower: uniforms.uAtmoPower, uLimb: uniforms.uLimb, uAirglow: uniforms.uAirglow },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: atmosphereFragment,
    side: 1, // BackSide
    transparent: true,
    depthWrite: false,
    blending: 2, // Additive
  });
  const mesh = new Mesh(new SphereGeometry(1 + (100 / 6371) * 1.6 + 0.0005, 128, 64), material);
  mesh.name = 'atmosphere';
  mesh.renderOrder = 2;
  return mesh;
}
