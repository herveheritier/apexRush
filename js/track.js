/* APEX RUSH — Circuit des Pins : spline fermée, virages, ligne de course, profil de vitesse */
(function () {
  'use strict';
  const AR = window.AR;
  const { clamp, lerp, wrapAngle, mod, valueNoise, rng } = AR.M;

  // Points de contrôle du circuit (x vers l'est, z vers le sud), dans le sens de la course.
  // Départ sur la grande ligne droite au nord, virage 1 à droite, secteur technique au sud,
  // puis retour par l'ouest et le dernier virage à droite.
  const CONTROL = [
    [-300, -250], [-150, -250], [0, -250], [130, -248], [220, -225],
    [285, -170], [310, -90], [295, -10], [250, 55], [290, 130],
    [350, 180], [360, 245], [305, 295], [220, 315], [130, 300],
    [75, 245], [85, 170], [135, 115], [130, 50], [75, 5],
    [0, -5], [-80, 20], [-140, 75], [-165, 150], [-230, 190],
    [-315, 160], [-365, 80], [-345, -30], [-360, -140], [-330, -215]
  ];

  // Spline de Catmull-Rom centripète (pas de boucle parasite entre points inégaux)
  function crPoint(p0, p1, p2, p3, t) {
    const alpha = 0.5;
    const d01 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), alpha);
    const d12 = Math.pow(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), alpha);
    const d23 = Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), alpha);
    const t0 = 0, t1 = t0 + (d01 || 1e-4), t2 = t1 + (d12 || 1e-4), t3 = t2 + (d23 || 1e-4);
    const tt = t1 + (t2 - t1) * t;
    const L = (a, b, ta, tb, x) => {
      const k = (x - ta) / (tb - ta);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    };
    const A1 = L(p0, p1, t0, t1, tt), A2 = L(p1, p2, t1, t2, tt), A3 = L(p2, p3, t2, t3, tt);
    const B1 = L(A1, A2, t0, t2, tt), B2 = L(A2, A3, t1, t3, tt);
    return L(B1, B2, t1, t2, tt);
  }

  const HALF_WIDTH = 6.5;      // demi-largeur de l'asphalte (m)
  const KERB_WIDTH = 1.15;     // largeur d'un vibreur
  const BARRIER_OFFSET = 19.0; // distance centre → glissière
  const WALL_LIMIT = BARRIER_OFFSET - 0.75;
  const RUNOFF_LIMIT = BARRIER_OFFSET - 0.55;
  const START_S = 92;          // ligne de départ/arrivée (m le long du circuit)
  const GRID_BACK = 14;        // recul de la première ligne de la grille

  class Track {
    constructor() {
      this.halfWidth = HALF_WIDTH;
      this.kerbWidth = KERB_WIDTH;
      this.barrierOffset = BARRIER_OFFSET;
      this.wallLimit = WALL_LIMIT;
      this.runoffLimit = RUNOFF_LIMIT;
      this.startS = 0;
      this._build();
    }

    _build() {
      const n = CONTROL.length;
      const dense = [];
      const sub = 120;
      for (let i = 0; i < n; i++) {
        const p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i], p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
        for (let k = 0; k < sub; k++) dense.push(crPoint(p0, p1, p2, p3, k / sub));
      }
      const m = dense.length;
      const cum = new Float64Array(m + 1);
      for (let i = 0; i < m; i++) {
        const a = dense[i], b = dense[(i + 1) % m];
        cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const L = cum[m];
      const N = Math.round(L / 3.0);
      const ds = L / N;
      this.length = L;
      this.N = N;
      this.ds = ds;

      const X = new Float64Array(N), Z = new Float64Array(N);
      let j = 0;
      for (let i = 0; i < N; i++) {
        const s = i * ds;
        while (j < m - 1 && cum[j + 1] < s) j++;
        const seg = cum[j + 1] - cum[j] || 1;
        const t = clamp((s - cum[j]) / seg, 0, 1);
        const a = dense[j], b = dense[(j + 1) % m];
        X[i] = lerp(a[0], b[0], t); Z[i] = lerp(a[1], b[1], t);
      }

      // Tangentes, normales droite, lacet et courbure signée (+ = virage à droite)
      const TX = new Float64Array(N), TZ = new Float64Array(N), RX = new Float64Array(N), RZ = new Float64Array(N);
      const yaw = new Float64Array(N);
      let kappa = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const a = (i - 1 + N) % N, b = (i + 1) % N;
        let tx = X[b] - X[a], tz = Z[b] - Z[a];
        const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        TX[i] = tx; TZ[i] = tz; RX[i] = tz; RZ[i] = -tx;
        yaw[i] = Math.atan2(tx, tz);
      }
      for (let i = 0; i < N; i++) {
        const a = (i - 1 + N) % N, b = (i + 1) % N;
        kappa[i] = wrapAngle(yaw[b] - yaw[a]) / (2 * ds);
      }
      // Lissage de la courbure (les vibreurs et l'IA utilisent une courbure stable)
      const smooth = (arr, passes) => {
        let tmp = new Float64Array(N);
        for (let p = 0; p < passes; p++) {
          for (let i = 0; i < N; i++) tmp[i] = arr[(i - 1 + N) % N] * 0.25 + arr[i] * 0.5 + arr[(i + 1) % N] * 0.25;
          const sw = arr; arr = tmp; tmp = sw;
        }
        return arr;
      };
      kappa = smooth(kappa, 3);

      this.X = X; this.Z = Z; this.TX = TX; this.TZ = TZ; this.RX = RX; this.RZ = RZ; this.yaw = yaw; this.kappa = kappa;

      // Ligne de course idéale : décalage vers l'intérieur des virages
      let ro = new Float64Array(N);
      for (let i = 0; i < N; i++) ro[i] = Math.sign(kappa[i]) * Math.min(2.7, Math.abs(kappa[i]) * 165);
      ro = smooth(ro, 10);
      this.racingOffset = ro;

      // Profil de vitesse de l'IA : vitesse maximale par virage puis passes avant/arrière
      const latLimit = 8.3, vTop = 80, decel = 9.2, accel = 5.4;
      const prof = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const k = Math.max(Math.abs(kappa[i]), 1e-4);
        prof[i] = Math.min(vTop, Math.sqrt(latLimit / k));
      }
      for (let p = 0; p < 2; p++) {
        for (let q = N - 1; q >= 0; q--) {
          const nx = (q + 1) % N;
          prof[q] = Math.min(prof[q], Math.sqrt(prof[nx] * prof[nx] + 2 * decel * ds));
        }
      }
      for (let p = 0; p < 2; p++) {
        for (let q = 0; q < N; q++) {
          const pv = (q - 1 + N) % N;
          prof[q] = Math.min(prof[q], Math.sqrt(prof[pv] * prof[pv] + 2 * accel * ds));
        }
      }
      this.speedProfile = prof;

      // Zones de vibreurs, de dégagement et points remarquables
      this.kerb = new Uint8Array(N);
      for (let i = 0; i < N; i++) this.kerb[i] = Math.abs(kappa[i]) > 0.0052 ? 1 : 0;
      // Les vibreurs restent continus sur au moins quelques mètres
      for (let p = 0; p < 2; p++) {
        const c = new Uint8Array(this.kerb);
        for (let i = 0; i < N; i++) {
          if (c[(i - 1 + N) % N] && c[(i + 1) % N]) this.kerb[i] = 1;
          else if (!c[i] && c[(i - 1 + N) % N] && c[(i + 1) % N]) this.kerb[i] = 1;
        }
      }
      this.kerb = this.kerb;
      // Bacs à sable à l'extérieur des virages serrés : -1 = gauche, +1 = droite, 0 = aucun
      this.sandSide = new Int8Array(N);
      for (let i = 0; i < N; i++) {
        const k = kappa[i];
        if (Math.abs(k) > 0.0072) this.sandSide[i] = k > 0 ? -1 : 1;
      }
      for (let p = 0; p < 2; p++) {
        const c = new Int8Array(this.sandSide);
        for (let i = 0; i < N; i++) {
          const a = c[(i - 1 + N) % N], b = c[(i + 1) % N];
          if (a && a === b) this.sandSide[i] = a;
        }
      }

      // Rotation du repère : l'indice 0 devient la ligne de départ/arrivée.
      // Ainsi, le tour est bouclé exactement quand s passe de L à 0.
      const shift = mod(Math.round(START_S / ds), N);
      const rot = (arr) => {
        const out = new arr.constructor(N);
        for (let i = 0; i < N; i++) out[i] = arr[(i + shift) % N];
        return out;
      };
      this.X = rot(this.X); this.Z = rot(this.Z);
      this.TX = rot(this.TX); this.TZ = rot(this.TZ); this.RX = rot(this.RX); this.RZ = rot(this.RZ);
      this.yaw = rot(this.yaw); this.kappa = rot(this.kappa);
      this.racingOffset = rot(this.racingOffset); this.speedProfile = rot(this.speedProfile);
      this.kerb = rot(this.kerb); this.sandSide = rot(this.sandSide);

      // Nombre de virages (regroupement des zones de courbure)
      const corners = [];
      let inCorner = false, startIdx = 0;
      for (let i = 0; i <= N; i++) {
        const hot = i < N && Math.abs(kappa[i]) > 0.0075;
        if (hot && !inCorner) { inCorner = true; startIdx = i; }
        if (!hot && inCorner) { inCorner = false; corners.push({ i0: startIdx, i1: i - 1 }); }
      }
      if (inCorner) corners.push({ i0: startIdx, i1: N - 1 });
      this.corners = corners;
      this.numTurns = Math.max(9, Math.min(12, corners.length));

      // Grille de départ : 2 colonnes, 8,5 m entre les lignes, décalage latéral
      this.grid = [];
      for (let slot = 0; slot < 12; slot++) {
        const row = Math.floor(slot / 2);
        this.grid.push({ s: mod(-GRID_BACK - row * 8.5, L), lat: (slot % 2 === 0 ? -1.85 : 1.85) });
      }
    }

    wrap(s) { const L = this.length; return ((s % L) + L) % L; }

    idx(s) { return mod(Math.round(this.wrap(s) / this.ds), this.N); }

    // Échantillon interpolé le long du circuit
    sample(s) {
      s = this.wrap(s);
      const N = this.N, ds = this.ds;
      const f = s / ds;
      const i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f);
      const x = lerp(this.X[i], this.X[j], t), z = lerp(this.Z[i], this.Z[j], t);
      let tx = lerp(this.TX[i], this.TX[j], t), tz = lerp(this.TZ[i], this.TZ[j], t);
      const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      return {
        x, z, tx, tz, rx: tz, rz: -tx, k: lerp(this.kappa[i], this.kappa[j], t),
        yaw: Math.atan2(tx, tz), racing: lerp(this.racingOffset[i], this.racingOffset[j], t),
        speed: lerp(this.speedProfile[i], this.speedProfile[j], t), kerb: this.kerb[i]
      };
    }

    // Projection d'un point sur la piste. hint = indice précédent pour une recherche locale.
    nearest(x, z, hint, windowSize) {
      const N = this.N, ds = this.ds;
      let best = 0, bestD = Infinity;
      if (hint === undefined || hint === null) {
        for (let i = 0; i < N; i++) {
          const dx = x - this.X[i], dz = z - this.Z[i], d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = i; }
        }
      } else {
        const w = windowSize || 22;
        for (let k = -w; k <= w; k++) {
          const i = mod(hint + k, N);
          const dx = x - this.X[i], dz = z - this.Z[i], d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
      const dx = x - this.X[best], dz = z - this.Z[best];
      const lat = dx * this.RX[best] + dz * this.RZ[best];
      const along = dx * this.TX[best] + dz * this.TZ[best];
      const s = mod(best * ds + along, this.length);
      return { idx: best, s, lat, dist: Math.abs(lat) };
    }

    // Point du monde à partir de (s, décalage latéral vers la droite)
    point(s, lat, y) {
      const p = this.sample(s);
      return [p.x + p.rx * lat, y || 0, p.z + p.rz * lat];
    }

    // Point de grille : slot 0 = pole position
    gridPose(slot) {
      const g = this.grid[Math.min(slot, this.grid.length - 1)];
      const p = this.sample(g.s);
      return { x: p.x + p.rx * g.lat, z: p.z + p.rz * g.lat, yaw: p.yaw, s: g.s, lat: g.lat };
    }

    // Hauteur du sol décoratif (collines lointaines)
    static terrainNoise(x, z) {
      return valueNoise(x * 0.0025 + 13.7, z * 0.0025 - 4.2) * 0.7 + valueNoise(x * 0.011, z * 0.011) * 0.3;
    }
  }

  Track.CONTROL = CONTROL;
  AR.Track = Track;
})();
