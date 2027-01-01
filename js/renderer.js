/* APEX RUSH — moteur de rendu WebGL2 : ciel, ombres, PBR simplifié, voitures, particules, traces */
(function () {
  'use strict';
  const AR = window.AR;
  const { M4, V, clamp, lerp, mod } = AR.M;

  // ============================================================
  //  Shaders GLSL ES 3.00
  // ============================================================
  const VS_WORLD = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
layout(location=3) in vec3 aColor;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out vec3 vColor;
out vec4 vLightPos;
out vec3 vLocal;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(uModel) * aNormal;
  vUV = aUV;
  vColor = aColor;
  vLocal = aPos;
  vLightPos = uLightVP * w;
  gl_Position = uViewProj * w;
}`;

  const FS_WORLD = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in vec3 vColor;
in vec4 vLightPos;
in vec3 vLocal;
uniform sampler2D uShadowMap;
uniform sampler2D uTexture;
uniform highp sampler2DArray uDetailTex;
uniform float uTexLayer;
uniform float uTexScale;
uniform float uTexLocal;
uniform float uTexBump;
uniform vec3 uCamPos;
uniform vec3 uLightDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uGroundColor;
uniform vec3 uFogColor;
uniform vec3 uZenith;
uniform vec3 uTint;
uniform vec3 uBaseColor;
uniform float uRoughness;
uniform float uMetalness;
uniform float uEmissive;
uniform float uDetail;
uniform float uUseTexture;
uniform float uUseTint;
uniform float uShadowOn;
uniform float uFogDensity;
uniform float uShadowTexel;
uniform float uTime;
out vec4 outColor;
const float PI = 3.14159265;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 envSky(vec3 d) {
  float t = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uFogColor * 1.06, uZenith, pow(t, 0.6));
  float sd = max(dot(d, normalize(uLightDir)), 0.0);
  col += uSunColor * (pow(sd, 8.0) * 0.25 + pow(sd, 64.0) * 0.5);
  return col;
}
float shadowCalc(vec4 lp, float ndl) {
  if (uShadowOn < 0.5) return 1.0;
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = max(0.0016 * (1.0 - ndl), 0.00045);
  float sh = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float d = texture(uShadowMap, p.xy + vec2(float(x), float(y)) * uShadowTexel).r;
      sh += (p.z - bias > d) ? 0.0 : 1.0;
    }
  }
  return sh / 9.0;
}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 L = normalize(uLightDir);
  vec3 albedo = vColor;
  if (uUseTint > 0.5) albedo = uTint * (0.94 + 0.06 * vnoise(vWorld.xz * 2.0));
  if (uDetail > 0.5) {
    if (uDetail < 1.5) {
      // Asphalte : grain fin, taches, et zone centrale plus sombre (gomme déposée)
      float grain = hash21(floor(vWorld.xz * 42.0));
      float patches = vnoise(vWorld.xz * 0.22);
      float line = smoothstep(0.22, 0.72, abs(vUV.y));
      float streak = vnoise(vec2(vWorld.x * 0.03, vWorld.z * 0.9));
      albedo *= (0.86 + 0.14 * line) * (0.86 + 0.22 * grain) * (0.9 + 0.18 * patches) * (0.95 + 0.08 * streak);
    } else if (uDetail < 2.5) {
      float n = vnoise(vWorld.xz * 0.8) * 0.55 + vnoise(vWorld.xz * 5.2) * 0.45;
      albedo *= 0.70 + 0.58 * n;
      albedo = mix(albedo, albedo * vec3(1.25, 1.08, 0.78), smoothstep(0.55, 0.9, vnoise(vWorld.xz * 0.16 + 7.0)) * 0.35);
    } else {
      float n = vnoise(vWorld.xz * 1.4) * 0.6 + vnoise(vWorld.xy * 3.0 + vWorld.z) * 0.4;
      albedo *= 0.84 + 0.22 * n;
    }
  }
  if (uUseTexture > 0.5) albedo = texture(uTexture, vUV).rgb * vColor;
  float texHeight = 0.5;
  if (uTexLayer >= 0.0) {
    vec2 duv;
    if (uTexLocal > 0.5) {
      vec3 an = abs(N);
      duv = an.x > 0.6 ? vLocal.zy : (an.z > 0.6 ? vLocal.xy : vLocal.xz);
    } else duv = vWorld.xz;
    duv *= uTexScale;
    if (uTexLocal < 0.5) {
      // Déformation lente : casse la grille de répétition du tuilage
      duv += (vec2(vnoise(vWorld.xz * 0.37), vnoise(vWorld.xz * 0.29 + 5.0)) - 0.5) * 2.2;
    }
    vec4 dt = texture(uDetailTex, vec3(duv, uTexLayer));
    texHeight = dt.a;
    float eps = 1.0 / 256.0 / max(uTexScale, 0.01);
    float hx = texture(uDetailTex, vec3(duv + vec2(eps, 0.0), uTexLayer)).a;
    float hy = texture(uDetailTex, vec3(duv + vec2(0.0, eps), uTexLayer)).a;
    vec2 grad = vec2(hx - texHeight, hy - texHeight) * uTexBump * 2.2;
    vec3 Tn = normalize(cross(N, abs(N.y) < 0.94 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 Bn = cross(N, Tn);
    N = normalize(N - Tn * grad.x - Bn * grad.y);
    albedo *= dt.rgb * 2.0;
  }
  albedo *= uBaseColor;

  float dist = length(uCamPos - vWorld);
  float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  if (uEmissive > 0.5) {
    vec3 em = albedo * uEmissive;
    outColor = vec4(mix(em, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
    return;
  }

  float ndl = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 1e-4);
  float roughness = clamp(uRoughness + (uTexLayer >= 0.0 ? (texHeight - 0.5) * 0.30 : 0.0), 0.045, 1.0);
  float metal = clamp(uMetalness, 0.0, 1.0);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  float sh = shadowCalc(vLightPos, ndl);
  // Grain : bosses exposées, creux à l'ombre (auto-occlusion)
  float grainOcc = uTexLayer >= 0.0 ? mix(0.68, 1.0, smoothstep(0.16, 0.72, texHeight)) : 1.0;
  sh *= grainOcc;

  // Spéculaire GGX
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float alpha = roughness * roughness;
  float a2 = alpha * alpha;
  float dnm = ndh * ndh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dnm * dnm + 1e-6);
  float k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  float G = (ndl / (ndl * (1.0 - k) + k + 1e-5)) * (ndv / (ndv * (1.0 - k) + k + 1e-5));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  vec3 spec = D * G * F / (4.0 * ndl * ndv + 1e-4);
  vec3 kd = (1.0 - F) * (1.0 - metal);
  vec3 direct = (kd * albedo / PI + spec) * uSunColor * ndl * sh * 3.7;

  // Lumière d'ambiance hémisphérique (ciel / rebond du sol)
  vec3 hemi = mix(uGroundColor, uSkyColor, N.y * 0.5 + 0.5);
  vec3 ambient = albedo * hemi * (0.42 + 0.24 * max(N.y, 0.0)) * (1.0 - 0.5 * metal);

  // Reflets de l'environnement : peinture, verre, métal
  vec3 R = reflect(-V, N);
  vec3 env = envSky(R);
  float fres = pow(1.0 - ndv, 5.0);
  vec3 Fr = F0 + (max(vec3(1.0 - roughness), F0) - F0) * fres;
  float envStrength = (1.0 - roughness) * (1.0 - roughness * 0.45);
  vec3 reflection = env * Fr * envStrength * (0.45 + 0.55 * sh) * mix(1.0, 1.6, metal);
  // Reflet du soleil (halo net sur les carrosseries)
  float sunSpec = pow(max(dot(R, L), 0.0), mix(220.0, 4.0, roughness)) * (1.0 - roughness) * 1.7 * sh;
  reflection += uSunColor * sunSpec * (0.6 + metal);

  float ao = mix(0.78, 1.0, smoothstep(-0.18, 0.42, N.y)) * mix(0.82, 1.0, grainOcc);
  vec3 col = (ambient + direct) * ao + reflection;
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
  outColor = vec4(col, 1.0);
}`;

  const VS_SHADOW = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uModel;
uniform mat4 uLightVP;
void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;

  const FS_SHADOW = `#version 300 es
precision highp float;
void main() { }`;

  const VS_SKY = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

  const FS_SKY = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uLightDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uZenith;
uniform vec3 uGroundColor;
uniform float uTime;
out vec4 outColor;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec4 fp = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(fp.xyz / fp.w - uCamPos);
  vec3 L = normalize(uLightDir);
  float y = dir.y;
  vec3 col;
  if (y >= 0.0) {
    float t = pow(clamp(y, 0.0, 1.0), 0.52);
    col = mix(uFogColor * 1.04, uZenith, t);
    float sd = max(dot(dir, L), 0.0);
    col += uSunColor * (pow(sd, 1500.0) * 9.0 + pow(sd, 90.0) * 0.5 + pow(sd, 9.0) * 0.22);
    // Nuages procéduraux
    vec2 uv = dir.xz / (max(y, 0.045) + 0.17) * 0.62;
    uv += vec2(uTime * 0.0045, uTime * 0.0018);
    float n = 0.0, amp = 0.55;
    vec2 q = uv;
    for (int i = 0; i < 5; i++) {
      n += amp * vnoise(q);
      q = q * 2.07 + vec2(13.1, 7.7);
      amp *= 0.5;
    }
    float cov = smoothstep(0.50, 0.80, n) * smoothstep(0.012, 0.20, y);
    float lit = pow(max(sd, 0.0), 2.0);
    vec3 cloudCol = mix(vec3(0.66, 0.72, 0.81), vec3(1.0, 0.95, 0.88), 0.2 + 0.8 * lit);
    col = mix(col, cloudCol, cov * 0.78);
    col = mix(col, uFogColor * 1.04, smoothstep(0.10, 0.0, y) * 0.7);
  } else {
    col = mix(uFogColor * 1.04, uGroundColor * 0.9, smoothstep(0.0, -0.2, y));
  }
  float disk = smoothstep(0.99965, 0.99992, dot(dir, L));
  col = mix(col, vec3(1.0, 0.94, 0.8) * 2.6, disk);
  outColor = vec4(col, 1.0);
}`;

  const VS_SKID = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aAlpha;
uniform mat4 uViewProj;
out float vA;
void main() { vA = aAlpha; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

  const FS_SKID = `#version 300 es
precision highp float;
in float vA;
out vec4 outColor;
void main() { outColor = vec4(0.012, 0.012, 0.014, vA); }`;

  const VS_PART = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in float aSize;
layout(location=2) in vec4 aColor;
uniform mat4 uViewProj;
uniform float uPointScale;
out vec4 vColor;
void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(aSize * uPointScale / max(clip.w, 0.1), 1.0, 240.0);
  vColor = aColor;
}`;

  const FS_PART = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float a = smoothstep(0.5, 0.06, r) * vColor.a;
  if (a < 0.004) discard;
  outColor = vec4(vColor.rgb, a);
}`;

  // ============================================================
  //  Matériaux
  // ============================================================
  const MATERIALS = {
    asphalt: { rough: 0.9, metal: 0.0, detail: 0, cast: false, tex: 'asphalt', scale: 1.15, bump: 0.5 },
    line: { rough: 0.72, metal: 0.0, detail: 0, cast: false, tex: 'paint', scale: 0.8, bump: 0.35 },
    curb: { rough: 0.76, metal: 0.0, detail: 0, cast: false, tex: 'paint', scale: 0.7, bump: 0.5 },
    grass: { rough: 1.0, metal: 0.0, detail: 2, cast: false, tex: 'grass', scale: 0.26, bump: 0.9 },
    sand: { rough: 1.0, metal: 0.0, detail: 2, cast: false, tex: 'sand', scale: 0.46, bump: 0.9 },
    barrier: { rough: 0.46, metal: 0.35, detail: 0, cast: true, tex: 'metal', scale: 0.42, bump: 0.45 },
    concrete: { rough: 0.9, metal: 0.0, detail: 0, cast: true, tex: 'concrete', scale: 0.22, bump: 0.75 },
    metal: { rough: 0.38, metal: 0.72, detail: 0, cast: true, tex: 'metal', scale: 0.55, bump: 0.45 },
    dark: { rough: 0.62, metal: 0.25, detail: 0, cast: true },
    building: { rough: 0.82, metal: 0.05, detail: 0, cast: true, tex: 'concrete', scale: 0.14, bump: 0.45 },
    tree: { rough: 1.0, metal: 0.0, detail: 0, cast: true },
    tire: { rough: 0.95, metal: 0.0, detail: 0, cast: true, tex: 'tire', scale: 0.8, bump: 0.7 },
    mountain: { rough: 1.0, metal: 0.0, detail: 0, cast: false },
    decal: { rough: 0.62, metal: 0.0, detail: 0, cast: false, texture: true },
    light: { rough: 0.3, metal: 0.0, detail: 0, cast: false, emissive: 2.6 },
    carPaint: { rough: 0.235, metal: 0.42, detail: 0, tint: true },
    carCarbon: { rough: 0.4, metal: 0.25, detail: 0, tex: 'carbon', scale: 5.5, local: true, bump: 0.8 },
    carGlass: { rough: 0.055, metal: 0.85, detail: 0 },
    carTire: { rough: 0.93, metal: 0.0, detail: 0, tex: 'tire', scale: 5.0, local: true, bump: 0.6 },
    carRim: { rough: 0.24, metal: 0.9, detail: 0, tex: 'metal', scale: 4.0, local: true, bump: 0.35 },
    carRimDark: { rough: 0.48, metal: 0.6, detail: 0, tex: 'metal', scale: 4.0, local: true, bump: 0.35 },
    carHead: { rough: 0.3, metal: 0.1, detail: 0, emissive: 3.2 },
    carTail: { rough: 0.3, metal: 0.1, detail: 0, emissive: 1.2 }
  };
  const CAR_BATCH_MAT = { paint: 'carPaint', carbon: 'carCarbon', glass: 'carGlass', tire: 'carTire', rim: 'carRim', rimDark: 'carRimDark', trim: 'carRimDark', head: 'carHead', tail: 'carTail' };

  const QUALITY = {
    low: { dpr: 1.0, shadow: false, size: 512, extent: 60, particles: 0.35, far: 1700 },
    medium: { dpr: 1.5, shadow: true, size: 1024, extent: 74, particles: 0.7, far: 2800 },
    high: { dpr: 2.0, shadow: true, size: 2048, extent: 88, particles: 1.0, far: 3900 }
  };

  // ============================================================
  //  Renderer
  // ============================================================
  class Renderer {
    constructor(canvas, track) {
      this.canvas = canvas;
      this.track = track;
      const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error("WebGL2 n'est pas disponible dans ce navigateur. Utilisez Chrome, Edge, Firefox ou Safari récent avec l'accélération matérielle activée.");
      this.gl = gl;
      this.quality = 'high';
      this.dprCap = 2; this.shadowSize = 2048; this.shadowExtent = 88; this.shadows = true; this.particleMul = 1; this.far = 3900;
      this.time = 0;
      this.identity = M4.identity();
      this._initGL();
      this._initAssets();
      this._initDynamics();
      this._initShadow();
      this.setQuality('high');
    }

    _compile(type, src) {
      const gl = this.gl, sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error('Erreur de compilation GLSL : ' + log);
      }
      return sh;
    }
    _program(vsSrc, fsSrc, uniforms) {
      const gl = this.gl, vs = this._compile(gl.VERTEX_SHADER, vsSrc), fs = this._compile(gl.FRAGMENT_SHADER, fsSrc);
      const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(prog); throw new Error('Erreur de liaison GLSL : ' + log); }
      gl.deleteShader(vs); gl.deleteShader(fs);
      const u = {};
      for (const k of uniforms) u[k] = gl.getUniformLocation(prog, k);
      return { prog, u };
    }

    _initGL() {
      const gl = this.gl;
      this.progWorld = this._program(VS_WORLD, FS_WORLD, ['uModel', 'uViewProj', 'uLightVP', 'uShadowMap', 'uTexture', 'uDetailTex', 'uTexLayer', 'uTexScale', 'uTexLocal', 'uTexBump', 'uCamPos', 'uLightDir', 'uSunColor', 'uSkyColor', 'uGroundColor', 'uFogColor', 'uZenith', 'uTint', 'uBaseColor', 'uRoughness', 'uMetalness', 'uEmissive', 'uDetail', 'uUseTexture', 'uUseTint', 'uShadowOn', 'uFogDensity', 'uShadowTexel', 'uTime']);
      this.progShadow = this._program(VS_SHADOW, FS_SHADOW, ['uModel', 'uLightVP']);
      this.progSky = this._program(VS_SKY, FS_SKY, ['uInvViewProj', 'uCamPos', 'uLightDir', 'uSunColor', 'uFogColor', 'uZenith', 'uGroundColor', 'uTime']);
      this.progSkid = this._program(VS_SKID, FS_SKID, ['uViewProj']);
      this.progPart = this._program(VS_PART, FS_PART, ['uViewProj', 'uPointScale']);
      this.emptyVao = gl.createVertexArray();
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(0.73, 0.80, 0.87, 1.0);
    }

    _initAssets() {
      const gl = this.gl, Geo = AR.Geo;
      this.atlas = Geo.createAtlas();
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') || gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
      const maxAniso = aniso ? Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1) : 0;
      // Texture de l'atlas (unité 1)
      this.atlasTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso && maxAniso > 1) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

      // Textures de détail procédurales (tableau 2D, unité 2)
      this.texLayerIdx = {};
      this.detailTex = null;
      try {
        const L = AR.Tex.buildLayers();
        this.texLayerIdx = L.names;
        this.detailTex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detailTex);
        gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, L.size, L.size, L.layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, L.data);
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
        if (aniso && maxAniso > 1) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
      } catch (err) {
        console.warn('Textures de détail indisponibles, rendu procédural de secours', err);
        this.detailTex = null; this.texLayerIdx = {};
      }

      // Monde
      const builders = Geo.buildWorld(this.track, this.atlas);
      this.worldBatches = [];
      for (const name in builders) {
        const b = builders[name];
        if (!b.count) continue;
        this.worldBatches.push({ name, vao: this._upload(b), count: b.idx.length, mat: name });
      }
      // Voiture (maillages partagés)
      const carBuilders = Geo.buildCarMeshes();
      this.carBatches = {};
      for (const name in carBuilders) {
        const b = carBuilders[name];
        this.carBatches[name] = { vao: this._upload(b), count: b.idx.length };
      }
    }

    _upload(b) {
      const gl = this.gl;
      const n = b.count, data = new Float32Array(n * 11);
      for (let i = 0; i < n; i++) {
        const o = i * 11;
        data[o] = b.pos[i * 3]; data[o + 1] = b.pos[i * 3 + 1]; data[o + 2] = b.pos[i * 3 + 2];
        data[o + 3] = b.nor[i * 3]; data[o + 4] = b.nor[i * 3 + 1]; data[o + 5] = b.nor[i * 3 + 2];
        data[o + 6] = b.uv[i * 2]; data[o + 7] = b.uv[i * 2 + 1];
        data[o + 8] = b.col[i * 3]; data[o + 9] = b.col[i * 3 + 1]; data[o + 10] = b.col[i * 3 + 2];
      }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 44;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 32);
      const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b.idx), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return vao;
    }

    _initDynamics() {
      const gl = this.gl;
      // Traces de pneus
      this.skidMax = 4200;
      this.skidData = new Float32Array(this.skidMax * 24);
      this.skidHead = 0; this.skidTotal = 0; this.skidDirty = false; this.skidStates = new Map();
      this.skidVao = gl.createVertexArray(); gl.bindVertexArray(this.skidVao);
      this.skidVbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.skidVbo); gl.bufferData(gl.ARRAY_BUFFER, this.skidData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
      gl.bindVertexArray(null);
      // Particules
      this.parts = [];
      this.partMax = 620;
      this.partData = new Float32Array(this.partMax * 8);
      this.partVao = gl.createVertexArray(); gl.bindVertexArray(this.partVao);
      this.partVbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.partVbo); gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
      gl.bindVertexArray(null);
    }

    _initShadow() {
      const gl = this.gl;
      if (!this.shadows) { this.lightVP = M4.identity(); return; }
      const size = this.shadowSize;
      if (this.shadowFbo) { gl.deleteFramebuffer(this.shadowFbo); gl.deleteTexture(this.shadowTex); gl.deleteRenderbuffer(this.shadowRbo); }
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.shadowRbo = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.shadowRbo);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.shadowRbo);
      gl.drawBuffers([gl.NONE]);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        console.warn('Shadow framebuffer incomplet, ombres désactivées', status);
        this.shadows = false;
      }
    }

    setQuality(q) {
      const cfg = QUALITY[q] || QUALITY.high;
      this.quality = QUALITY[q] ? q : 'high';
      const sizeChanged = this.shadowSize !== cfg.size;
      this.dprCap = cfg.dpr; this.shadowSize = cfg.size; this.shadowExtent = cfg.extent; this.shadows = cfg.shadow; this.particleMul = cfg.particles; this.far = cfg.far;
      if (this.gl) { if (this.shadows && (sizeChanged || !this.shadowFbo)) this._initShadow(); else if (!this.shadows) this.lightVP = M4.identity(); }
    }

    resize(cssW, cssH, dpr) {
      const scale = Math.min(dpr || 1, this.dprCap);
      const w = Math.max(320, Math.round(cssW * scale)), h = Math.max(200, Math.round(cssH * scale));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    }

    // ---------- Uniformes communs ----------
    _setWorldMaterial(matName, opts) {
      const gl = this.gl, u = this.progWorld.u, m = MATERIALS[matName];
      opts = opts || {};
      gl.uniform1f(u.uUseTexture, m.texture ? 1 : 0);
      gl.uniform1f(u.uUseTint, m.tint ? 1 : 0);
      gl.uniform3f(u.uTint, opts.tint ? opts.tint[0] : 1, opts.tint ? opts.tint[1] : 1, opts.tint ? opts.tint[2] : 1);
      gl.uniform3f(u.uBaseColor, 1, 1, 1);
      gl.uniform1f(u.uRoughness, m.rough);
      gl.uniform1f(u.uMetalness, m.metal);
      gl.uniform1f(u.uEmissive, opts.emissive !== undefined ? opts.emissive : (m.emissive || 0));
      gl.uniform1f(u.uDetail, m.detail);
      const layer = (m.tex && this.texLayerIdx[m.tex] !== undefined) ? this.texLayerIdx[m.tex] : -1;
      gl.uniform1f(u.uTexLayer, layer);
      gl.uniform1f(u.uTexScale, m.scale || 1);
      gl.uniform1f(u.uTexLocal, m.local ? 1 : 0);
      gl.uniform1f(u.uTexBump, m.bump !== undefined ? m.bump : 1);
    }

    // ---------- Rendu principal ----------
    render(scene) {
      const gl = this.gl, w = this.canvas.width, h = this.canvas.height;
      const camPos = scene.camPos, camTarget = scene.camTarget;
      const tanHalf = Math.tan((scene.fov * Math.PI / 180) / 2);
      const proj = M4.perspective(scene.fov * Math.PI / 180, w / h, 0.12, this.far);
      const view = M4.lookAt(camPos, camTarget, [0, 1, 0]);
      const viewProj = M4.mul(proj, view);
      const invViewProj = M4.invert(viewProj);
      this.time = scene.time || 0;
      const lightDir = V.norm([0.60, 0.40, 0.32]);
      const fogColor = [0.72, 0.80, 0.87];
      const zenith = [0.075, 0.225, 0.52];

      // ---------- Matrice de lumière (suit le joueur) ----------
      if (this.shadows) {
        const f = scene.focus || [camTarget[0], 0, camTarget[2]];
        const snap = 2.0;
        const cx = Math.round(f[0] / snap) * snap, cz = Math.round(f[2] / snap) * snap;
        const eye = [cx + lightDir[0] * 160, 160 * lightDir[1], cz + lightDir[2] * 160];
        const lv = M4.lookAt(eye, [cx, 0, cz], [0, 1, 0]);
        const E = this.shadowExtent;
        const lp = M4.ortho(-E, E, -E, E, 1, 360);
        this.lightVP = M4.mul(lp, lv);
      } else this.lightVP = M4.identity();

      // ---------- Passe d'ombre ----------
      if (this.shadows) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.viewport(0, 0, this.shadowSize, this.shadowSize);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
        gl.colorMask(false, false, false, false);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(this.progShadow.prog);
        gl.uniformMatrix4fv(this.progShadow.u.uLightVP, false, this.lightVP);
        for (const b of this.worldBatches) {
          if (!MATERIALS[b.mat].cast) continue;
          gl.uniformMatrix4fv(this.progShadow.u.uModel, false, this.identity);
          gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, 0);
        }
        this._drawCarsShadow(scene.cars);
        gl.colorMask(true, true, true, true);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      // ---------- Image ----------
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.clearColor(fogColor[0], fogColor[1], fogColor[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // Ciel
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.useProgram(this.progSky.prog);
      let u = this.progSky.u;
      gl.uniformMatrix4fv(u.uInvViewProj, false, invViewProj);
      gl.uniform3f(u.uCamPos, camPos[0], camPos[1], camPos[2]);
      gl.uniform3f(u.uLightDir, lightDir[0], lightDir[1], lightDir[2]);
      gl.uniform3f(u.uSunColor, 1.0, 0.88, 0.72);
      gl.uniform3f(u.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
      gl.uniform3f(u.uZenith, zenith[0], zenith[1], zenith[2]);
      gl.uniform3f(u.uGroundColor, 0.22, 0.24, 0.20);
      gl.uniform1f(u.uTime, this.time);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true); gl.enable(gl.DEPTH_TEST);

      // Monde et voitures
      gl.useProgram(this.progWorld.prog);
      u = this.progWorld.u;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex || this.atlasTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detailTex);
      gl.uniform1i(u.uShadowMap, 0); gl.uniform1i(u.uTexture, 1); gl.uniform1i(u.uDetailTex, 2);
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniformMatrix4fv(u.uLightVP, false, this.lightVP);
      gl.uniform3f(u.uCamPos, camPos[0], camPos[1], camPos[2]);
      gl.uniform3f(u.uLightDir, lightDir[0], lightDir[1], lightDir[2]);
      gl.uniform3f(u.uSunColor, 1.0, 0.88, 0.72);
      gl.uniform3f(u.uSkyColor, 0.38, 0.56, 0.86);
      gl.uniform3f(u.uGroundColor, 0.22, 0.24, 0.20);
      gl.uniform3f(u.uFogColor, fogColor[0], fogColor[1], fogColor[2]);
      gl.uniform3f(u.uZenith, zenith[0], zenith[1], zenith[2]);
      gl.uniform1f(u.uShadowOn, this.shadows ? 1 : 0);
      gl.uniform1f(u.uFogDensity, 0.00104);
      gl.uniform1f(u.uShadowTexel, 1 / this.shadowSize);
      gl.uniform1f(u.uTime, this.time);
      gl.uniformMatrix4fv(u.uModel, false, this.identity);
      for (const b of this.worldBatches) {
        this._setWorldMaterial(b.mat);
        gl.bindVertexArray(b.vao);
        gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, 0);
      }
      this._drawCars(scene.cars, viewProj);

      // Traces et particules (transparence)
      this._drawSkids(viewProj);
      this._drawParticles(viewProj, h);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    }

    _drawCarsShadow(cars) {
      if (!cars) return;
      const gl = this.gl, su = this.progShadow.u;
      for (const car of cars) {
        const root = M4.compose([car.x, 0, car.z], car.yaw, 0, 0);
        const body = this._bodyMatrix(root, car);
        for (const key of ['paint', 'carbon', 'glass', 'trim']) {
          const cb = this.carBatches[key]; if (!cb) continue;
          gl.uniformMatrix4fv(su.uModel, false, body);
          gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
        }
        for (let i = 0; i < 4; i++) {
          const wm = this._wheelMatrix(root, car, i);
          for (const key of ['tire', 'rim', 'rimDark']) {
            const cb = this.carBatches[key]; if (!cb) continue;
            gl.uniformMatrix4fv(su.uModel, false, wm);
            gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
          }
        }
      }
    }

    _bodyMatrix(root, car) {
      const heave = car.visHeave || 0, pitch = car.visPitch || 0, roll = car.visRoll || 0;
      if (!heave && !pitch && !roll) return root;
      const offset = M4.mul(M4.translation(0, heave, 0), M4.mul(M4.rotationX(pitch), M4.rotationZ(roll)));
      return M4.mul(root, offset);
    }

    _wheelMatrix(root, car, i) {
      const pos = Renderer.WHEEL_POS[i];
      const steer = i < 2 ? (car.steer || 0) : 0;
      const spin = (car.wheelSpinAngle && car.wheelSpinAngle[i]) || 0;
      const local = M4.mul(M4.translation(pos[0], pos[1], pos[2]), M4.mul(M4.rotationY(steer), M4.rotationX(spin)));
      return M4.mul(root, local);
    }

    _drawCars(cars, viewProj) {
      if (!cars) return;
      const gl = this.gl, u = this.progWorld.u;
      for (const car of cars) {
        const root = M4.compose([car.x, 0, car.z], car.yaw, 0, 0);
        const body = this._bodyMatrix(root, car);
        gl.uniformMatrix4fv(u.uModel, false, body);
        // Carrosserie et vitrage
        for (const key of ['paint', 'carbon', 'glass', 'trim']) {
          const cb = this.carBatches[key]; if (!cb) continue;
          this._setWorldMaterial(CAR_BATCH_MAT[key], { tint: key === 'paint' ? car.color : null });
          gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
        }
        // Feux avant
        {
          const cb = this.carBatches.head;
          this._setWorldMaterial('carHead', { emissive: 3.2 + Math.min(1, Math.abs(car.u || 0) / 70) * 0.8 });
          gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
        }
        // Feux arrière (plus intenses au freinage)
        {
          const cb = this.carBatches.tail;
          const braking = (car.brake > 0.12 || car.handbrake > 0.4) ? 6.0 : 1.25;
          this._setWorldMaterial('carTail', { emissive: braking });
          gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
        }
        // Roues
        for (let i = 0; i < 4; i++) {
          const wm = this._wheelMatrix(root, car, i);
          gl.uniformMatrix4fv(u.uModel, false, wm);
          for (const key of ['tire', 'rim', 'rimDark']) {
            const cb = this.carBatches[key]; if (!cb) continue;
            this._setWorldMaterial(CAR_BATCH_MAT[key], {});
            gl.bindVertexArray(cb.vao); gl.drawElements(gl.TRIANGLES, cb.count, gl.UNSIGNED_INT, 0);
          }
        }
      }
    }

    // ---------- Traces de pneus ----------
    clearSkids() {
      this.skidHead = 0; this.skidTotal = 0; this.skidDirty = true; this.skidStates.clear();
      const n = this.track.N;
      this._skidTrackKeys = null;
    }

    _pushSkid(x1, z1, x2, z2, y, halfW, alpha) {
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.015 || len > 6) return;
      const nx = -dz / len * halfW, nz = dx / len * halfW;
      const idx = this.skidHead;
      const o = idx * 24, d = this.skidData;
      const put = (k, x, z) => { const q = o + k * 4; d[q] = x; d[q + 1] = y; d[q + 2] = z; d[q + 3] = alpha; };
      put(0, x1 + nx, z1 + nz); put(1, x1 - nx, z1 - nz); put(2, x2 - nx, z2 - nz);
      put(3, x1 + nx, z1 + nz); put(4, x2 - nx, z2 - nz); put(5, x2 + nx, z2 + nz);
      this.skidHead = (idx + 1) % this.skidMax;
      this.skidTotal = Math.min(this.skidMax, this.skidTotal + 1);
      this.skidDirty = true;
    }

    updateSkids(car) {
      let st = this.skidStates.get(car);
      if (!st) { st = [{ on: false }, { on: false }, { on: false }, { on: false }]; this.skidStates.set(car, st); }
      if (car.resetCooldown > 0.3) { st[0].on = st[1].on = st[2].on = st[3].on = false; return; }
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      const rx = cy, rz = -sy, fx = sy, fz = cy;
      const inten = [car.skidF, car.skidF, car.skidR, car.skidR];
      const WHEELS = [[0.865, 1.325], [-0.865, 1.325], [0.865, -1.325], [-0.865, -1.325]];
      const canMark = !car.offroad && Math.abs(car.yaw) < 1e4;
      for (let i = 0; i < 4; i++) {
        const lx = WHEELS[i][0], lz = WHEELS[i][1];
        const wx = car.x + rx * lx + fx * lz, wz = car.z + rz * lx + fz * lz;
        const on = canMark && inten[i] > 0.22 && Math.abs(car.u) > 1.5;
        if (on) {
          if (st[i].on) {
            const alpha = clamp(0.16 + inten[i] * 0.42, 0.12, 0.6);
            this._pushSkid(st[i].x, st[i].z, wx, wz, 0.018 + (car.index || 0) * 0.0012, 0.11, alpha);
          }
          st[i].x = wx; st[i].z = wz; st[i].on = true;
        } else st[i].on = false;
      }
    }

    _drawSkids(viewProj) {
      if (!this.skidTotal) return;
      const gl = this.gl;
      gl.useProgram(this.progSkid.prog);
      gl.uniformMatrix4fv(this.progSkid.u.uViewProj, false, viewProj);
      gl.bindVertexArray(this.skidVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.skidVbo);
      if (this.skidDirty) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.skidData.subarray(0, this.skidTotal * 24)); this.skidDirty = false; }
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, 0, this.skidTotal * 6);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }

    // ---------- Particules (fumée, poussière) ----------
    emitSmoke(x, y, z, vx, vz, strength, dust, count) {
      const mul = this.particleMul;
      const n = Math.max(1, Math.round((count || 1) * mul));
      strength = clamp(strength, 0.1, 1.5);
      for (let k = 0; k < n; k++) {
        if (this.parts.length >= this.partMax) this.parts.shift();
        const r = () => Math.random() * 2 - 1;
        const life = 0.45 + Math.random() * 0.65;
        if (dust) {
          this.parts.push({
            x: x + r() * 0.3, y: y + Math.random() * 0.2, z: z + r() * 0.3,
            vx: vx * 0.22 + r() * 2.2, vy: 0.55 + Math.random() * 1.3, vz: vz * 0.22 + r() * 2.2,
            life, max: life, size: 0.55 + Math.random() * 0.9, r: 0.64, g: 0.55, b: 0.39,
            a: 0.24 * strength, grow: 1.9, drag: 0.93, grav: -0.25
          });
        } else {
          const c = 0.68 + Math.random() * 0.1;
          this.parts.push({
            x: x + r() * 0.18, y: y + Math.random() * 0.12, z: z + r() * 0.18,
            vx: vx * 0.16 + r() * 1.3, vy: 0.35 + Math.random() * 0.9, vz: vz * 0.16 + r() * 1.3,
            life, max: life, size: 0.42 + Math.random() * 0.75, r: c, g: c, b: c + 0.02,
            a: 0.20 * strength, grow: 2.3, drag: 0.925, grav: 0.12
          });
        }
      }
    }

    updateParticles(dt) {
      const ps = this.parts, n = ps.length;
      let w = 0, out = 0;
      for (let i = 0; i < n; i++) {
        const p = ps[i];
        p.life -= dt;
        if (p.life <= 0) continue;
        const dr = Math.pow(p.drag, dt * 60);
        p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr + p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.06) { p.y = 0.06; p.vy *= -0.2; }
        ps[w++] = p;
      }
      ps.length = w;
      const d = this.partData;
      for (let i = 0; i < w; i++) {
        const p = ps[i], f = p.life / p.max;
        const o = i * 8;
        d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z;
        d[o + 3] = p.size * (1 + (1 - f) * (p.grow || 1.6));
        d[o + 4] = p.r; d[o + 5] = p.g; d[o + 6] = p.b;
        d[o + 7] = p.a * Math.min(1, f * 3.0) * (0.35 + 0.65 * f);
      }
      this._partCount = w;
    }

    _drawParticles(viewProj, h) {
      const n = this._partCount || 0;
      if (!n) return;
      const gl = this.gl;
      gl.useProgram(this.progPart.prog);
      gl.uniformMatrix4fv(this.progPart.u.uViewProj, false, viewProj);
      gl.uniform1f(this.progPart.u.uPointScale, h * 0.9);
      gl.bindVertexArray(this.partVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.partData.subarray(0, n * 8));
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
  }

  Renderer.WHEEL_POS = [[0.865, 0.35, 1.325], [-0.865, 0.35, 1.325], [0.865, 0.35, -1.325], [-0.865, 0.35, -1.325]];
  AR.Renderer = Renderer;
})();
