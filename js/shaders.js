// GLSL shared between materials.
export const SKY = /* glsl */`
uniform vec3 uSun, uSunCol, uZenith, uHorizon; uniform float uTime, uCloud; uniform sampler2D uNoise;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0), mu = max(dot(d, uSun), 0.0);
  vec3 c = mix(uHorizon, uZenith, pow(clamp(h * 1.25, 0.0, 1.0), 0.52));
  c += uSunCol * (0.10 * pow(mu, 6.0) + 0.35 * pow(mu, 60.0)) * (0.35 + 0.65 * exp(-h * 3.0));
  return c;
}
vec3 skyColor(vec3 d, float disc) {
  vec3 c = skyBase(d);
  if (d.y > 0.01) {
    vec2 p = d.xz / (d.y + 0.12) * 0.055 + uTime * 0.00035;
    float n = texture2D(uNoise, p).r * 0.62 + texture2D(uNoise, p * 2.7 + 0.13).r * 0.27 + texture2D(uNoise, p * 7.1).r * 0.11;
    float lit = texture2D(uNoise, p + uSun.xz * 0.018).r * 0.62 + texture2D(uNoise, p * 2.7 + 0.13 + uSun.xz * 0.04).r * 0.27 + 0.055;
    float a = smoothstep(uCloud, uCloud + 0.2, n) * smoothstep(0.01, 0.16, d.y), mu = max(dot(d, uSun), 0.0);
    vec3 cl = mix(uHorizon * 0.72, uSunCol * 0.62 + uZenith * 0.25, clamp(0.55 + (n - lit) * 3.2, 0.0, 1.0)) + uSunCol * 0.4 * pow(mu, 12.0) * (1.0 - a);
    c = mix(c, cl, a * 0.92); disc *= 1.0 - a;
  }
  float mu = dot(d, uSun); c += uSunCol * disc * 40.0 * smoothstep(0.99985, 0.99993, mu);
  return c;
}`;

// Procedural ground: albedo, bump height and roughness from composition weights.
export const GROUND = /* glsl */`
uniform sampler2D uNoise;
struct Gnd { vec3 col; float rough; };
// w = (earth, clay, gravel, sand)
float gTurn = 0.0;                             // 1 where the ground has been turned over
float clods(vec2 p, vec4 a, vec4 b, vec4 c) {
  float big = texture2D(uNoise, p * 0.57 + 0.37).b, t = smoothstep(0.42, 0.68, a.r * 0.7 + b.r * 0.3), mid = b.b * smoothstep(0.35, 0.6, b.r);
  return max(big * (0.35 + 0.65 * c.r) * t, max(mid * 0.55, c.b * 0.26)) + (c.g - 0.5) * 0.10;
}
float groundHeight(vec2 p, vec4 w, float loose) {
  vec4 a = texture2D(uNoise, p * 0.43), b = texture2D(uNoise, p * 1.37 + 0.3), c = texture2D(uNoise, p * 3.9 + 0.7);
  float sand = a.r * 0.018 + b.r * 0.010 + c.g * 0.0022 + (0.5 + 0.5 * sin(p.x * 9.0 + p.y * 4.0 + a.r * 22.0)) * 0.002 * (1.0 - loose) + (b.r * 0.014 + c.r * 0.0028) * loose + clods(p, a, b, c) * 0.017 * gTurn;
  float lump = clods(p, a, b, c);              // a few big clods lying in crumbs and fines
  float earth = a.r * 0.026 + mix(b.a * 0.008 + b.r * 0.006, lump * 0.030 + b.r * 0.012, loose) + c.g * 0.003;
  float clay = a.r * 0.026 + mix(b.a * 0.005 + b.r * 0.006, lump * 0.036 + b.r * 0.014, loose);
  float grav = max(texture2D(uNoise, p * 0.62 + 0.11).b * 0.034, b.b * 0.02) + c.g * 0.0015;
  return dot(w, vec4(earth, clay, grav, sand));
}
Gnd ground(vec2 p, vec4 w, float loose, float wet) {
  vec4 a = texture2D(uNoise, p * 0.21), b = texture2D(uNoise, p * 1.37 + 0.3), c = texture2D(uNoise, p * 3.9 + 0.7); float lump = clods(p, texture2D(uNoise, p * 0.43), b, c);
  vec3 sand = mix(vec3(0.47, 0.32, 0.165), vec3(0.66, 0.50, 0.30), a.r * 0.75 + b.r * 0.35) * (0.80 + 0.22 * c.g + 0.24 * texture2D(uNoise, p * 9.7 + 0.2).g); { vec4 sp = texture2D(uNoise, p * 6.3 + 0.55); sand = mix(sand, vec3(0.27, 0.19, 0.12), smoothstep(0.80, 0.95, sp.b) * 0.45); } sand *= mix(1.0, 0.80 + 0.34 * lump, gTurn);
  vec3 earth = mix(vec3(0.115, 0.075, 0.046), vec3(0.235, 0.16, 0.098), a.r * 0.6 + b.r * 0.4) * (0.70 + 0.42 * c.g + 0.38 * lump * loose);
  vec3 clay = mix(vec3(0.33, 0.175, 0.085), vec3(0.47, 0.285, 0.15), b.r * 0.8 + a.r * 0.3) * (0.8 + 0.3 * c.g);
  vec4 s1 = texture2D(uNoise, p * 0.62 + 0.11); float stone = max(s1.b, b.b * 0.72); vec3 grav = mix(vec3(0.155, 0.125, 0.095), mix(vec3(0.27, 0.245, 0.215), vec3(0.47, 0.43, 0.375), smoothstep(0.55, 0.95, stone)), smoothstep(0.12, 0.42, stone)) * (0.72 + 0.4 * c.g + 0.25 * a.r);
  Gnd g; g.col = earth * w.x + clay * w.y + grav * w.z + sand * w.w;
  float cav = dot(w, vec4(mix(0.9, 0.70 + 0.42 * lump, loose), mix(0.95, 0.72 + 0.38 * lump, loose), 0.55 + 0.5 * stone, 0.98)); g.col *= cav;
  float damp = smoothstep(0.15, 0.7, wet); g.col *= mix(vec3(1.0), vec3(0.42, 0.40, 0.38) + 0.08, damp);
  g.rough = mix(0.96, 0.62, damp); g.rough = mix(g.rough, 0.16 + 0.3 * (1.0 - a.r), smoothstep(0.82, 0.98, wet) * (0.55 + 0.45 * smoothstep(0.4, 0.6, a.r)));
  return g;
}`;
