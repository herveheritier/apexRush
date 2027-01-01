/* APEX RUSH — textures procédurales détaillées (tuilables, sans fichier externe)
   Chaque couche est une image RGBA 256×256 : RGB = modulation de couleur (0.5 = neutre,
   décodé ×2 dans le shader), A = hauteur (relief utilisé pour la normale et la rugosité). */
(function () {
  'use strict';
  const AR = window.AR;
  const TAU = Math.PI * 2;
  const SIZE = 256;

  // ---------- Bruit de valeur périodique (tuilage parfait) ----------
  function h2(x, y, seed) {
    let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  // Bruit lisse périodique sur [0,1)² avec `per` cases par côté
  function vnoise(u, v, per, seed) {
    const x = u * per, y = v * per;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = smooth(x - x0), fy = smooth(y - y0);
    const xa = ((x0 % per) + per) % per, xb = (xa + 1) % per;
    const ya = ((y0 % per) + per) % per, yb = (ya + 1) % per;
    const a = h2(xa, ya, seed), b = h2(xb, ya, seed), c = h2(xa, yb, seed), d = h2(xb, yb, seed);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  // fBm périodique : `base` cases au premier octave, doublé à chaque octave
  function fbm(u, v, base, oct, seed, gain) {
    let sum = 0, amp = 1, norm = 0, per = base;
    gain = gain || 0.5;
    for (let i = 0; i < oct; i++) {
      sum += amp * vnoise(u, v, per, seed + i * 101);
      norm += amp; amp *= gain; per *= 2;
    }
    return sum / norm;
  }
  function ridged(u, v, base, oct, seed) {
    let sum = 0, amp = 1, norm = 0, per = base;
    for (let i = 0; i < oct; i++) {
      const n = 1 - Math.abs(vnoise(u, v, per, seed + i * 37) * 2 - 1);
      sum += amp * n * n; norm += amp; amp *= 0.55; per *= 2;
    }
    return sum / norm;
  }
  const clamp01 = (v) => (v < 0 ? 0 : (v > 1 ? 1 : v));
  const mix = (a, b, t) => a + (b - a) * t;

  // ---------- Générateurs de couches ----------
  const LAYERS = [];
  function addLayer(name, fn) { LAYERS.push({ name, fn }); }

  // 0 — Asphalte : granulat, liant, fissures et taches d'huile
  addLayer('asphalt', (u, v) => {
    const macro = fbm(u, v, 4, 5, 11);
    const stone = h2(Math.floor(u * 256), Math.floor(v * 256), 7);
    const mid = fbm(u, v, 32, 3, 41);
    const crack = Math.pow(1 - Math.abs(ridged(u, v, 3, 4, 91) - 0.5) * 2, 18);
    let g = 0.46 + (macro - 0.5) * 0.16 + (mid - 0.5) * 0.14;
    // granulat clair et sombre
    const speck = stone > 0.82 ? (stone - 0.82) * 2.2 : (stone < 0.16 ? -(0.16 - stone) * 1.6 : 0);
    g += speck * 0.34;
    g -= crack * 0.26;
    const oil = clamp01((fbm(u, v, 2, 3, 201) - 0.58) * 4);
    g -= oil * 0.10;
    const r = clamp01(g * 0.98), gg = clamp01(g * 1.0), b = clamp01(g * 1.04 + 0.01);
    const h = clamp01(0.5 + (stone - 0.5) * 0.32 + (mid - 0.5) * 0.25 - crack * 0.4);
    return [r, gg, b, h];
  });

  // 1 — Herbe : mèches, touffes, zones sèches
  addLayer('grass', (u, v) => {
    const patch = fbm(u, v, 3, 4, 301);
    const clump = fbm(u, v, 16, 3, 311);
    const blade = vnoise(u * 9, v, 48, 321) * 0.5 + vnoise(u, v * 9, 48, 331) * 0.5;
    const dry = clamp01((fbm(u, v, 2, 3, 341) - 0.55) * 3.2);
    let g = 0.42 + (patch - 0.5) * 0.20 + (clump - 0.5) * 0.18 + (blade - 0.5) * 0.26;
    let r = g * (0.62 + dry * 0.55), gg = g * (1.06 - dry * 0.06), b = g * (0.40 + dry * 0.02);
    const h = clamp01(0.5 + (blade - 0.5) * 0.6 + (clump - 0.5) * 0.3);
    return [clamp01(r * 0.98), clamp01(gg), clamp01(b * 1.04), h];
  });

  // 2 — Sable / gravier : ondulations et cailloux
  addLayer('sand', (u, v) => {
    const ripple = Math.sin((v + fbm(u, v, 3, 4, 401) * 0.28) * TAU * 6) * 0.5 + 0.5;
    const grain = h2(Math.floor(u * 256), Math.floor(v * 256), 421);
    const macro = fbm(u, v, 5, 4, 431);
    const pebble = grain > 0.9 ? (grain - 0.9) * 6 : 0;
    let g = 0.50 + (macro - 0.5) * 0.16 + (ripple - 0.5) * 0.12 + (grain - 0.5) * 0.16 + pebble * 0.10;
    const h = clamp01(0.5 + (ripple - 0.5) * 0.35 + (grain - 0.5) * 0.4 + pebble * 0.2);
    return [clamp01(g * 1.06), clamp01(g * 0.96), clamp01(g * 0.78), h];
  });

  // 3 — Béton : coulures, granulat, joints
  addLayer('concrete', (u, v) => {
    const macro = fbm(u, v, 3, 5, 501);
    const mid = fbm(u, v, 12, 4, 511);
    const grain = h2(Math.floor(u * 256), Math.floor(v * 256), 521);
    const streak = vnoise(u * 6, v, 4, 531);
    let g = 0.50 + (macro - 0.5) * 0.18 + (mid - 0.5) * 0.14 + (grain - 0.5) * 0.10 + (streak - 0.5) * 0.10;
    const seam = Math.min(Math.abs(((u * 4) % 1) - 0.5), Math.abs(((v * 4) % 1) - 0.5));
    const joint = seam > 0.487 ? 1 : 0;
    g -= joint * 0.22;
    const h = clamp01(0.5 + (grain - 0.5) * 0.28 + (mid - 0.5) * 0.26 - joint * 0.35);
    return [clamp01(g * 1.02), clamp01(g), clamp01(g * 0.98), h];
  });

  // 4 — Carbone : sergé 2×2
  addLayer('carbon', (u, v) => {
    const N = 16;
    const cu = u * N, cv = v * N;
    const iu = Math.floor(cu), iv = Math.floor(cv);
    const fu = cu - iu, fv = cv - iv;
    const twill = ((iu + iv) % 4) < 2;
    const warp = twill ? Math.sin(fu * Math.PI) : Math.sin(fv * Math.PI);
    const weft = twill ? Math.cos(fv * Math.PI) : Math.cos(fu * Math.PI);
    const strand = twill ? 0.55 + 0.35 * warp : 0.30 + 0.20 * weft;
    const fiber = fbm(u, v, 64, 2, 601) * 0.16 - 0.08;
    const g = 0.48 + (strand - 0.5) * 0.55 + fiber;
    const h = clamp01(0.5 + (warp - 0.5) * 0.7);
    return [clamp01(g * 0.98), clamp01(g * 0.99), clamp01(g * 1.03), h];
  });

  // 5 — Métal brossé : rayures directionnelles, micro-taches
  addLayer('metal', (u, v) => {
    const brush = vnoise(u * 4, v, 128, 701) * 0.6 + vnoise(u * 2, v, 64, 711) * 0.4;
    const macro = fbm(u, v, 4, 4, 721);
    const scratch = Math.pow(vnoise(u * 3, v, 22, 731), 7) * 0.5;
    const g = 0.50 + (brush - 0.5) * 0.22 + (macro - 0.5) * 0.14 - scratch * 0.28;
    return [clamp01(g), clamp01(g * 1.005), clamp01(g * 1.02), clamp01(0.5 + (brush - 0.5) * 0.6)];
  });

  // 6 — Caoutchouc : grain fin, sculptures en chevrons
  addLayer('tire', (u, v) => {
    const grain = fbm(u, v, 32, 3, 801);
    const groove = Math.pow(Math.abs(Math.sin((u * 8 + Math.abs(v - 0.5) * 4) * Math.PI)), 0.4);
    const block = groove < 0.55 ? 0 : 1;
    const g = 0.46 + (grain - 0.5) * 0.22 + block * 0.10;
    const h = clamp01(0.35 + block * 0.4 + (grain - 0.5) * 0.2);
    return [clamp01(g * 0.99), clamp01(g), clamp01(g * 1.03), h];
  });

  // 7 — Peinture usée (vibreurs) : éclats et traces de gomme
  addLayer('paint', (u, v) => {
    const chip = clamp01((fbm(u, v, 9, 4, 901) - 0.56) * 5);
    const grain = fbm(u, v, 48, 2, 911);
    const g = 0.52 + (grain - 0.5) * 0.16 - chip * 0.30;
    const h = clamp01(0.5 + (grain - 0.5) * 0.3 - chip * 0.35);
    return [clamp01(g), clamp01(g), clamp01(g), h];
  });

  // Construit les données RGBA de toutes les couches
  function buildLayers() {
    const data = new Uint8Array(SIZE * SIZE * 4 * LAYERS.length);
    const names = {};
    for (let l = 0; l < LAYERS.length; l++) {
      const fn = LAYERS[l].fn;
      names[LAYERS[l].name] = l;
      const off = l * SIZE * SIZE * 4;
      for (let y = 0; y < SIZE; y++) {
        const v = y / SIZE;
        for (let x = 0; x < SIZE; x++) {
          const u = x / SIZE;
          const c = fn(u, v);
          const o = off + (y * SIZE + x) * 4;
          data[o] = Math.round(clamp01(c[0]) * 255);
          data[o + 1] = Math.round(clamp01(c[1]) * 255);
          data[o + 2] = Math.round(clamp01(c[2]) * 255);
          data[o + 3] = Math.round(clamp01(c[3]) * 255);
        }
      }
    }
    return { size: SIZE, layers: LAYERS.length, names, data };
  }

  AR.Tex = { buildLayers, LAYER_NAMES: LAYERS.map((l) => l.name) };
})();
