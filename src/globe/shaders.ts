// GLSL for the Earth, its cloud shell, the atmosphere halo, stars and the photo pins.

export const earthVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const earthFragment = /* glsl */ `
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D maskMap;   // r: relief, g: roughness (ocean is smooth), b: clouds
uniform vec3 sunDir;
uniform vec3 atmoDay;
uniform vec3 atmoTwilight;
uniform vec3 lightsTint;
uniform float cloudShift;
uniform float texel;          // 1 / texture width, for relief shading
uniform float glint;
uniform float closeUp;       // 0 far away .. 1 at story distance
uniform sampler2D dayTile;   // sharp patch maps (see tiles.ts); tileInfo.z = 0 on the base globe
uniform sampler2D nightTile;
uniform vec2 tileGrid;       // columns, rows
uniform vec4 tileInfo;       // x: column, y: row (north first), z: fade 0..1, w: padding share of the tile
uniform vec2 nightTileInfo;  // x: fade, y: padding share
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;

vec2 tileUv(float pad) {
  vec2 l = vec2(vUv.x * tileGrid.x - tileInfo.x, (1.0 - vUv.y) * tileGrid.y - tileInfo.y);
  l = clamp(l, 0.0, 1.0);
  return vec2(pad + l.x * (1.0 - 2.0 * pad), 1.0 - (pad + l.y * (1.0 - 2.0 * pad)));
}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float d = dot(n, sunDir);

  vec3 day = texture2D(dayMap, vUv).rgb;
  vec3 night = texture2D(nightMap, vUv).rgb;
  if (tileInfo.z > 0.0) day = mix(day, texture2D(dayTile, tileUv(tileInfo.w)).rgb, tileInfo.z);
  if (nightTileInfo.x > 0.0) night = mix(night, texture2D(nightTile, tileUv(nightTileInfo.y)).rgb, nightTileInfo.x);
  vec4 m = texture2D(maskMap, vUv);

  // Relief: shade the day side by the slope of the relief channel toward the sun.
  float hx = texture2D(maskMap, vUv + vec2(texel, 0.0)).r - texture2D(maskMap, vUv - vec2(texel, 0.0)).r;
  float hy = texture2D(maskMap, vUv + vec2(0.0, texel * 2.0)).r - texture2D(maskMap, vUv - vec2(0.0, texel * 2.0)).r;
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), n) + 1e-5);
  vec3 north = normalize(cross(n, east));
  vec3 bumped = normalize(n - (east * hx + north * hy) * 2.2);
  float relief = clamp(dot(bumped, sunDir) - d, -0.25, 0.25);

  float dayAmt = smoothstep(-0.08, 0.16, d);
  float lit = clamp(d, 0.0, 1.0);
  vec3 dayC = day;
  float lum = dot(dayC, vec3(0.2126, 0.7152, 0.0722));
  dayC = mix(vec3(lum), dayC, 0.74);                 // a touch less saturated than the raw map
  // NASA's map draws deep water nearly black and summer forest very dark. Judge water per pixel, so coastlines
  // stay sharp, then lift the sea to navy and open up the land's shadows without washing out deserts and snow.
  float water = smoothstep(0.0, 0.55, (day.b - max(day.r, day.g)) / (day.b + 0.002)) * (1.0 - smoothstep(0.3, 0.5, lum));
  water = max(water, 1.0 - smoothstep(0.0004, 0.002, day.r)); // big lakes are near black with no red at all
  vec3 sea = max(dayC * vec3(0.62, 0.76, 0.86), vec3(0.0015, 0.014, 0.075) + dayC * 0.5);
  vec3 land = dayC * max(1.0, 2.7 / (1.0 + 1.7 * lum / 0.22));
  dayC = mix(land, sea, water);
  vec3 col = dayC * (0.16 + 0.96 * pow(lit, 0.45)) * (1.0 + relief * 1.6 * (1.0 - closeUp));

  // Ocean glint (roughness is low on water).
  float ocean = 1.0 - smoothstep(0.25, 0.55, m.g);
  vec3 h = normalize(sunDir + v);
  float spec = pow(max(dot(n, h), 0.0), 600.0) * ocean * lit;
  float sheen = pow(max(dot(n, h), 0.0), 40.0) * ocean * lit;
  col += vec3(1.0, 0.86, 0.66) * (spec * 0.22 + sheen * 0.03) * glint;

  // Clouds from the baked layer, drifting slightly.
  float cloud = texture2D(maskMap, vUv + vec2(cloudShift, 0.0)).b;
  cloud = smoothstep(0.18, 0.9, cloud);
  cloud *= 1.0 - smoothstep(0.78, 0.95, abs(vUv.y - 0.5) * 2.0) * 0.6; // the polar caps are already white
  cloud *= 1.0 - closeUp; // the cloud and relief maps are too coarse for close-ups
  col = mix(col, vec3(0.95, 0.96, 1.0) * (0.12 + 1.0 * pow(lit, 0.8)), cloud * 0.55 * dayAmt);

  // City lights on the night side, warmed and softened by cloud cover.
  float nightAmt = 1.0 - smoothstep(-0.18, 0.08, d);
  vec3 lights = pow(night, vec3(1.35)) * lightsTint * 2.2 * (1.0 - cloud * 0.55);
  vec3 dark = day * 0.025 + vec3(0.004, 0.007, 0.014);
  vec3 nightCol = dark + lights;
  col = mix(nightCol, col, dayAmt) + lights * nightAmt * (1.0 - dayAmt) * 0.0;

  // Atmosphere seen through: blue on the day limb, rose at the terminator.
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float twilight = exp(-pow(d / 0.22, 2.0));
  vec3 atmo = mix(atmoDay, atmoTwilight, twilight * 0.6);
  float atmoAmt = smoothstep(-0.35, 0.5, d);
  col = mix(col, atmo, fres * atmoAmt * 0.6);
  col += atmoTwilight * twilight * 0.012;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const haloVertex = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const haloFragment = /* glsl */ `
uniform vec3 sunDir;
uniform vec3 atmoDay;
uniform vec3 atmoTwilight;
uniform float strength;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  // Glow by how close the view ray passes to the planet's surface (thin, bright at the limb).
  vec3 rd = normalize(vPosW - cameraPosition);
  float tca = dot(-cameraPosition, rd);
  vec3 closest = cameraPosition + rd * tca;
  float b = length(closest);
  if (b < 0.999) discard;
  float h = b - 1.0;
  float a = exp(-h / 0.016) * 0.95 + exp(-h / 0.045) * 0.12;
  vec3 n = normalize(closest);
  float d = dot(n, sunDir);
  float twilight = exp(-pow(d / 0.25, 2.0));
  float dayAmt = smoothstep(-0.35, 0.25, d);
  vec3 c = mix(atmoDay, atmoTwilight, twilight * 0.5);
  float alpha = clamp(a * (0.04 + 0.96 * dayAmt) * strength, 0.0, 1.0);
  gl_FragColor = vec4(c * alpha, alpha);
  #include <colorspace_fragment>
}`;

export const starVertex = /* glsl */ `
attribute float mag;
uniform float pixelRatio;
varying float vMag;
void main() {
  vMag = mag;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (0.6 + mag * 1.9) * pixelRatio;
}`;

export const starFragment = /* glsl */ `
uniform float opacity;
varying float vMag;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(p));
  gl_FragColor = vec4(vec3(0.85, 0.88, 1.0) * (0.25 + vMag * 0.75), a * opacity * (0.3 + vMag * 0.7));
}`;

// Pins: screen-sized discs that fade on the far side of the globe.
export const pinVertex = /* glsl */ `
attribute float state;   // 0 future, 1 visited, 2 current, 3 hover
attribute float inferred;
attribute float weight;  // 0..1 by photo count
uniform float pixelRatio;
uniform float time;
varying float vState;
varying float vInferred;
varying float vFacing;
varying float vPulse;
void main() {
  vState = state; vInferred = inferred;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(wp.xyz);
  vFacing = smoothstep(0.02, 0.22, dot(n, normalize(cameraPosition - wp.xyz)));
  gl_Position = projectionMatrix * viewMatrix * wp;
  float base = 11.0 + weight * 7.0;
  float s = state > 1.5 ? base + 14.0 : base;
  vPulse = state > 1.5 ? 0.5 + 0.5 * sin(time * 2.4) : 0.0;
  gl_PointSize = s * pixelRatio * (state > 1.5 ? 1.0 + vPulse * 0.12 : 1.0);
}`;

export const pinFragment = /* glsl */ `
uniform vec3 accent;
uniform vec3 paper;
varying float vState;
varying float vInferred;
varying float vFacing;
varying float vPulse;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p) * 2.0;
  if (r > 1.0 || vFacing <= 0.0) discard;
  float aa = fwidth(r) * 1.2;
  float core = 1.0 - smoothstep(0.42 - aa, 0.42 + aa, r);
  float ring = smoothstep(0.6 - aa, 0.6 + aa, r) * (1.0 - smoothstep(0.78 - aa, 0.78 + aa, r));
  float glow = exp(-r * r * 4.0) * 0.5;
  // Bead on a string: a dark disc under the amber core keeps stops distinct from the amber route.
  vec3 bgc = vec3(0.027, 0.035, 0.051);
  vec3 col = vState < 0.5 ? paper * 0.8 : accent;
  float disc = 1.0 - smoothstep(0.64 - aa, 0.64 + aa, r);
  float coreA = vInferred > 0.5 ? smoothstep(0.2 - aa, 0.2 + aa, r) * core : core;
  vec3 c = mix(bgc, col, coreA);
  float a = max(disc * 0.92, coreA);
  if (vState > 1.5) { c = mix(c, accent, ring); a = max(a, ring * (0.75 + vPulse * 0.25)); a = max(a, glow * 0.6); }
  if (vState < 0.5) a *= 0.7;
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0) * vFacing);
  #include <colorspace_fragment>
}`;
