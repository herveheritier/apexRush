/* APEX RUSH — interface : menus, réglages, HUD, compte-tours et minimap */
(function () {
  'use strict';
  const AR = window.AR;
  const { clamp, TAU } = AR.M;

  const DEFAULTS = {
    difficulty: 'normal', laps: 3, opponents: 5, gearbox: 'auto', assists: true,
    camera: 'chase', quality: 'high', master: 0.8, music: 0.35, sfx: 0.8, vibration: true, gyro: false
  };
  const CHOICES = {
    difficulty: [{ v: 'easy', label: 'Facile' }, { v: 'normal', label: 'Normal' }, { v: 'expert', label: 'Expert' }],
    laps: [{ v: 2, label: '2 tours' }, { v: 3, label: '3 tours' }, { v: 5, label: '5 tours' }, { v: 8, label: '8 tours' }],
    opponents: [{ v: 3, label: '3 adversaires' }, { v: 5, label: '5 adversaires' }, { v: 7, label: '7 adversaires' }],
    gearbox: [{ v: 'auto', label: 'Automatique' }, { v: 'manual', label: 'Manuelle' }],
    assists: [{ v: true, label: 'Activées' }, { v: false, label: 'Désactivées' }],
    camera: [{ v: 'chase', label: 'Poursuite' }, { v: 'hood', label: 'Capot' }],
    quality: [{ v: 'low', label: 'Basse' }, { v: 'medium', label: 'Moyenne' }, { v: 'high', label: 'Haute' }],
    vibration: [{ v: true, label: 'Oui' }, { v: false, label: 'Non' }],
    gyro: [{ v: false, label: 'Non' }, { v: true, label: 'Oui' }]
  };
  const RANGES = new Set(['master', 'music', 'sfx']);
  const LS_SETTINGS = 'apexrush_settings_v1';
  const LS_BEST = 'apexrush_bestlap_v1';

  const pad2 = (n) => String(n).padStart(2, '0');
  function formatLap(sec) {
    if (!sec || !isFinite(sec) || sec <= 0) return '–:––.–––';
    const m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + s.toFixed(3).padStart(6, '0');
  }
  function formatClock(sec) {
    if (!sec || !isFinite(sec) || sec <= 0) return '–:––.–––';
    const m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + s.toFixed(3).padStart(6, '0');
  }

  class UI {
    constructor(track) {
      this.track = track;
      this.active = null;
      this.returnTo = null;
      this.focusIndex = 0;
      this.onAction = null;
      this.onSettingChange = null;
      this.onUiSound = null;
      this.bestLap = 0;
      this.lapFlashUntil = 0;
      this._lastMsg = null; this._lastMsgClass = null;
      this._hudCache = {};
      this._minimapReady = false;
      this.settings = this._loadSettings();
      this._cache();
      this._bind();
      this._initMinimap();
      this._renderSettings();
      const stored = parseFloat(localStorage.getItem(LS_BEST));
      this.setBestLap(isFinite(stored) ? stored : 0, true);
      this._refreshMenuTexts();
      if (typeof this.settings.master === 'number') { /* volumes appliqués par Game */ }
      this.active = 'menu';
      this._applyScreen('menu');
    }

    _loadSettings() {
      const out = Object.assign({}, DEFAULTS);
      try {
        const raw = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
        for (const k in DEFAULTS) {
          if (!(k in raw)) continue;
          if (CHOICES[k]) { if (CHOICES[k].some((o) => o.v === raw[k])) out[k] = raw[k]; }
          else if (RANGES.has(k)) { const n = Number(raw[k]); if (isFinite(n)) out[k] = clamp(Math.round(n * 10) / 10, 0, 1); }
        }
      } catch (err) { /* stockage indisponible ou corrompu */ }
      return out;
    }
    _saveSettings() { try { localStorage.setItem(LS_SETTINGS, JSON.stringify(this.settings)); } catch (err) { /* ignore */ } }

    _cache() {
      const ids = ['menu', 'settings', 'controls', 'pause', 'results', 'hud', 'loader', 'fatal', 'fatal-text', 'audio-hint',
        'menu-pad-status', 'pad-status-text', 'menu-record', 'brand-len', 'audio-note', 'settings-list', 'gyro-status', 'hud-pos', 'hud-pos-total',
        'hud-lap', 'hud-lap-total', 'hud-time', 'hud-last', 'hud-best', 'hud-msg', 'hud-lapflash', 'hud-warn', 'hud-off', 'hud-hints',
        'chip-abs', 'chip-tc', 'chip-aids', 'tacho', 'minimap', 'res-pos', 'res-total', 'res-best', 'res-top', 'results-title', 'results-kicker', 'results-body'];
      this.el = {};
      for (const id of ids) this.el[id] = document.getElementById(id);
      this.screens = Array.from(document.querySelectorAll('.screen'));
    }

    _bind() {
      this.screens.forEach((sec) => {
        sec.addEventListener('click', (e) => {
          if (!sec.classList.contains('active')) return;
          const btn = e.target.closest('[data-action]');
          if (btn) {
            e.preventDefault(); e.stopPropagation();
            if (this.onUiSound) this.onUiSound('click');
            this._trigger(btn.dataset.action);
          }
        });
      });
      const menuBtns = Array.from(document.querySelectorAll('#menu-nav .menu-btn'));
      menuBtns.forEach((btn, i) => {
        btn.addEventListener('mouseenter', () => { if (this.active === 'menu') this.setFocus(i); });
      });
      const list = this.el['settings-list'];
      list.addEventListener('click', (e) => {
        if (this.active !== 'settings') return;
        const row = e.target.closest('.set-row'); if (!row) return;
        const rows = this._focusables();
        const ri = rows.indexOf(row); if (ri >= 0) this.focusIndex = ri;
        this._highlight();
        const deltaEl = e.target.closest('[data-delta]');
        const delta = deltaEl ? parseInt(deltaEl.dataset.delta, 10) : 1;
        if (this.onUiSound) this.onUiSound('click');
        this._adjust(row.dataset.setting, delta);
      });
      list.addEventListener('mouseover', (e) => {
        if (this.active !== 'settings') return;
        const row = e.target.closest('.set-row'); if (!row) return;
        const rows = this._focusables(); const ri = rows.indexOf(row);
        if (ri >= 0 && ri !== this.focusIndex) { this.focusIndex = ri; this._highlight(); }
      });
      // La liste des réglages défile à la molette / au doigt sans déplacer la sélection
    }

    // ---------------- Écrans ----------------
    _applyScreen(name) {
      for (const sec of this.screens) sec.classList.toggle('active', sec.id === name);
      this.active = name || null;
      if (name) {
        const items = this._focusables();
        let idx = 0;
        if (name === 'menu') idx = 0;
        if (name === 'results') idx = 0;
        this.focusIndex = idx;
        this._highlight();
      }
    }
    showScreen(name, returnTo) {
      if (name === 'settings' && returnTo !== undefined) this.returnTo = returnTo;
      if (name === 'menu') this.returnTo = null;
      this._applyScreen(name || null);
    }
    _trigger(action) { if (this.onAction) this.onAction(action); }

    _focusables() {
      if (!this.active) return [];
      const sec = document.getElementById(this.active);
      if (!sec) return [];
      return Array.from(sec.querySelectorAll('.menu-btn, .set-row, .btn')).filter((el) => !el.classList.contains('hidden'));
    }
    _highlight() {
      const items = this._focusables();
      for (const s of this.screens) for (const el of s.querySelectorAll('.selected')) el.classList.remove('selected');
      if (!items.length) return;
      this.focusIndex = ((this.focusIndex % items.length) + items.length) % items.length;
      const cur = items[this.focusIndex];
      cur.classList.add('selected');
      if (cur.scrollIntoView) { try { cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (err) { /* ignore */ } }
    }
    setFocus(i) { this.focusIndex = i; this._highlight(); }

    // Navigation manette / clavier (fronts seulement)
    handleNav(nav) {
      if (!nav || !this.active) return;
      const items = this._focusables(); if (!items.length) return;
      if (nav.up) { this.focusIndex = (this.focusIndex - 1 + items.length) % items.length; this._highlight(); if (this.onUiSound) this.onUiSound('move'); }
      if (nav.down) { this.focusIndex = (this.focusIndex + 1) % items.length; this._highlight(); if (this.onUiSound) this.onUiSound('move'); }
      const cur = items[this.focusIndex];
      if (this.active === 'settings' && cur && cur.classList.contains('set-row')) {
        if (nav.left) { if (this.onUiSound) this.onUiSound('click'); this._adjust(cur.dataset.setting, -1); return; }
        if (nav.right) { if (this.onUiSound) this.onUiSound('click'); this._adjust(cur.dataset.setting, 1); return; }
      }
      if (nav.confirm) {
        if (this.onUiSound) this.onUiSound('click');
        cur.click();
      } else if (nav.back) {
        if (this.onUiSound) this.onUiSound('click');
        this.goBack();
      }
    }
    goBack() {
      if (this.active === 'settings' || this.active === 'controls') this._trigger('back');
      else if (this.active === 'pause') this._trigger('resume');
      else if (this.active === 'results') this._trigger('quit');
    }

    // ---------------- Réglages ----------------
    _formatValue(key, v) {
      if (CHOICES[key]) { const o = CHOICES[key].find((x) => x.v === v); return o ? o.label : String(v); }
      if (RANGES.has(key)) return Math.round(v * 100) + ' %';
      return String(v);
    }
    _renderSettings() {
      const rows = this.el['settings-list'].querySelectorAll('.set-row');
      for (const row of rows) {
        const key = row.dataset.setting;
        const span = row.querySelector('.set-value');
        if (span) span.textContent = this._formatValue(key, this.settings[key]);
      }
    }
    _adjust(key, dir) {
      if (!(key in DEFAULTS)) return;
      const old = this.settings[key];
      let val = old;
      if (CHOICES[key]) {
        const list = CHOICES[key];
        let idx = list.findIndex((o) => o.v === old); if (idx < 0) idx = 0;
        idx = (idx + dir + list.length) % list.length;
        val = list[idx].v;
      } else if (RANGES.has(key)) {
        val = clamp(Math.round((old + dir * 0.1) * 100) / 100, 0, 1);
      }
      if (val === old) return;
      this.settings[key] = val;
      this._saveSettings();
      this._renderSettings();
      this._refreshMenuTexts();
      if (this.onSettingChange) this.onSettingChange(key, val, old);
    }
    _refreshMenuTexts() {
      const s = this.settings;
      const sub = document.querySelector('#menu-nav .menu-btn.primary small');
      if (sub) sub.textContent = `Départ arrêté · feu vert · ${s.laps} tour${s.laps > 1 ? 's' : ''}`;
      if (this.el['brand-len']) this.el['brand-len'].textContent = (this.track.length / 1000).toFixed(1).replace('.', ',') + ' KM';
    }
    setBestLap(sec, silent) {
      if (!(sec > 0) || !isFinite(sec)) { sec = 0; }
      if (sec > 0 && (!this.bestLap || sec < this.bestLap)) {
        this.bestLap = sec;
        try { localStorage.setItem(LS_BEST, String(sec)); } catch (err) { /* ignore */ }
      }
      if (this.el['menu-record']) {
        this.el['menu-record'].textContent = this.bestLap ? formatLap(this.bestLap) : '–:––.–––';
        if (!silent && sec > 0) {
          this.el['menu-record'].animate(
            [{ color: '#fff', transform: 'scale(1.25)' }, { color: '#ffb31a', transform: 'scale(1)' }],
            { duration: 700, easing: 'ease-out' }
          );
        }
      }
    }

    // ---------------- Manette / audio ----------------
    setPad(name, connected) {
      const box = this.el['menu-pad-status'], txt = this.el['pad-status-text'];
      if (!box || !txt) return;
      box.classList.toggle('connected', !!connected);
      txt.textContent = connected ? ('Manette connectée · ' + name) : "Manette : branchez une manette puis appuyez sur un bouton";
    }
    setGyroStatus(status, name, detail) {
      const el = this.el['gyro-status']; if (!el) return;
      let text = 'Désactivé';
      if (status === 'unsupported') text = 'Indisponible : ouvrez le jeu dans Chrome ou Edge (HTTPS ou localhost)';
      else if (status === 'waiting') text = 'Activez pour connecter la manette DualSense (WebHID)';
      else if (status === 'need-click') text = 'Cliquez dans la page pour autoriser la manette';
      else if (status === 'connected') text = 'Connecté · ' + (name || 'DualSense') + ' · inclinez la manette pour diriger';
      else if (status === 'error') text = 'Connexion impossible' + (detail ? ' : ' + detail : '');
      if (el.textContent !== text) el.textContent = text;
    }
    setAudioState(running, attempted, blocked) {
      const note = this.el['audio-note'], hint = this.el['audio-hint'];
      if (note) note.classList.toggle('hidden', !!running);
      if (!hint) return;
      const show = !!attempted && !running;
      hint.classList.toggle('hidden', !show);
      hint.classList.toggle('blocked', show && !!blocked);
      const key = running ? 'on' : (show ? (blocked ? 'blocked' : 'wait') : 'off');
      if (this._audioHintKey === key) return;
      this._audioHintKey = key;
      hint.textContent = '';
      if (key === 'wait') {
        hint.textContent = 'Son en attente : cliquez dans la page ou appuyez sur une touche';
      } else if (key === 'blocked') {
        const url = String(location.href || '').split('#')[0];
        hint.appendChild(document.createTextNode('Le navigateur intégré bloque le son. Ouvrez '));
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener';
        a.textContent = 'le jeu dans un onglet';
        hint.appendChild(a);
        hint.appendChild(document.createTextNode(' (Chrome, Edge ou Firefox) pour avoir le son.'));
      }
    }

    // ---------------- HUD ----------------
    showHud(show) {
      this.el.hud.classList.toggle('hidden', !show);
      this.el.hud.setAttribute('aria-hidden', show ? 'false' : 'true');
    }
    setHudMessage(text, cls) {
      if (text === this._lastMsg && cls === this._lastMsgClass) return;
      this._lastMsg = text; this._lastMsgClass = cls;
      const el = this.el['hud-msg'];
      el.textContent = text || '';
      el.className = 'hud-msg' + (cls ? ' ' + cls : '') + (text ? ' show' : '');
    }
    flashLap(lapTime, isBest, record) {
      const el = this.el['hud-lapflash'];
      const tag = isBest ? '<span class="purple">MEILLEUR TOUR</span>' : '<span>TOUR TERMINÉ</span>';
      const rec = record ? '<span class="green">NOUVEAU RECORD</span>' : '';
      el.innerHTML = '<b>' + formatLap(lapTime) + '</b>' + tag + rec;
      el.classList.add('show');
      this.lapFlashUntil = performance.now() + 3400;
    }
    _setText(id, v) {
      if (this._hudCache[id] === v) return;
      this._hudCache[id] = v;
      const el = this.el[id]; if (el) el.textContent = v;
    }
    _setClass(id, v) {
      if (this._hudCache[id + ':c'] === v) return;
      this._hudCache[id + ':c'] = v;
      const el = this.el[id]; if (el) el.className = v;
    }
    updateHUD(d) {
      const p = d.player; if (!p) return;
      const total = d.cars.length;
      this._setText('hud-pos', String(d.position));
      this._setText('hud-pos-total', '/ ' + total);
      this._setText('hud-lap', String(Math.min(p.lap + 1, d.totalLaps)));
      this._setText('hud-lap-total', '/ ' + d.totalLaps);
      const cur = Math.max(0, d.raceTime - (p.lapStart || 0));
      this._setText('hud-time', formatClock(Math.max(0.0001, p.started ? cur : d.raceTime)));
      this._setText('hud-last', formatLap(p.lastLap));
      this._setText('hud-best', formatLap(p.bestLap));
      this._setClass('hud-warn', 'hud-warn' + (d.wrongWay ? '' : ' hidden'));
      this._setClass('hud-off', 'hud-off' + ((p.offroad && d.state === 'racing') ? '' : ' hidden'));
      const assists = this.settings.assists;
      this._setClass('chip-abs', 'chip ' + (!assists ? 'off' : (p.absActive > 0.5 ? 'hot' : 'on')));
      this._setClass('chip-tc', 'chip ' + (!assists ? 'off' : (p.tcActive > 0.05 ? 'hot' : 'on')));
      this._setClass('chip-aids', 'chip ' + (assists ? 'on' : 'off'));
      this._setClass('hud-hints', 'hud-hints' + (d.hintFade ? ' fade' : ''));
      this.setHudMessage(d.msg || '', d.msgClass || '');
      if (this.lapFlashUntil && performance.now() > this.lapFlashUntil) { this.lapFlashUntil = 0; this.el['hud-lapflash'].classList.remove('show'); }
      this.drawTacho(p, d.raceTime);
      this.drawMinimap(d.cars, p);
    }

    drawTacho(player, raceTime) {
      const cv = this.el.tacho; if (!cv) return;
      const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
      const cx = W / 2, cy = H * 0.49, R = W * 0.375;
      const maxSpeed = 320;
      ctx.clearRect(0, 0, W, H);
      const a0 = 140 * Math.PI / 180, sweep = 262 * Math.PI / 180;
      const ang = (f) => a0 + clamp(f, 0, 1) * sweep;
      // Cadran
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R + 24, 0, TAU);
      const bg = ctx.createRadialGradient(cx, cy - R * 0.25, R * 0.2, cx, cy, R + 26);
      bg.addColorStop(0, 'rgba(16,24,36,.72)'); bg.addColorStop(1, 'rgba(5,9,15,.80)');
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 1.5; ctx.stroke();

      // Arc de fond
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy, R - 2, ang(0), ang(1));
      ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 10; ctx.stroke();
      // Arc rouge (zone rouge)
      ctx.beginPath(); ctx.arc(cx, cy, R - 2, ang(0.86), ang(1));
      ctx.strokeStyle = 'rgba(230,57,70,.55)'; ctx.lineWidth = 5; ctx.stroke();

      // Vitesse : arc de progression
      const kmh = Math.abs(player.u || 0) * 3.6;
      const frac = clamp(kmh / maxSpeed, 0, 1);
      if (frac > 0.004) {
        const g = ctx.createLinearGradient(cx - R, cy + R, cx + R, cy - R);
        g.addColorStop(0, '#ffb31a'); g.addColorStop(0.72, '#ff8a1a'); g.addColorStop(1, '#e63946');
        ctx.beginPath(); ctx.arc(cx, cy, R - 2, ang(0), ang(frac));
        ctx.strokeStyle = g; ctx.lineWidth = 8; ctx.stroke();
      }

      // Graduations et chiffres
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i <= 16; i++) {
        const f = i / 16, a = ang(f), c = Math.cos(a), s = Math.sin(a);
        const major = i % 2 === 0;
        ctx.beginPath();
        ctx.moveTo(cx + c * (R + 5), cy + s * (R + 5));
        ctx.lineTo(cx + c * (R + (major ? 17 : 11)), cy + s * (R + (major ? 17 : 11)));
        ctx.strokeStyle = i >= 14 ? 'rgba(255,120,128,.95)' : 'rgba(230,238,248,.8)';
        ctx.lineWidth = major ? 2.4 : 1.4; ctx.stroke();
        if (major) {
          ctx.font = '700 ' + Math.round(W * 0.040) + 'px "Segoe UI", Arial, sans-serif';
          ctx.fillStyle = f >= 0.875 ? '#ff8f99' : 'rgba(230,238,248,.86)';
          ctx.fillText(String(i * 20), cx + c * (R - 24), cy + s * (R - 24));
        }
      }
      // Petits repères intermédiaires
      for (let i = 1; i <= 32; i += 2) {
        const a = ang(i / 32), c = Math.cos(a), s = Math.sin(a);
        ctx.beginPath(); ctx.moveTo(cx + c * (R + 5), cy + s * (R + 5)); ctx.lineTo(cx + c * (R + 8), cy + s * (R + 8));
        ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.stroke();
      }

      // Voyants de régime (droite du cadran)
      const rpmN = clamp((player.rpm || 0) / 7900, 0, 1);
      for (let i = 0; i < 10; i++) {
        const a = ang(0.10 + (i / 9) * 0.80), c = Math.cos(a), s = Math.sin(a);
        const x = cx + c * (R - 17), y = cy + s * (R - 17);
        const lit = rpmN > 0.42 + (i / 10) * 0.5;
        ctx.beginPath(); ctx.arc(x, y, 3.0, 0, TAU);
        ctx.fillStyle = lit ? (i < 5 ? '#4ade80' : (i < 7 ? '#ffb31a' : '#ff4d5a')) : 'rgba(255,255,255,.12)';
        if (lit) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8; } else ctx.shadowBlur = 0;
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      // Aiguille
      const an = ang(frac) + Math.PI / 2;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(an - Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(R - 20, 0);
      ctx.strokeStyle = '#ffb31a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(255,150,30,.8)'; ctx.shadowBlur = 10; ctx.stroke();
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, TAU);
      ctx.fillStyle = '#0b111a'; ctx.fill(); ctx.strokeStyle = '#ffb31a'; ctx.lineWidth = 2.5; ctx.stroke();

      // Vitesse numérique
      ctx.textAlign = 'center';
      ctx.font = 'italic 900 ' + Math.round(W * 0.150) + 'px "Arial Black", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#f7f9fc';
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 8;
      ctx.fillText(String(Math.round(kmh)), cx, cy + R * 0.66);
      ctx.shadowBlur = 0;
      ctx.font = '700 ' + Math.round(W * 0.031) + 'px "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = 'rgba(190,204,222,.85)';
      ctx.fillText('KM/H', cx, cy + R * 0.86);

      // Rapport engagé
      const gx = cx + R * 0.62, gy = cy + R * 0.57;
      ctx.beginPath(); ctx.arc(gx, gy, R * 0.21, 0, TAU);
      ctx.fillStyle = 'rgba(255,179,26,.14)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,179,26,.75)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#ffb31a'; ctx.font = 'italic 900 ' + Math.round(W * 0.074) + 'px "Arial Black", Arial, sans-serif';
      ctx.fillText(player.gearDisplay || '1', gx, gy + 2);
      ctx.fillStyle = 'rgba(190,204,222,.7)'; ctx.font = '700 ' + Math.round(W * 0.022) + 'px "Segoe UI", Arial, sans-serif';
      ctx.fillText('RAPPORT', gx, gy + R * 0.32);

      // Barres pédales (accélérateur / frein)
      const bw = R * 0.66, bh = Math.max(4, W * 0.017), bx = cx - bw / 2, by = H - bh * 2.4;
      ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(bx, by, bw, bh); ctx.fillRect(bx, by + bh * 1.6, bw, bh);
      ctx.fillStyle = '#3ddc84'; ctx.fillRect(bx, by, bw * clamp(player.throttle || 0, 0, 1), bh);
      ctx.fillStyle = '#ff4d5a'; ctx.fillRect(bx, by + bh * 1.6, bw * clamp(player.brake || 0, 0, 1), bh);
      ctx.restore();
    }

    _initMinimap() {
      const t = this.track; let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (let i = 0; i < t.N; i++) { minX = Math.min(minX, t.X[i]); maxX = Math.max(maxX, t.X[i]); minZ = Math.min(minZ, t.Z[i]); maxZ = Math.max(maxZ, t.Z[i]); }
      const W = 420, pad = 50;
      const sc = Math.min((W - pad * 2) / (maxX - minX), (W - pad * 2) / (maxZ - minZ));
      const ox = (W - (maxX - minX) * sc) / 2 - minX * sc, oy = (W - (maxZ - minZ) * sc) / 2 - minZ * sc;
      this.map = { W, sc, ox, oy, tx: (x) => x * sc + ox, tz: (z) => z * sc + oy };
      this._minimapReady = true;
    }

    drawMinimap(cars, player) {
      const cv = this.el.minimap; if (!cv || !this._minimapReady) return;
      const ctx = cv.getContext('2d'), W = cv.width, t = this.track, m = this.map;
      ctx.clearRect(0, 0, W, W);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // Tracé du circuit
      ctx.beginPath();
      for (let i = 0; i <= t.N; i += 2) {
        const k = i % t.N, x = m.tx(t.X[k]), y = m.tz(t.Z[k]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 22; ctx.stroke();
      ctx.strokeStyle = '#1a222d'; ctx.lineWidth = 16; ctx.stroke();
      ctx.strokeStyle = '#3d4755'; ctx.lineWidth = 11; ctx.stroke();
      ctx.setLineDash([4, 6]); ctx.strokeStyle = 'rgba(255,255,255,.32)'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
      // Ligne de départ
      const p0 = t.sample(0);
      const sx = m.tx(p0.x), sy = m.tz(p0.z);
      ctx.beginPath(); ctx.moveTo(sx - p0.rx * 11, sy - p0.rz * 11); ctx.lineTo(sx + p0.rx * 11, sy + p0.rz * 11);
      ctx.strokeStyle = '#f7f9fc'; ctx.lineWidth = 3.2; ctx.stroke();
      // Adversaires
      for (const c of cars) {
        if (c === player) continue;
        const x = m.tx(c.x), y = m.tz(c.z);
        ctx.beginPath(); ctx.arc(x, y, 6.2, 0, TAU);
        ctx.fillStyle = c.colorCss || '#fff'; ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1.6; ctx.stroke();
      }
      // Joueur : flèche orientée
      if (player) {
        const x = m.tx(player.x), y = m.tz(player.z);
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI - player.yaw);
        ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(9.5, 9); ctx.lineTo(0, 4.5); ctx.lineTo(-9.5, 9); ctx.closePath();
        ctx.fillStyle = '#ffb31a'; ctx.shadowColor = 'rgba(255,150,20,.9)'; ctx.shadowBlur = 9; ctx.fill(); ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
        // Halo
        ctx.beginPath(); ctx.arc(x, y, 17, 0, TAU); ctx.strokeStyle = 'rgba(255,179,26,.28)'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }

    // ---------------- Résultats ----------------
    showResults(data) {
      this.el['results-title'].textContent = data.title;
      this.el['results-kicker'].textContent = data.kicker;
      this.el['res-pos'].textContent = data.position + ' / ' + data.total;
      this.el['res-total'].textContent = formatClock(data.totalTime);
      this.el['res-best'].textContent = formatLap(data.bestLap);
      this.el['res-top'].textContent = Math.round(data.topSpeed) + ' KM/H';
      const rows = data.rows.map((r) => {
        const sw = '<span class="swatch" style="background:' + r.colorCss + '"></span>';
        return '<tr class="' + (r.you ? 'you' : '') + '"><td>' + r.pos + '</td><td>' + sw + r.name + (r.you ? ' (vous)' : '') + '</td><td>' + r.gap + '</td><td>' + formatLap(r.bestLap) + '</td></tr>';
      }).join('');
      this.el['results-body'].innerHTML = rows;
    }
  }

  UI.formatLap = formatLap;
  UI.formatClock = formatClock;
  AR.UI = UI;
})();
