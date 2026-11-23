// QRP Labs QDX, QMX/QMX+ and QCX/QCX+/QCX-mini. They all speak a TS-480 subset
// (FA/FB/IF/MD/ID, same IF layout) but differ in what MD means:
//   QDX  digital only. MD; returns 1 (LSB) or 2 (USB); setting MD to anything but 1
//        selects USB, so MD3 (CW) or MD5 (AM) would silently switch sideband. Never sent.
//   QMX  MD 1 LSB, 2 USB, 3 CW, 5 AM (fw 1_04_001+), 6 Digi, 7 CW-R, 8 SWR tune, 9 Digi on LSB.
//   QCX  CW only. MD; always 3, MD is read-only.
// QDX and QMX treat a carriage return as "switch to terminal mode" and stop parsing CAT,
// so nothing here may ever send '\r' (TextCatDriver doesn't).
// In split, IF reports the TX VFO while transmitting; we keep the RX frequency then.
// Sources: QMX CAT manual 1_04_004, QDX operating manual 1_10, QCX operating manual 1.07.
import { KenwoodDriver } from './kenwood.js';

const VARIANTS = {
  qdx: {
    fromRadio: { 1: 'LSB', 2: 'USB', 3: 'USB' }, // firmware before 1_08 always answered 3
    toRadio: {},
  },
  qmx: {
    fromRadio: { 1: 'LSB', 2: 'USB', 3: 'CW', 5: 'AM', 6: 'DATA-U', 7: 'CW-R', 8: 'TUNE', 9: 'DATA-L' },
    toRadio: { LSB: '1', USB: '2', CW: '3', AM: '5' },
  },
  qcx: {
    fromRadio: { 3: 'CW' },
    toRadio: {},
  },
};

export class QrpLabsDriver extends KenwoodDriver {
  constructor(opts) {
    super(opts);
    const v = VARIANTS[this.model.variant];
    this.modeFrom = v.fromRadio;
    this.modeTo = v.toRadio;
    this.rxHz = null;
  }

  // VN; returns e.g. "VN1_04_004QMX" (QMX and QMX+ share firmware and CAT) or "VN1_10" (QDX);
  // the QCX rejects it.
  async identify() {
    let vn = null;
    try {
      vn = (await this.query('VN', 800)).slice(2);
    } catch (e) {
      if (e.fatal || !e.rejected) throw e;
    }
    if (vn == null) {
      await this.query('ID', 1000); // still prove the radio answers
      if (this.model.variant !== 'qcx') this.warnVariant('QCX (or a QDX with firmware before 1_05)');
      return 'QRP Labs (no VN; command)';
    }
    const fw = (/\d+_\d+(?:_\d+)?/.exec(vn)?.[0] || vn).replace(/_/g, '.');
    const isQmx = /QMX/i.test(vn);
    if ((isQmx ? 'qmx' : 'qdx') !== this.model.variant) this.warnVariant(isQmx ? 'QMX' : 'QDX');
    return `QRP Labs ${isQmx ? 'QMX' : 'QDX'}, firmware ${fw}`;
  }

  warnVariant(what) {
    this.log(`The radio looks like a ${what}, but ${this.model.name} is selected. Pick the matching model so modes are handled correctly.`, 'warn');
  }

  parseIF(f) {
    if (f.length < 33) return null;
    const hz = parseInt(f.slice(2, 13), 10);
    if (!Number.isFinite(hz)) return null;
    const tx = f[28] === '1';
    const split = f[32] === '1';
    if (!(tx && split)) this.rxHz = hz;
    return {
      hz: tx && split && this.rxHz != null ? this.rxHz : hz,
      mode: this.modeFrom[f[29]] || null,
      vfo: f[30] === '1' ? 'B' : 'A',
      tx,
    };
  }
}
