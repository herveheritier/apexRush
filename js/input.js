/* APEX RUSH — entrées : manette (Gamepad API), clavier, navigation, vibrations */
(function () {
  'use strict';
  const AR = window.AR;

  const KEYMAP = {
    throttle: ['ArrowUp', 'KeyW', 'KeyZ'],
    brake: ['ArrowDown', 'KeyS'],
    left: ['ArrowLeft', 'KeyA', 'KeyQ'],
    right: ['ArrowRight', 'KeyD'],
    handbrake: ['Space'],
    shiftUp: ['KeyE', 'PageUp'],
    shiftDown: ['KeyF', 'PageDown'],
    camera: ['KeyC', 'KeyV'],
    reset: ['KeyR'],
    lookBack: ['KeyB'],
    pause: ['Escape', 'KeyP'],
    confirm: ['Enter', 'NumpadEnter', 'Space'],
    back: ['Escape', 'Backspace'],
    navUp: ['ArrowUp', 'KeyW', 'KeyZ'],
    navDown: ['ArrowDown', 'KeyS'],
    navLeft: ['ArrowLeft', 'KeyA', 'KeyQ'],
    navRight: ['ArrowRight', 'KeyD']
  };
  const NAV_REPEAT_ACTIONS = new Set(['navUp', 'navDown', 'navLeft', 'navRight']);
  const REPEATABLE = new Set([...NAV_REPEAT_ACTIONS, 'shiftUp', 'shiftDown']);

  class Input {
    constructor(onGesture) {
      this.onGesture = onGesture || null;
      this.keys = new Set();
      this.justKeys = new Set();
      this.pad = null;
      this.padIndex = null;
      this.padName = '';
      this.padId = '';
      this.padPrev = {};
      this.padJust = {};
      this.padAxesActive = false;
      this.lastDevice = 'keyboard';
      this.vibrationEnabled = true;
      this.lastRumbleAt = 0;
      this.lastRumbleStrong = 0;
      this.lastRumbleWeak = 0;
      this.connectedListeners = [];
      this.gyro = null;
      this.gyroEnabled = false;
      this.gyroStatus = 'off';
      this.gyroError = '';
      this.gyroListeners = [];
      this._gyroGestureBound = false;
      this.actions = {};
      this.holdTime = {};
      this.nextRepeat = {};
      this.state = {
        steer: 0, throttle: 0, brake: 0, handbrake: 0, lookBack: 0,
        shiftUp: false, shiftDown: false, camera: false, reset: false, pause: false,
        confirm: false, back: false, navUp: false, navDown: false, navLeft: false, navRight: false,
        any: false
      };
      this._bind();
      this._scanPad();
    }

    onPadChange(fn) { this.connectedListeners.push(fn); }

    // ---------------- Gyroscope DualSense (WebHID) ----------------
    onGyroChange(fn) { this.gyroListeners.push(fn); }
    _emitGyro() {
      const name = (this.gyro && this.gyro.connected) ? this.gyro.name : '';
      this.gyroListeners.forEach((fn) => { try { fn(this.gyroStatus, name, this.gyroError); } catch (err) { /* ignore */ } });
    }
    _setGyroStatus(status) {
      if (this.gyroStatus === status) return;
      this.gyroStatus = status;
      if (status === 'connected' || status === 'off') this.gyroError = '';
      this._emitGyro();
    }

    _ensureGyro() {
      if (this.gyro) return this.gyro;
      if (!AR.Gyro || !AR.Gyro.isSupported()) return null;
      const gyro = new AR.Gyro.DualSenseGyro();
      gyro.on('connect', () => {
        this.gyroError = '';
        if (this.gyroEnabled) gyro.recenter(60);
        this._setGyroStatus('connected');
      });
      gyro.on('disconnect', () => {
        this._emitGyro();
        this._setGyroStatus(this.gyroEnabled ? 'waiting' : 'off');
      });
      this.gyro = gyro;
      return gyro;
    }

    // Active ou coupe le pilotage au gyroscope.
    // interactive : l'appel vient d'une action de l'utilisateur (clic, touche).
    setGyro(on, interactive) {
      this.gyroEnabled = !!on;
      if (!this.gyroEnabled) {
        if (this.gyro && this.gyro.connected) this.gyro.close();
        this._setGyroStatus('off');
        this._emitGyro();
        return;
      }
      if (!AR.Gyro || !AR.Gyro.isSupported()) {
        this._setGyroStatus('unsupported');
        return;
      }
      this._ensureGyro();
      const active = !!(interactive && navigator.userActivation && navigator.userActivation.isActive);
      this._setGyroStatus('waiting');
      this._openGrantedGyro().then((ok) => {
        if (ok || !this.gyroEnabled) return;
        if (active) this.requestGyro();
        else if (interactive) this._armGyroGesture();
      });
    }

    _openGrantedGyro() {
      if (!AR.Gyro || !this.gyroEnabled) return Promise.resolve(false);
      if (this.gyro && this.gyro.connected) return Promise.resolve(true);
      return AR.Gyro.getGrantedDevices().then((devices) => {
        if (!devices.length || !this.gyroEnabled) return false;
        return this._openGyro(devices[0]);
      }).catch(() => false);
    }

    _openGyro(device) {
      const gyro = this._ensureGyro();
      if (!gyro) return Promise.resolve(false);
      return gyro.open(device).then(() => true).catch((err) => {
        this.gyroError = err && err.message ? err.message : String(err);
        this._setGyroStatus('error');
        return false;
      });
    }

    // Ouvre le sélecteur WebHID. À appeler depuis un geste utilisateur (clic, touche).
    requestGyro() {
      if (!AR.Gyro || !this.gyroEnabled) return Promise.resolve(false);
      if (!AR.Gyro.isSupported()) { this._setGyroStatus('unsupported'); return Promise.resolve(false); }
      return AR.Gyro.requestDevice().then((device) => {
        if (!device) { this._setGyroStatus('waiting'); return false; }
        return this._openGyro(device);
      }).catch((err) => {
        this.gyroError = err && err.message ? err.message : String(err);
        if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) this._armGyroGesture();
        else this._setGyroStatus('error');
        return false;
      });
    }

    // Sans geste utilisateur, le navigateur refuse la boîte de dialogue WebHID.
    // On attend le prochain clic dans la page pour la présenter.
    _armGyroGesture() {
      this._setGyroStatus('need-click');
      if (this._gyroGestureBound) return;
      this._gyroGestureBound = true;
      const retry = () => {
        window.removeEventListener('pointerdown', retry, true);
        this._gyroGestureBound = false;
        if (this.gyroEnabled && this.gyroStatus === 'need-click') this.requestGyro();
      };
      window.addEventListener('pointerdown', retry, true);
    }

    recenterGyro(samples) {
      if (this.gyro && this.gyro.connected) this.gyro.recenter(samples === undefined ? 60 : samples);
    }

    _bind() {
      window.addEventListener('keydown', (e) => {
        // Évite le défilement et les actions parasites du navigateur pendant le jeu
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown', 'Tab'].includes(e.code)) e.preventDefault();
        if (!this.keys.has(e.code)) {
          this.justKeys.add(e.code);
          this.lastDevice = 'keyboard';
        }
        if (this.onGesture) this.onGesture('keyboard');
        this.keys.add(e.code);
      }, true);
      window.addEventListener('keyup', (e) => { this.keys.delete(e.code); }, true);
      window.addEventListener('blur', () => { this.keys.clear(); });
      // Toute interaction compte pour débloquer le son (y compris dans une iframe ou un webview)
      const pointerGesture = (ev) => {
        this.lastDevice = 'keyboard';
        if (this.onGesture) this.onGesture(ev);
      };
      for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click']) {
        window.addEventListener(ev, () => pointerGesture('pointer'), true);
      }
      window.addEventListener('gamepadconnected', (e) => {
        this._adopt(e.gamepad);
        if (this.onGesture) this.onGesture('gamepad');
      });
      window.addEventListener('gamepaddisconnected', (e) => {
        if (this.padIndex === e.gamepad.index) {
          this.pad = null; this.padIndex = null; this.padName = ''; this.padId = '';
          this._scanPad();
        }
      });
    }

    _scanPad() {
      if (!navigator.getGamepads) return;
      let pads = [];
      try { pads = navigator.getGamepads(); } catch (err) { return; }
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected !== false) { this._adopt(p); return; }
      }
    }

    _adopt(gp) {
      const changed = this.padId !== gp.id;
      this.pad = gp; this.padIndex = gp.index; this.padId = gp.id;
      this.padName = this._prettyName(gp.id);
      if (changed) {
        this.padPrev = {};
        this.connectedListeners.forEach((fn) => { try { fn(this.padName, gp.id); } catch (err) { /* ignore */ } });
      }
    }

    _prettyName(id) {
      const s = String(id || 'Manette').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
      return s.length > 34 ? s.slice(0, 33) + '…' : s;
    }

    detectPad() {
      if (!navigator.getGamepads) return null;
      try {
        const pads = navigator.getGamepads();
        for (let i = 0; i < pads.length; i++) {
          const p = pads[i];
          if (p && p.connected !== false) {
            if (!this.pad || this.padIndex !== p.index || this.padId !== p.id) this._adopt(p);
            return p;
          }
        }
      } catch (err) { /* ignore */ }
      return null;
    }

    // Appelée une fois par image. dt en secondes.
    poll(dt) {
      dt = Math.min(dt || 0.016, 0.1);
      const p = this.detectPad();
      let padOk = !!p;
      if (!padOk) { this.pad = null; this.padIndex = null; }
      const has = (code) => this.keys.has(code);
      const anyKey = (arr) => arr.some(has);
      const b = (i) => {
        if (!p || !p.buttons || !p.buttons[i]) return 0;
        const btn = p.buttons[i];
        return typeof btn === 'object' ? (btn.value !== undefined ? btn.value : (btn.pressed ? 1 : 0)) : (btn ? 1 : 0);
      };
      const bp = (i) => b(i) > 0.5;
      let axes = (padOk && p.axes) ? p.axes : [0, 0, 0, 0];
      let axSteer = axes[0] || 0;
      // Certaines manettes exposent les gâchettes sur les axes 2 et 5
      const nonStd = padOk && p.mapping !== 'standard';
      let rt = b(7), lt = b(6);
      if (nonStd) {
        if (rt < 0.05 && axes.length > 5 && axes[5] > 0.05) rt = Math.max(rt, axes[5]);
        if (lt < 0.05 && axes.length > 2 && axes[2] > 0.05) lt = Math.max(lt, axes[2]);
      }
      // Zone morte et courbe de réponse de la direction
      const dz = 0.09;
      let padSteer = 0;
      if (Math.abs(axSteer) > dz) {
        const s = AR.M.sign(axSteer) * (Math.abs(axSteer) - dz) / (1 - dz);
        padSteer = Math.sign(s) * Math.pow(Math.abs(s), 1.45);
      }
      if (bp(14)) padSteer = -1;
      if (bp(15)) padSteer = 1;
      rt = Math.max(0, Math.min(1, rt));
      lt = Math.max(0, Math.min(1, lt));
      const padAny = padOk && (Math.abs(axSteer) > 0.35 || Math.abs(axes[1] || 0) > 0.5 || rt > 0.15 || lt > 0.15 || (p.buttons || []).some((btn) => (btn && (btn.pressed || btn.value > 0.5))));
      if (padAny) this.lastDevice = 'pad';

      // Actions digitales manette
      const padDigital = {
        handbrake: bp(0),                       // A
        shiftDown: bp(1),                       // B
        shiftUp: bp(2),                         // X
        camera: bp(3),                          // Y
        reset: bp(4),                           // LB
        lookBack: bp(5),                        // RB
        back: bp(8) || bp(1),                   // Back / B
        pause: bp(9),                           // Start
        confirm: bp(0),                         // A
        navUp: bp(12) || (axes[1] || 0) < -0.55,
        navDown: bp(13) || (axes[1] || 0) > 0.55,
        navLeft: bp(14) || padSteer < -0.55,
        navRight: bp(15) || padSteer > 0.55
      };
      const padPressed = {};
      for (const k in padDigital) {
        const now = !!padDigital[k];
        padPressed[k] = now && !this.padPrev[k];
        this.padPrev[k] = now;
      }
      // Un appui "n'importe quel bouton" sert à réveiller la manette et l'audio
      if (padAny && !this.padAxesActive) {
        this.padAxesActive = true;
        if (this.onGesture) this.onGesture('gamepad');
      } else if (!padAny) {
        this.padAxesActive = false;
      }

      // --- Entrées de pilotage ---
      const keySteer = (anyKey(KEYMAP.right) ? 1 : 0) - (anyKey(KEYMAP.left) ? 1 : 0);
      const gyroSteer = (this.gyroEnabled && this.gyro && this.gyro.connected) ? this.gyro.steer : 0;
      let steer = AR.M.clamp(padSteer + gyroSteer, -1, 1);
      if (Math.abs(steer) < 0.02) steer = keySteer;
      steer = AR.M.clamp(steer, -1, 1);
      const keyThrottle = anyKey(KEYMAP.throttle) ? 1 : 0;
      const keyBrake = anyKey(KEYMAP.brake) ? 1 : 0;
      const throttle = Math.max(rt, keyThrottle);
      const brake = Math.max(lt, keyBrake);
      const handbrake = Math.max(bp(0) ? 1 : 0, anyKey(KEYMAP.handbrake) ? 1 : 0);
      const lookBack = Math.max(bp(5) ? 1 : 0, anyKey(KEYMAP.lookBack) ? 1 : 0);

      // --- Actions avec détection de front et répétition ---
      const sources = {
        shiftUp: bp(2) || anyKey(KEYMAP.shiftUp),
        shiftDown: bp(1) || anyKey(KEYMAP.shiftDown),
        camera: padPressed.camera || anyKey(KEYMAP.camera),
        reset: padPressed.reset || anyKey(KEYMAP.reset),
        pause: padPressed.pause || anyKey(KEYMAP.pause),
        confirm: padPressed.confirm || anyKey(KEYMAP.confirm),
        back: padPressed.back || anyKey(KEYMAP.back),
        navUp: padPressed.navUp || anyKey(KEYMAP.navUp),
        navDown: padPressed.navDown || anyKey(KEYMAP.navDown),
        navLeft: padPressed.navLeft || anyKey(KEYMAP.navLeft),
        navRight: padPressed.navRight || anyKey(KEYMAP.navRight)
      };
      const out = this.actions;
      out.any = false; out.start = !!padPressed.pause;
      const keyPausePressed = this.justKeys.has('Escape') || this.justKeys.has('KeyP') || this.justKeys.has('Enter') || this.justKeys.has('NumpadEnter');
      if (keyPausePressed || padPressed.pause || padPressed.confirm) out.any = true;
      if (keyPausePressed) this.lastDevice = 'keyboard';
      if (padPressed.pause || padPressed.confirm) this.lastDevice = 'pad';

      for (const k in sources) {
        const now = !!sources[k];
        const prev = !!this.state[k];
        let pressed = now && !prev;
        let hold = now ? (this.holdTime[k] || 0) + dt : 0;
        if (now && prev && REPEATABLE.has(k)) {
          const t = (this.nextRepeat[k] || 0.34) - dt;
          if (t <= 0) { pressed = true; this.nextRepeat[k] = NAV_REPEAT_ACTIONS.has(k) ? 0.11 : 0.085; }
          else this.nextRepeat[k] = t;
        } else if (now && !prev) {
          this.nextRepeat[k] = 0.34;
        }
        this.holdTime[k] = hold;
        this.state[k] = now;
        out[k] = pressed;
      }
      // "confirm" clavier : Espace ou Entrée ; "back" clavier : Échap/Retour arrière
      out.pause = out.pause || this.justKeys.has('Escape') || this.justKeys.has('KeyP');
      out.back = out.back || this.justKeys.has('Escape') || this.justKeys.has('Backspace') || padPressed.back;
      out.confirm = out.confirm || this.justKeys.has('Enter') || this.justKeys.has('NumpadEnter') || this.justKeys.has('Space') || padPressed.confirm;
      out.camera = out.camera || this.justKeys.has('KeyC') || this.justKeys.has('KeyV') || padPressed.camera;
      out.reset = out.reset || this.justKeys.has('KeyR') || padPressed.reset;
      out.shiftUp = out.shiftUp || this.justKeys.has('KeyE') || this.justKeys.has('PageUp') || padPressed.shiftUp;
      out.shiftDown = out.shiftDown || this.justKeys.has('KeyF') || this.justKeys.has('PageDown') || padPressed.shiftDown;
      // La navigation clavier est toujours active, même en course (les menus masquent le HUD)
      out.navUp = out.navUp || this.justKeys.has('ArrowUp') || this.justKeys.has('KeyW') || this.justKeys.has('KeyZ');
      out.navDown = out.navDown || this.justKeys.has('ArrowDown') || this.justKeys.has('KeyS');
      out.navLeft = out.navLeft || this.justKeys.has('ArrowLeft') || this.justKeys.has('KeyA') || this.justKeys.has('KeyQ');
      out.navRight = out.navRight || this.justKeys.has('ArrowRight') || this.justKeys.has('KeyD');

      this.state.steer = steer; this.state.throttle = throttle; this.state.brake = brake;
      this.state.handbrake = handbrake; this.state.lookBack = lookBack;
      this.justKeys.clear();
      return this.state;
    }

    // Mode de navigation : renvoie les fronts de navigation avec répétition
    nav() {
      const a = this.actions;
      return { up: !!a.navUp, down: !!a.navDown, left: !!a.navLeft, right: !!a.navRight, confirm: !!a.confirm, back: !!a.back };
    }

    // Fait vibrer la manette. Appels limités en fréquence pour ménager le matériel.
    rumble(strong, weak, duration, force) {
      if (!this.vibrationEnabled) return;
      const gp = this.pad || this.detectPad();
      if (!gp) {
        if (force && navigator.vibrate) { try { navigator.vibrate(Math.min(80, duration || 40)); } catch (err) { /* ignore */ } }
        return;
      }
      const now = performance.now();
      const s = Math.max(0, Math.min(1, strong));
      const w = Math.max(0, Math.min(1, weak));
      const urgent = duration >= 100 && (s > 0.35 || !force);
      if (!urgent && now - this.lastRumbleAt < 45) return;
      if (!urgent && Math.abs(s - this.lastRumbleStrong) < 0.04 && Math.abs(w - this.lastRumbleWeak) < 0.04 && now - this.lastRumbleAt < 110) return;
      this.lastRumbleAt = now; this.lastRumbleStrong = s; this.lastRumbleWeak = w;
      try {
        const act = gp.vibrationActuator;
        if (act && act.playEffect) {
          act.playEffect('dual-rumble', {
            startDelay: 0, duration: duration || 60,
            strongMagnitude: s, weakMagnitude: w
          }).catch(() => {});
        }
      } catch (err) { /* la vibration est optionnelle */ }
    }

    stopRumble() {
      const gp = this.pad;
      if (!gp) return;
      try {
        const act = gp.vibrationActuator;
        if (act && act.reset) act.reset();
      } catch (err) { /* ignore */ }
      this.lastRumbleStrong = 0; this.lastRumbleWeak = 0;
    }
  }

  AR.Input = Input;
})();
