/* APEX RUSH — audio 100 % synthétisé (Web Audio) : V8, pneus, vent, chocs, réverbération, musique */
(function () {
  'use strict';
  const AR = window.AR;
  const TAU = Math.PI * 2;

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.ready = false;
      this.volumes = { master: 0.8, music: 0.35, sfx: 0.8 };
      this.musicIntensity = 0.55;
      this.musicStep = 0;
      this.musicNext = 0;
      this._musicPlaying = false;
      this._buildAttempts = 0;
      this._lastKick = 0;
    }

    get running() { return !!(this.ctx && this.ctx.state === 'running'); }

    // Synchronise l'état interne avec l'état réel du contexte audio
    sync() {
      const ok = this.running;
      this.ready = ok;
      if (ok && !this._musicPlaying) this._startMusicClock();
      return ok;
    }

    // À appeler depuis un geste utilisateur (touche, clic, toucher, manette)
    unlock() {
      if (!this.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return Promise.resolve(false);
        try { this.ctx = new Ctx({ latencyHint: 'interactive' }); } catch (err) { try { this.ctx = new Ctx(); } catch (e) { return Promise.resolve(false); } }
        try { this.ctx.onstatechange = () => { this.sync(); }; } catch (e) { /* optionnel */ }
        this._build();
      }
      let p = Promise.resolve();
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        try { p = this.ctx.resume().catch(() => {}); } catch (e) { /* ignore */ }
      }
      return Promise.resolve(p).then(() => this.sync());
    }

    // Nouvelle tentative de démarrage, à appeler régulièrement (throttle 250 ms)
    kick() {
      if (!this.ctx) return false;
      if (this.ctx.state === 'running') return this.sync();
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (now - this._lastKick < 250) return false;
      this._lastKick = now;
      if (this.ctx.state !== 'closed') {
        try { const q = this.ctx.resume(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* ignore */ }
      }
      return this.sync();
    }

    setVolumes(v) {
      if (v.master !== undefined) this.volumes.master = v.master;
      if (v.music !== undefined) this.volumes.music = v.music;
      if (v.sfx !== undefined) this.volumes.sfx = v.sfx;
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.volumes.master, t, 0.05);
      this.musicBus.gain.setTargetAtTime(this.volumes.music * 0.62, t, 0.08);
      this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    }

    setMusicIntensity(v) { this.musicIntensity = v; }

    _noiseBuffer() {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        d[i] = w * 0.65 + last * 3.2;
      }
      return buf;
    }

    // Réponse impulsionnelle stéréo synthétisée : décroissance douce, aigus amortis
    _impulseResponse(seconds, decay) {
      const rate = this.ctx.sampleRate, len = Math.max(1, Math.floor(rate * seconds));
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const n = Math.random() * 2 - 1;
          lp = lp * 0.72 + n * 0.28;
          const pre = Math.min(1, i / (rate * 0.014));
          d[i] = lp * Math.pow(1 - t, decay) * pre * 0.9;
        }
      }
      return buf;
    }

    _periodicWave(imag) {
      const n = imag.length;
      const r = new Float32Array(n), im = new Float32Array(n);
      for (let i = 0; i < n; i++) im[i] = imag[i] || 0;
      return this.ctx.createPeriodicWave(r, im, { disableNormalization: false });
    }

    _gain(v, dest) { const g = this.ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
    _osc(type, freq, dest, detune) {
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = freq; if (detune) o.detune.value = detune;
      if (dest) o.connect(dest); return o;
    }
    _noiseSource(loop) {
      const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = !!loop; return s;
    }
    _panner(pan, dest) {
      if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; if (dest) p.connect(dest); return p; }
      return this._gain(1, dest);
    }

    _build() {
      const ctx = this.ctx;
      this.noiseBuf = this._noiseBuffer();
      // Chaîne principale : bus → compresseur → maître → sortie
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14; this.compressor.knee.value = 22; this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.004; this.compressor.release.value = 0.22;
      this.masterGain = this._gain(this.volumes.master, ctx.destination);
      this.compressor.connect(this.masterGain);
      this.sfxBus = this._gain(this.volumes.sfx, this.compressor);
      this.musicBus = this._gain(this.volumes.music * 0.62, this.compressor);
      this.uiBus = this._gain(0.7, this.sfxBus);

      // ---------- RÉVERBÉRATION (réponse impulsionnelle générée) ----------
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this._impulseResponse(2.1, 2.6);
      this.reverbGain = this._gain(0.55, this.compressor);
      this.reverb.connect(this.reverbGain);
      this.reverbSend = this._gain(1.0, this.reverb);

      // ---------- MOTEUR V8 ----------
      // Somme → léger passe-haut → saturation tanh → filtre → gain → bus + réverb
      this.engineGain = this._gain(0.0001, this.sfxBus);
      this.engineRev = this._gain(0.13, this.reverbSend);
      this.engineGain.connect(this.engineRev);
      this.engineLP = ctx.createBiquadFilter(); this.engineLP.type = 'lowpass'; this.engineLP.frequency.value = 520; this.engineLP.Q.value = 0.9;
      this.engineHP = ctx.createBiquadFilter(); this.engineHP.type = 'highpass'; this.engineHP.frequency.value = 26; this.engineHP.Q.value = 0.6;
      this.shaper = ctx.createWaveShaper();
      const curve = new Float32Array(4096);
      for (let i = 0; i < 4096; i++) { const x = (i / 2047.5) - 1; curve[i] = Math.tanh(2.8 * x) / Math.tanh(2.8); }
      this.shaper.curve = curve; this.shaper.oversample = '4x';
      this.engineSum = this._gain(0.58, this.engineHP);
      this.engineHP.connect(this.shaper); this.shaper.connect(this.engineLP); this.engineLP.connect(this.engineGain);

      // Onde riche (harmoniques d'impulsion d'échappement) pour un V8 plus rauque
      const imag = new Float32Array(20);
      for (let k = 1; k < 20; k++) imag[k] = (k % 2 ? 1.0 : 0.72) / Math.pow(k, 0.88);
      const pulseWave = this._periodicWave(imag);

      this.eng = {};
      const mk = (name, setup, freq, gain) => {
        const g = this._gain(gain, this.engineSum);
        const o = setup(g, freq);
        this.eng[name] = { o, g, base: gain }; o.start();
      };
      // Ordre principal d'allumage (onde d'impulsion) + copie désaccordée
      mk('fire', (g, f) => { const o = ctx.createOscillator(); o.setPeriodicWave(pulseWave); o.frequency.value = f; o.connect(g); return o; }, 60, 0.42);
      mk('fire2', (g, f) => { const o = ctx.createOscillator(); o.setPeriodicWave(pulseWave); o.frequency.value = f; o.detune.value = 8; o.connect(g); return o; }, 60, 0.24);
      mk('half', (g, f) => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(g); return o; }, 30, 0.30);
      mk('third', (g, f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = 5; o.connect(g); return o; }, 90, 0.13);
      mk('double', (g, f) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(g); return o; }, 120, 0.08);
      mk('high', (g, f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = -8; o.connect(g); return o; }, 240, 0.035);
      // Modulateur d'amplitude lent (irrégularité de cycle) pour le grondement au ralenti
      this.engLfo = ctx.createOscillator(); this.engLfo.type = 'sine'; this.engLfo.frequency.value = 16;
      this.engLfoDepth = this._gain(0.12, this.eng.fire2.g.gain);
      this.engLfo.connect(this.engLfoDepth); this.engLfo.start();

      // Bruit d'échappement / admission
      this.exhaustNoiseGain = this._gain(0.0001, this.sfxBus);
      this.exhaustBP = ctx.createBiquadFilter(); this.exhaustBP.type = 'bandpass'; this.exhaustBP.frequency.value = 240; this.exhaustBP.Q.value = 1.1;
      this.exhaustNoiseSrc = this._noiseSource(true); this.exhaustNoiseSrc.connect(this.exhaustBP); this.exhaustBP.connect(this.exhaustNoiseGain); this.exhaustNoiseSrc.start();
      // Grondement basse fréquence (ambiance moteur)
      this.rumbleLP = ctx.createBiquadFilter(); this.rumbleLP.type = 'lowpass'; this.rumbleLP.frequency.value = 85;
      this.rumbleGain = this._gain(0.0001, this.sfxBus);
      this.rumbleNoiseSrc = this._noiseSource(true); this.rumbleNoiseSrc.connect(this.rumbleLP); this.rumbleLP.connect(this.rumbleGain); this.rumbleNoiseSrc.start();

      // ---------- VENT / ROULEMENT / HORS-PISTE ----------
      this.windLP = ctx.createBiquadFilter(); this.windLP.type = 'lowpass'; this.windLP.frequency.value = 600; this.windLP.Q.value = 0.5;
      this.windGain = this._gain(0.0001, this.sfxBus);
      this.windSrc = this._noiseSource(true); this.windSrc.connect(this.windLP); this.windLP.connect(this.windGain); this.windSrc.start();

      this.roadLP = ctx.createBiquadFilter(); this.roadLP.type = 'lowpass'; this.roadLP.frequency.value = 240; this.roadLP.Q.value = 0.7;
      this.roadGain = this._gain(0.0001, this.sfxBus);
      this.roadSrc = this._noiseSource(true); this.roadSrc.connect(this.roadLP); this.roadLP.connect(this.roadGain); this.roadSrc.start();

      this.rumbleOffLP = ctx.createBiquadFilter(); this.rumbleOffLP.type = 'lowpass'; this.rumbleOffLP.frequency.value = 130;
      this.rumbleOffGain = this._gain(0.0001, this.sfxBus);
      this.rumbleOffSrc = this._noiseSource(true); this.rumbleOffSrc.connect(this.rumbleOffLP); this.rumbleOffLP.connect(this.rumbleOffGain); this.rumbleOffSrc.start();

      // ---------- CRISSEMENT DES PNEUS (3 formants + bruit filtré) ----------
      this.squealSum = this._gain(1.0, this.sfxBus);
      this.squealSend = this._gain(0.09, this.reverbSend);
      this.squealSum.connect(this.squealSend);
      this.squealGain = this._gain(0.0001, this.squealSum);
      this.squealBP1 = ctx.createBiquadFilter(); this.squealBP1.type = 'bandpass'; this.squealBP1.frequency.value = 950; this.squealBP1.Q.value = 5.5;
      this.squealBP2 = ctx.createBiquadFilter(); this.squealBP2.type = 'bandpass'; this.squealBP2.frequency.value = 1900; this.squealBP2.Q.value = 7;
      this.squealBP3 = ctx.createBiquadFilter(); this.squealBP3.type = 'bandpass'; this.squealBP3.frequency.value = 3100; this.squealBP3.Q.value = 8;
      this.squealBP1.connect(this.squealGain); this.squealBP2.connect(this.squealGain); this.squealBP3.connect(this.squealGain);
      this.squealOsc1 = this._osc('sawtooth', 760, this.squealBP1); this.squealOsc1.start();
      this.squealOsc2 = this._osc('square', 1140, this.squealBP2); this.squealOsc2.start();
      const sqNoiseG = this._gain(1.0, this.squealBP1);
      const sqNoiseG2 = this._gain(0.6, this.squealBP3);
      this.squealNoise = this._noiseSource(true); const sqHP = ctx.createBiquadFilter(); sqHP.type = 'highpass'; sqHP.frequency.value = 800;
      this.squealNoise.connect(sqHP); sqHP.connect(sqNoiseG); sqHP.connect(sqNoiseG2); this.squealNoise.start();

      // ---------- DÉLAI DOUX POUR LA MUSIQUE ----------
      this.musicDelay = ctx.createDelay(1.5);
      this.musicDelay.delayTime.value = 0.165;
      this.musicDelayFb = this._gain(0.26, this.musicDelay);
      this.musicDelay.connect(this.musicDelayFb);
      this.musicDelayOut = this._gain(0.5, this.musicBus);
      this.musicDelay.connect(this.musicDelayOut);
      this.musicRev = this._gain(0.16, this.reverbSend);
      this.musicBus.connect(this.musicRev);

      this.setVolumes({});
    }

    // Met à jour tous les sons continus liés à la voiture du joueur
    update(dt, p) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const set = (param, val, tau) => param.setTargetAtTime(val, t, tau || 0.05);
      const active = p && p.active;
      const rpm = active ? Math.max(0, p.rpm || 0) : 0;
      const thr = active ? Math.max(0, Math.min(1, p.throttle || 0)) : 0;
      const speed = active ? Math.max(0, p.speed || 0) : 0;
      const slip = active ? Math.max(0, Math.min(1, p.slip || 0)) : 0;
      const offroad = active ? (p.offroad || 0) : 0;
      const curb = active ? (p.curb || 0) : 0;
      const load = active ? (p.load !== undefined ? p.load : thr) : 0;
      const paused = active ? !!p.paused : false;
      const alive = active && !paused;

      // Fréquence d'allumage : V8 = 4 impulsions par tour
      const fire = Math.max(24, rpm / 60 * 4);
      const wobble = 1 + Math.sin(t * 23) * 0.0035;
      set(this.eng.fire.o.frequency, fire * wobble, 0.03);
      set(this.eng.fire2.o.frequency, fire * 1.004, 0.03);
      set(this.eng.half.o.frequency, fire * 0.5, 0.03);
      set(this.eng.third.o.frequency, fire * 1.5, 0.03);
      set(this.eng.double.o.frequency, fire * 2.0, 0.03);
      set(this.eng.high.o.frequency, fire * 3.0, 0.03);
      set(this.engLfo.frequency, fire * 0.25, 0.05);
      const rpmN = Math.max(0, Math.min(1, rpm / 7800));
      const eg = alive ? (0.16 + load * 0.28 + rpmN * 0.1) : 0.0001;
      set(this.engineGain.gain, eg, 0.045);
      set(this.engineLP.frequency, 240 + rpm * 0.22 + load * 1700 + (p.shiftCut ? 180 : 0), 0.04);
      set(this.engineHP.frequency, 24 + rpmN * 20, 0.05);
      set(this.exhaustBP.frequency, 165 + fire * 1.8, 0.04);
      set(this.exhaustNoiseGain.gain, alive ? (0.015 + load * 0.075 + rpmN * 0.02) : 0.0001, 0.05);
      set(this.rumbleLP.frequency, 55 + rpm * 0.018, 0.06);
      set(this.rumbleGain.gain, alive ? (0.12 + load * 0.2) * (0.45 + rpmN * 0.55) : 0.0001, 0.06);

      // Vent et roulement
      const sp = Math.min(1, speed / 86);
      set(this.windLP.frequency, 320 + sp * 1500, 0.08);
      set(this.windGain.gain, alive ? Math.pow(sp, 2.1) * 0.2 + sp * 0.012 : 0.0001, 0.08);
      set(this.roadLP.frequency, 180 + sp * 500 + offroad * 420, 0.08);
      set(this.roadGain.gain, alive ? sp * 0.075 * (1 + offroad * 1.4) : 0.0001, 0.08);
      set(this.rumbleOffLP.frequency, 95 + sp * 130, 0.06);
      const rumbleOff = alive ? Math.min(0.32, curb * 0.16 * Math.min(1, speed / 8) + offroad * 0.18 * Math.min(1, speed / 22)) : 0;
      set(this.rumbleOffGain.gain, Math.max(0.0001, rumbleOff), 0.045);

      // Crissement pneus (formants, léger trémolo)
      const sq = alive ? Math.min(1, Math.max(0, (slip - 0.12) / 0.75)) : 0;
      const flutter = 0.86 + 0.14 * Math.sin(t * 31) * Math.sin(t * 4.7);
      const sqTarget = sq * 0.19 * Math.min(1, speed / 9) * flutter;
      set(this.squealGain.gain, Math.max(0.0001, sqTarget), 0.05);
      const baseSq = 690 + slip * 190 + Math.sin(t * 31) * 26 + Math.sin(t * 7.3) * 38;
      set(this.squealOsc1.frequency, baseSq, 0.03);
      set(this.squealOsc2.frequency, baseSq * 1.51, 0.03);
      set(this.squealBP1.frequency, 820 + slip * 380, 0.05);
      set(this.squealBP2.frequency, 1650 + slip * 640, 0.05);
      set(this.squealBP3.frequency, 2600 + slip * 1100, 0.05);
    }

    // ---------- Effets ponctuels ----------
    _env(gainNode, t0, attack, peak, decay) {
      const g = gainNode.gain;
      g.cancelScheduledValues(t0);
      g.setValueAtTime(0.0001, t0);
      g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
      g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    }

    _beep(freq, dur, vol, type, when, slideTo, wet) {
      if (!this.running) return;
      const ctx = this.ctx, t0 = (when || ctx.currentTime) + 0.005;
      const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      const g = ctx.createGain(); this._env(g, t0, 0.008, vol, dur);
      o.connect(g); g.connect(this.uiBus); o.start(t0); o.stop(t0 + dur + 0.05);
      if (wet) { const rg = this._gain(wet, this.reverbSend); g.connect(rg); o.onended = () => { try { g.disconnect(); rg.disconnect(); } catch (e) {} }; }
      else o.onended = () => { try { g.disconnect(); } catch (e) {} };
    }

    _noiseBurst(dur, vol, filterType, freq, q, when, slideTo, dest, wet) {
      if (!this.running) return;
      const ctx = this.ctx, t0 = (when || ctx.currentTime) + 0.003;
      const src = this._noiseSource(false);
      const f = ctx.createBiquadFilter(); f.type = filterType || 'lowpass'; f.frequency.setValueAtTime(freq, t0); f.Q.value = q || 0.7;
      if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      const g = ctx.createGain(); this._env(g, t0, 0.004, vol, dur);
      src.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
      let rg = null;
      if (wet) { rg = this._gain(wet, this.reverbSend); g.connect(rg); }
      src.start(t0, Math.random() * 1.2, dur + 0.08);
      src.onended = () => { try { g.disconnect(); f.disconnect(); if (rg) rg.disconnect(); } catch (e) {} };
    }

    click() { this._beep(620, 0.045, 0.08, 'triangle'); this._noiseBurst(0.035, 0.04, 'highpass', 2600, 0.7); }
    move() { this._beep(420, 0.035, 0.045, 'sine'); }

    countdown(kind) {
      if (kind === 'go') {
        this._beep(1046, 0.55, 0.24, 'square', null, null, 0.25); this._beep(1568, 0.55, 0.1, 'sine', null, null, 0.3);
        this._beep(523, 0.55, 0.08, 'triangle', null, null, 0.25);
      } else if (kind === 'hold') {
        this._beep(392, 0.16, 0.13, 'square');
      } else {
        this._beep(523, 0.16, 0.19, 'square', null, null, 0.15);
      }
    }

    shift() {
      // coupure d'allumage + claquement mécanique + pop d'échappement
      this._noiseBurst(0.045, 0.11, 'bandpass', 1500, 1.2);
      this._noiseBurst(0.03, 0.07, 'highpass', 2800, 1.5, null, null, null, 0.15);
      this._beep(180, 0.07, 0.08, 'square', null, 110);
      this._beep(90, 0.09, 0.10, 'sine', null, 55, 0.2);
    }

    collision(power) {
      if (!this.running) return;
      const p = Math.max(0.15, Math.min(1, power));
      this._noiseBurst(0.28 + p * 0.25, 0.3 + p * 0.4, 'lowpass', 380 + p * 900, 0.8, null, 90, null, 0.18);
      this._beep(72, 0.22 + p * 0.15, 0.2 + p * 0.25, 'sine', null, 34, 0.15);
      // tôle froissée + gravillons
      if (p > 0.35) this._noiseBurst(0.14, 0.18 * p + 0.04, 'bandpass', 2400, 2.2, null, null, null, 0.2);
      if (p > 0.55) this._noiseBurst(0.22, 0.14, 'bandpass', 900, 1.4, null, 420, null, 0.25);
    }

    curbHit(power) {
      this._noiseBurst(0.16, 0.18 + Math.min(0.2, power * 0.02), 'lowpass', 220, 0.9, null, 80);
      this._noiseBurst(0.05, 0.05, 'bandpass', 1400, 1.5);
    }

    resetWhoosh() {
      this._noiseBurst(0.32, 0.14, 'bandpass', 300, 0.8, null, 1700, null, 0.2);
      this._beep(280, 0.25, 0.06, 'sine', null, 620);
    }

    lap(isBest, isFinal) {
      if (isFinal) {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        const t = this.ctx ? this.ctx.currentTime : 0;
        notes.forEach((f, i) => {
          this._beep(f, 0.34, 0.16, i % 2 ? 'triangle' : 'sawtooth', t + i * 0.115, null, 0.35);
          this._beep(f / 2, 0.34, 0.07, 'sine', t + i * 0.115, null, 0.2);
        });
        this._noiseBurst(0.7, 0.08, 'highpass', 4200, 0.6, t, null, null, 0.4);
      } else if (isBest) {
        this._beep(880, 0.16, 0.14, 'triangle', null, null, 0.25); this._beep(1318.5, 0.3, 0.15, 'triangle', (this.ctx ? this.ctx.currentTime : 0) + 0.13, null, 0.3);
      } else {
        this._beep(660, 0.13, 0.11, 'triangle'); this._beep(880, 0.22, 0.1, 'triangle', (this.ctx ? this.ctx.currentTime : 0) + 0.11, null, 0.2);
      }
    }

    offTrackThud() { this._noiseBurst(0.18, 0.16, 'lowpass', 190, 0.9, null, 85, null, 0.1); }

    // ---------- MUSIQUE GÉNÉRATIVE ----------
    _startMusicClock() {
      if (!this.ctx || this._musicPlaying) return;
      this._musicPlaying = true;
      this.musicNext = this.ctx.currentTime + 0.15;
      this.musicStep = 0;
    }

    _midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }

    _musicOsc(type, freq, t0, dur, gain, dest, attack, release, slideTo, when) {
      const ctx = this.ctx;
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      g.gain.setValueAtTime(Math.max(0.0002, gain), t0 + Math.max(attack, dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.03);
      o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.08);
      if (when) when(g);
      o.onended = () => { try { g.disconnect(); } catch (e) {} };
    }

    _scheduleMusicStep(step, time) {
      const bar = Math.floor(step / 16) % 4;
      const s = step % 16;
      const intensity = this.musicIntensity;
      const stepDur = 60 / 96 / 4;
      // Progression Am7 – Fmaj7 – C – G (MIDI)
      const roots = [45, 41, 48, 43];
      const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [52, 55, 60, 64], [50, 55, 59, 62]];
      const root = roots[bar], chord = chords[bar];
      const bus = this.musicBus;
      const ctx = this.ctx;
      // Nappe : accord tenu au début de chaque mesure, filtre qui s'ouvre
      if (s === 0) {
        const g = this._gain(0.0001, bus);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
        const f0 = 620 + intensity * 480, f1 = f0 + 900 + intensity * 900;
        lp.frequency.setValueAtTime(f0, time);
        lp.frequency.linearRampToValueAtTime(f1, time + 16 * stepDur * 0.55);
        lp.frequency.linearRampToValueAtTime(f0 * 1.15, time + 16 * stepDur);
        lp.connect(g);
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(0.15, time + 0.5);
        g.gain.setValueAtTime(0.15, time + 16 * stepDur - 0.45);
        g.gain.linearRampToValueAtTime(0.0001, time + 16 * stepDur);
        const addPad = (m, det, type, vol, pan) => {
          const o = ctx.createOscillator(); o.type = type; o.frequency.value = this._midi(m); o.detune.value = det;
          const og = ctx.createGain(); og.gain.value = vol;
          const pn = this._panner(pan, lp);
          o.connect(og); og.connect(pn);
          o.start(time); o.stop(time + 16 * stepDur + 0.55);
          o.onended = () => { try { og.disconnect(); } catch (e) {} };
        };
        chord.forEach((m, i) => {
          addPad(m, -7, 'sawtooth', 0.16, (i / Math.max(1, chord.length - 1) - 0.5) * 0.7);
          addPad(m, 6, 'triangle', 0.10, ((i + 1) / (chord.length + 1) - 0.5) * 0.7);
        });
        setTimeout(() => { try { g.disconnect(); lp.disconnect(); } catch (e) {} }, Math.max(50, (16 * stepDur + 1.2) * 1000));
      }
      // Basse : croches syncopées (square filtrée + sub sine)
      if (s % 2 === 0) {
        const pattern = [0, 0, 12, 0, 0, 7, 0, 12];
        const note = root - 12 + pattern[(s / 2) % pattern.length];
        this._musicOsc('square', this._midi(note), time, stepDur * 1.55, 0.10, bus, 0.008, 0.08);
        this._musicOsc('sine', this._midi(note - 12), time, stepDur * 1.85, 0.22, bus, 0.01, 0.12);
      }
      // Grosse caisse : sine qui chute + clic d'attaque
      if (s % 4 === 0) {
        this._musicOsc('sine', 132, time, 0.25, 0.44, bus, 0.004, 0.2, 42);
        this._noiseBurst(0.018, 0.07, 'highpass', 1800, 0.7, time, null, bus);
      }
      // Caisse claire / clap sur les temps 2 et 4
      if (intensity > 0.55 && (s === 4 || s === 12)) {
        this._noiseBurst(0.15, 0.13, 'bandpass', 1900, 0.8, time, null, bus, 0.35);
        this._noiseBurst(0.05, 0.06, 'highpass', 5200, 0.6, time, null, bus);
        this._musicOsc('triangle', 188, time, 0.11, 0.10, bus, 0.004, 0.08, 118);
      }
      // Charley sur les croches (plus net en course)
      if (intensity > 0.55 && s % 2 === 0) {
        this._noiseBurst(0.032, s % 4 === 2 ? 0.035 : 0.055, 'highpass', 8200, 0.6, time, null, this._panner(0.25, bus));
      }
      // Charley ouvert léger en fin de mesure
      if (intensity > 0.75 && s === 14) this._noiseBurst(0.16, 0.04, 'highpass', 6800, 0.7, time, null, this._panner(-0.25, bus));
      // Arpège en course (passe par le délai)
      if (intensity > 0.7 && (s % 2 === 1 || s % 4 === 2)) {
        const seq = [0, 2, 1, 2, 0, 2, 1, 2];
        const m = chord[seq[(s + bar * 3) % seq.length]] + 12 + (s % 8 === 7 ? 12 : 0);
        const g = this._gain(0.0001, this._panner(((s % 4) - 1.5) * 0.25, bus));
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._midi(m);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2100 + intensity * 1000; f.Q.value = 2.4;
        o.connect(f); f.connect(g);
        const dly = this._gain(0.35, this.musicDelay); f.connect(dly);
        g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.09, time + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 1.1);
        o.start(time); o.stop(time + stepDur * 1.3 + 0.05);
        o.onended = () => { try { g.disconnect(); f.disconnect(); dly.disconnect(); } catch (e) {} };
      }
      // Nappe haute scintillante très discrète en course
      if (intensity > 0.82 && s === 8) {
        const m = chord[2] + 24;
        this._musicOsc('sine', this._midi(m), time, stepDur * 5, 0.035, bus, 0.4, 1.2);
      }
    }

    updateMusic() {
      if (!this.running || !this._musicPlaying) return;
      const ctx = this.ctx;
      if (this.musicNext < ctx.currentTime - 0.4) this.musicNext = ctx.currentTime + 0.05;
      const stepDur = 60 / 96 / 4;
      let guard = 0;
      while (this.musicNext < ctx.currentTime + 0.22 && guard++ < 6) {
        try { this._scheduleMusicStep(this.musicStep, this.musicNext); } catch (err) { /* ne pas bloquer le jeu */ }
        this.musicStep++;
        this.musicNext += stepDur;
      }
    }
  }

  AR.AudioEngine = AudioEngine;
})();
