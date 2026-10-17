// Fully synthesised audio (no sample files): weapons, explosions, engine, siren, radio, weather.

// Gunshot recipes. crack = supersonic snap, body = muzzle blast colour, boom = low punch, tail = reverb send
const SHOTS = {
  pistol: { crack: 0.9, body: 0.75, bodyF: 1500, dur: 0.16, boom: 0.85, boomF: 150, tail: 0.5, mech: 'slide' },
  uzi: { crack: 0.6, body: 0.55, bodyF: 1900, dur: 0.08, boom: 0.5, boomF: 170, tail: 0.35 },
  shotgun: { crack: 1.0, body: 1.0, bodyF: 900, dur: 0.38, boom: 1.4, boomF: 95, tail: 0.9, mech: 'pump' },
  ak: { crack: 1.0, body: 0.85, bodyF: 1200, dur: 0.18, boom: 1.0, boomF: 120, tail: 0.65 },
  minigun: { crack: 0.5, body: 0.5, bodyF: 1400, dur: 0.06, boom: 0.45, boomF: 140, tail: 0.25 },
  rpg: { crack: 0.3, body: 0.9, bodyF: 500, dur: 0.6, boom: 1.0, boomF: 70, tail: 0.8, mech: 'whoosh' },
  cannon: { crack: 1.2, body: 1.3, bodyF: 400, dur: 0.9, boom: 2.0, boomF: 55, tail: 1.2 },
  mg: { crack: 0.8, body: 0.7, bodyF: 1300, dur: 0.12, boom: 0.8, boomF: 120, tail: 0.5 },
  cop: { crack: 0.8, body: 0.7, bodyF: 1600, dur: 0.15, boom: 0.75, boomF: 150, tail: 0.5 },
  grenade: { crack: 0, body: 0.12, bodyF: 1200, dur: 0.1, boom: 0, boomF: 100, tail: 0 },
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const STATIONS = [
  {
    name: 'REXT FM 101.5 — Synthwave',
    bpm: 108,
    prog: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
    bass: [45, 41, 36, 43],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.',
    arp: [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 0, 2, 1, 2], arpWave: 'square', arpOct: 12, pad: true,
  },
  {
    name: 'CHILLHOP 88.2 — Lo-fi',
    bpm: 82,
    prog: [[62, 65, 69, 72], [55, 59, 62, 65], [60, 64, 67, 71], [57, 60, 64, 67]],
    bass: [38, 43, 36, 45],
    kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    arp: [0, -1, 2, -1, 1, -1, 3, -1, 2, -1, 0, -1, 1, -1, 3, -1], arpWave: 'triangle', arpOct: 0, pad: false,
  },
];

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lx = 0; this.lz = 0; this.lyaw = 0;
    this.station = 0;
    this.radioOn = false;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    // master low-pass: wide open normally, slammed shut by nearby explosions (muffled hearing)
    this.deafen = ctx.createBiquadFilter();
    this.deafen.type = 'lowpass'; this.deafen.frequency.value = 20000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.25;
    this.master.connect(this.deafen).connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0.0; this.music.connect(this.master);

    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }

    // city reverb: decaying stereo noise with a few slap-back reflections off buildings
    const irLen = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const t = i / ctx.sampleRate;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2) * 0.55;
      }
      for (const [t, a] of [[0.045, 0.7], [0.11, 0.5], [0.19, 0.38], [0.31, 0.25]]) {
        const i0 = Math.floor((t + ch * 0.013) * ctx.sampleRate);
        for (let k = 0; k < 300; k++) data[i0 + k] += (Math.random() * 2 - 1) * a * (1 - k / 300);
      }
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 1;
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass'; rf.frequency.value = 3500;
    this.reverbIn.connect(rf).connect(this.reverb).connect(this.sfx);

    // soft clipper for meaty low end
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 3.5); }
    this.shaper.curve = curve;
    this.shaperOut = ctx.createGain();
    this.shaperOut.gain.value = 0.9;
    this.shaper.connect(this.shaperOut).connect(this.sfx);

    this.setupEngine();
    this.setupSiren();
    this.setupScreech();
    this.setupAmbient();
    this.setupRadio();
    this.setupHeli();
    this.setupRain();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  setListener(x, z, yaw) { this.lx = x; this.lz = z; this.lyaw = yaw; }

  spatial(p, ref = 14) {
    if (!p) return { g: 1, pan: 0, d: 0 };
    const dx = p.x - this.lx, dz = p.z - this.lz;
    const d = Math.hypot(dx, dz);
    const g = 1 / (1 + Math.pow(d / ref, 1.4));
    let pan = 0;
    if (d > 0.5) {
      const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw);
      pan = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) * 0.8;
    }
    return { g, pan, d };
  }

  out(pan, dest = this.sfx) {
    const ctx = this.ctx;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(dest);
      return p;
    }
    return dest;
  }

  noiseSrc(loop = false, brown = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = brown ? this.brownBuf : this.noiseBuf;
    s.loop = loop;
    return s;
  }

  /** filtered noise burst helper */
  burst(t, dest, { type = 'bandpass', f = 1000, q = 1, gain = 0.5, dur = 0.1, attack = 0.001, f2 = null }) {
    const ctx = this.ctx;
    const src = this.noiseSrc(), flt = ctx.createBiquadFilter(), env = ctx.createGain();
    flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(env).connect(dest);
    src.start(t, Math.random() * 1.5, dur + 0.05);
    return env;
  }

  // ------------------------------------------------------------ weapons
  shot(kind, pos, isPlayer = false) {
    if (!this.ctx) return;
    const R = SHOTS[kind] || SHOTS.pistol;
    const { g: g0, pan, d } = this.spatial(pos, 26);
    const g = isPlayer ? 1 : g0;
    if (g < 0.008) return;
    const ctx = this.ctx;
    // sound travels: distant shots arrive late
    const t = ctx.currentTime + Math.min(0.45, d / 343);
    const out = this.out(isPlayer ? 0 : pan);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(900, 16000 * Math.exp(-d / 70));
    lp.connect(out);

    // 1) supersonic crack
    if (R.crack) this.burst(t, lp, { type: 'highpass', f: 2500, q: 0.7, gain: R.crack * g, dur: 0.025 + R.dur * 0.08 });
    // 2) muzzle blast body
    const body = this.burst(t, lp, { type: 'bandpass', f: R.bodyF * 1.6, f2: R.bodyF * 0.35, q: 0.6, gain: R.body * g, dur: R.dur });
    // 3) low punch through the soft clipper
    if (R.boom) {
      const o = ctx.createOscillator(), og = ctx.createGain(), p = this.ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      o.type = 'sine';
      o.frequency.setValueAtTime(R.boomF * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(R.boomF * 0.3, t + 0.16 + R.dur * 0.3);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(R.boom * g * 0.9, t + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.22 + R.dur * 0.4);
      o.connect(og);
      if (p) { p.pan.value = isPlayer ? 0 : pan; og.connect(p).connect(this.shaper); } else og.connect(this.shaper);
      o.start(t); o.stop(t + 0.3 + R.dur);
    }
    // 4) echo off the buildings - louder share of the sound the further away it is
    if (R.tail) {
      const send = ctx.createGain();
      send.gain.value = R.tail * Math.min(1, (isPlayer ? 0.55 : 0.45 + d / 120)) * Math.max(g, 0.15);
      body.connect(send).connect(this.reverbIn);
    }
    // mechanical afters
    if (R.mech === 'pump' && (isPlayer || d < 25)) {
      this.burst(t + 0.32, lp, { type: 'bandpass', f: 2200, q: 2, gain: 0.25 * g, dur: 0.05 });
      this.burst(t + 0.44, lp, { type: 'bandpass', f: 1600, q: 2, gain: 0.3 * g, dur: 0.06 });
    } else if (R.mech === 'slide' && isPlayer) {
      this.burst(t + 0.03, lp, { type: 'bandpass', f: 3800, q: 3, gain: 0.08, dur: 0.03 });
    } else if (R.mech === 'whoosh') this.whoosh(pos);
  }

  whoosh(pos) {
    const { g, pan } = this.spatial(pos);
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSrc();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(2500, t + 0.8);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5 * g, t + 0.1);
    env.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    src.connect(f).connect(env).connect(this.out(pan));
    src.start(t, Math.random(), 1.1);
  }

  /** a bullet passing close to your head */
  whiz(pos) {
    if (!this.ctx) return;
    const { pan } = this.spatial(pos);
    const t = this.ctx.currentTime;
    const out = this.out(pan);
    this.burst(t, out, { type: 'bandpass', f: 5200, f2: 1400, q: 4, gain: 0.35, dur: 0.14, attack: 0.02 });
    this.burst(t, out, { type: 'highpass', f: 3000, q: 0.7, gain: 0.25, dur: 0.02 });
  }

  /** bullet impacts on surfaces */
  impact(pos, surface = 'concrete') {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos, 10);
    if (g < 0.03) return;
    const t = this.ctx.currentTime, out = this.out(pan);
    if (surface === 'metal') this.ping(pos);
    else if (surface === 'flesh') {
      this.burst(t, out, { type: 'lowpass', f: 700, q: 1, gain: 0.55 * g, dur: 0.09 });
      this.burst(t, out, { type: 'bandpass', f: 1800, q: 1.5, gain: 0.15 * g, dur: 0.04 });
    } else if (surface === 'glass') {
      this.burst(t, out, { type: 'highpass', f: 4000, q: 0.7, gain: 0.35 * g, dur: 0.25 });
      for (let i = 0; i < 4; i++) this.tone([2500 + Math.random() * 3000], 0.08, 'triangle', 0.04 * g, 0, t + i * 0.03 + Math.random() * 0.05, pan);
    } else {
      this.burst(t, out, { type: 'bandpass', f: 2600, q: 1.2, gain: 0.3 * g, dur: 0.035 });
      this.burst(t + 0.004, out, { type: 'lowpass', f: 500, q: 1, gain: 0.2 * g, dur: 0.06 });
      if (Math.random() < 0.15) this.ricochet(pos);
    }
  }

  ricochet(pos) {
    const { g, pan } = this.spatial(pos);
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine';
    const f0 = 2800 + Math.random() * 2000;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.35);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.09 * g, t + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(og).connect(this.out(pan));
    o.start(t); o.stop(t + 0.36);
  }

  hitmarker(kill = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (kill) {
      this.burst(t, this.sfx, { type: 'lowpass', f: 400, gain: 0.5, dur: 0.12 });
      this.tone([880, 1320], 0.09, 'triangle', 0.09, 0.05);
    } else this.tone([1900], 0.035, 'square', 0.045);
  }

  tink(pos, heavy = false) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos, 4);
    if (g < 0.05) return;
    this.tone([heavy ? 900 + Math.random() * 200 : 3800 + Math.random() * 1600], heavy ? 0.06 : 0.09, heavy ? 'sine' : 'triangle', 0.05 * g, 0, this.ctx.currentTime, pan);
  }

  reloadSeq(dur) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(t + 0.05, this.sfx, { type: 'bandpass', f: 1800, q: 3, gain: 0.2, dur: 0.05 });           // mag out
    this.burst(t + dur * 0.55, this.sfx, { type: 'bandpass', f: 1200, q: 2, gain: 0.3, dur: 0.06 });   // mag in
    this.burst(t + dur * 0.82, this.sfx, { type: 'bandpass', f: 2600, q: 3, gain: 0.22, dur: 0.04 });  // rack
    this.burst(t + dur * 0.9, this.sfx, { type: 'bandpass', f: 2000, q: 3, gain: 0.25, dur: 0.05 });
  }

  /** muffled hearing + ringing after a close explosion */
  concussion(strength) {
    if (!this.ctx || strength <= 0.05) return;
    const t = this.ctx.currentTime;
    const f = this.deafen.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(250, 2500 * (1 - strength)), t);
    f.exponentialRampToValueAtTime(20000, t + 1.5 + strength * 2.5);
    const o = this.ctx.createOscillator(), og = this.ctx.createGain();
    o.frequency.value = 3400 + Math.random() * 400;
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.05 * strength, t + 0.05);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 2.5 + strength * 2);
    o.connect(og).connect(this.ctx.destination);
    o.start(t); o.stop(t + 5);
  }

  explosion(pos, big = 1) {
    if (!this.ctx) return;
    const { g, pan, d } = this.spatial(pos, 50);
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.min(0.6, d / 343);
    const out = this.out(pan * 0.6);
    const src = this.noiseSrc(false, false);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.max(600, 3000 * Math.exp(-d / 150)), t);
    f.frequency.exponentialRampToValueAtTime(120, t + 1.8);
    const env = ctx.createGain();
    env.gain.setValueAtTime(1.3 * g * big, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    src.connect(f).connect(env).connect(out);
    src.start(t, 0, 2.3);
    const send = ctx.createGain(); send.gain.value = 0.9 * Math.max(g, 0.2) * big;
    env.connect(send).connect(this.reverbIn);
    const rb = this.noiseSrc(false, true), rg = ctx.createGain();
    rg.gain.setValueAtTime(1.6 * g * big, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 2.8);
    rb.connect(rg).connect(out);
    rb.start(t, 0, 2.9);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(20, t + 0.8);
    og.gain.setValueAtTime(1.6 * g * big, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    o.connect(og).connect(this.shaper);
    o.start(t); o.stop(t + 1.1);
    // debris pattering down
    for (let i = 0; i < 6; i++) this.burst(t + 0.5 + Math.random() * 1.2, out, { type: 'bandpass', f: 1500 + Math.random() * 2000, q: 2, gain: 0.08 * g, dur: 0.04 });
  }

  thud(pos, strength = 1, freq = 140) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos);
    if (g < 0.02) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this.out(pan);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    og.gain.setValueAtTime(0.7 * g * strength, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(og).connect(out);
    o.start(t); o.stop(t + 0.2);
    this.burst(t, out, { type: 'lowpass', f: 900, gain: 0.5 * g * strength, dur: 0.12 });
  }

  punch(pos, strength = 1) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos);
    const t = this.ctx.currentTime, out = this.out(pan);
    this.burst(t, out, { type: 'bandpass', f: 1400, q: 0.8, gain: 0.6 * g * strength, dur: 0.05 });
    this.thud(pos, strength * 1.2, 120);
  }

  crash(pos, strength) {
    if (!this.ctx) return;
    const s = Math.min(1.5, strength);
    this.thud(pos, s, 90);
    const { g, pan } = this.spatial(pos);
    const t = this.ctx.currentTime;
    this.burst(t, this.out(pan), { type: 'bandpass', f: 2500, q: 0.8, gain: 0.6 * g * s, dur: 0.35 });
    if (s > 0.7) this.impact(pos, 'glass');
  }

  clang(pos, strength = 1) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos);
    if (g < 0.03) return;
    const t = this.ctx.currentTime;
    for (const fr of [420, 690, 1130]) this.tone([fr * (0.9 + Math.random() * 0.2)], 0.4, 'triangle', 0.06 * g * strength, 0, t, pan);
    this.burst(t, this.out(pan), { type: 'bandpass', f: 1800, q: 1, gain: 0.3 * g * strength, dur: 0.08 });
  }

  ping(pos) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos);
    if (g < 0.03) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1800 + Math.random() * 1500, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.1);
    og.gain.setValueAtTime(0.15 * g, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(og).connect(this.out(pan));
    o.start(t); o.stop(t + 0.13);
  }

  tone(freqs, dur = 0.12, type = 'sine', vol = 0.25, gap = 0.08, start = null, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const out = pan ? this.out(pan) : this.sfx;
    freqs.forEach((fr, i) => {
      const t = (start ?? ctx.currentTime) + i * gap;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = fr;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + dur + 0.02);
    });
  }

  pickup() { this.tone([660, 880, 1320], 0.14, 'triangle', 0.22, 0.07); }
  cheat() { this.tone([523, 659, 784, 1047], 0.18, 'square', 0.12, 0.08); }
  click() { this.tone([2200], 0.03, 'square', 0.08); }
  reload(dur = 1.2) { this.reloadSeq(dur); }
  star() { this.tone([880, 660], 0.15, 'square', 0.1, 0.1); }
  buy() { this.tone([1046, 1318], 0.12, 'sine', 0.2, 0.09); }
  hurt() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burst(t, this.sfx, { type: 'lowpass', f: 500, gain: 0.5, dur: 0.15 });
  }
  heartbeat() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const dt of [0, 0.22]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.frequency.setValueAtTime(70, t + dt); o.frequency.exponentialRampToValueAtTime(40, t + dt + 0.12);
      g.gain.setValueAtTime(0.0001, t + dt); g.gain.exponentialRampToValueAtTime(0.35, t + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.15);
      o.connect(g).connect(this.sfx); o.start(t + dt); o.stop(t + dt + 0.2);
    }
  }
  wasted() { this.tone([392, 370, 349, 330, 311, 294], 0.5, 'sawtooth', 0.12, 0.28); }
  bark(pos) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos, 10);
    if (g < 0.04) return;
    const t = this.ctx.currentTime;
    for (const dt of [0, 0.18]) {
      const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), og = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(520, t + dt); o.frequency.exponentialRampToValueAtTime(260, t + dt + 0.09);
      f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 2;
      og.gain.setValueAtTime(0.0001, t + dt); og.gain.exponentialRampToValueAtTime(0.25 * g, t + dt + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.1);
      o.connect(f).connect(og).connect(this.out(pan)); o.start(t + dt); o.stop(t + dt + 0.12);
    }
  }

  horn(pos, dur = 0.4) {
    if (!this.ctx) return;
    const { g, pan } = this.spatial(pos);
    if (g < 0.03) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this.out(pan);
    for (const fr of [392, 494]) {
      const o = ctx.createOscillator(), og = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'square'; o.frequency.value = fr;
      f.type = 'lowpass'; f.frequency.value = 1500;
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.12 * g, t + 0.02);
      og.gain.setValueAtTime(0.12 * g, t + dur);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
      o.connect(f).connect(og).connect(out);
      o.start(t); o.stop(t + dur + 0.06);
    }
  }

  thunder(dist = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + dist * 1.5;
    const src = this.noiseSrc(false, true), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 300 + (1 - dist) * 500;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1.6 * (1.2 - dist * 0.6), t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, 0, 4.1);
  }

  // ------------------------------------------------------------ loops
  setupEngine() {
    const ctx = this.ctx;
    this.eng = { gain: ctx.createGain(), f: ctx.createBiquadFilter(), o1: ctx.createOscillator(), o2: ctx.createOscillator(), o3: ctx.createOscillator() };
    const e = this.eng;
    e.gain.gain.value = 0;
    e.f.type = 'lowpass'; e.f.frequency.value = 500; e.f.Q.value = 2;
    e.o1.type = 'sawtooth'; e.o2.type = 'sawtooth'; e.o3.type = 'square';
    e.o2.detune.value = 8;
    for (const o of [e.o1, e.o2, e.o3]) { o.connect(e.f); o.start(); }
    e.f.connect(e.gain).connect(this.sfx);
  }

  updateEngine(on, rpm, throttle, heavy = false) {
    if (!this.ctx) return;
    const e = this.eng, t = this.ctx.currentTime;
    const base = heavy ? 18 + rpm * 40 : 32 + rpm * 110;
    e.o1.frequency.setTargetAtTime(base, t, 0.05);
    e.o2.frequency.setTargetAtTime(base * 1.005, t, 0.05);
    e.o3.frequency.setTargetAtTime(base * 0.5, t, 0.05);
    e.f.frequency.setTargetAtTime((heavy ? 200 : 300) + rpm * 1200 + throttle * 600, t, 0.05);
    e.gain.gain.setTargetAtTime(on ? (heavy ? 0.16 : 0.07) + throttle * 0.06 : 0, t, 0.1);
  }

  setupSiren() {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = 950;
    lfo.type = 'sine'; lfo.frequency.value = 0.45;
    lg.gain.value = 380;
    lfo.connect(lg).connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 2200;
    g.gain.value = 0;
    o.connect(f).connect(g).connect(this.sfx);
    o.start(); lfo.start();
    this.siren = { g, lfo };
  }

  updateSiren(vol) {
    if (!this.ctx) return;
    this.siren.g.gain.setTargetAtTime(vol * 0.06, this.ctx.currentTime, 0.2);
  }

  setupScreech() {
    const ctx = this.ctx;
    const src = this.noiseSrc(true), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 6;
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
    this.screech = g;
  }

  updateScreech(a) {
    if (!this.ctx) return;
    this.screech.gain.setTargetAtTime(Math.min(1, a) * 0.35, this.ctx.currentTime, 0.06);
  }

  setupAmbient() {
    const ctx = this.ctx;
    const src = this.noiseSrc(true, true), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 500;
    g.gain.value = 0.05;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
    this.ambient = g;
  }

  setupHeli() {
    const ctx = this.ctx;
    const src = this.noiseSrc(true, true), f = ctx.createBiquadFilter(), am = ctx.createGain(), g = ctx.createGain();
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 420;
    lfo.type = 'square'; lfo.frequency.value = 11;
    depth.gain.value = 0.5; am.gain.value = 0.5;
    lfo.connect(depth).connect(am.gain);
    g.gain.value = 0;
    src.connect(f).connect(am).connect(g).connect(this.sfx);
    src.start(); lfo.start();
    this.heliGain = g;
  }

  updateHeli(vol) {
    if (!this.ctx) return;
    this.heliGain.gain.setTargetAtTime(vol * 0.9, this.ctx.currentTime, 0.2);
  }

  setupRain() {
    const ctx = this.ctx;
    const src = this.noiseSrc(true), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'highpass'; f.frequency.value = 900;
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
    this.rainGain = g;
  }

  updateRain(v) {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(v * 0.12, this.ctx.currentTime, 0.5);
  }

  // ------------------------------------------------------------ radio
  setupRadio() {
    this.step = 0;
    this.nextNote = 0;
    this.radioTimer = setInterval(() => this.schedule(), 25);
  }

  nextStation() {
    this.station = this.station + 1 >= STATIONS.length ? -1 : this.station + 1;
    this.step = 0;
    if (this.ctx) this.nextNote = this.ctx.currentTime + 0.05;
    this.setRadio(this.radioOn);
    return this.stationName();
  }

  stationName() { return this.station < 0 ? 'Radio off' : STATIONS[this.station].name; }

  setRadio(on) {
    if (!this.ctx) return;
    this.radioOn = on;
    this.music.gain.setTargetAtTime(on && this.station >= 0 ? 0.32 : 0, this.ctx.currentTime, 0.3);
    if (on && this.nextNote < this.ctx.currentTime) this.nextNote = this.ctx.currentTime + 0.05;
  }

  schedule() {
    if (!this.ctx || !this.radioOn || this.station < 0 || this.ctx.state !== 'running') return;
    const S = STATIONS[this.station];
    const spb = 60 / S.bpm / 4;
    while (this.nextNote < this.ctx.currentTime + 0.15) {
      this.playStep(S, this.step, this.nextNote, spb);
      this.nextNote += spb * (S.arpWave === 'triangle' && this.step % 2 === 0 ? 1.12 : S.arpWave === 'triangle' ? 0.88 : 1);
      this.step = (this.step + 1) % 64;
    }
  }

  playStep(S, step, t, spb) {
    const ctx = this.ctx, out = this.music;
    const s16 = step % 16, bar = Math.floor(step / 16) % 4;
    const chord = S.prog[bar];
    if (S.kick[s16] === 'x') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.26);
    }
    if (S.snare[s16] === 'x') {
      const n = this.noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'highpass'; f.frequency.value = 1200;
      g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      n.connect(f).connect(g).connect(out); n.start(t, Math.random(), 0.2);
    }
    if (S.hat[s16] === 'x') {
      const n = this.noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'highpass'; f.frequency.value = 7000;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      n.connect(f).connect(g).connect(out); n.start(t, Math.random(), 0.06);
    }
    if (s16 % 2 === 0) {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = mtof(S.bass[bar] + (s16 % 4 === 2 && S.pad ? 12 : 0));
      f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(200, t + spb * 2);
      g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + spb * 1.9);
      o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + spb * 2);
    }
    const ai = S.arp[s16];
    if (ai >= 0) {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = S.arpWave;
      o.frequency.value = mtof(chord[ai % chord.length] + S.arpOct);
      f.type = 'lowpass'; f.frequency.value = S.pad ? 2200 : 1400;
      const len = S.pad ? spb * 0.9 : spb * 1.8;
      g.gain.setValueAtTime(S.pad ? 0.06 : 0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + len + 0.01);
    }
    if (S.pad && s16 === 0) {
      for (const m of chord) {
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = (Math.random() - 0.5) * 14;
        f.type = 'lowpass'; f.frequency.value = 900;
        const L = spb * 16;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.4);
        g.gain.setValueAtTime(0.035, t + L - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + L);
        o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + L + 0.01);
      }
    }
  }
}
