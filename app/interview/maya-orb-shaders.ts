// GLSL for the three.js Maya orb. Kept in a plain TS module so the shader code
// can be shared by the orb sphere and its glow shell without bundler loaders.

const NOISE_GLSL = `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

export const ORB_VERTEX_SHADER = `
uniform float uTime;
uniform float uEnergy;
uniform float uFlow;
uniform float uMotion;

varying vec3 vObj;
varying vec3 vNormalV;
varying vec3 vViewDir;
${NOISE_GLSL}

void main() {
  vObj = position;
  float t = uTime * uFlow;
  float n1 = snoise(position * 1.45 + vec3(0.0, t * 0.36, t * 0.22));
  float n2 = snoise(position * 2.7 + vec3(-t * 0.28, 0.0, t * 0.32) + 5.2);
  float amp = (0.012 + uEnergy * 0.085) * uMotion;
  vec3 displaced = position + normal * (n1 * 0.6 + n2 * 0.4) * amp;
  vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

export const ORB_FRAGMENT_SHADER = `
uniform vec3 uCoreHi;
uniform vec3 uCoreLight;
uniform vec3 uCoreMid;
uniform vec3 uCoreDeep;
uniform vec3 uCoreBase;
uniform vec3 uAccentA;
uniform vec3 uAccentB;
uniform vec3 uRim1;
uniform vec3 uRim2;
uniform vec3 uRim3;
uniform float uTime;
uniform float uEnergy;
uniform float uFlow;
uniform float uBrightness;
uniform float uSaturation;

varying vec3 vObj;
varying vec3 vNormalV;
varying vec3 vViewDir;
${NOISE_GLSL}

float fbm(vec3 p) {
  float value = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 4; i++) {
    value += amp * snoise(p);
    p = p * 2.02 + vec3(1.7, 9.2, 3.1);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec3 N = normalize(vNormalV);
  vec3 V = normalize(vViewDir);
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  vec3 keyDir = normalize(vec3(-0.52, 0.72, 0.62));
  float wrapKey = clamp((dot(N, keyDir) + 0.38) / 1.38, 0.0, 1.0);

  // Deep glass body: dark underside, saturated mid-tones and only a small pale
  // crown where the key light lands, so the sphere keeps its colour.
  float lit = clamp(pow(wrapKey, 1.35) * 0.78 + ndv * 0.22, 0.0, 1.0);
  vec3 color = mix(uCoreBase, uCoreDeep, smoothstep(0.02, 0.4, lit));
  color = mix(color, uCoreMid, smoothstep(0.34, 0.78, lit));
  color = mix(color, uCoreLight, smoothstep(0.76, 1.0, lit) * 0.5);

  // Luminous core: a soft inner light toward the camera so the body reads as
  // translucent plasma rather than a matte ball.
  float coreGlow = pow(ndv, 3.4);
  color += mix(uCoreMid, uCoreLight, 0.5) * coreGlow * (0.36 + uEnergy * 0.18);

  // Swirling plasma in object space: two drifting fbm fields ride inside the
  // volume, forming soft clouds and thin bright veins.
  float t = uTime * uFlow;
  vec3 p = vObj * 1.35;
  float nA = fbm(p + vec3(0.0, t * 0.32, t * 0.2) + 2.4);
  float nB = fbm(p * 1.65 + vec3(-t * 0.26, 0.0, t * 0.34) + 11.3);
  float cloud = smoothstep(0.08, 0.62, nA * 0.6 + nB * 0.55);
  float veins = pow(clamp(1.0 - abs(nB), 0.0, 1.0), 6.0);
  vec3 plasmaCol = mix(uAccentB, uAccentA, smoothstep(-0.25, 0.45, nA - nB * 0.6));
  // Damp plasma near the silhouette so the rim stays crisp.
  float volume = 0.45 + 0.55 * smoothstep(0.0, 0.6, ndv);
  color = mix(color, plasmaCol, clamp(cloud * (0.38 + uEnergy * 0.28) * volume, 0.0, 0.64));
  color += plasmaCol * veins * (0.3 + uEnergy * 0.5) * volume;

  // Specular hot spot and sheen from the upper-left key light.
  vec3 H = normalize(keyDir + V);
  float ndh = max(dot(N, H), 0.0);
  color += uCoreHi * pow(ndh, 140.0) * 1.45;
  color += uCoreLight * pow(ndh, 22.0) * 0.22;

  // Coloured bounce light wrapping the lower-right limb.
  float bounce = pow(clamp(dot(N, normalize(vec3(0.62, -0.5, 0.35))) * 0.5 + 0.5, 0.0, 1.0), 2.6);
  color += uAccentB * bounce * 0.18;

  // Fresnel rim that shifts around the silhouette.
  float fres = pow(1.0 - ndv, 3.2);
  float rimT = clamp(0.5 + 0.5 * dot(N, normalize(vec3(0.55, 0.5, 0.2))), 0.0, 1.0);
  vec3 rimCol = mix(uRim2, uRim1, rimT);
  rimCol = mix(rimCol, uRim3, smoothstep(0.35, 0.95, 1.0 - rimT) * 0.72);
  color += rimCol * pow(1.0 - ndv, 2.2) * 0.16 * (0.8 + uEnergy * 0.4);
  color += rimCol * fres * (1.0 + uEnergy * 0.65);

  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, uSaturation) * uBrightness;

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const GLOW_VERTEX_SHADER = `
varying vec3 vNormalV;
varying vec3 vViewDir;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

export const GLOW_FRAGMENT_SHADER = `
uniform vec3 uGlow;
uniform float uStrength;
uniform float uEnergy;

varying vec3 vNormalV;
varying vec3 vViewDir;

void main() {
  float ndv = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.8);
  float inner = pow(ndv, 3.0) * 0.08;
  vec3 color = uGlow * (fres * (0.85 + uEnergy * 0.45) + inner) * uStrength;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;
