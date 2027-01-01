/* APEX RUSH — physique réaliste d'une GT à propulsion, et pilote automatique des adversaires */
(function () {
  'use strict';
  const AR = window.AR;
  const { clamp, damp, wrapAngle, lerpAngle, mod, sign } = AR.M;
  const TAU = Math.PI * 2;

  // ---------- Paramètres de la voiture ----------
  const P = {
    m: 1280, g: 9.81, L: 2.65, a: 1.22, b: 1.43, Iz: 1850, hCg: 0.42,
    trackW: 1.62, R: 0.345, idle: 950, maxRpm: 7900,
    finalDrive: 3.55, eff: 0.9,
    ratios: [3.38, 2.28, 1.70, 1.32, 1.06, 0.86],
    reverseRatio: 3.25,
    muAsphalt: 1.38, muKerb: 1.08, muGrass: 0.62, muSand: 0.5,
    brakeTotal: 16800, brakeBias: 0.72,
    dragK: 0.45, downforceK: 0.85, rollK: 0.015
  };
  // Courbe de couple du V8 (tr/min → N·m)
  const TORQUE = [[700, 280], [1500, 430], [2500, 510], [3500, 560], [4500, 595], [5200, 610], [6000, 585], [6600, 540], [7200, 455], [7600, 340], [8000, 90]];
  function torqueAt(rpm) {
    if (rpm <= TORQUE[0][0]) return TORQUE[0][1];
    for (let i = 1; i < TORQUE.length; i++) {
      if (rpm <= TORQUE[i][0]) {
        const a = TORQUE[i - 1], b = TORQUE[i];
        return a[1] + (b[1] - a[1]) * (rpm - a[0]) / (b[0] - a[0]);
      }
    }
    return 0;
  }
  function pacejka(alpha, B, C) { return Math.sin(C * Math.atan(B * alpha)); }
  const gearTopSpeed = P.ratios.map((r) => 7300 / 60 * TAU * P.R / (r * P.finalDrive));

  class Car {
    constructor(opts) {
      this.isPlayer = !!opts.isPlayer;
      this.name = opts.name || 'Pilote';
      this.shortName = opts.shortName || this.name;
      this.color = opts.color || [0.8, 0.08, 0.06];
      this.colorCss = opts.colorCss || '#e63946';
      this.index = opts.index || 0;
      this.skill = opts.skill || 0.92;
      this.baseLane = opts.baseLane || 0;
      this.assists = opts.assists !== false;
      this.gearbox = opts.gearbox || 'auto';
      this.wheelSpinAngle = [0, 0.7, 1.9, 2.6];
      this.ax = 0; this.ay = 0;
      this.resetVehicle({ x: 0, z: 0, yaw: 0, s: 0, lat: 0, idx: 0 });
      this.newRace();
    }

    resetVehicle(pose) {
      this.x = pose.x; this.z = pose.z; this.yaw = pose.yaw;
      this.u = 0; this.v = 0; this.r = 0;
      this.steerIn = 0; this.steer = 0;
      this.throttle = 0; this.brake = 0; this.handbrake = 0;
      this.gear = 0; this.reverse = false; this.rpm = P.idle; this.shiftTimer = 0; this.reverseTimer = 0;
      this.ax = 0; this.ay = 0; this.longAccel = 0;
      this.trackIdx = pose.idx || 0; this.s = pose.s || 0; this.prevS = this.s; this.lat = pose.lat || 0;
      this.surfaceMu = P.muAsphalt; this.offroad = 0; this.sand = 0; this.curb = 0; this.wasOffroad = 0;
      this.wallHit = 0; this.wallCooldown = 0; this.wallContact = 0; this.curbHit = 0; this.curbRumble = 0;
      this.wheelspin = 0; this.tcActive = 0; this.absActive = 0; this.lockF = 0; this.lockR = 0;
      this.skidF = 0; this.skidR = 0; this.slip = 0; this.alphaF = 0; this.alphaR = 0;
      this.topSpeed = 0; this.shiftCut = false; this.shifting = false; this.gearDisplay = '1';
      this.resetCooldown = 0.4; this.autoResetTimer = 0;
    }

    newRace() {
      this.lap = 0; this.started = false; this.lapStart = 0; this.lapTimes = []; this.lastLap = 0; this.bestLap = 0;
      this.lastLapWasBest = false; this.finished = false; this.finishTime = 0; this.progress = -1e9;
      this.started = false;
    }

    worldVelocity() {
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      return [this.u * s + this.v * c, this.u * c - this.v * s];
    }

    setWorldVelocity(vx, vz) {
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      this.u = vx * s + vz * c;
      this.v = vx * c - vz * s;
    }

    // Replace la voiture sur la piste, au centre, dans le sens de la course
    respawn(track) {
      const near = track.nearest(this.x, this.z, null, 0);
      const smp = track.sample(near.s);
      this.x = smp.x; this.z = smp.z; this.yaw = smp.yaw;
      this.u = 0; this.v = 0; this.r = 0; this.steer = 0; this.steerIn = 0;
      this.gear = 0; this.reverse = false; this.shiftTimer = 0; this.reverseTimer = 0; this.rpm = P.idle;
      this.trackIdx = track.idx(near.s); this.s = near.s; this.lat = 0;
      this.surfaceMu = P.muAsphalt; this.offroad = 0; this.curb = 0; this.sand = 0;
      this.ax = 0; this.ay = 0; this.wallContact = 0; this.wheelspin = 0; this.slip = 0;
      this.resetCooldown = 0.6;
      // Le véhicule reste du bon côté de la ligne : pas de saut de tour
      this.prevS = near.s;
    }

    update(dt, raw, track, opts) {
      raw = raw || {};
      opts = opts || {};
      const gearbox = opts.gearbox || this.gearbox || 'auto';
      const assists = opts.assists !== undefined ? !!opts.assists : this.assists;
      let steerInput = clamp(raw.steer || 0, -1, 1);
      const throttleRaw = clamp(raw.throttle || 0, 0, 1);
      const brakeRaw = clamp(raw.brake || 0, 0, 1);
      const handbrakeRaw = clamp(raw.handbrake || 0, 0, 1);
      const gridHold = !!opts.gridHold;
      if (this.resetCooldown > 0) this.resetCooldown -= dt;

      // ---------- Marche arrière automatique (LT / S à l'arrêt) ----------
      if (gridHold) {
        // Voiture immobilisée sur la grille : on ne passe jamais la marche arrière.
        this.reverse = false; this.reverseTimer = 0;
      } else if (!this.reverse) {
        if (brakeRaw > 0.55 && throttleRaw < 0.08 && this.u < 0.35 && this.u > -0.25) {
          this.reverseTimer += dt;
          if (this.reverseTimer > 0.38) { this.reverse = true; this.gear = 0; this.shiftTimer = 0.22; this.reverseTimer = 0; }
        } else {
          this.reverseTimer = 0;
        }
      } else if (throttleRaw > 0.5 && this.u > -0.35) {
        this.reverse = false; this.gear = 0; this.shiftTimer = 0.18; this.reverseTimer = 0;
      }
      let drivePedal, brakePedal;
      if (this.reverse) { drivePedal = brakeRaw; brakePedal = throttleRaw; }
      else { drivePedal = throttleRaw; brakePedal = brakeRaw; }

      // Lissage des commandes (les pédales et le volant ont une inertie)
      const rate = 1 / Math.max(dt, 1e-4);
      this.throttle += clamp(drivePedal - this.throttle, -10 * dt, 14 * dt);
      this.brake += clamp(brakePedal - this.brake, -14 * dt, 18 * dt);
      this.handbrake += clamp(handbrakeRaw - this.handbrake, -12 * dt, 16 * dt);
      this.throttle = clamp(this.throttle, 0, 1); this.brake = clamp(this.brake, 0, 1); this.handbrake = clamp(this.handbrake, 0, 1);
      this.steerIn = damp(this.steerIn, steerInput, 11, dt);
      if (this.shiftTimer > 0) this.shiftTimer -= dt;
      if (this.wallCooldown > 0) this.wallCooldown -= dt;

      // ---------- Direction : braquage max qui diminue avec la vitesse ----------
      const absU0 = Math.abs(this.u), speed0 = Math.hypot(this.u, this.v);
      const lock = 0.09 + 0.41 / (1 + speed0 * 0.055);
      this.steer = damp(this.steer, this.steerIn * lock, 15, dt);
      this.steer = clamp(this.steer, -0.55, 0.55);

      // ---------- Changements de rapport manuels ----------
      if (gearbox === 'manual' && !this.reverse && this.shiftTimer <= 0) {
        if (raw.shiftUp && this.gear < P.ratios.length - 1) { this.gear++; this.shiftTimer = 0.14; this._shiftKick = true; }
        else if (raw.shiftDown && this.gear > 0) {
          const curWheelRpm = absU0 / P.R * P.ratios[this.gear] * P.finalDrive * 60 / TAU;
          const nextRpm = curWheelRpm * P.ratios[this.gear - 1] / P.ratios[this.gear];
          if (nextRpm < 7400) { this.gear--; this.shiftTimer = 0.12; this._shiftKick = true; }
        }
      }

      // ---------- Charges verticales : report de charge + appui aérodynamique ----------
      const downforce = P.downforceK * speed0 * speed0;
      const weight = P.m * P.g;
      const Fzf = Math.max(280, weight * P.b / P.L - P.m * this.ax * P.hCg / P.L + downforce * 0.44);
      const Fzr = Math.max(280, weight * P.a / P.L + P.m * this.ax * P.hCg / P.L + downforce * 0.56);

      // ---------- Vitesses de glissement et angles de dérive ----------
      const denom = Math.max(absU0, 2.2);
      const signU = this.u >= 0 ? 1 : -1;
      const alphaF = Math.atan2(this.v + P.a * this.r, denom) - this.steer * signU;
      const alphaR = Math.atan2(this.v - P.b * this.r, denom);
      const shapeF = pacejka(alphaF, 9.5, 1.5);
      const shapeR = pacejka(alphaR, 10.8, 1.45);
      const muF = this.surfaceMu;
      const muR = this.surfaceMu * (this.handbrake > 0.25 ? 0.62 : 1.0);
      const gripF = muF * Fzf, gripR = muR * Fzr;

      // ---------- Moteur, embrayage, boîte, antipatinage ----------
      let ratio = 1, wheelRpmCur = 0, rpmTarget = P.idle, driveForce = 0, wheelspin = 0, tcActive = 0;
      this.shiftCut = false; this.shifting = this.shiftTimer > 0;
      if (this.reverse) {
        ratio = P.reverseRatio;
        wheelRpmCur = absU0 / P.R * ratio * P.finalDrive * 60 / TAU;
        rpmTarget = Math.max(P.idle, wheelRpmCur);
        this.gearDisplay = 'R';
        if (this.shiftTimer > 0) { this.shiftCut = true; }
        else {
          const tq = torqueAt(rpmTarget) * drivePedal;
          driveForce = -tq * ratio * P.finalDrive * P.eff / P.R;
        }
      } else {
        ratio = P.ratios[this.gear];
        wheelRpmCur = absU0 / P.R * ratio * P.finalDrive * 60 / TAU;
        this.gearDisplay = String(this.gear + 1);
        if (this.gear === 0) {
          const launchRpm = P.idle + drivePedal * (3350 - P.idle);
          rpmTarget = Math.max(P.idle, wheelRpmCur, absU0 < 19 ? launchRpm : P.idle);
        } else {
          rpmTarget = Math.max(P.idle, wheelRpmCur);
        }
        if (this.shiftTimer > 0) {
          this.shiftCut = true;
          rpmTarget = Math.max(P.idle, wheelRpmCur);
        } else {
          const tq = torqueAt(rpmTarget) * drivePedal;
          let rawDrive = tq * ratio * P.finalDrive * P.eff / P.R;
          const maxTraction = gripR * 0.95;
          if (assists) {
            // L'antipatinage réserve une part du cercle de friction pour la tenue latérale
            const reserve = Math.min(0.96, Math.abs(shapeR) * 1.1);
            const tcLimit = Math.sqrt(Math.max(maxTraction * maxTraction - reserve * reserve * gripR * gripR, 0));
            if (rawDrive > tcLimit + 30) tcActive = 1 - tcLimit / rawDrive;
            if (rawDrive > tcLimit) rawDrive = tcLimit;
            wheelspin = 0;
          } else {
            if (rawDrive > maxTraction) {
              const over = rawDrive / maxTraction;
              wheelspin = clamp(over - 1, 0, 1.5);
              rawDrive = maxTraction * (1 - 0.07 * Math.min(1, wheelspin));
              rpmTarget = Math.max(rpmTarget, Math.min(P.maxRpm, wheelRpmCur + wheelspin * 2800 + 350));
            }
          }
          driveForce = rawDrive;
        }
        // Passage automatique des rapports
        if (gearbox !== 'manual' && this.shiftTimer <= 0) {
          if (this.gear < P.ratios.length - 1 && wheelRpmCur > (drivePedal > 0.55 ? 7120 : 6550)) {
            this.gear++; this.shiftTimer = 0.15; this._shiftKick = true;
          } else if (this.gear > 0 && speed0 > 1.5) {
            const wheelRpmNext = wheelRpmCur * P.ratios[this.gear - 1] / P.ratios[this.gear];
            const downThresh = drivePedal > 0.72 ? 3650 : 2950;
            if (wheelRpmCur < downThresh && wheelRpmNext < 6800) { this.gear--; this.shiftTimer = 0.11; this._shiftKick = true; }
          }
        }
        if (this.shiftTimer > 0) this.shiftCut = true;
      }
      rpmTarget = clamp(rpmTarget, P.idle, P.maxRpm);
      this.rpm = damp(this.rpm, rpmTarget, this.shiftTimer > 0 ? 20 : 15, dt);
      this.tcActive = tcActive;
      this.wheelspin = wheelspin;

      // ---------- Freins : répartition avant/arrière, ABS, blocage ----------
      let rawBF = brakePedal * P.brakeTotal * P.brakeBias;
      let rawBR = brakePedal * P.brakeTotal * (1 - P.brakeBias) + this.handbrake * 5200;
      const latDemandF = Math.abs(shapeF) * gripF * 0.9, latDemandR = Math.abs(shapeR) * gripR * 0.9;
      let absF = 0, absR = 0, brakeF = 0, brakeR = 0, lockF = 0, lockR = 0;
      if (assists) {
        const baseF = gripF * 0.935, baseR = gripR * 0.935;
        // L'ABS garde toujours une réserve d'adhérence latérale pour diriger et rester stable
        const reserveF = Math.max(latDemandF, 0.26 * gripF);
        const reserveR = Math.max(latDemandR, 0.40 * gripR);
        const allowF = Math.sqrt(Math.max(baseF * baseF - reserveF * reserveF, 0));
        const allowR = Math.sqrt(Math.max(baseR * baseR - reserveR * reserveR, 0));
        if (rawBF > allowF * 0.995 && rawBF > 40) absF = 1;
        brakeF = Math.min(rawBF, allowF * 0.985);
        if (rawBR > allowR * 0.995 && rawBR > 40) absR = 1;
        brakeR = Math.min(rawBR, allowR * 0.985);
      } else {
        if (rawBF > gripF * 0.95 && absU0 > 2.5) { lockF = 1; brakeF = gripF * 0.72; }
        else brakeF = Math.min(rawBF, gripF * 0.97);
        if (rawBR > gripR * 0.95 && absU0 > 2.5) { lockR = 1; brakeR = gripR * 0.70; }
        else brakeR = Math.min(rawBR, gripR * 0.97);
      }
      if (this.handbrake > 0.25 && absU0 > 1.2) { lockR = 1; }
      this.absActive = Math.max(absF, absR);
      this.lockF = lockF; this.lockR = lockR;

      // ---------- Forces longitudinales par essieu ----------
      const dirSign = absU0 > 0.18 ? Math.sign(this.u) : 0;
      let engineBrake = 0;
      if (!this.reverse && drivePedal < 0.06 && speed0 > 2.5) {
        engineBrake = (torqueAt(Math.max(1300, this.rpm)) * 0.052 + (this.rpm / 8000) * 11) * ratio * P.finalDrive * P.eff / P.R;
        engineBrake = Math.min(engineBrake, gripR * 0.26);
      }
      const FxF = -dirSign * brakeF;
      const FxR = driveForce - dirSign * brakeR - dirSign * engineBrake;

      // ---------- Forces latérales : cercle de friction ----------
      let capF = Math.sqrt(Math.max(gripF * gripF * 0.9025 - FxF * FxF, 0));
      let capR = Math.sqrt(Math.max(gripR * gripR * 0.9025 - FxR * FxR, 0));
      let FyF = -capF * shapeF;
      let FyR = -capR * shapeR;
      if (lockF) FyF *= 0.32;
      if (lockR) FyR *= 0.28;
      FyR *= 1 - 0.28 * clamp(wheelspin, 0, 1);
      // Amortissement très basse vitesse pour un comportement sain à l'arrêt
      if (speed0 < 0.8) { FyF *= 0.75; FyR *= 0.75; }

      const Fy = FyF * Math.cos(this.steer) + FyR;
      let Mz = P.a * FyF * Math.cos(this.steer) - P.b * FyR;
      // Contrôle de stabilité (ESC) : rappelle la voiture vers son taux de lacet naturel
      if (assists && speed0 > 3.5) {
        const rDesired = this.u * Math.tan(this.steer) / (P.L + 0.0028 * speed0 * speed0);
        const escErr = rDesired - this.r;
        if (Math.abs(escErr) > 0.02) Mz += clamp(escErr, -1.5, 1.5) * 8800;
      }

      // ---------- Traînées et résistances ----------
      const drag = P.dragK * this.u * absU0 + (this.offroad ? 0.75 * this.u * absU0 : 0);
      const rollRes = (this.offroad ? 0.045 : P.rollK) * (weight + downforce) * dirSign;
      const Fx = FxF + FxR - drag - rollRes;

      // ---------- Intégration (repère local : u vers l'avant, v vers la droite) ----------
      const oldU = this.u;
      let uNew = this.u + (Fx / P.m + this.v * this.r) * dt;
      let vNew = this.v + (Fy / P.m - this.u * this.r) * dt;
      let rNew = this.r + (Mz / P.Iz) * dt;

      // Arrêt net au passage par zéro quand on freine
      if (dirSign > 0 && uNew < 0 && (brakePedal > 0.04 || this.handbrake > 0.2)) uNew = 0;
      if (dirSign < 0 && uNew > 0 && (brakePedal > 0.04 || this.handbrake > 0.2)) uNew = 0;
      // Immobilisation naturelle à très basse vitesse sans gaz
      if (Math.abs(uNew) < 0.22 && drivePedal < 0.02) {
        if (brakePedal > 0.02 || this.handbrake > 0.2 || Math.abs(uNew) < 0.1) uNew = 0;
      }
      if (Math.abs(uNew) < 0.35) { vNew *= 0.86; rNew *= 0.88; }
      uNew = clamp(uNew, -17, 100); vNew = clamp(vNew, -55, 55); rNew = clamp(rNew, -4.2, 4.2);
      if (!isFinite(uNew) || !isFinite(vNew) || !isFinite(rNew)) { uNew = 0; vNew = 0; rNew = 0; }

      if (gridHold) { uNew = 0; vNew = 0; rNew = 0; }
      const yawMid = this.yaw + rNew * dt * 0.5;
      const sy = Math.sin(yawMid), cy = Math.cos(yawMid);
      this.x += (uNew * sy + vNew * cy) * dt;
      this.z += (uNew * cy - vNew * sy) * dt;
      this.yaw = wrapAngle(this.yaw + rNew * dt);
      this.u = uNew; this.v = vNew; this.r = rNew;

      // Accélérations ressenties (pour le report de charge, la caméra et le son)
      const instAx = clamp((uNew - oldU) / dt, -16, 16);
      this.ax = damp(this.ax, instAx, 9, dt);
      this.ay = damp(this.ay, clamp(Fy / P.m, -14, 14), 9, dt);

      // Rotation des roues (visuel)
      const wheelRate = this.u / P.R;
      if (!lockF) { this.wheelSpinAngle[0] += wheelRate * dt; this.wheelSpinAngle[1] += wheelRate * dt; }
      if (!lockR) {
        const extra = gearbox === 'manual' ? 0 : wheelspin * 18;
        this.wheelSpinAngle[2] += (wheelRate + extra) * dt; this.wheelSpinAngle[3] += (wheelRate + extra) * dt;
      }

      // ---------- Glissement, dérapage, pneus ----------
      const absAF = Math.abs(alphaF), absAR = Math.abs(alphaR);
      let skidR = Math.max(wheelspin * 1.25, (absAR - 0.11) / 0.22, (this.handbrake > 0.3 ? 0.95 : 0) * clamp(speed0 / 6, 0, 1), lockR * 0.85);
      let skidF = Math.max((absAF - 0.125) / 0.24, lockF * 0.9);
      skidR = clamp(skidR, 0, 1) * clamp(absU0 / 4.5, 0, 1);
      skidF = clamp(skidF, 0, 1) * clamp(absU0 / 5.5, 0, 1);
      this.skidR = damp(this.skidR, skidR, 12, dt);
      this.skidF = damp(this.skidF, skidF, 12, dt);
      this.slip = clamp(Math.max(this.skidR, this.skidF * 0.72), 0, 1);
      this.alphaF = alphaF; this.alphaR = alphaR;
      this.topSpeed = Math.max(this.topSpeed, Math.abs(this.u) * 3.6);

      // ---------- Projection sur le circuit, surface, glissières ----------
      this._updateTrack(track, dt);
    }

    _updateTrack(track, dt) {
      const near = track.nearest(this.x, this.z, this.trackIdx, 26);
      this.trackIdx = near.idx; this.s = near.s; this.lat = near.lat;
      let latAbs = Math.abs(this.lat);
      const hw = track.halfWidth;

      // Contact avec la glissière
      this.wallContact = 0;
      if (latAbs > track.wallLimit) {
        const idx = near.idx, out = Math.sign(this.lat);
        const rx = track.RX[idx], rz = track.RZ[idx], tx = track.TX[idx], tz = track.TZ[idx];
        const pen = latAbs - track.wallLimit;
        this.x -= rx * out * pen; this.z -= rz * out * pen;
        this.lat = out * track.wallLimit; latAbs = track.wallLimit;
        let [vx, vz] = this.worldVelocity();
        let vn = vx * rx + vz * rz;
        let vt = vx * tx + vz * tz;
        this.wallContact = 1;
        if (vn * out > 0) {
          const impact = Math.abs(vn);
          vn = -0.26 * vn;
          vt *= 1 - Math.min(0.38, 0.025 + impact * 0.013);
          vx = tx * vt + rx * vn; vz = tz * vt + rz * vn;
          this.setWorldVelocity(vx, vz);
          this.r *= 0.7;
          if (impact > 1.1 && this.wallCooldown <= 0) { this.wallHit = Math.max(this.wallHit, impact); this.wallCooldown = 0.3; }
        }
        // La voiture se remet progressivement dans l'axe du muret
        if (Math.abs(vt) > 2.5) {
          const targetYaw = Math.atan2(tx * Math.sign(vt), tz * Math.sign(vt));
          this.yaw = lerpAngle(this.yaw, targetYaw, 1 - Math.exp(-3.6 * dt));
        }
      }

      // Type de revêtement sous les roues
      let mu, curb = 0, offroad = 0, sand = 0;
      if (latAbs <= hw + 0.06) {
        mu = P.muAsphalt;
      } else if (latAbs <= hw + track.kerbWidth && track.kerb[near.idx]) {
        mu = P.muKerb; curb = 1;
      } else {
        offroad = 1;
        const side = Math.sign(this.lat);
        sand = track.sandSide[near.idx] === side ? 1 : 0;
        mu = sand ? P.muSand : P.muGrass;
      }
      this.surfaceMu = mu; this.curb = curb; this.offroad = offroad; this.sand = sand;
      this.curbRumble = damp(this.curbRumble, curb * clamp(Math.abs(this.u) / 8, 0, 1), 14, dt);
      if (curb && !this._prevCurb && Math.abs(this.u) > 3) this.curbHit = Math.max(this.curbHit, Math.min(1.8, Math.abs(this.u) / 35));
      this._prevCurb = curb;
      // Mise à jour du cap pour les glissières : le point corrigé reste sur le même indice
      this.lat = clamp(this.lat, -track.wallLimit - 0.01, track.wallLimit + 0.01);
    }

    // Gestion des tours et de la progression. Retourne 'lap' si un tour est bouclé.
    updateRace(track, raceTime, totalLaps) {
      const L = track.length;
      let event = null;
      if (this.prevS > L * 0.72 && this.s < L * 0.28) {
        // Passage de la ligne dans le bon sens
        if (!this.started) {
          this.started = true; this.lapStart = raceTime;
        } else if (!this.finished) {
          const lapTime = raceTime - this.lapStart;
          if (lapTime > 2.5) {
            const prevBest = this.bestLap;
            this.lastLap = lapTime; this.lapTimes.push(lapTime);
            if (!this.bestLap || lapTime < this.bestLap) { this.bestLap = lapTime; this.lastLapWasBest = true; }
            else this.lastLapWasBest = false;
            this.lap++;
            this.lapStart = raceTime;
            if (this.lap >= totalLaps) { this.finished = true; this.finishTime = raceTime; }
            event = { type: 'lap', lapTime, isBest: this.lastLapWasBest, finished: this.finished, prevBest };
          }
        } else {
          this.lapStart = raceTime; this.lap++;
        }
      } else if (this.prevS < L * 0.28 && this.s > L * 0.72 && this.started && !this.finished) {
        // Marche arrière au-delà de la ligne : on annule seulement si le tour vient de commencer
        // (cas rare). On ne décrémente pas le compteur pour éviter les abus.
      }
      this.prevS = this.s;
      const completed = this.finished ? Math.min(this.lap, totalLaps) : this.lap;
      this.progress = (completed - (this.started ? 0 : 1)) * L + this.s;
      return event;
    }

    get kmh() { return Math.abs(this.u) * 3.6; }
  }

  // ============================================================
  //  Pilote automatique des adversaires (même physique que le joueur)
  // ============================================================
  class AIDriver {
    constructor(car) {
      this.car = car;
      this.lane = car.baseLane || 0;
      this.stuck = 0;
      this.passTimer = 0;
    }
    reset() { this.lane = this.car.baseLane || 0; this.stuck = 0; this.passTimer = 0; }

    update(dt, track, cars, race) {
      const car = this.car;
      const out = { steer: 0, throttle: 0, brake: 1, handbrake: 0, shiftUp: false, shiftDown: false, gearbox: 'auto', assists: true };
      if (!race.green) return out;
      const L = track.length, hw = track.halfWidth, idx = car.trackIdx;
      const speed = Math.abs(car.u);
      const skill = car.skill;

      // --- Choix de trajectoire : ligne de course + dépassement ---
      let targetShift = 0;
      let aheadCar = null, aheadGap = 1e9;
      for (let i = 0; i < cars.length; i++) {
        const o = cars[i]; if (o === car) continue;
        let ds = mod(o.s - car.s, L);
        if (ds > L * 0.5) ds -= L;
        if (ds > 0.8 && ds < 6 + speed * 0.55 + 8 && Math.abs(o.lat - car.lat) < 2.7 && ds < aheadGap) { aheadGap = ds; aheadCar = o; }
      }
      if (aheadCar && speed > 13.5) {
        // On ne tente de dépasser qu'une fois lancé : le départ se fait en ligne droite.
        // On passe du côté opposé à la voiture précédente, en gardant une marge avec le bord
        const base = track.sample(car.s + 10).racing;
        const oLat = aheadCar.lat;
        const roomRight = (hw - 1.75) - oLat, roomLeft = oLat + (hw - 1.75);
        let side = roomRight > roomLeft ? 1 : -1;
        // S'il est déjà décalé, on vise le côté le plus libre par rapport à sa position
        side = (oLat > base + 0.3) ? -1 : (oLat < base - 0.3 ? 1 : side);
        targetShift = side * Math.min(3.1, 2.3 + Math.max(0, 16 - aheadGap) * 0.08);
        const limit = (hw - 1.6) - Math.abs(base);
        targetShift = clamp(targetShift, -limit, limit);
      } else {
        targetShift = 0;
      }
      // Marge latérale autorisée : étroite en virage, large en ligne droite
      const lookahead = clamp(7.5 + speed * 0.46, 9.5, 48);
      const ts = car.s + lookahead;
      const cornerLimit = clamp((track.sample(ts).speed - 26) / 30, 0, 1);
      const shiftLimit = 0.9 + 2.4 * cornerLimit;
      // Voiture hors piste : on vise le centre pour rentrer
      const off = Math.abs(car.lat) > hw + 0.35;
      if (off) targetShift = -track.sample(car.s + 8).racing;
      // Évitement latéral : deux voitures côte à côte s'écartent l'une de l'autre
      let sidePush = 0;
      for (let i = 0; i < cars.length; i++) {
        const o = cars[i]; if (o === car) continue;
        let ds = mod(o.s - car.s, L); if (ds > L * 0.5) ds -= L;
        const ad = Math.abs(ds), dlat = o.lat - car.lat;
        if (ad < 6.6 && Math.abs(dlat) < 2.9 && (ad < 4.6 || Math.abs(dlat) > 0.55)) {
          const away = dlat >= 0 ? -1 : 1;
          sidePush += away * (2.9 - Math.abs(dlat)) * clamp(1 - ad / 8.5, 0, 1) * 1.1;
        }
      }
      if (!off) targetShift = clamp(targetShift, -shiftLimit, shiftLimit) + clamp(sidePush, -shiftLimit * 0.6, shiftLimit * 0.6);
      targetShift = clamp(targetShift, -3.4, 3.4);
      this.lane = damp(this.lane, targetShift, off || Math.abs(sidePush) > 0.8 ? 3.4 : 1.8, dt);

      const baseOff = track.sample(ts).racing;
      let targetLat = clamp(baseOff + this.lane + (off ? 0 : car.baseLane), -(hw - 1.3), hw - 1.3);
      if (off) targetLat = clamp(car.lat * 0.25, -2, 2);
      const tp = track.point(ts, targetLat);
      const dx = tp[0] - car.x, dz = tp[2] - car.z;
      const desiredYaw = Math.atan2(dx, dz);
      const ang = wrapAngle(desiredYaw - car.yaw);
      const dist = Math.max(4, Math.hypot(dx, dz));
      const delta = Math.atan2(2 * P.L * Math.sin(ang), dist);
      const lock = 0.09 + 0.41 / (1 + speed * 0.055);
      let steer = clamp(delta / lock * 1.08, -1, 1);

      // --- Vitesse cible : profil du circuit, marge de pilotage, élastique de course ---
      let vlim = Infinity;
      const scan = 12 + speed * 0.6;
      for (let d = 0; d <= scan; d += track.ds * 2) vlim = Math.min(vlim, track.sample(car.s + d).speed);
      let targetSpeed = vlim * skill;
      if (car.finished) targetSpeed *= 0.52;
      if (race.player && !race.player.finished) {
        const diff = car.progress - race.player.progress;
        if (diff > 110) targetSpeed *= 0.935;
        else if (diff < -110) targetSpeed *= 1.045;
      }
      if (off) targetSpeed = Math.min(targetSpeed, 22);
      targetSpeed = Math.max(7, targetSpeed);

      const err = targetSpeed - speed;
      if (err > 0.3) { out.throttle = clamp(err / 2.2, 0, 1); out.brake = 0; }
      else if (err < -0.4) { out.throttle = 0; out.brake = clamp(-err / 4.8, 0, 1); }
      else { out.throttle = clamp((err + 0.4) / 2.5, 0, 0.35); out.brake = 0; }
      // Freinage plus franc si la vitesse dépasse franchement la cible
      if (speed > targetSpeed + 2.2) { out.throttle = 0; out.brake = clamp((speed - targetSpeed - 2.0) / 4.2, 0.25, 1); }
      // Levée de pied dès que l'arrière glisse : on laisse les pneus retrouver de l'adhérence
      if (car.slip > 0.28 || Math.abs(car.alphaR) > 0.16) {
        out.throttle = 0;
        if (car.slip > 0.6) out.brake = 0;
      }
      out.steer = steer;

      // --- Récupération hors piste : on laisse une chance de revenir, sinon remise en piste ---
      if (off) this.offTimer = (this.offTimer || 0) + dt; else this.offTimer = 0;
      if (this.offTimer > 1.6) {
        this.offTimer = 0; this.lane = car.baseLane || 0;
        race.respawnAI(car);
        return { steer: 0, throttle: 0, brake: 1, handbrake: 0, shiftUp: false, shiftDown: false, gearbox: 'auto', assists: true };
      }

      // --- Déblocage ---
      if (speed < 1.2) {
        if (Math.abs(car.u) < 0.25 && car.reverse) { out.throttle = 0; out.brake = 0.8; }
        else this.stuck += dt;
      } else this.stuck = 0;
      if (this.stuck > 2.4) {
        this.stuck = 0;
        race.respawnAI(car);
        return { steer: 0, throttle: 0, brake: 1, handbrake: 0, shiftUp: false, shiftDown: false, gearbox: 'auto', assists: true };
      }
      return out;
    }
  }

  AR.Car = Car;
  AR.AIDriver = AIDriver;
  AR.CarParams = P;
  AR.torqueAt = torqueAt;
})();
