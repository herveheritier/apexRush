/* APEX RUSH — gyroscope DualSense (WebHID).
   Adapté de https://github.com/herveheritier/dualSenseGyro (script classique, sans dépendance).
   Lit le rapport HID complet de la manette, calibre le gyroscope (rapport 0x05),
   intègre l'orientation et en déduit un braquage dans [-1, 1]. */
(function () {
  'use strict';
  const AR = window.AR;

  const SONY_VENDOR_ID = 0x054c;
  const DUALSENSE_PRODUCT_ID = 0x0ce6;
  const DUALSENSE_EDGE_PRODUCT_ID = 0x0df2;
  const HID_FILTERS = [
    { vendorId: SONY_VENDOR_ID, productId: DUALSENSE_PRODUCT_ID },
    { vendorId: SONY_VENDOR_ID, productId: DUALSENSE_EDGE_PRODUCT_ID }
  ];
  const REPORT_ID = { USB_INPUT: 0x01, BLUETOOTH_INPUT: 0x31, CALIBRATION_FEATURE: 0x05 };
  const USB_INPUT_DATA_LENGTH = 63;
  const BLUETOOTH_INPUT_DATA_LENGTH = 77;
  const BLUETOOTH_LITE_INPUT_DATA_LENGTH = 9;
  const CALIBRATION_FEATURE_DATA_LENGTH = 40;
  const BLUETOOTH_INPUT_CRC_SEED = 0xa1;
  const SENSOR_TICKS_PER_SECOND = 3000000;
  const GYRO_NOMINAL_DPS_PER_COUNT = 2048 / 32767;
  const ACCEL_NOMINAL_G_PER_COUNT = 4 / 32767;
  const DEG_TO_RAD = Math.PI / 180;

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function reportError(code, message) {
    const err = new Error(message);
    err.name = 'DualSenseReportError';
    err.code = code;
    return err;
  }

  function asBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (Array.isArray(data)) return Uint8Array.from(data);
    throw new TypeError('data doit être un tableau d\'octets.');
  }

  function readInt16(bytes, offset) {
    const v = bytes[offset] | (bytes[offset + 1] << 8);
    return v & 0x8000 ? v - 0x10000 : v;
  }

  function readUint32(bytes, offset) {
    return ((bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0);
  }

  function crc32Update(crc, byte) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    return crc >>> 0;
  }

  /* ------------------------------------------------------------------ */
  /* Calibration usine (rapport 0x05)                                    */
  /* ------------------------------------------------------------------ */

  function createNominalCalibration() {
    return {
      source: 'nominal',
      gyro: { speed2x: null, axes: [0, 1, 2].map(() => ({ rawBias: 0, scaleDps: GYRO_NOMINAL_DPS_PER_COUNT })) },
      accel: { axes: [0, 1, 2].map(() => ({ bias: 0, scaleG: ACCEL_NOMINAL_G_PER_COUNT })) }
    };
  }

  function parseCalibrationReport(reportId, data) {
    if (reportId !== REPORT_ID.CALIBRATION_FEATURE) throw reportError('UNSUPPORTED_REPORT', 'Rapport de calibration 0x05 attendu.');
    const bytes = asBytes(data);
    if (bytes.length < 34) throw reportError('TOO_SHORT', 'Rapport de calibration trop court.');
    const gyroBias = [readInt16(bytes, 0), readInt16(bytes, 2), readInt16(bytes, 4)];
    const gyroPlus = [readInt16(bytes, 6), readInt16(bytes, 10), readInt16(bytes, 14)];
    const gyroMinus = [readInt16(bytes, 8), readInt16(bytes, 12), readInt16(bytes, 16)];
    const speed2x = readInt16(bytes, 18) + readInt16(bytes, 20);
    const gyroAxes = [0, 1, 2].map((axis) => {
      const bias = gyroBias[axis], plus = gyroPlus[axis], minus = gyroMinus[axis];
      const denom = Math.abs(plus - bias) + Math.abs(minus - bias);
      return { rawBias: bias, plus, minus, scaleDps: (denom > 0 && speed2x > 0) ? speed2x / denom : GYRO_NOMINAL_DPS_PER_COUNT };
    });
    const accelPlus = [readInt16(bytes, 22), readInt16(bytes, 26), readInt16(bytes, 30)];
    const accelMinus = [readInt16(bytes, 24), readInt16(bytes, 28), readInt16(bytes, 32)];
    const accelAxes = [0, 1, 2].map((axis) => {
      const plus = accelPlus[axis], minus = accelMinus[axis], range = plus - minus;
      if (range > 0) return { bias: plus - range / 2, plus, minus, scaleG: 2 / range };
      return { bias: 0, plus, minus, scaleG: ACCEL_NOMINAL_G_PER_COUNT };
    });
    return { source: 'device', gyro: { speed2x, axes: gyroAxes }, accel: { axes: accelAxes } };
  }

  /* ------------------------------------------------------------------ */
  /* Décodage des trames (partie mouvement uniquement)                   */
  /* ------------------------------------------------------------------ */

  function decodeMotion(bytes, base, calibration) {
    const gyroRaw = { x: readInt16(bytes, base + 15), y: readInt16(bytes, base + 17), z: readInt16(bytes, base + 19) };
    const accelRaw = { x: readInt16(bytes, base + 21), y: readInt16(bytes, base + 23), z: readInt16(bytes, base + 25) };
    const timestampTicks = readUint32(bytes, base + 27);
    const g = calibration.gyro.axes, a = calibration.accel.axes;
    return {
      timestampTicks,
      timestampUs: timestampTicks / 3,
      gyroRaw,
      accelRaw,
      gyro: { x: gyroRaw.x * g[0].scaleDps, y: gyroRaw.y * g[1].scaleDps, z: gyroRaw.z * g[2].scaleDps },
      accel: {
        x: (accelRaw.x - a[0].bias) * a[0].scaleG,
        y: (accelRaw.y - a[1].bias) * a[1].scaleG,
        z: (accelRaw.z - a[2].bias) * a[2].scaleG
      }
    };
  }

  function parseMotionReport(reportId, data, calibration) {
    const bytes = asBytes(data);
    if (reportId === REPORT_ID.USB_INPUT) {
      if (bytes.length === BLUETOOTH_LITE_INPUT_DATA_LENGTH) return { transport: 'bluetooth-lite', motion: null };
      if (bytes.length !== USB_INPUT_DATA_LENGTH) throw reportError('UNSUPPORTED_LENGTH', 'Rapport 0x01 de ' + bytes.length + ' octets.');
      return { transport: 'usb', motion: decodeMotion(bytes, 0, calibration) };
    }
    if (reportId === REPORT_ID.BLUETOOTH_INPUT) {
      if (bytes.length !== BLUETOOTH_INPUT_DATA_LENGTH) throw reportError('UNSUPPORTED_LENGTH', 'Rapport 0x31 de ' + bytes.length + ' octets.');
      let crc = 0xffffffff;
      crc = crc32Update(crc, BLUETOOTH_INPUT_CRC_SEED);
      crc = crc32Update(crc, REPORT_ID.BLUETOOTH_INPUT);
      for (let i = 0; i < 73; i += 1) crc = crc32Update(crc, bytes[i]);
      if (((crc ^ 0xffffffff) >>> 0) !== readUint32(bytes, 73)) throw reportError('CRC_MISMATCH', 'CRC Bluetooth invalide.');
      if ((bytes[0] & 0x02) !== 0) return null;
      return { transport: 'bluetooth', motion: decodeMotion(bytes, 1, calibration) };
    }
    throw reportError('UNSUPPORTED_REPORT', 'Rapport d\'entrée non pris en charge : 0x' + Number(reportId).toString(16));
  }

  /* ------------------------------------------------------------------ */
  /* Orientation (quaternion)                                            */
  /* ------------------------------------------------------------------ */

  class MotionTracker {
    constructor() { this._q = { x: 0, y: 0, z: 0, w: 1 }; }
    reset() { this._q = { x: 0, y: 0, z: 0, w: 1 }; return this; }
    get quaternion() { return { x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w }; }
    update(w, dt) {
      if (!w || !(dt > 0) || !isFinite(dt)) return this.quaternion;
      const speed = Math.hypot(w.x, w.y, w.z);
      if (!(speed > 1e-12)) return this.quaternion;
      const half = speed * dt * 0.5, s = Math.sin(half) / speed;
      const dx = w.x * s, dy = w.y * s, dz = w.z * s, dw = Math.cos(half);
      const q = this._q;
      let nx = q.w * dx + q.x * dw + q.y * dz - q.z * dy;
      let ny = q.w * dy - q.x * dz + q.y * dw + q.z * dx;
      let nz = q.w * dz + q.x * dy - q.y * dx + q.z * dw;
      let nw = q.w * dw - q.x * dx - q.y * dy - q.z * dz;
      const norm = Math.hypot(nx, ny, nz, nw);
      if (norm > 0) { nx /= norm; ny /= norm; nz /= norm; nw /= norm; }
      else { nx = 0; ny = 0; nz = 0; nw = 1; }
      this._q = { x: nx, y: ny, z: nz, w: nw };
      return this.quaternion;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Traitement : biais, pas de temps capteur, orientation               */
  /* ------------------------------------------------------------------ */

  class GyroProcessor {
    constructor(options) {
      options = options || {};
      this._calibration = options.calibration || createNominalCalibration();
      this._maxStepSeconds = 0.1;
      this._motion = new MotionTracker();
      this._gyroBias = { x: 0, y: 0, z: 0 };
      this._accelBias = null;
      this._gyroCalibration = null;
      this._prevTicks = null;
      this._prevNow = null;
    }
    get calibration() { return this._calibration; }
    get isCalibrating() { return this._gyroCalibration !== null; }
    get calibrationProgress() {
      if (!this._gyroCalibration) return null;
      return Math.min(1, this._gyroCalibration.count / this._gyroCalibration.target);
    }
    // Vecteur accéléromètre moyen (en g) mesuré au dernier recentrage.
    get accelBias() {
      return this._accelBias ? { x: this._accelBias.x, y: this._accelBias.y, z: this._accelBias.z } : null;
    }
    setAccelBias(b) {
      if (!b) return this;
      const x = Number(b.x), y = Number(b.y), z = Number(b.z);
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return this;
      this._accelBias = { x, y, z };
      return this;
    }
    setCalibration(c) { this._calibration = c || createNominalCalibration(); return this; }
    resetMotion() {
      this._motion.reset();
      this._gyroBias = { x: 0, y: 0, z: 0 };
      this._accelBias = null;
      this._gyroCalibration = null;
      this._prevTicks = null;
      this._prevNow = null;
      return this;
    }
    recenter(samples) {
      this.resetMotion();
      if (typeof samples === 'number' && samples > 0) {
        this._gyroCalibration = {
          target: Math.max(1, Math.floor(samples)), count: 0,
          sumX: 0, sumY: 0, sumZ: 0, sumAX: 0, sumAY: 0, sumAZ: 0
        };
      }
      return this;
    }
    process(reportId, data, nowMs) {
      const state = parseMotionReport(reportId, data, this._calibration);
      if (state === null) return null;
      if (!state.motion) return { transport: state.transport, motion: null, orientation: null };
      const rawGyro = state.motion.gyro;
      const rawAccel = state.motion.accel;
      const session = this._gyroCalibration;
      if (session) {
        session.sumX += rawGyro.x; session.sumY += rawGyro.y; session.sumZ += rawGyro.z;
        if (rawAccel) {
          session.sumAX += rawAccel.x; session.sumAY += rawAccel.y; session.sumAZ += rawAccel.z;
        }
        session.count += 1;
        this._gyroBias = { x: session.sumX / session.count, y: session.sumY / session.count, z: session.sumZ / session.count };
        if (rawAccel) {
          this._accelBias = { x: session.sumAX / session.count, y: session.sumAY / session.count, z: session.sumAZ / session.count };
        }
        if (session.count >= session.target) this._gyroCalibration = null;
      }
      const gyro = {
        x: rawGyro.x - this._gyroBias.x,
        y: rawGyro.y - this._gyroBias.y,
        z: rawGyro.z - this._gyroBias.z
      };
      state.motion.gyro = gyro;

      const now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      let dt = 0, usedSensorClock = false;
      const ticks = state.motion.timestampTicks;
      if (this._prevTicks !== null) {
        const deltaTicks = (ticks - this._prevTicks) >>> 0;
        if (deltaTicks > 0 && deltaTicks <= SENSOR_TICKS_PER_SECOND * this._maxStepSeconds) {
          dt = deltaTicks / SENSOR_TICKS_PER_SECOND;
          usedSensorClock = true;
        }
      }
      this._prevTicks = ticks;
      if (!usedSensorClock && this._prevNow !== null) {
        const elapsed = (now - this._prevNow) / 1000;
        if (elapsed > 0) dt = Math.min(elapsed, this._maxStepSeconds);
      }
      this._prevNow = now;

      if (!this._gyroCalibration && dt > 0) {
        this._motion.update({ x: gyro.x * DEG_TO_RAD, y: gyro.y * DEG_TO_RAD, z: gyro.z * DEG_TO_RAD }, dt);
      }
      state.motion.dt = dt;
      return { transport: state.transport, motion: state.motion, orientation: this._motion.quaternion };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Braquage à partir de l'inclinaison (accéléromètre)                  */
  /* ------------------------------------------------------------------ */

  // Écart d'inclinaison gauche/droite entre l'accéléromètre courant et la
  // position neutre (en radians). Incliner la manette à droite donne un
  // angle positif, comme dans carambole.
  function tiltAngle(accel, neutral) {
    const tiltX = Math.atan2(accel.x, Math.hypot(accel.y, accel.z)) -
      Math.atan2(neutral.x, Math.hypot(neutral.y, neutral.z));
    return -tiltX;
  }

  // angle > 0 (manette inclinée à droite) → braquage positif (à droite),
  // même convention que le stick gauche dans APEX RUSH.
  function tiltToSteer(angle, deadzone, range) {
    const mag = clamp((Math.abs(angle) - deadzone) / range, 0, 1);
    return angle > 0 ? mag : -mag;
  }

  function detectOperatingSystem() {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const parts = [];
    if (nav) {
      try { if (nav.userAgentData && typeof nav.userAgentData.platform === 'string') parts.push(nav.userAgentData.platform); } catch (err) { /* ignore */ }
      if (typeof nav.platform === 'string') parts.push(nav.platform);
      if (typeof nav.userAgent === 'string') parts.push(nav.userAgent);
    }
    const text = parts.join(' ').toLowerCase();
    if (text.includes('android')) return 'other';
    if (text.includes('win')) return 'windows';
    if (text.includes('mac') || text.includes('darwin')) return 'macos';
    if (text.includes('linux') || text.includes('x11') || text.includes('cros')) return 'linux';
    return 'other';
  }

  function extractFeatureData(view) {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    if (bytes.length > CALIBRATION_FEATURE_DATA_LENGTH && bytes[0] === REPORT_ID.CALIBRATION_FEATURE) return bytes.subarray(1);
    return bytes;
  }

  /* ------------------------------------------------------------------ */
  /* Contrôleur WebHID                                                   */
  /* ------------------------------------------------------------------ */

  function isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.hid && typeof navigator.hid.requestDevice === 'function';
  }

  function isDualSenseDevice(device) {
    if (!device) return false;
    const isSony = device.vendorId === SONY_VENDOR_ID;
    const isModel = device.productId === DUALSENSE_PRODUCT_ID || device.productId === DUALSENSE_EDGE_PRODUCT_ID;
    return isSony && isModel;
  }

  async function requestDevice() {
    if (!isSupported()) {
      const err = new Error('WebHID n\'est pas disponible. Utilisez Chrome, Edge ou Opera en HTTPS ou sur localhost.');
      err.name = 'NotSupportedError';
      throw err;
    }
    const selected = await navigator.hid.requestDevice({ filters: HID_FILTERS });
    return selected.find(isDualSenseDevice) || selected[0] || null;
  }

  async function getGrantedDevices() {
    if (!isSupported()) return [];
    try {
      const devices = await navigator.hid.getDevices();
      return devices.filter(isDualSenseDevice);
    } catch (err) { return []; }
  }

  // deadzoneDeg / rangeDeg : zone morte et course d'inclinaison pour un
  // braquage complet, en degrés.
  class DualSenseGyro {
    constructor(options) {
      options = options || {};
      this._processor = new GyroProcessor(options);
      this._os = options.platform || detectOperatingSystem();
      this._activateFullMode = this._os !== 'linux';
      this._device = null;
      this._calibrationError = null;
      this._fullModeRetried = false;
      this.deadzone = (options.deadzoneDeg || 6) * DEG_TO_RAD;
      this.range = (options.rangeDeg || 30) * DEG_TO_RAD;
      this.steer = 0;
      this.angle = 0;
      this.state = null;
      this.transport = null;
      this.connected = false;
      this.listeners = {};
      this._onInputReport = (e) => this._handleInputReport(e);
      this._onHidDisconnect = (e) => { if (this._device && e.device === this._device) this._detach(); };
    }

    on(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
    _emit(type, detail) {
      const list = this.listeners[type];
      if (!list) return;
      for (const fn of list) { try { fn(detail); } catch (err) { /* ignore */ } }
    }

    get name() { return this._device ? (this._device.productName || 'DualSense') : null; }
    get device() { return this._device; }
    get calibrationError() { return this._calibrationError; }
    get isCalibrating() { return this._processor.isCalibrating; }
    get calibrating() { return this._processor.isCalibrating; }
    get calibrationProgress() { return this._processor.calibrationProgress; }
    get accelBias() { return this._processor.accelBias; }

    // Applique un vecteur accéléromètre de référence enregistré (g).
    useUserBias(bias) {
      if (!this.connected || !bias) return false;
      const x = Number(bias.x), y = Number(bias.y), z = Number(bias.z);
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return false;
      this._processor.recenter(0);
      this._processor.setAccelBias({ x, y, z });
      this.steer = 0; this.angle = 0;
      return true;
    }

    // Calibrage utilisateur : mesure le vecteur neutre sur `samples` rapports.
    calibrate(samples) {
      this.recenter(samples === undefined ? 500 : samples);
    }

    async open(device) {
      if (!isDualSenseDevice(device)) throw new TypeError('Périphérique refusé : DualSense (054c:0ce6) ou DualSense Edge (054c:0df2) attendue.');
      if (this._device) await this.close();
      if (!device.opened) await device.open();

      let calibration = createNominalCalibration();
      this._calibrationError = null;
      try {
        const view = await this._readCalibrationFeature(device);
        calibration = parseCalibrationReport(REPORT_ID.CALIBRATION_FEATURE, extractFeatureData(view));
      } catch (err) {
        this._calibrationError = err;
      }
      this._processor.setCalibration(calibration);
      this._processor.resetMotion();
      this.steer = 0; this.angle = 0; this.state = null;
      this._device = device;
      this._fullModeRetried = false;
      this.transport = null;
      this.connected = true;

      device.addEventListener('inputreport', this._onInputReport);
      if (navigator.hid && navigator.hid.addEventListener) navigator.hid.addEventListener('disconnect', this._onHidDisconnect);
      this._emit('connect', { device, name: this.name, calibration });
      return this;
    }

    async _readCalibrationFeature(device) {
      const id = REPORT_ID.CALIBRATION_FEATURE, len = CALIBRATION_FEATURE_DATA_LENGTH + 1;
      const canReceive = typeof device.receiveFeatureReport === 'function';
      let lastError = null;
      if (this._activateFullMode && canReceive) {
        try { return await device.receiveFeatureReport(id); } catch (err) { lastError = err; }
      }
      try { return await device.getFeatureReport(id, len); } catch (err) { lastError = err; }
      if (canReceive) {
        try { return await device.receiveFeatureReport(id); } catch (err) { lastError = err; }
      }
      throw lastError || new Error('Lecture du rapport de calibration 0x05 impossible.');
    }

    _requestFullMode() {
      const device = this._device;
      if (!device) return;
      const id = REPORT_ID.CALIBRATION_FEATURE;
      try {
        const req = typeof device.receiveFeatureReport === 'function'
          ? device.receiveFeatureReport(id)
          : device.getFeatureReport(id, CALIBRATION_FEATURE_DATA_LENGTH + 1);
        Promise.resolve(req).catch(() => {});
      } catch (err) { /* reste en mode réduit */ }
    }

    _handleInputReport(event) {
      if (!this._device || event.device !== this._device) return;
      const now = performance.now();
      let result;
      try {
        result = this._processor.process(event.reportId, event.data, now);
      } catch (err) {
        return;
      }
      if (!result) return;
      this.transport = result.transport;
      if (!result.motion && result.transport === 'bluetooth-lite' && this._activateFullMode && !this._fullModeRetried) {
        this._fullModeRetried = true;
        this._requestFullMode();
        return;
      }
      this.state = result;
      // Direction par l'accéléromètre : écart d'inclinaison avec la position
      // neutre. Pas de dérive, contrairement à l'intégration du gyroscope.
      let target = 0;
      const accel = result.motion && result.motion.accel;
      const neutral = this._processor.accelBias;
      if (accel && neutral && !this._processor.isCalibrating) {
        this.angle = tiltAngle(accel, neutral);
        target = tiltToSteer(this.angle, this.deadzone, this.range);
      } else {
        this.angle = 0;
      }
      const dt = result.motion && result.motion.dt > 0 ? result.motion.dt : 0.004;
      const k = 1 - Math.exp(-dt * 12);
      this.steer += (target - this.steer) * k;
      if (Math.abs(this.steer) < 0.002) this.steer = 0;
    }

    recenter(samples) {
      this._processor.recenter(samples === undefined ? 60 : samples);
      this.steer = 0; this.angle = 0;
    }

    resetMotion() {
      this._processor.resetMotion();
      this.steer = 0; this.angle = 0;
    }

    async close() {
      const device = this._device;
      if (!device) return;
      this._detach();
      if (device.opened) { try { await device.close(); } catch (err) { /* déjà retirée */ } }
    }

    _detach() {
      const device = this._device;
      if (!device) return;
      device.removeEventListener('inputreport', this._onInputReport);
      if (navigator.hid && navigator.hid.removeEventListener) navigator.hid.removeEventListener('disconnect', this._onHidDisconnect);
      this._device = null;
      this.connected = false;
      this.transport = null;
      this._fullModeRetried = false;
      this.state = null;
      this.steer = 0; this.angle = 0;
      this._emit('disconnect', { device });
    }
  }

  AR.Gyro = {
    DualSenseGyro,
    isSupported,
    requestDevice,
    getGrantedDevices,
    isDualSenseDevice,
    detectOperatingSystem,
    tiltAngle,
    tiltToSteer
  };
})();
