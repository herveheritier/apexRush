/* APEX RUSH — géométrie procédurale : circuit, décors, voitures, atlas de panneaux */
(function () {
  'use strict';
  const AR = window.AR;
  const { clamp, lerp, mod, rng, TAU, V } = AR.M;
  const PI = Math.PI;

  // ============================================================
  //  Constructeur de maillages (positions, normales, UV, couleurs)
  // ============================================================
  class MeshBuilder {
    constructor() {
      this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.count = 0;
    }
    vert(x, y, z, nx, ny, nz, u, v, c) {
      const i = this.count++;
      this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u || 0, v || 0);
      this.col.push(c[0], c[1], c[2]);
      return i;
    }
    tri(a, b, c) { this.idx.push(a, b, c); }

    // Quadrilatère p0-p1-p2-p3. color : [r,g,b] ou 4 couleurs. opts : normal, normals[4], uvs[4]
    quad(p0, p1, p2, p3, color, opts) {
      opts = opts || {};
      const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
      let ax = e1[1] * e2[2] - e1[2] * e2[1], ay = e1[2] * e2[0] - e1[0] * e2[2], az = e1[0] * e2[1] - e1[1] * e2[0];
      const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
      const autoN = [ax, ay, az];
      const ns = opts.normals || null;
      const cols = Array.isArray(color[0]) ? color : [color, color, color, color];
      const uvs = opts.uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
      const pts = [p0, p1, p2, p3];
      const ids = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        let n = ns ? ns[i] : (opts.normal || autoN);
        ids[i] = this.vert(pts[i][0], pts[i][1], pts[i][2], n[0], n[1], n[2], uvs[i][0], uvs[i][1], cols[i]);
      }
      this.tri(ids[0], ids[1], ids[2]); this.tri(ids[0], ids[2], ids[3]);
    }

    // Face orientée avec normale explicite
    face(pts, n, color) {
      this.quad(pts[0], pts[1], pts[2], pts[3], color, { normal: n });
    }

    // Boîte centrée, dimensions pleines, rotation optionnelle (rx, ry, rz en radians)
    box(cx, cy, cz, sx, sy, sz, color, opts) {
      opts = opts || {};
      const rx = opts.rx || 0, ry = opts.ry || 0, rz = opts.rz || 0;
      const hx = sx / 2, hy = sy / 2, hz = sz / 2;
      const cxr = Math.cos(rx), sxr = Math.sin(rx), cyr = Math.cos(ry), syr = Math.sin(ry), czr = Math.cos(rz), szr = Math.sin(rz);
      const tf = (x, y, z) => {
        const x1 = x * czr - y * szr, y1 = x * szr + y * czr, z1 = z;
        const y2 = y1 * cxr - z1 * sxr, z2 = y1 * sxr + z1 * cxr, x2 = x1;
        return [x2 * cyr + z2 * syr + cx, y2 + cy, -x2 * syr + z2 * cyr + cz];
      };
      const tn = (x, y, z) => {
        const x1 = x * czr - y * szr, y1 = x * szr + y * czr, z1 = z;
        const y2 = y1 * cxr - z1 * sxr, z2 = y1 * sxr + z1 * cxr, x2 = x1;
        return [x2 * cyr + z2 * syr, y2, -x2 * syr + z2 * cyr];
      };
      const faces = [
        [[[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]], [1, 0, 0]],
        [[[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]], [-1, 0, 0]],
        [[[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]], [0, 1, 0]],
        [[[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]], [0, -1, 0]],
        [[[hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [-hx, -hy, hz]], [0, 0, 1]],
        [[[-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [hx, -hy, -hz]], [0, 0, -1]]
      ];
      for (const f of faces) {
        const pts = f[0].map((p) => tf(p[0], p[1], p[2]));
        const n = tn(f[1][0], f[1][1], f[1][2]);
        this.quad(pts[0], pts[1], pts[2], pts[3], color, { normal: n });
      }
    }

    // Cylindre vertical / cône (r1 petit = cône). faceté pour les arbres, lisse pour les pneus.
    cylinder(cx, cz, y0, y1, r0, r1, seg, color, opts) {
      opts = opts || {};
      const h = Math.max(1e-4, y1 - y0);
      const slope = (r0 - r1) / h;
      const base = this.count;
      for (let i = 0; i <= seg; i++) {
        const a = (i % seg) / seg * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const nl = Math.hypot(1, slope);
        const nx = ca / nl, ny = slope / nl, nz = sa / nl;
        this.vert(cx + ca * r0, y0, cz + sa * r0, nx, ny, nz, i / seg, 0, color);
        this.vert(cx + ca * r1, y1, cz + sa * r1, nx, ny, nz, i / seg, 1, color);
      }
      for (let i = 0; i < seg; i++) {
        const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
        this.tri(a, c, d); this.tri(a, d, b);
      }
      if (opts.capTop !== false && r1 > 0.03) {
        const ci = this.vert(cx, y1, cz, 0, 1, 0, 0.5, 0.5, opts.capColor || color);
        const start = this.count;
        for (let i = 0; i <= seg; i++) {
          const a = (i % seg) / seg * TAU;
          this.vert(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a), opts.capColor || color);
        }
        for (let i = 0; i < seg; i++) this.tri(ci, start + i + 1, start + i);
      }
      if (opts.capBottom) {
        const ci = this.vert(cx, y0, cz, 0, -1, 0, 0.5, 0.5, color);
        const start = this.count;
        for (let i = 0; i <= seg; i++) {
          const a = (i % seg) / seg * TAU;
          this.vert(cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0, 0, -1, 0, 0, 0, color);
        }
        for (let i = 0; i < seg; i++) this.tri(ci, start + i, start + i + 1);
      }
    }

    // Lissage d'un ensemble d'anneaux fermés (même nombre de points par anneau).
    // Normale = produit vectoriel (sens de l'anneau) × (sens des anneaux).
    loftRings(rings, color, opts) {
      opts = opts || {};
      const R = rings.length, S = rings[0].length;
      const base = this.count;
      const ringColor = (r) => (opts.ringColors ? opts.ringColors[r] : color);
      for (let r = 0; r < R; r++) {
        for (let s = 0; s < S; s++) {
          const p = rings[r][s];
          const sPrev = rings[r][(s - 1 + S) % S], sNext = rings[r][(s + 1) % S];
          const rPrev = rings[Math.max(0, r - 1)][s], rNext = rings[Math.min(R - 1, r + 1)][s];
          const a = [sNext[0] - sPrev[0], sNext[1] - sPrev[1], sNext[2] - sPrev[2]];
          const b = [rNext[0] - rPrev[0], rNext[1] - rPrev[1], rNext[2] - rPrev[2]];
          let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0];
          const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          if (opts.flip) { nx = -nx; ny = -ny; nz = -nz; }
          const c = ringColor(r);
          this.vert(p[0], p[1], p[2], nx, ny, nz, r / Math.max(1, R - 1), s / S, c);
        }
      }
      for (let r = 0; r < R - 1; r++) {
        for (let s = 0; s < S; s++) {
          const s2 = (s + 1) % S;
          const a = base + r * S + s, b = base + r * S + s2, c = base + (r + 1) * S + s, d = base + (r + 1) * S + s2;
          this.tri(a, c, d); this.tri(a, d, b);
        }
      }
    }

    // Surface ouverte (grille de lignes). Normale = (direction des lignes) × (direction des colonnes).
    surface(rows, color, opts) {
      opts = opts || {};
      const R = rows.length, C = rows[0].length;
      const base = this.count;
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          const p = rows[r][c];
          const r0 = rows[Math.max(0, r - 1)][c], r1 = rows[Math.min(R - 1, r + 1)][c];
          const c0 = rows[r][Math.max(0, c - 1)], c1 = rows[r][Math.min(C - 1, c + 1)];
          const a = [r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]];
          const b = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
          let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0];
          const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          if (opts.flip) { nx = -nx; ny = -ny; nz = -nz; }
          this.vert(p[0], p[1], p[2], nx, ny, nz, c / Math.max(1, C - 1), r / Math.max(1, R - 1), opts.ringColors ? opts.ringColors[r] : color);
        }
      }
      for (let r = 0; r < R - 1; r++) {
        for (let c = 0; c < C - 1; c++) {
          const a = base + r * C + c, b = a + 1, d = base + (r + 1) * C + c, e = d + 1;
          this.tri(a, d, e); this.tri(a, e, b);
        }
      }
    }

    // Disque plan orienté selon l'axe X (roues)
    discX(x, r, side, seg, color) {
      const nx = side, base = this.count;
      const ci = this.vert(x, 0, 0, nx, 0, 0, 0.5, 0.5, color);
      for (let i = 0; i <= seg; i++) {
        const a = (i % seg) / seg * TAU;
        this.vert(x, Math.cos(a) * r, Math.sin(a) * r, nx, 0, 0, 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a), color);
      }
      for (let i = 0; i < seg; i++) this.tri(ci, base + 1 + i, base + 2 + i);
    }
  }

  // ============================================================
  //  Atlas de panneaux publicitaires (canvas 2D → texture)
  // ============================================================
  const ADS = [
    { bg: '#0b1c2e', accent: '#ffb31a', fg: '#f7f9fc', text: 'APEX RUSH' },
    { bg: '#b3121f', accent: '#ffffff', fg: '#ffffff', text: 'TURBO+' },
    { bg: '#123c2e', accent: '#ffd166', fg: '#f4f1de', text: 'NITRO COFFEE' },
    { bg: '#0f172a', accent: '#ef4444', fg: '#f8fafc', text: 'PISTON OIL' },
    { bg: '#f1ede0', accent: '#14213d', fg: '#14213d', text: 'VELOCE TYRES' },
    { bg: '#0b5f73', accent: '#ffe066', fg: '#ffffff', text: 'HELIOS' },
    { bg: '#26283b', accent: '#52d6ff', fg: '#ffffff', text: 'GRIP ZERO' },
    { bg: '#dfb64f', accent: '#1d3557', fg: '#1d3557', text: 'CIRCUIT DES PINS' },
    { bg: '#6e1414', accent: '#fca5a5', fg: '#fff5f5', text: 'MONACO GP' },
    { bg: '#172033', accent: '#f97316', fg: '#f8fafc', text: 'OCTANE 98' },
    { bg: '#0e3a2b', accent: '#f8fafc', fg: '#f8fafc', text: 'APEX ACADEMY' },
    { bg: '#3b0a45', accent: '#f0abfc', fg: '#fdf4ff', text: 'NOCTURNE' }
  ];

  function createAtlas() {
    const W = 2048, H = 2048;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#0a0f17'; g.fillRect(0, 0, W, H);
    // Grain fin pour éviter les aplats trop propres
    const nz = document.createElement('canvas'); nz.width = nz.height = 96;
    const ng = nz.getContext('2d'); const nid = ng.createImageData(96, 96);
    for (let i = 0; i < 96 * 96; i++) {
      const v = 128 + (Math.random() - 0.5) * 70;
      nid.data[i * 4] = v; nid.data[i * 4 + 1] = v; nid.data[i * 4 + 2] = v; nid.data[i * 4 + 3] = 20;
    }
    ng.putImageData(nid, 0, 0);
    const grain = g.createPattern(nz, 'repeat');
    const cells = [];
    const fontFor = (s, weight, italic) => (italic ? 'italic ' : '') + (weight || 900) + ' ' + s + 'px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    for (let i = 0; i < 12; i++) {
      const col = i % 2, row = Math.floor(i / 2);
      const x = col * 1024, y = row * 256, w = 1024, h = 256;
      const ad = ADS[i];
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      // fond dégradé
      const bg = g.createLinearGradient(x, y, x + w * 0.65, y + h);
      bg.addColorStop(0, ad.bg); bg.addColorStop(0.55, ad.bg); bg.addColorStop(1, '#05080e');
      g.fillStyle = bg; g.fillRect(x, y, w, h);
      // diagonales graphiques
      g.globalAlpha = 0.9; g.fillStyle = ad.accent;
      g.beginPath(); g.moveTo(x + w - 250, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x + w - 120, y + h); g.closePath(); g.fill();
      g.globalAlpha = 0.35; g.beginPath(); g.moveTo(x + w - 330, y); g.lineTo(x + w - 290, y); g.lineTo(x + w - 160, y + h); g.lineTo(x + w - 200, y + h); g.closePath(); g.fill();
      // liseré et bandeau bas
      g.globalAlpha = 0.22; g.fillStyle = ad.accent; g.fillRect(x, y + h - 26, w, 26);
      g.globalAlpha = 1; g.fillRect(x, y, 22, h);
      // reflet diagonal
      const sheen = g.createLinearGradient(x, y, x + w, y + h);
      sheen.addColorStop(0, 'rgba(255,255,255,0.14)'); sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.28)');
      g.fillStyle = sheen; g.fillRect(x, y, w, h);
      // texte avec ombre portée
      g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = 136; g.font = fontFor(fs, 900, true);
      while (g.measureText(ad.text).width > w - 330 && fs > 50) { fs -= 4; g.font = fontFor(fs, 900, true); }
      const tx = x + (w - 150) / 2 + 6, ty = y + h / 2 + 2;
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(ad.text, tx + 6, ty + 7);
      g.fillStyle = ad.fg; g.fillText(ad.text, tx, ty);
      // soulignement accent
      const tw = Math.min(w - 380, g.measureText(ad.text).width);
      g.fillStyle = ad.accent; g.fillRect(tx - tw / 2, ty + fs * 0.58, tw, 7);
      // grain et vignette
      g.globalAlpha = 0.5; g.fillStyle = grain; g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, w - 4, h - 4);
      g.restore();
      cells.push({ u0: x / W, v0: 1 - (y + h) / H, u1: (x + w) / W, v1: 1 - y / H });
    }
    // Bandeaux larges (2048 × 256) pour la passerelle et la tribune
    const banners = [];
    const drawBanner = (y, title, sub, finish) => {
      const bh = 256;
      g.save(); g.beginPath(); g.rect(0, y, W, bh); g.clip();
      const grad = g.createLinearGradient(0, y, W, y + bh);
      grad.addColorStop(0, '#081120'); grad.addColorStop(0.48, finish ? '#1a2638' : '#121e33'); grad.addColorStop(1, '#05090f');
      g.fillStyle = grad; g.fillRect(0, y, W, bh);
      // damier décoratif aux extrémités
      for (let k = 0; k < 8; k++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (k + j) % 2 ? '#f4f6fa' : '#0b1018';
        g.fillRect(44 + k * 56, y + 36 + j * 92, 56, 92);
        g.fillRect(W - 44 - (k + 1) * 56, y + 36 + j * 92, 56, 92);
      }
      g.fillStyle = '#ffb31a'; g.fillRect(530, y, 16, bh); g.fillRect(W - 546, y, 16, bh);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = fontFor(144, 900, true);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(title, W / 2 + 6, y + 108 + 7);
      g.fillStyle = '#f7f9fc'; g.fillText(title, W / 2, y + 108);
      g.font = '700 42px "Helvetica Neue", Arial, sans-serif'; g.fillStyle = '#ffb31a';
      if ('letterSpacing' in g) g.letterSpacing = '14px';
      g.fillText(sub, W / 2 + 7, y + 208);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      // reflet et vignette
      const sheen = g.createLinearGradient(0, y, 0, y + bh);
      sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(0.4, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = sheen; g.fillRect(0, y, W, bh);
      g.globalAlpha = 0.5; g.fillStyle = grain; g.fillRect(0, y, W, bh); g.globalAlpha = 1;
      g.restore();
    };
    drawBanner(1536, 'APEX RUSH', 'CIRCUIT DES PINS  ·  GRAND PRIX GT', false);
    banners.push({ u0: 0, v0: 1 - 1792 / H, u1: 1, v1: 1 - 1536 / H });
    drawBanner(1792, 'DÉPART  ·  ARRIVÉE', 'APEX RUSH  ·  GT SERIES 2027', true);
    banners.push({ u0: 0, v0: 0, u1: 1, v1: 1 - 1792 / H });

    return {
      canvas: cv, cells, banners,
      cellUV(i) { return cells[((i % cells.length) + cells.length) % cells.length]; },
      bannerUV(i) { return banners[i]; }
    };
  }

  // ============================================================
  //  Monde : piste, vibreurs, glissières, tribunes, arbres, montagnes
  // ============================================================
  function buildWorld(track, atlas) {
    const B = {};
    const get = (name) => (B[name] || (B[name] = new MeshBuilder()));
    const N = track.N, ds = track.ds, hw = track.halfWidth, kw = track.kerbWidth, bar = track.barrierOffset, LIM = track.runoffLimit;
    const at = (i, lat, y) => {
      const k = mod(i, N);
      return [track.X[k] + track.RX[k] * lat, y, track.Z[k] + track.RZ[k] * lat];
    };
    const atS = (s, lat, y) => {
      const p = track.sample(s);
      return [p.x + p.rx * lat, y, p.z + p.rz * lat];
    };
    const UP = [0, 1, 0];

    // ---------- Sol général ----------
    {
      const g = get('grass'), Y = -0.14, R = 2600;
      g.quad([-R, Y, R], [-R, Y, -R], [R, Y, -R], [R, Y, R], [0.19, 0.285, 0.135], { normal: UP, uvs: [[0, 0], [0, 1], [1, 1], [1, 0]] });
    }

    // ---------- Asphalte ----------
    {
      const b = get('asphalt');
      const lats = [-hw, -hw * 0.55, 0, hw * 0.55, hw];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const shade = 0.21 + (AR.M.hash2(i, 7) - 0.5) * 0.018;
        const col = [shade, shade + 0.004, shade + 0.012];
        for (let k = 0; k < lats.length - 1; k++) {
          const a = at(i, lats[k], 0), bb = at(j, lats[k], 0), c = at(j, lats[k + 1], 0), d = at(i, lats[k + 1], 0);
          const u0 = i * ds / 8, u1 = (i + 1) * ds / 8;
          b.quad(a, bb, c, d, col, {
            normal: UP,
            uvs: [[u0, lats[k] / hw], [u1, lats[k] / hw], [u1, lats[k + 1] / hw], [u0, lats[k + 1] / hw]]
          });
        }
      }
    }

    // ---------- Lignes blanches de rive ----------
    {
      const b = get('line');
      for (const side of [-1, 1]) {
        const l1 = side * (hw - 0.18), l2 = side * (hw - 0.02);
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const a = at(i, l1, 0.012), bb = at(j, l1, 0.012), c = at(j, l2, 0.012), d = at(i, l2, 0.012);
          b.quad(a, bb, c, d, [0.84, 0.84, 0.81], { normal: UP });
        }
      }
    }

    // ---------- Zones de dégagement (herbe ou sable) ----------
    {
      const grass = get('grass'), sand = get('sand');
      for (const side of [-1, 1]) {
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const isSand = track.sandSide[i] === side;
          const target = isSand ? sand : grass;
          const a = at(i, side * hw, -0.03), bb = at(j, side * hw, -0.03), c = at(j, side * LIM, -0.04), d = at(i, side * LIM, -0.04);
          let col;
          if (isSand) col = [0.60 + 0.04 * AR.M.hash2(i, 3), 0.51 + 0.04 * AR.M.hash2(i, 4), 0.35 + 0.03 * AR.M.hash2(i, 5)];
          else col = [0.185 + 0.03 * AR.M.hash2(i, 9), 0.30 + 0.04 * AR.M.hash2(i, 11), 0.13 + 0.02 * AR.M.hash2(i, 13)];
          target.quad(a, bb, c, d, col, { normal: UP });
        }
      }
      // bande entre le bord de la piste et le début du bac/herbe sous les vibreurs
    }

    // ---------- Vibreurs rouge/blanc dans les virages ----------
    {
      const b = get('curb');
      const red = [0.78, 0.085, 0.06], white = [0.9, 0.9, 0.87];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        if (!(track.kerb[i] || track.kerb[j])) continue;
        const col = (i % 2 === 0) ? red : white;
        for (const side of [-1, 1]) {
          const a = at(i, side * hw, 0.014), bb = at(j, side * hw, 0.014);
          const c = at(j, side * (hw + kw), 0.06), d = at(i, side * (hw + kw), 0.06);
          const pts = side > 0 ? [a, bb, c, d] : [a, d, c, bb];
          b.quad(pts[0], pts[1], pts[2], pts[3], col, { uvs: [[0, 0], [1, 0], [1, 1], [0, 1]] });
        }
      }
    }

    // ---------- Glissières de sécurité + poteaux ----------
    {
      const barrier = get('barrier'), metal = get('metal');
      const silver = [0.60, 0.63, 0.67], red = [0.76, 0.10, 0.08], white = [0.88, 0.89, 0.9];
      for (const side of [-1, 1]) {
        const lat = side * bar;
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const col = track.kerb[i] ? ((i % 2 === 0) ? red : white) : silver;
          const n = [track.RX[i] * -side, 0, track.RZ[i] * -side];
          const a = at(i, lat, 0.08), bb = at(j, lat, 0.08), c = at(j, lat, 0.92), d = at(i, lat, 0.92);
          barrier.quad(a, bb, c, d, col, { normal: n, uvs: [[i * 0.25, 0], [(i + 1) * 0.25, 0], [(i + 1) * 0.25, 1], [i * 0.25, 1]] });
          // chapeau supérieur
          const t0 = at(i, lat, 0.93), t1 = at(j, lat, 0.93), t2 = at(j, lat + side * 0.12, 0.93), t3 = at(i, lat + side * 0.12, 0.93);
          barrier.quad(t0, t1, t2, t3, [0.52, 0.55, 0.59], { normal: UP });
          // lisse basse
          const b0 = at(i, lat - side * 0.01, 0.2), b1 = at(j, lat - side * 0.01, 0.2), b2 = at(j, lat - side * 0.01, 0.30), b3 = at(i, lat - side * 0.01, 0.30);
          barrier.quad(b0, b1, b2, b3, [0.46, 0.49, 0.53], { normal: n });
        }
        for (let i = 0; i < N; i += 4) {
          const p = at(i, side * (bar + 0.16), 0);
          const smp = track.sample(i * ds);
          metal.box(p[0], 0.44, p[2], 0.13, 0.88, 0.13, [0.32, 0.35, 0.39], { ry: smp.yaw });
        }
      }
    }

    // ---------- Murs de pneus à l'extérieur des virages ----------
    {
      const b = get('tire');
      for (let i = 0; i < N; i += 2) {
        const side = track.sandSide[i];
        if (!side) continue;
        if (!track.kerb[i] && !track.kerb[(i + 1) % N]) continue;
        const p = at(i, side * (bar + 1.15), 0);
        for (let k = 0; k < 3; k++) {
          const shade = 0.028 + 0.01 * AR.M.hash2(i, k);
          b.cylinder(p[0] + (k === 1 ? 0.06 : 0), p[2] + (k === 1 ? -0.04 : 0), k * 0.27, k * 0.27 + 0.27, 0.42, 0.42, 11, [shade, shade, shade + 0.005], { capTop: k === 2, capColor: [0.045, 0.045, 0.05] });
        }
      }
    }

    // ---------- Ligne de départ damier + marques de grille ----------
    {
      const line = get('line');
      const cols = 16, rows = 2;
      const latMin = -(hw - 0.25), latMax = hw - 0.25;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const lat0 = lerp(latMin, latMax, c / cols), lat1 = lerp(latMin, latMax, (c + 1) / cols);
          const s0 = -0.65 + r * 0.65, s1 = s0 + 0.65;
          const col = (c + r) % 2 === 0 ? [0.92, 0.92, 0.9] : [0.035, 0.035, 0.04];
          const a = atS(s0, lat0, 0.014), bb = atS(s1, lat0, 0.014), cc = atS(s1, lat1, 0.014), d = atS(s0, lat1, 0.014);
          line.quad(a, bb, cc, d, col, { normal: UP });
        }
      }
      // marques de grille (8 emplacements)
      for (let slot = 0; slot < 8; slot++) {
        const gp = track.grid[slot];
        const sA = gp.s + 2.45;
        const quadLine = (sa, sb, la, lb, col) => {
          const a = atS(sa, la, 0.012), bb = atS(sb, la, 0.012), cc = atS(sb, lb, 0.012), d = atS(sa, lb, 0.012);
          line.quad(a, bb, cc, d, col, { normal: UP });
        };
        quadLine(sA, sA + 0.14, gp.lat - 1.15, gp.lat + 1.15, [0.85, 0.85, 0.82]);
        quadLine(sA - 2.6, sA, gp.lat - 1.15, gp.lat - 1.03, [0.85, 0.85, 0.82]);
        quadLine(sA - 2.6, sA, gp.lat + 1.03, gp.lat + 1.15, [0.85, 0.85, 0.82]);
      }
    }

    // ---------- Passerelle de départ et feux ----------
    {
      const metal = get('metal'), dark = get('dark'), decal = get('decal'), light = get('light');
      const p0 = track.sample(0);
      for (const side of [-1, 1]) {
        const p = atS(0, side * (hw + 2.7), 0);
        metal.box(p[0], 3.7, p[2], 0.52, 7.4, 0.52, [0.34, 0.37, 0.42], { ry: p0.yaw });
        dark.box(p[0], 0.35, p[2], 0.85, 0.7, 0.85, [0.09, 0.095, 0.11], { ry: p0.yaw });
      }
      const pc = atS(0, 0, 7.3);
      metal.box(pc[0], 7.3, pc[2], 2 * (hw + 2.9), 1.35, 0.62, [0.10, 0.115, 0.14], { ry: p0.yaw });
      dark.box(pc[0], 8.06, pc[2], 2 * (hw + 3.35), 0.18, 0.95, [0.20, 0.22, 0.26], { ry: p0.yaw });
      // Bandeau face à l'approche (les voitures arrivent par s < 0)
      const uv = atlas.bannerUV(0);
      const hb = 7.3, hh = 0.6, lhw = 6.9;
      const a = atS(-0.33, lhw, hb - hh), bb = atS(-0.33, lhw, hb + hh), c = atS(-0.33, -lhw, hb + hh), d = atS(-0.33, -lhw, hb - hh);
      decal.quad(a, bb, c, d, [1, 1, 1], {
        normal: [-p0.tx, 0, -p0.tz],
        uvs: [[uv.u0, uv.v0], [uv.u0, uv.v1], [uv.u1, uv.v1], [uv.u1, uv.v0]]
      });
      // Bandeau arrière
      const uv2 = atlas.bannerUV(1);
      const a2 = atS(0.33, -lhw, hb - hh), b2 = atS(0.33, -lhw, hb + hh), c2 = atS(0.33, lhw, hb + hh), d2 = atS(0.33, lhw, hb - hh);
      decal.quad(a2, b2, c2, d2, [1, 1, 1], {
        normal: [p0.tx, 0, p0.tz],
        uvs: [[uv2.u0, uv2.v0], [uv2.u0, uv2.v1], [uv2.u1, uv2.v1], [uv2.u1, uv2.v0]]
      });
      // Feux rouges de départ (éteints = sombres, allumés = rouges)
      for (let i = 0; i < 5; i++) {
        const lat = (i - 2) * 0.72;
        const q = atS(0.40, lat, 8.72);
        dark.box(q[0], 8.78, q[2], 0.52, 0.52, 0.22, [0.04, 0.045, 0.055], { ry: p0.yaw + PI / 2 });
        light.box(q[0] + 0.0, 8.78, q[2], 0.36, 0.36, 0.25, [1.0, 0.12, 0.07], { ry: p0.yaw + PI / 2 });
      }
    }

    // ---------- Panneaux publicitaires le long des glissières ----------
    {
      const decal = get('decal'), dark = get('dark');
      let counter = 0;
      for (const side of [-1, 1]) {
        for (let i = 6; i < N - 4; i += 9) {
          counter++;
          if (counter % 9 === 0) continue;
          const s = i * ds;
          const hl = 1.75, y0 = 0.98, y1 = 1.86, lat = side * (bar + 0.86);
          const cell = atlas.cellUV(counter + (side > 0 ? 5 : 0));
          const smp = track.sample(s);
          // panneau (face à la piste)
          let p0, p1, p2, p3;
          if (side > 0) {
            p0 = atS(s - hl, lat, y0); p1 = atS(s + hl, lat, y0); p2 = atS(s + hl, lat, y1); p3 = atS(s - hl, lat, y1);
          } else {
            p0 = atS(s + hl, lat, y0); p1 = atS(s - hl, lat, y0); p2 = atS(s - hl, lat, y1); p3 = atS(s + hl, lat, y1);
          }
          const n = [-smp.rx * side, 0, -smp.rz * side];
          decal.quad(p0, p1, p2, p3, [1, 1, 1], {
            normal: n,
            uvs: [[cell.u0, cell.v0], [cell.u1, cell.v0], [cell.u1, cell.v1], [cell.u0, cell.v1]]
          });
          // dos et poteaux
          const bc = atS(s, side * (bar + 0.93), 1.42);
          dark.box(bc[0], 1.42, bc[2], 0.06, 0.94, hl * 2 + 0.08, [0.07, 0.075, 0.085], { ry: smp.yaw });
          for (const off of [-hl + 0.18, hl - 0.18]) {
            const q = atS(s + off, side * (bar + 1.02), 0);
            dark.box(q[0], 0.93, q[2], 0.08, 1.86, 0.08, [0.22, 0.24, 0.27], { ry: smp.yaw });
          }
        }
      }
    }

    // ---------- Tribune principale (extérieur de la ligne droite) ----------
    {
      const conc = get('concrete'), build = get('building'), metal = get('metal'), dark = get('dark'), decal = get('decal');
      const pMid = track.sample(-42);
      const mainZ = pMid.z, cx = pMid.x, len = 134;
      const zFront = mainZ - (bar + 5.0); // recul de 5 m derrière la glissière
      const palette = [[0.72, 0.14, 0.12], [0.93, 0.72, 0.16], [0.9, 0.9, 0.9], [0.14, 0.34, 0.66], [0.16, 0.52, 0.34], [0.12, 0.14, 0.18], [0.85, 0.42, 0.12]];
      const rnd = rng(4242);
      // mur de façade et gradins
      conc.box(cx, 0.8, zFront - 0.2, len + 1.5, 1.6, 0.4, [0.58, 0.58, 0.56]);
      for (let k = 0; k < 7; k++) {
        const zc = zFront - 0.9 - k * 1.55;
        const topY = 1.6 + k * 0.58;
        conc.box(cx, topY - 0.29, zc, len, 0.58, 1.55, [0.50 + k * 0.012, 0.51 + k * 0.012, 0.50 + k * 0.012]);
        // spectateurs
        for (let x = cx - len / 2 + 1.2; x < cx + len / 2 - 1.0; x += 1.32) {
          if (rnd() < 0.16) continue;
          const col = palette[Math.floor(rnd() * palette.length)];
          const h = 0.52 + rnd() * 0.16;
          build.box(x + (rnd() - 0.5) * 0.12, topY + h / 2, zc + 0.12 + (rnd() - 0.5) * 0.16, 0.46, h, 0.36, col);
          // tête
          build.box(x, topY + h + 0.17, zc + 0.12, 0.26, 0.26, 0.26, [0.62 + rnd() * 0.2, 0.46 + rnd() * 0.18, 0.36 + rnd() * 0.14]);
        }
      }
      // escaliers
      for (let x = cx - len / 2 + 12; x < cx + len / 2 - 6; x += 26) {
        for (let k = 0; k < 7; k++) conc.box(x, 1.6 + k * 0.58 - 0.06, zFront - 0.9 - k * 1.55 + 0.2, 1.25, 0.1, 1.4, [0.66, 0.66, 0.64]);
      }
      // toit et poutres
      const zBack = zFront - 0.9 - 6 * 1.55 - 1.8;
      const roofZ = (zFront - 1.6 + zBack) / 2;
      metal.box(cx, 8.15, roofZ, len + 6, 0.26, 14.5, [0.34, 0.37, 0.42]);
      dark.box(cx, 7.98, zFront + 1.45, len + 5, 0.5, 0.3, [0.16, 0.18, 0.22]);
      for (let x = cx - len / 2 + 2; x <= cx + len / 2 - 2; x += 16.5) {
        metal.box(x, 4.0, zBack + 0.4, 0.45, 8.0, 0.45, [0.3, 0.33, 0.38]);
        metal.box(x, 7.2, zFront + 0.6, 0.22, 0.22, 10.5, [0.28, 0.3, 0.35], { rx: 0.16 });
      }
      // enseigne sur le toit
      const uv = atlas.bannerUV(0);
      const bw = 36, bh = 4.5, by = 8.55, bz = zFront + 1.75;
      decal.quad([cx - bw / 2, by, bz], [cx + bw / 2, by, bz], [cx + bw / 2, by + bh, bz], [cx - bw / 2, by + bh, bz], [1, 1, 1], {
        normal: [0, 0, 1],
        uvs: [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]]
      });
      dark.box(cx, by + bh / 2, bz - 0.12, bw + 0.6, bh + 0.4, 0.16, [0.06, 0.07, 0.09]);
      for (const dx of [-bw / 2 + 3, 0, bw / 2 - 3]) metal.box(cx + dx, by + bh + 0.35, bz - 0.18, 0.18, 1.0, 0.18, [0.25, 0.27, 0.32]);
    }

    // ---------- Stand des équipes (intérieur de la ligne droite) ----------
    {
      const build = get('building'), dark = get('dark'), metal = get('metal'), glass = get('metal');
      const pMid = track.sample(-42);
      const mainZ = pMid.z, cx = pMid.x + 12, len = 112; // plus court pour rester dans la ligne droite
      const zc = mainZ + bar + 13.6; // façade à 8 m derrière la glissière
      build.box(cx, 3.1, zc, len, 6.2, 11, [0.70, 0.71, 0.72]);
      build.box(cx, 5.55, zc - 5.56, len - 4, 0.9, 0.1, [0.16, 0.19, 0.24]);
      metal.box(cx, 6.45, zc, len + 2.4, 0.24, 12.4, [0.34, 0.36, 0.4]);
      dark.box(cx, 1.65, zc + 5.56, len - 6, 3.3, 0.1, [0.43, 0.45, 0.48]); // zone des portes (côté piste = z plus petit ? corrigé ci-dessous)
      // Les voitures passent au nord (z plus petit) : la façade est donc côté z -
      dark.box(cx, 1.65, zc - 5.56, len - 6, 3.3, 0.12, [0.09, 0.10, 0.12]);
      const doors = 9, dw = (len - 10) / doors;
      for (let i = 0; i < doors; i++) {
        const dx = cx - (len - 10) / 2 + dw * (i + 0.5);
        dark.box(dx, 1.7, zc - 5.63, dw - 0.35, 3.35, 0.08, [0.035, 0.04, 0.05]);
        dark.box(dx, 3.55, zc - 5.64, dw - 0.2, 0.16, 0.1, [0.78, 0.16, 0.12]);
        glass.box(dx, 4.65, zc - 5.64, dw * 0.62, 0.6, 0.06, [0.12, 0.2, 0.3]);
      }
      // tours de contrôle vitrées
      for (const dx of [-len / 2 - 2.2, len / 2 + 2.2]) {
        metal.box(cx + dx, 4.2, zc - 2.0, 3.4, 8.4, 5.2, [0.22, 0.25, 0.3]);
        glass.box(cx + dx, 6.4, zc - 4.63, 3.0, 1.6, 0.08, [0.16, 0.3, 0.42]);
        dark.box(cx + dx, 8.5, zc - 2.0, 4.0, 0.22, 5.8, [0.3, 0.32, 0.36]);
      }
    }

    // ---------- Arbres autour du circuit ----------
    {
      const b = get('tree');
      const rnd = rng(987123);
      const addTree = (x, z, sc) => {
        // Pas d'arbre sur la piste, le dégagement ou trop près de la glissière
        const near = track.nearest(x, z);
        if (near.dist < bar + 2.25 * sc + 6) return;
        const trunk = [0.23, 0.155, 0.095];
        b.cylinder(x, z, 0, 2.1 * sc, 0.25 * sc, 0.17 * sc, 6, trunk, { capTop: false });
        const g0 = 0.20 + rnd() * 0.11, g1 = 0.31 + rnd() * 0.11, g2 = 0.10 + rnd() * 0.07;
        let y = 1.5 * sc, r = 2.25 * sc;
        for (let k = 0; k < 3; k++) {
          const f = 0.88 + k * 0.09;
          b.cylinder(x + (rnd() - 0.5) * 0.25 * sc, z + (rnd() - 0.5) * 0.25 * sc, y, y + 3.3 * sc, r, 0.05, 7, [g0 * f, g1 * f, g2 * f], { capTop: false, capBottom: true });
          y += 1.55 * sc; r *= 0.74;
        }
      };
      for (let i = 0; i < N; i += 4) {
        const s = i * ds;
        for (const side of [-1, 1]) {
          if (rnd() > 0.42) continue;
          const nearMain = (s < 100 || s > track.length - 150);
          if (nearMain && side < 0) continue;          // pas d'arbres dans le paddock
          let lat = side * (bar + 6 + rnd() * 34);
          if (nearMain && side > 0) lat = side * (bar + 24 + rnd() * 26); // derrière la tribune
          const p = atS(s + (rnd() - 0.5) * 6, lat, 0);
          addTree(p[0], p[2], 0.8 + rnd() * 0.75);
        }
      }
      // bosquets lointains pour masquer l'horizon
      for (let k = 0; k < 90; k++) {
        const a = rnd() * TAU, r = 380 + rnd() * 420;
        const x = Math.cos(a) * r, z = 30 + Math.sin(a) * r * 0.8;
        if (Math.hypot(x, z - 30) < 350) continue;
        addTree(x, z, 1.2 + rnd() * 1.4);
      }
    }

    // ---------- Montagnes à l'horizon ----------
    {
      const b = get('mountain');
      const rnd = rng(77531);
      for (let k = 0; k < 22; k++) {
        const a = (k / 22) * TAU + rnd() * 0.13;
        const dist = 980 + rnd() * 360;
        const x = Math.cos(a) * dist, z = 30 + Math.sin(a) * dist;
        const R = 280 + rnd() * 200, H = 110 + rnd() * 150;
        b.cylinder(x, z, -6, H * 0.58, R, R * 0.58, 7, [0.20, 0.29, 0.22], { capTop: false });
        b.cylinder(x, z, H * 0.58, H, R * 0.58, 4, 7, [0.34 + rnd() * 0.08, 0.37 + rnd() * 0.06, 0.40 + rnd() * 0.05], { capTop: false });
        const a2 = a + 0.06, d2 = dist + 150;
        b.cylinder(Math.cos(a2) * d2, 30 + Math.sin(a2) * d2 * 0.95, -6, H * 0.72, R * 0.72, 3, 7, [0.22, 0.31, 0.25], { capTop: false });
      }
    }

    return B;
  }

  // ============================================================
  //  Voiture GT : carrosserie lissée, habitacle, aileron, roues
  // ============================================================
  function superRing(z, hw, cy, hh, n, S) {
    const pts = [], e = 2 / n;
    for (let s = 0; s < S; s++) {
      const a = s / S * TAU, c = Math.cos(a), sn = Math.sin(a);
      const x = hw * Math.sign(c) * Math.pow(Math.abs(c), e);
      const y = cy + hh * Math.sign(sn) * Math.pow(Math.abs(sn), e);
      pts.push([x, y, z]);
    }
    return pts;
  }

  function ringCap(b, ring, dir, color) {
    let cx = 0, cy = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const m = ring.length; cx /= m; cy /= m; cz /= m;
    const n = [0, 0, dir], base = b.count;
    b.vert(cx, cy, cz, n[0], n[1], n[2], 0.5, 0.5, color);
    for (const p of ring) b.vert(p[0], p[1], p[2], n[0], n[1], n[2], 0.5, 0.5, color);
    for (let i = 0; i < m; i++) b.tri(base, base + 1 + i, base + 1 + ((i + 1) % m));
  }

  function addFlare(b, side, zc, color) {
    const yc = 0.35, xIn = side * 0.865, xOut = side * 1.045, rIn = 0.405, rOut = 0.465, seg = 12;
    const a0 = -0.13, a1 = PI + 0.13;
    for (let i = 0; i < seg; i++) {
      const t0 = lerp(a0, a1, i / seg), t1 = lerp(a0, a1, (i + 1) / seg);
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const nm0 = [0, s0, c0], nm1 = [0, s1, c1], nmMid = [0, Math.sin((t0 + t1) / 2), Math.cos((t0 + t1) / 2)];
      // bande extérieure (face latérale)
      const o0 = [xOut, yc + rOut * s0, zc + rOut * c0], o1 = [xOut, yc + rOut * s1, zc + rOut * c1];
      const i0 = [xOut, yc + rIn * s0, zc + rIn * c0], i1 = [xOut, yc + rIn * s1, zc + rIn * c1];
      b.quad(o0, o1, i1, i0, color, { normal: [side, 0, 0] });
      // bande supérieure
      const tIn0 = [xIn, o0[1], o0[2]], tIn1 = [xIn, o1[1], o1[2]];
      b.quad(tIn0, tIn1, o1, o0, color, { normal: nmMid });
      // lèvre intérieure
      const l0 = [xIn, yc + rIn * s0, zc + rIn * c0], l1 = [xIn, yc + rIn * s1, zc + rIn * c1];
      b.quad(l0, l1, tIn1, tIn0, color, { normal: [-side, 0, 0] });
    }
  }

  function buildCarMeshes() {
    const C = {
      paint: new MeshBuilder(), carbon: new MeshBuilder(), glass: new MeshBuilder(), tire: new MeshBuilder(),
      rim: new MeshBuilder(), rimDark: new MeshBuilder(), trim: new MeshBuilder(), head: new MeshBuilder(), tail: new MeshBuilder()
    };
    const W = [1, 1, 1];                     // peinture : teintée par la livrée
    const CARBON = [0.052, 0.055, 0.06];
    const GLASS = [0.022, 0.032, 0.042];
    const S = 28;

    // ----- Carrosserie (anneaux de l'arrière vers l'avant) -----
    const bodyDefs = [
      [-2.26, 0.62, 0.54, 0.16, 3.0],
      [-2.18, 0.86, 0.54, 0.26, 2.9],
      [-1.98, 0.96, 0.54, 0.32, 2.7],
      [-1.62, 0.985, 0.53, 0.33, 2.6],
      [-1.00, 0.94, 0.51, 0.32, 2.6],
      [-0.30, 0.90, 0.49, 0.31, 2.6],
      [0.40, 0.91, 0.485, 0.305, 2.6],
      [1.00, 0.95, 0.475, 0.285, 2.7],
      [1.50, 0.97, 0.46, 0.26, 2.8],
      [1.90, 0.92, 0.46, 0.22, 3.0],
      [2.14, 0.82, 0.45, 0.165, 3.2],
      [2.26, 0.60, 0.42, 0.11, 3.6]
    ];
    const bodyRings = bodyDefs.map((d) => superRing(d[0], d[1], d[2], d[3], d[4], S));
    C.paint.loftRings(bodyRings, W);
    ringCap(C.paint, bodyRings[0], -1, W);
    ringCap(C.paint, bodyRings[bodyRings.length - 1], 1, W);

    // ----- Verrière / habitacle -----
    const cabDefs = [
      [-1.62, 0.50, 0.78, 0.055, 2.6],
      [-1.38, 0.62, 0.82, 0.235, 2.4],
      [-0.95, 0.70, 0.86, 0.335, 2.4],
      [-0.30, 0.715, 0.86, 0.362, 2.4],
      [0.25, 0.67, 0.85, 0.325, 2.4],
      [0.68, 0.61, 0.82, 0.23, 2.5],
      [1.02, 0.55, 0.78, 0.06, 2.6]
    ];
    const cabRings = cabDefs.map((d) => superRing(d[0], d[1], d[2], d[3], d[4], 24));
    C.glass.loftRings(cabRings, GLASS);

    // Toit peint par-dessus la verrière
    const roofDefs = [[-1.06, 0.40, 1.10], [-0.82, 0.54, 1.155], [-0.45, 0.60, 1.20], [-0.05, 0.59, 1.212], [0.20, 0.52, 1.175]];
    const roofRows = roofDefs.map(([z, w, yTop]) => {
      const row = [];
      for (let k = 0; k < 7; k++) {
        const x = lerp(-w, w, k / 6);
        row.push([x, yTop - (x / w) * (x / w) * 0.052, z]);
      }
      return row;
    });
    C.paint.surface(roofRows, W);

    // ----- Aileron arrière, extracteur, bas de caisse -----
    C.carbon.box(0, 1.13, -2.02, 1.9, 0.045, 0.38, CARBON, { rx: 0.14 });
    for (const sx of [-1, 1]) {
      C.carbon.box(sx * 0.955, 1.12, -2.02, 0.028, 0.2, 0.46, CARBON);
      C.carbon.box(sx * 0.43, 0.96, -1.99, 0.055, 0.25, 0.17, CARBON, { rx: 0.22 });
      C.paint.box(sx * 0.94, 0.535, -2.2, 0.02, 0.14, 0.1, W); // petites dérives latérales
    }
    C.carbon.box(0, 0.16, 2.03, 1.94, 0.045, 0.5, CARBON);
    for (const sx of [-1, 1]) C.carbon.box(sx * 0.94, 0.235, 2.0, 0.035, 0.19, 0.48, CARBON);
    C.carbon.box(0, 0.245, -2.13, 1.52, 0.12, 0.26, CARBON);
    for (let k = -2; k <= 2; k++) C.carbon.box(k * 0.3, 0.215, -2.17, 0.03, 0.19, 0.34, CARBON, { rx: -0.18 });
    for (const sx of [-1, 1]) C.carbon.box(sx * 0.925, 0.145, -0.02, 0.075, 0.075, 2.0, CARBON);
    C.carbon.box(0, 0.215, 0, 1.62, 0.075, 3.8, CARBON); // fond plat

    // ----- Ouvertures, grilles, prises d'air -----
    C.carbon.box(0, 0.34, 2.266, 0.72, 0.15, 0.035, CARBON);
    for (const sx of [-1, 1]) {
      C.carbon.box(sx * 0.52, 0.36, 2.235, 0.34, 0.15, 0.05, CARBON, { ry: sx * 0.28 });
      C.carbon.box(sx * 0.79, 0.55, 1.92, 0.16, 0.12, 0.18, CARBON, { ry: sx * 0.3 });
      C.carbon.box(sx * 0.928, 0.56, -0.72, 0.06, 0.27, 0.5, CARBON);
      C.carbon.box(sx * 0.33, 0.705, 1.38, 0.28, 0.018, 0.26, CARBON, { rx: 0.09 });
      C.carbon.box(sx * 0.83, 0.19, -1.35, 0.05, 0.11, 0.72, CARBON); // bas de caisse arrière
      // rétroviseurs
      C.carbon.box(sx * 0.86, 0.89, 0.54, 0.16, 0.035, 0.06, CARBON);
      C.paint.box(sx * 0.985, 0.945, 0.54, 0.17, 0.09, 0.11, W);
    }
    // écope de toit
    C.carbon.box(0, 1.197, -1.06, 0.3, 0.085, 0.28, CARBON, { rx: 0.12 });

    // ----- Passages de roues -----
    for (const sx of [-1, 1]) {
      addFlare(C.paint, sx, 1.325, W);
      addFlare(C.paint, sx, -1.325, W);
    }

    // ----- Feux -----
    for (const sx of [-1, 1]) {
      C.head.box(sx * 0.55, 0.562, 2.06, 0.31, 0.05, 0.11, [1.0, 0.95, 0.82], { ry: sx * 0.42 });
      C.head.box(sx * 0.56, 0.455, 2.155, 0.27, 0.026, 0.035, [1.0, 0.9, 0.72], { ry: sx * 0.3 });
      C.tail.box(sx * 0.42, 0.655, -2.263, 0.42, 0.058, 0.045, [1.0, 0.055, 0.03]);
      C.trim.box(sx * 0.27, 0.315, -2.292, 0.14, 0.1, 0.045, [0.22, 0.23, 0.26]);
      C.carbon.box(sx * 0.27, 0.315, -2.275, 0.16, 0.12, 0.04, CARBON);
    }
    C.tail.box(0, 0.66, -2.267, 0.34, 0.024, 0.03, [1.0, 0.055, 0.03]);

    // ----- Roues (pneu, jantes à 10 branches, disques) -----
    const seg = 22;
    const tireProf = [[-0.15, 0.235], [-0.15, 0.30], [-0.12, 0.336], [-0.06, 0.349], [0, 0.353], [0.06, 0.349], [0.12, 0.336], [0.15, 0.30], [0.15, 0.235]];
    const tireRings = tireProf.map(([x, r]) => {
      const ring = [];
      for (let i = 0; i < seg; i++) { const a = i / seg * TAU; ring.push([x, r * Math.cos(a), r * Math.sin(a)]); }
      return ring;
    });
    C.tire.loftRings(tireRings, [0.027, 0.027, 0.03]);
    for (const side of [-1, 1]) {
      C.rimDark.discX(side * 0.102, 0.238, side, seg, [0.055, 0.06, 0.07]);
      C.rimDark.discX(side * 0.108, 0.16, side, 18, [0.16, 0.165, 0.175]); // disque de frein
      // 5 branches doubles
      for (let k = 0; k < 5; k++) {
        for (const off of [-0.075, 0.075]) {
          const a = k / 5 * TAU + off;
          const rmid = 0.132;
          C.rim.box(side * 0.127, rmid * Math.cos(a), rmid * Math.sin(a), 0.03, 0.2, 0.032, [0.73, 0.76, 0.81], { rx: a });
        }
      }
      // moyeu et bord de jante
      C.rim.discX(side * 0.148, 0.062, side, 14, [0.7, 0.72, 0.77]);
      const lipProf = [[side * 0.13, 0.243], [side * 0.152, 0.245], [side * 0.16, 0.232], [side * 0.156, 0.222]];
      const ordered = side > 0 ? lipProf : lipProf.slice().reverse();
      const lipRings = ordered.map(([x, r]) => {
        const ring = [];
        for (let i = 0; i < seg; i++) { const a = i / seg * TAU; ring.push([x, r * Math.cos(a), r * Math.sin(a)]); }
        return ring;
      });
      C.rim.loftRings(lipRings, [0.74, 0.77, 0.82], { flip: side > 0 });
    }

    return C;
  }

  AR.Geo = { MeshBuilder, createAtlas, buildWorld, buildCarMeshes };
})();
