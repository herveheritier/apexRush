/* APEX RUSH — logique de course : manches, tours, classement, caméras, collisions, boucle de jeu */
(function () {
  'use strict';
  const AR = window.AR;
  const { clamp, damp, wrapAngle, lerp, TAU } = AR.M;
  const FIXED = 1 / 120;

  const LIVERIES = [
    { name: 'VOUS', short: 'VOUS', color: [0.72, 0.05, 0.04], css: '#dc2b1e' },
    { name: 'L. Moreau', short: 'MOR', color: [0.06, 0.20, 0.62], css: '#2f6fe0' },
    { name: 'K. Tanaka', short: 'TAN', color: [0.92, 0.74, 0.08], css: '#f2c230' },
    { name: 'A. Silva', short: 'SIL', color: [0.07, 0.48, 0.27], css: '#2ca56b' },
    { name: 'E. Rossi', short: 'ROS', color: [0.82, 0.84, 0.86], css: '#e7e9ee' },
    { name: 'N. Haddad', short: 'HAD', color: [0.93, 0.36, 0.05], css: '#f28c28' },
    { name: 'J. Weber', short: 'WEB', color: [0.35, 0.15, 0.62], css: '#7a4bc2' },
    { name: 'S. Novak', short: 'NOV', color: [0.05, 0.60, 0.73], css: '#27b8d9' }
  ];
  const AI_SKILL = {
    easy: { lo: 0.855, hi: 0.89 },
    normal: { lo: 0.90, hi: 0.94 },
    expert: { lo: 0.955, hi: 0.992 }
  };
  const AI_LANES = [-0.35, 0.3, 0.0, -0.25, 0.35, 0.12, -0.3];

  class Game {
    constructor(opt) {
      this.renderer = opt.renderer; this.track = opt.track; this.input = opt.input; this.audio = opt.audio; this.ui = opt.ui;
      this.state = 'menu';
      this.time = 0; this.raceTime = 0;
      this.cars = []; this.player = null; this.playerAuto = null;
      this.totalLaps = 3; this.countdown = 0; this.cdStage = -1; this.green = false;
      this.acc = 0; this.position = 1; this.hintTime = 0;
      this.shake = 0; this.camMode = 'chase'; this.camYaw = 0; this.camSnap = true;
      this.camPos = [0, 3, 0]; this.camTarget = [0, 1, 0]; this.renderCamPos = [0, 3, 0]; this.renderCamTarget = [0, 1, 0];
      this.fov = 40; this.resultOrbit = 0;
      this.finishDelay = 0; this._finishScheduled = false; this.finalSnapshot = null; this.finalResultData = null;
      this.msgText = ''; this.msgClass = ''; this.msgUntil = 0;
      this.pendingShiftUp = false; this.pendingShiftDown = false; this._shiftUsed = false;
      this._audioTried = false; this._uiAudioState = null; this._padCheck = 0;
      this._audioWait = 0;
      this.embedded = (window.top !== window.self) || /VSCode|Electron/i.test(navigator.userAgent || '');
      this._prevPlayerOff = false;
      this.raceCtx = { green: false, player: null, respawnAI: (car) => this.respawnAI(car) };
      this._racePositions = [];
      this._bindUI();
      // Applique les réglages sauvegardés
      const s = this.ui.settings;
      this.audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
      this.input.vibrationEnabled = !!s.vibration;
      this.renderer.setQuality(s.quality);
      this.camMode = s.camera === 'hood' ? 'hood' : 'chase';
      this.input.onGesture = () => this._unlockAudio();
      this.input.onPadChange = (name) => { this.ui.setPad(name, true); };
      this.input.onGyroChange((status, name, detail) => this.ui.setGyroStatus(status, name, detail));
      this.input.setGyro(!!s.gyro, false);
      this.ui.setGyroStatus(this.input.gyroStatus, '', '');
      const pad = this.input.detectPad();
      this.ui.setPad(pad ? this.input.padName : '', !!pad);
      this.resize();
      this._setupShowroom();
      this.ui.setAudioState(false, false);
    }

    _bindUI() {
      this.ui.onAction = (a) => this.handleAction(a);
      this.ui.onSettingChange = (k, v, old) => this._onSettingChange(k, v, old);
      this.ui.onUiSound = (type) => { if (type === 'click') this.audio.click(); else this.audio.move(); };
    }

    _unlockAudio() {
      if (!this._audioTried) this._audioWait = 0;
      this._audioTried = true;
      const p = this.audio.unlock();
      Promise.resolve(p).then(() => {
        const ok = this.audio.running;
        this._setAudioUi(ok, true);
        if (ok) this.audio.setVolumes({ master: this.ui.settings.master, music: this.ui.settings.music, sfx: this.ui.settings.sfx });
      }).catch(() => {});
    }
    _audioTick(dt) {
      if (!this._audioTried) return;
      let ok = this.audio.sync();
      if (!ok) {
        this._audioWait += dt || 0;
        ok = this.audio.kick();
      } else {
        this._audioWait = 0;
      }
      const blocked = !ok && this._audioWait > 2.5 && this.embedded;
      this._setAudioUi(ok, true, blocked);
    }
    _setAudioUi(ok, tried, blocked) {
      const key = ok ? 'on' : (tried ? (blocked ? 'blocked' : 'wait') : 'off');
      if (this._uiAudioState === key) return;
      this._uiAudioState = key;
      this.ui.setAudioState(ok, tried, !!blocked);
    }

    _onSettingChange(key, val, old) {
      const s = this.ui.settings;
      if (key === 'master' || key === 'music' || key === 'sfx') this.audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
      else if (key === 'vibration') { this.input.vibrationEnabled = !!val; if (!val) this.input.stopRumble(); }
      else if (key === 'quality') { this.renderer.setQuality(val); this.resize(); }
      else if (key === 'camera') { this.camMode = val === 'hood' ? 'hood' : 'chase'; this.camSnap = true; }
      else if (key === 'assists') { if (this.player) this.player.assists = !!val; }
      else if (key === 'gyro') { this.input.setGyro(!!val, true); }
    }

    resize() {
      this.renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    }

    // ============================================================
    //  Voitures et salon
    // ============================================================
    _newCar(opts, slot) {
      const car = new AR.Car(opts);
      const gp = this.track.gridPose(slot);
      const near = this.track.nearest(gp.x, gp.z, null, 0);
      car.resetVehicle({ x: gp.x, z: gp.z, yaw: gp.yaw, s: gp.s, lat: gp.lat, idx: near.idx });
      car.baseLane = opts.baseLane || 0;
      return car;
    }

    _setupShowroom() {
      const L = LIVERIES[0];
      const player = new AR.Car({ isPlayer: true, index: 0, name: L.name, shortName: L.short, color: L.color, colorCss: L.css, assists: true, gearbox: 'auto' });
      const s = -9.0;
      const p = this.track.sample(s);
      const lat = 0.0;
      const near = this.track.nearest(p.x + p.rx * lat, p.z + p.rz * lat, null, 0);
      player.resetVehicle({ x: p.x + p.rx * lat, z: p.z + p.rz * lat, yaw: p.yaw, s, lat, idx: near.idx });
      player.gearbox = 'auto'; player.assists = true;
      this.player = player; this.playerAuto = null; this.cars = [player]; this.drivers = [];
      this.totalLaps = this.ui.settings.laps; this.green = false; this.raceTime = 0;
      this.finishDelay = 0; this._finishScheduled = false; this.finalSnapshot = null; this.finalResultData = null;
      this.acc = 0; this.shake = 0; this.camSnap = false; this.resultOrbit = 0;
      this.renderer.clearSkids();
      this.ui.showHud(false);
      this.updateCamera(0.016);
    }

    startRace() {
      const s = this.ui.settings;
      this.totalLaps = s.laps;
      const nOpp = s.opponents, total = nOpp + 1;
      const playerSlot = Math.min(3, total - 1);
      const sk = AI_SKILL[s.difficulty] || AI_SKILL.normal;
      this.cars = []; this.drivers = []; this.player = null;
      let aiIdx = 0;
      for (let slot = 0; slot < total; slot++) {
        let car;
        if (slot === playerSlot) {
          const L = LIVERIES[0];
          car = this._newCar({ isPlayer: true, index: slot, name: L.name, shortName: L.short, color: L.color, colorCss: L.css, assists: s.assists, gearbox: s.gearbox }, slot);
          car.assists = !!s.assists; car.gearbox = s.gearbox;
          this.player = car;
          this.playerAuto = new AR.AIDriver(car);
          this.playerAuto.car = car;
        } else {
          const L = LIVERIES[1 + aiIdx];
          const frac = nOpp > 1 ? aiIdx / (nOpp - 1) : 0.5;
          const skill = lerp(sk.lo, sk.hi, frac);
          car = this._newCar({ isPlayer: false, index: slot, name: L.name, shortName: L.short, color: L.color, colorCss: L.css, skill, baseLane: AI_LANES[aiIdx % AI_LANES.length], assists: true, gearbox: 'auto' }, slot);
          car.assists = true; car.gearbox = 'auto';
          car._driver = new AR.AIDriver(car);
          this.drivers.push(car._driver);
          aiIdx++;
        }
        this.cars.push(car);
      }
      this.state = 'countdown'; this.countdown = 3.6; this.cdStage = -1; this.green = false; this.raceTime = 0;
      this.acc = 0; this.position = playerSlot + 1; this.hintTime = 0; this.shake = 0;
      this.finishDelay = 0; this._finishScheduled = false; this.finalSnapshot = null; this.finalResultData = null;
      this.msgText = ''; this.msgClass = ''; this.msgUntil = 0;
      this.pendingShiftUp = false; this.pendingShiftDown = false; this._shiftUsed = false;
      this._prevPlayerOff = false; this._playerJustFinished = false;
      this.camMode = s.camera === 'hood' ? 'hood' : 'chase';
      this.playerAuto.reset();
      this.raceCtx = { green: false, player: this.player, respawnAI: (car) => this.respawnAI(car) };
      this.renderer.clearSkids();
      this.ui.showScreen(null);
      this.ui.showHud(true);
      this.ui.el['hud-lapflash'].classList.remove('show');
      this.ui._hudCache = {};
      this.ui.setHudMessage('3', '');
      this.input._shiftUsed = false;
      this.input.recenterGyro(60);
      this.input.stopRumble();
      this.camYaw = this.player.yaw;
      this.camSnap = true;
      this.updateCamera(0.016);
    }

    returnToMenu() {
      this.state = 'menu';
      this.ui.showHud(false);
      this.ui.setHudMessage('', '');
      this.ui.el['hud-lapflash'].classList.remove('show');
      this.ui.showScreen('menu');
      this.input.stopRumble();
      this._setupShowroom();
      this.updateAudio(0.016);
    }

    respawnAI(car) {
      car.respawn(this.track);
    }

    // ============================================================
    //  Actions (boutons, clavier, manette)
    // ============================================================
    handleAction(action) {
      switch (action) {
        case 'start':
          if (this.state === 'menu' || this.state === 'results') this.startRace();
          break;
        case 'settings':
          if (this.state === 'menu') this.ui.showScreen('settings', 'menu');
          break;
        case 'controls':
          if (this.state === 'menu') this.ui.showScreen('controls', 'menu');
          break;
        case 'back':
          if (this.ui.active === 'settings' || this.ui.active === 'controls') {
            if (this.ui.returnTo === 'pause' && this.state === 'paused') this.ui.showScreen('pause');
            else this.ui.showScreen('menu');
          }
          break;
        case 'pause-settings':
          if (this.state === 'paused') this.ui.showScreen('settings', 'pause');
          break;
        case 'resume':
          this.resumeGame();
          break;
        case 'restart':
          if (this.state === 'paused' || this.state === 'results') this.startRace();
          break;
        case 'quit':
          if (this.state === 'paused' || this.state === 'results') this.returnToMenu();
          break;
        default: break;
      }
    }

    pauseGame() {
      if (this.state !== 'racing' && this.state !== 'countdown') return;
      this._pausedFrom = this.state;
      this.state = 'paused';
      this.ui.showScreen('pause');
      this.input.stopRumble();
      this.updateAudio(0.016);
    }
    resumeGame() {
      if (this.state !== 'paused') return;
      this.state = this._pausedFrom || 'racing';
      this.acc = 0;
      this.ui.showScreen(null);
      this.ui.showHud(true);
    }
    toggleCamera() {
      this.camMode = this.camMode === 'chase' ? 'hood' : 'chase';
      this.camSnap = true;
    }
    resetPlayer() {
      if (this.state !== 'racing' || !this.player || this.player.finished) return;
      this.player.respawn(this.track);
      this.input.recenterGyro(60);
      this.camSnap = true;
      this.camYaw = this.player.yaw;
      this.shake = 0;
      this.audio.resetWhoosh();
      this.msgText = 'RÉINITIALISÉ'; this.msgClass = 'small'; this.msgUntil = this.time + 1.1;
      this.input.rumble(0.18, 0.08, 90, false);
    }

    handleFrameInput(dt) {
      const a = this.input.actions;
      this.pendingShiftUp = !!a.shiftUp; this.pendingShiftDown = !!a.shiftDown;
      if (this.state === 'paused') {
        if (this.ui.active === 'pause' && a.start) { this.resumeGame(); return; }
        this.ui.handleNav(this.input.nav());
        return;
      }
      if (this.state === 'racing' || this.state === 'countdown') {
        if (a.pause || (this.state === 'racing' && a.start)) { this.pauseGame(); return; }
        if (a.camera) this.toggleCamera();
        if (a.reset && this.state === 'racing') this.resetPlayer();
        return;
      }
      // menu, réglages, commandes, résultats
      this.ui.handleNav(this.input.nav());
      if (this.state === 'menu' && a.start && this.ui.active === 'menu') { this.startRace(); return; }
      if (this.state === 'results' && a.start) { this.startRace(); return; }
    }

    // ============================================================
    //  Simulation
    // ============================================================
    update(dt) {
      this._audioTick(dt);
      if (this.state === 'paused') { this.updateAudio(dt); return; }
      this.time += dt;
      const simState = (this.state === 'countdown' || this.state === 'racing' || this.state === 'results');
      if (simState) {
        this._shiftUsed = false;
        if (this.state === 'racing' && this.finishDelay > 0) {
          this.finishDelay -= dt;
          if (this.finishDelay <= 0 && this._finishScheduled) { this._finishScheduled = false; this.showResults(); }
        }
        this.acc += Math.min(dt, 0.05);
        let steps = 0;
        while (this.acc >= FIXED && steps < 8) { this.acc -= FIXED; steps++; this.substep(FIXED); }
        if (steps >= 8) this.acc = 0;
      }
      if (this.state === 'racing') this.hintTime += dt;
      this.updateCamera(dt);
      this.updateVisuals(dt, simState);
      this.updateAudio(dt);
      if (this.state === 'racing' || this.state === 'countdown') this.updateRumble();
      if (this.state === 'countdown' || this.state === 'racing') {
        const sorted = this.getStandings();
        this.position = Math.max(1, sorted.indexOf(this.player) + 1);
        const m = this.getHudMessage();
        this.ui.updateHUD({
          player: this.player, cars: this.cars, totalLaps: this.totalLaps, raceTime: this.raceTime,
          position: this.position, msg: m.text, msgClass: m.cls, wrongWay: this.isWrongWay(),
          state: this.state, hintFade: this.hintTime > 14
        });
      }
      // état de l'audio / de la manette affiché dans les menus
      this._uiPadCheck = (this._uiPadCheck || 0) + dt;
      if (this._uiPadCheck > 0.4) {
        this._uiPadCheck = 0;
        const pad = this.input.detectPad();
        if (this.ui.active === 'menu') this.ui.setPad(pad ? this.input.padName : '', !!pad);
      }
    }

    getStandings() {
      return this.cars.slice().sort(Game.compareCars);
    }
    static compareCars(a, b) {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    }

    setBanner(text, cls, duration) {
      this.msgText = text; this.msgClass = cls || ''; this.msgUntil = this.time + (duration || 1.2);
    }
    getHudMessage() {
      if (this.state === 'countdown') {
        const e = 3.6 - this.countdown;
        return { text: e < 1 ? '3' : (e < 2 ? '2' : '1'), cls: 'count' };
      }
      if (this.finishDelay > 0) return { text: 'ARRIVÉE', cls: 'small' };
      if (this.time < this.msgUntil) return { text: this.msgText, cls: this.msgClass };
      return { text: '', cls: '' };
    }
    isWrongWay() {
      if (this.state !== 'racing' || !this.player) return false;
      if (Math.abs(this.player.u) < 4) return false;
      const p = this.track.sample(this.player.s);
      const dot = Math.sin(this.player.yaw) * p.tx + Math.cos(this.player.yaw) * p.tz;
      return dot < -0.3;
    }

    substep(dt) {
      const s = this.ui.settings;
      // ---------- Compte à rebours ----------
      if (this.state === 'countdown') {
        this.countdown -= dt;
        const elapsed = 3.6 - this.countdown;
        const stage = elapsed >= 3.0 ? 3 : Math.min(2, Math.floor(elapsed));
        if (stage !== this.cdStage) {
          if (stage === 3) {
            this.cdStage = 3; this.green = true; this.state = 'racing'; this.raceTime = 0; this.acc = 0;
            this.raceCtx.green = true;
            this.audio.countdown('go');
            this.setBanner('GO !', 'go', 1.25);
          } else {
            this.cdStage = stage;
            this.audio.countdown('beep');
          }
        }
        if (this.state === 'countdown') {
          for (const car of this.cars) {
            let ctrl;
            if (car === this.player) {
              ctrl = { steer: 0, throttle: this.input.state.throttle, brake: 1, handbrake: 0, shiftUp: false, shiftDown: false, gearbox: s.gearbox, assists: s.assists };
            } else {
              ctrl = car._driver.update(dt, this.track, this.cars, this.raceCtx);
            }
            car.update(dt, ctrl, this.track, { gearbox: car === this.player ? s.gearbox : 'auto', assists: car === this.player ? s.assists : true, gridHold: true });
            car.wallHit = 0; car.curbHit = 0;
          }
          return;
        }
      }

      this.raceCtx.green = this.green; this.raceCtx.player = this.player;
      const human = (this.state === 'racing' && this.player && !this.player.finished);
      const st = this.input.state;
      const allowShift = !this._shiftUsed;
      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        let ctrl;
        if (car === this.player) {
          if (human) {
            ctrl = {
              steer: -st.steer, throttle: st.throttle, brake: st.brake, handbrake: st.handbrake,
              shiftUp: allowShift && this.pendingShiftUp, shiftDown: allowShift && this.pendingShiftDown,
              gearbox: s.gearbox, assists: s.assists
            };
          } else {
            ctrl = this.playerAuto.update(dt, this.track, this.cars, this.raceCtx);
          }
        } else {
          ctrl = car._driver.update(dt, this.track, this.cars, this.raceCtx);
        }
        car.update(dt, ctrl, this.track, { gearbox: car === this.player ? s.gearbox : 'auto', assists: car === this.player ? s.assists : true });
        if (car._shiftKick) { car._shiftKick = false; if (car === this.player) this.audio.shift(); }
        // Effets liés au joueur
        if (car === this.player) {
          if (car.wallHit > 0) { this.onWallImpact(car.wallHit); car.wallHit = 0; }
          if (car.curbHit > 0) {
            this.audio.curbHit(car.curbHit); this.shake = Math.max(this.shake, 0.018 + car.curbHit * 0.012);
            car.curbHit = 0;
          }
          if (car.offroad && !this._prevPlayerOff && Math.abs(car.u) > 5) {
            this.audio.offTrackThud(); this.shake = Math.max(this.shake, 0.035);
          }
          this._prevPlayerOff = !!car.offroad;
        } else if (car.wallHit > 0) {
          car.wallHit = 0;
        }
        if (car.offroad && car.curbHit > 0) car.curbHit = 0;
      }
      this._shiftUsed = true;
      this.pendingShiftUp = false; this.pendingShiftDown = false;
      this.resolveCarCollisions();
      if (this.green) {
        this.raceTime += dt;
        for (let i = 0; i < this.cars.length; i++) {
          const car = this.cars[i];
          const ev = car.updateRace(this.track, this.raceTime, this.totalLaps);
          if (ev && car === this.player && this.state === 'racing') this.onPlayerLap(ev);
        }
        if (this._playerJustFinished) { this._playerJustFinished = false; this.onPlayerFinish(); }
      }
    }

    // Collisions voiture / voiture : 2 cercles par voiture
    resolveCarCollisions() {
      const cars = this.cars, n = cars.length;
      if (n < 2) return;
      const R = 0.93, OFFS = 1.05, MIN = R * 2;
      for (let i = 0; i < n; i++) {
        const A = cars[i];
        for (let j = i + 1; j < n; j++) {
          const B = cars[j];
          const ddx = A.x - B.x, ddz = A.z - B.z;
          if (ddx * ddx + ddz * ddz > 44) continue;
          const afx = Math.sin(A.yaw), afz = Math.cos(A.yaw), bfx = Math.sin(B.yaw), bfz = Math.cos(B.yaw);
          let bestPen = 0, nx = 0, nz = 0;
          for (let ca = -1; ca <= 1; ca += 2) {
            const ax = A.x + afx * OFFS * ca, az = A.z + afz * OFFS * ca;
            for (let cb = -1; cb <= 1; cb += 2) {
              const bx = B.x + bfx * OFFS * cb, bz = B.z + bfz * OFFS * cb;
              const dx = bx - ax, dz = bz - az, dist = Math.hypot(dx, dz);
              const pen = MIN - dist;
              if (pen > bestPen && dist > 1e-4) { bestPen = pen; nx = dx / dist; nz = dz / dist; }
            }
          }
          if (bestPen <= 0) continue;
          // Séparation
          A.x -= nx * bestPen * 0.5; A.z -= nz * bestPen * 0.5;
          B.x += nx * bestPen * 0.5; B.z += nz * bestPen * 0.5;
          const [vax, vaz] = A.worldVelocity(), [vbx, vbz] = B.worldVelocity();
          const rel = (vbx - vax) * nx + (vbz - vaz) * nz;
          if (rel < 0) {
            const imp = -(1 + 0.26) * rel * 0.5;
            const nvax = vax - nx * imp, nvaz = vaz - nz * imp;
            const nvbx = vbx + nx * imp, nvbz = vbz + nz * imp;
            A.setWorldVelocity(nvax, nvaz); B.setWorldVelocity(nvbx, nvbz);
            // Légère rotation due au contact
            const spin = clamp(imp * 0.018, 0, 0.35) * (Math.random() < 0.5 ? -1 : 1);
            A.r -= spin * 0.5; B.r += spin * 0.5;
            const strength = Math.abs(imp);
            if ((A === this.player || B === this.player) && strength > 0.7) {
              const now = performance.now();
              if (!this._lastCarHit || now - this._lastCarHit > 170) {
                this._lastCarHit = now;
                const p = clamp(strength / 9, 0.18, 1);
                this.audio.collision(p);
                this.shake = Math.max(this.shake, clamp(strength * 0.012, 0.025, 0.2));
                this.input.rumble(clamp(strength / 7, 0.15, 0.8), 0.3, 150, true);
              }
            }
          }
        }
      }
    }

    onWallImpact(strength) {
      const p = clamp(strength / 10, 0.18, 1);
      this.audio.collision(p);
      this.shake = Math.max(this.shake, clamp(strength * 0.014, 0.035, 0.24));
      this.input.rumble(clamp(strength / 8, 0.2, 0.85), 0.35, 170, true);
    }

    onPlayerLap(ev) {
      const prevRecord = this.ui.bestLap;
      if (ev.lapTime > 0) {
        this.ui.setBestLap(ev.lapTime);
        const record = !prevRecord || ev.lapTime < prevRecord - 1e-9;
        this.ui.flashLap(ev.lapTime, ev.isBest, record);
      }
      this.audio.lap(ev.isBest, ev.finished);
      if (ev.finished) { this._playerJustFinished = true; }
    }

    onPlayerFinish() {
      const sorted = this.cars.slice().sort(Game.compareCars);
      this.playerPosition = sorted.indexOf(this.player) + 1;
      this.finalSnapshot = sorted.map((c) => ({
        car: c, name: c.name, colorCss: c.colorCss, finished: c.finished, finishTime: c.finishTime,
        progress: c.progress, bestLap: c.bestLap, speed: Math.max(12, Math.abs(c.u)), topSpeed: c.topSpeed
      }));
      this.finishDelay = 1.45; this._finishScheduled = true;
      this.setBanner('ARRIVÉE', 'small', 1.6);
    }

    showResults() {
      const snap = this.finalSnapshot; if (!snap || !snap.length) { this.returnToMenu(); return; }
      const leader = snap[0];
      const leaderTime = leader.finished ? leader.finishTime : this.player.finishTime;
      const rows = snap.map((e, i) => {
        let gap;
        if (i === 0) gap = '—';
        else if (e.finished) gap = '+' + Math.max(0, e.finishTime - leaderTime).toFixed(3) + ' s';
        else {
          // Estimation par la vitesse moyenne : l'écart reste cohérent avec l'ordre de course
          const totalDist = this.totalLaps * this.track.length;
          const rem = Math.max(0, totalDist - e.progress);
          const avg = Math.max(10, e.progress / Math.max(30, this.player.finishTime));
          const proj = this.player.finishTime + rem / Math.max(10, avg);
          gap = '+' + Math.max(0.1, proj - leaderTime).toFixed(1) + ' s';
        }
        return { pos: i + 1, name: e.name, colorCss: e.colorCss, gap, bestLap: e.bestLap, you: e.car === this.player };
      });
      const pos = this.playerPosition || 1;
      const title = pos === 1 ? 'VICTOIRE' : (pos <= 3 ? 'PODIUM' : 'COURSE TERMINÉE');
      const kicker = pos === 1 ? 'COURSE TERMINÉE · SANS FAUTE' : (pos <= 3 ? 'COURSE TERMINÉE · SUR LE PODIUM' : 'COURSE TERMINÉE · CONTINUEZ À PROGRESSER');
      const data = {
        title, kicker, position: pos, total: snap.length, totalTime: this.player.finishTime,
        bestLap: this.player.bestLap, topSpeed: this.player.topSpeed, rows
      };
      this.finalResultData = data;
      this.state = 'results'; this.resultOrbit = 0;
      this.ui.showHud(false);
      this.ui.setHudMessage('', '');
      this.ui.el['hud-lapflash'].classList.remove('show');
      this.input.stopRumble();
      this.ui.showResults(data);
      this.ui.showScreen('results');
    }

    // ============================================================
    //  Caméras
    // ============================================================
    snapChaseCam() {
      const car = this.player; if (!car) return;
      const f = [Math.sin(car.yaw), Math.cos(car.yaw)];
      this.camPos = [car.x - f[0] * 6.3, 2.45, car.z - f[1] * 6.3];
      this.camTarget = [car.x + f[0] * 6.5, 0.95, car.z + f[1] * 6.5];
      this.renderCamPos = this.camPos.slice(); this.renderCamTarget = this.camTarget.slice();
      this.camYaw = car.yaw; this.fov = 59;
    }

    updateCamera(dt) {
      if (this.state === 'menu' || this.state === 'settings' || this.state === 'controls') {
        const car = this.player; if (!car) return;
        const ang = car.yaw + Math.PI - 0.86 + Math.sin(this.time * 0.10) * 0.32;
        const rad = 8.2, h = 1.95 + Math.sin(this.time * 0.17) * 0.3;
        const pos = [car.x + Math.sin(ang) * rad, h, car.z + Math.cos(ang) * rad];
        const base = [car.x, 0.62, car.z];
        const fwd = AR.M.V.norm(AR.M.V.sub(base, pos));
        const right = AR.M.V.norm(AR.M.V.cross(fwd, [0, 1, 0]));
        const shift = 1.9;
        this.renderCamPos = pos;
        this.renderCamTarget = [base[0] - right[0] * shift, 0.66, base[2] - right[2] * shift];
        this.camPos = this.renderCamPos.slice(); this.camTarget = this.renderCamTarget.slice();
        this.fov = 37;
        return;
      }
      if (this.state === 'results') {
        const car = this.player; if (!car) return;
        this.resultOrbit += dt * 0.2;
        const ang = car.yaw + Math.PI + 0.7 + this.resultOrbit;
        const rad = 8.6, h = 2.3 + Math.sin(this.resultOrbit * 0.7) * 0.35;
        const pos = [car.x + Math.sin(ang) * rad, h, car.z + Math.cos(ang) * rad];
        const target = [car.x, 0.75, car.z];
        this.camPos = pos; this.camTarget = target;
        this.renderCamPos = pos; this.renderCamTarget = target;
        this.fov = 42;
        return;
      }
      const car = this.player; if (!car) return;
      const lookBack = this.input.state.lookBack > 0.5;
      if (this.camMode === 'hood' && !lookBack) {
        const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), rx = cy, rz = -sy;
        const lx = 0, lz = 0.80, ly = 1.19 + (car.visHeave || 0) + (car.curbRumble || 0) * Math.sin(this.time * 60) * 0.008;
        const pos = [car.x + rx * lx + sy * lz, ly, car.z + rz * lx + cy * lz];
        const ahead = 22 + Math.abs(car.u) * 0.1;
        const target = [car.x + sy * ahead, 0.84, car.z + cy * ahead];
        const spdN = clamp(Math.abs(car.u) / 80, 0, 1);
        this.shake = Math.max(this.shake * Math.exp(-7 * dt), spdN * spdN * 0.006 + (car.curbRumble || 0) * 0.025 + (car.offroad ? spdN * 0.03 : 0));
        const sh = this.shake * 0.55;
        this.renderCamPos = [pos[0] + (Math.random() * 2 - 1) * sh, pos[1] + (Math.random() * 2 - 1) * sh * 0.8, pos[2] + (Math.random() * 2 - 1) * sh];
        this.renderCamTarget = [target[0], target[1] + (Math.random() * 2 - 1) * sh * 0.6, target[2]];
        this.camPos = pos; this.camTarget = target;
        this.fov = 64 + spdN * 10 + clamp(car.throttle, 0, 1) * 1.5;
        return;
      }
      const drift = clamp(Math.atan2(car.v, Math.abs(car.u) + 3) * 0.42, -0.3, 0.3);
      const yawTarget = car.yaw + (lookBack ? Math.PI : 0) + drift;
      const spdN = clamp(Math.abs(car.u) / 80, 0, 1);
      const dist = 6.05 + spdN * 1.3, ht = 2.38 + spdN * 0.22;
      const cyaw = lookBack ? yawTarget : (this.camSnap ? car.yaw : null);
      if (this.camSnap) this.camYaw = yawTarget;
      else this.camYaw = AR.M.dampAngle(this.camYaw, yawTarget, lookBack ? 9 : 5.4, dt);
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      const desired = [car.x - fx * dist, ht, car.z - fz * dist];
      const target = [car.x + fx * (6.0 + Math.abs(car.u) * 0.05), 0.92 + spdN * 0.18, car.z + fz * (6.0 + Math.abs(car.u) * 0.05)];
      if (this.camSnap) {
        this.camPos = desired.slice(); this.camTarget = target.slice(); this.camSnap = false;
      } else {
        this.camPos = AR.M.V.damp(this.camPos, desired, 5.6, dt);
        this.camTarget = AR.M.V.damp(this.camTarget, target, 10, dt);
      }
      const contShake = (this.state === 'racing' || this.state === 'countdown')
        ? (spdN * spdN * 0.011 + (car.curbRumble || 0) * 0.035 + (car.offroad ? spdN * 0.045 : 0)) : 0;
      this.shake = Math.max(this.shake * Math.exp(-7 * dt), contShake);
      const sh = this.shake;
      const ox = (Math.random() * 2 - 1) * sh * 1.5, oy = (Math.random() * 2 - 1) * sh * 1.1, oz = (Math.random() * 2 - 1) * sh * 0.6;
      this.renderCamPos = [this.camPos[0] + ox, this.camPos[1] + oy, this.camPos[2] + oz];
      this.renderCamTarget = [this.camTarget[0] + ox * 0.35, this.camTarget[1] + oy * 0.35, this.camTarget[2] + oz * 0.35];
      this.fov = 58 + spdN * 11 + clamp(car.throttle, 0, 1) * 1.6;
    }

    // ============================================================
    //  Effets visuels, audio, vibrations
    // ============================================================
    updateVisuals(dt, simActive) {
      const activeDrive = (this.state === 'racing' || this.state === 'results' || this.state === 'countdown');
      for (const car of this.cars) {
        const rollT = clamp((car.ay || 0) * 0.0085, -0.075, 0.075);
        const pitchT = clamp(-(car.ax || 0) * 0.004, -0.045, 0.045);
        let heaveT = 0;
        if (activeDrive) {
          heaveT += (car.curbRumble || 0) * Math.sin(this.time * 58 + car.index * 1.7) * 0.007;
          if (car.offroad) heaveT += Math.sin(this.time * 37 + car.index * 2.1) * 0.012 * clamp(Math.abs(car.u) / 25, 0, 1);
        }
        car.visRoll = damp(car.visRoll || 0, rollT, 8, dt);
        car.visPitch = damp(car.visPitch || 0, pitchT, 8, dt);
        car.visHeave = damp(car.visHeave || 0, heaveT, 14, dt);
      }
      if (activeDrive) {
        const sy0 = Math.sin, cy0 = Math.cos;
        for (const car of this.cars) {
          this.renderer.updateSkids(car);
          const speed = Math.abs(car.u);
          if (speed < 1) continue;
          const dust = !!car.offroad && speed > 3;
          const dustStrength = dust ? clamp(speed / 24, 0.25, 1.1) : 0;
          const smokeStrength = (!dust && car.slip > 0.24) ? clamp((car.slip - 0.15) / 0.7, 0, 1) : 0;
          const rate = (dust ? 34 * dustStrength : 0) + (smokeStrength > 0 ? 52 * smokeStrength : 0);
          if (rate <= 0) { car._fxAcc = 0; continue; }
          car._fxAcc = (car._fxAcc || 0) + dt * rate;
          const sy = sy0(car.yaw), cy = cy0(car.yaw), rx = cy, rz = -sy;
          let guard = 0;
          while (car._fxAcc >= 1 && guard++ < 4) {
            car._fxAcc -= 1;
            car._fxWheel = ((car._fxWheel || 0) + 1) % 2;
            const lx = car._fxWheel ? 0.86 : -0.86, lz = -1.38;
            const wx = car.x + rx * lx + sy * lz, wz = car.z + rz * lx + cy * lz;
            const [vx, vz] = car.worldVelocity();
            this.renderer.emitSmoke(wx, 0.24, wz, vx, vz, dust ? dustStrength : smokeStrength, dust, 1);
          }
        }
      }
      this.renderer.updateParticles(dt);
    }

    updateAudio(dt) {
      const st = this.state;
      let active = false, p = {};
      if ((st === 'countdown' || st === 'racing' || st === 'results' || st === 'paused') && this.player) {
        const c = this.player; active = true;
        p = {
          active: true, paused: st === 'paused', rpm: c.rpm, throttle: c.throttle, load: c.throttle,
          speed: Math.abs(c.u), slip: c.slip, offroad: c.offroad, curb: c.curbRumble, shiftCut: c.shiftCut
        };
      }
      this.audio.update(dt, p);
      let intensity = 0.52;
      if (st === 'countdown') intensity = 0.64; else if (st === 'racing') intensity = 0.92; else if (st === 'paused') intensity = 0.3; else if (st === 'results') intensity = 0.8;
      this.audio.setMusicIntensity(intensity);
      this.audio.updateMusic();
    }

    updateRumble() {
      if (this.state !== 'racing' || !this.player || this.player.finished) return;
      if (!this.input.vibrationEnabled) return;
      const c = this.player;
      const sp = clamp(Math.abs(c.u) / 75, 0, 1);
      const weak = clamp(c.slip * 0.72 + sp * 0.10, 0, 1);
      const strong = clamp((c.curbRumble || 0) * 0.6 + (c.offroad ? sp * 0.45 : 0), 0, 0.85);
      if (weak > 0.02 || strong > 0.02) this.input.rumble(strong, weak, 85, false);
    }

    render() {
      this.renderer.render({
        camPos: this.renderCamPos, camTarget: this.renderCamTarget, fov: this.fov,
        cars: this.cars, focus: this.player ? [this.player.x, 0, this.player.z] : [0, 0, 0], time: this.time
      });
    }

    // ============================================================
    //  Boucle principale
    // ============================================================
    start() {
      this.lastTs = 0;
      const loop = (ts) => {
        const dt = this.lastTs ? Math.min(0.05, Math.max(0.0005, (ts - this.lastTs) / 1000)) : 0.016;
        this.lastTs = ts;
        this.frame(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    frame(dt) {
      if (this._freezeLoop) return;
      this.input.poll(dt);
      this.handleFrameInput(dt);
      this.update(dt);
      this.render();
    }
  }

  AR.Game = Game;
  AR.LIVERIES = LIVERIES;
})();
