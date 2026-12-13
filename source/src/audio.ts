// Sound: synthesised Web Audio effects, plus the embedded audio bank (recorded effects from
// Pixabay, Rivet + helmet computer voices and music from ElevenLabs via Higgsfield).
// Recorded clips are decoded lazily; everything falls back to the synth when a clip isn't ready.
import bank from 'audio-bank';

type Group = 'music' | 'voice' | 'sfx';
type Who = 'rivet' | 'computer';
interface V3 { x: number; y: number; z: number }
interface PlayOpts { vol?: number; rate?: number; pan?: number; rev?: number; when?: number; dest?: AudioNode; lp?: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
interface Track { key: string; g: GainNode; srcs: { s: AudioBufferSourceNode; g: GainNode }[]; timer: number; loop: boolean }
interface Engine {
  mainKey: string; bootsKey: string | null; heavy: boolean;
  main: AudioBufferSourceNode | null; boots: AudioBufferSourceNode | null; wind: AudioBufferSourceNode | null;
  mainG: GainNode; bootsG: GainNode; windG: GainNode; windF: BiquadFilterNode; windP: StereoPannerNode | null;
  sub: OscillatorNode | null; subG: GainNode;
}

class Sfx {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.8;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = (window.AudioContext || (window as any).webkitAudioContext);
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    // gentle limiter so voices + fanfare + explosions never clip
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.knee.value = 8; lim.ratio.value = 6; lim.attack.value = 0.004; lim.release.value = 0.2;
    this.master.connect(lim).connect(ctx.destination);
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 2048; this.master.connect(this.meter);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }
    // hangar reverb: decaying noise impulse
    const rl = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const c = ir.getChannelData(ch); for (let i = 0; i < rl; i++) c[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 3.2); }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.reverb.connect(wet).connect(this.master);
    // music: track gains -> duck (voices) -> level (mission build-up) -> filter -> master
    this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 20000; this.musicFilter.Q.value = 0.5;
    this.musicLevelG = ctx.createGain(); this.musicDuck = ctx.createGain(); this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.85;
    this.musicBus.connect(this.musicDuck).connect(this.musicLevelG).connect(this.musicFilter).connect(this.master);
    this.voiceBus = ctx.createGain(); this.voiceBus.gain.value = 1.15; this.voiceBus.connect(this.master);
    const vs = ctx.createGain(); vs.gain.value = 0.25; this.voiceBus.connect(vs).connect(this.reverb);
    this.voiceRev = vs;
    if (this.wantMusic) { const k = this.wantMusic; this.wantMusic = null; this.music(k.key, k.o); }
    void this.preload();
  }
  // ================================================================= audio bank
  private meter: AnalyserNode | null = null;
  /** RMS of what's coming out of the speakers right now (tests). */
  level() { if (!this.meter) return 0; const a = new Float32Array(this.meter.fftSize); this.meter.getFloatTimeDomainData(a); let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length); }
  musicOn = true;
  voicesOn = true;
  private musicBus!: GainNode; private musicDuck!: GainNode; private musicLevelG!: GainNode; private musicFilter!: BiquadFilterNode;
  private voiceBus!: GainNode; private voiceRev!: GainNode;
  private bufs = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private wantMusic: { key: string | null; o: { loop?: boolean; fade?: number; vol?: number } } | null = null;

  has(group: Group, key: string) { return !!(bank as any)[group][key]; }
  private decode(group: Group, key: string): Promise<AudioBuffer | null> {
    const id = group + '/' + key;
    const hit = this.bufs.get(id); if (hit) return Promise.resolve(hit);
    const p0 = this.loading.get(id); if (p0) return p0;
    const b64 = (bank as any)[group][key] as string | undefined;
    const ctx = this.ctx;
    if (!b64 || !ctx) return Promise.resolve(null);
    const p = new Promise<AudioBuffer | null>((res) => {
      let done = false;
      const ok = (b: AudioBuffer) => { if (done) return; done = true; this.bufs.set(id, b); this.loading.delete(id); res(b); };
      const bad = () => { if (done) return; done = true; this.loading.delete(id); res(null); };
      try {
        const bin = atob(b64); const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const r = ctx.decodeAudioData(u.buffer, ok, bad) as unknown as Promise<AudioBuffer> | undefined;
        if (r && typeof r.then === 'function') r.then(ok, bad);
      } catch { bad(); }
    });
    this.loading.set(id, p);
    return p;
  }
  /** A decoded clip right now, or null (and start decoding it). */
  private buf(group: Group, key: string) {
    const b = this.bufs.get(group + '/' + key);
    if (!b) void this.decode(group, key);
    return b || null;
  }
  private async preload() {
    for (const k of Object.keys(bank.sfx)) await this.decode('sfx', k);
    for (const k of Object.keys(bank.voice)) await this.decode('voice', k);
  }
  /** Bank status for tests. */
  get bankInfo() { return { decoded: this.bufs.size, music: Object.keys(bank.music), voice: Object.keys(bank.voice).length, sfx: Object.keys(bank.sfx).length, playing: this.track?.key || null }; }

  /** Play a recorded effect. Returns false when the clip isn't decoded yet. */
  play(key: string, o: PlayOpts = {}) {
    const ctx = this.ctx; if (!ctx) return false;
    const b = this.buf('sfx', key); if (!b) return false;
    const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain(); g.gain.value = o.vol ?? 1;
    let n: AudioNode = s.connect(g);
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; n = n.connect(f); }
    if (o.pan && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = clamp(o.pan, -1, 1); n = n.connect(pn); }
    n.connect(o.dest || this.out(o.rev || 0));
    s.start(o.when ?? ctx.currentTime);
    return s;
  }
  playAny(keys: string[], o: PlayOpts = {}) { return this.play(pick(keys), o); }

  // ---- 3D: the listener follows the flight camera; sources pan, fade, muffle and Doppler-shift
  private lis = { p: { x: 0, y: 0, z: 0 }, r: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } };
  setListener(p: V3, right: V3, vel: V3) {
    const l = this.lis; l.p.x = p.x; l.p.y = p.y; l.p.z = p.z; l.r.x = right.x; l.r.y = right.y; l.r.z = right.z; l.v.x = vel.x; l.v.y = vel.y; l.v.z = vel.z;
  }
  /** Positional one-shot. ref = distance where it plays at full volume. */
  at(key: string, pos: V3, o: { vol?: number; ref?: number; max?: number; rate?: number; vel?: V3 } = {}) {
    const l = this.lis;
    const dx = pos.x - l.p.x, dy = pos.y - l.p.y, dz = pos.z - l.p.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    if (d > (o.max ?? 600)) return false;
    const ux = dx / d, uy = dy / d, uz = dz / d;
    const ref = o.ref ?? 25;
    const vol = (o.vol ?? 1) * Math.min(1, ref / Math.max(ref, d)) ** 0.9;
    const pan = (ux * l.r.x + uy * l.r.y + uz * l.r.z) * 0.85;
    // Doppler: listener moving toward the source raises pitch, source moving away lowers it
    const vl = l.v.x * ux + l.v.y * uy + l.v.z * uz;
    const vs = o.vel ? o.vel.x * ux + o.vel.y * uy + o.vel.z * uz : 0;
    const dop = clamp((343 + vl) / (343 + vs), 0.6, 1.6);
    return this.play(key, { vol, pan, rate: (o.rate ?? 1) * dop, lp: 18000 / (1 + d / 120) });
  }
  /** Stereo whoosh as something rushes past on one side (side -1 left, +1 right); pitch drops as it passes. */
  flyby(side: number, speed01: number) {
    const s = this.play('whoosh2', { vol: 0.3 + speed01 * 0.5, pan: clamp(side, -1, 1) * 0.9, rate: 1.2 + speed01 * 0.25 });
    if (s && this.ctx) { const t = this.ctx.currentTime; s.playbackRate.setValueAtTime(1.2 + speed01 * 0.25, t); s.playbackRate.linearRampToValueAtTime(0.78, t + 0.9); }
  }

  // ---- music: decoded on demand (they are big), crossfaded loops, ducked under voices
  private track: Track | null = null;
  private musicKey: string | null = null;
  private musicOpts: { loop?: boolean; fade?: number; vol?: number } = {};
  private musicTok = 0;
  music(key: string | null, o: { loop?: boolean; fade?: number; vol?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) { this.wantMusic = { key, o }; return; }
    if (this.musicKey === key && (this.track || !this.musicOn)) { if (this.track && o.vol !== undefined) this.track.g.gain.setTargetAtTime(o.vol, ctx.currentTime, 0.4); return; }
    this.musicKey = key; this.musicOpts = o;
    const fade = o.fade ?? 1.2;
    const tok = ++this.musicTok;
    if (this.track) {
      const tr = this.track; this.track = null;
      clearTimeout(tr.timer);
      tr.g.gain.cancelScheduledValues(ctx.currentTime); tr.g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
      setTimeout(() => { for (const x of tr.srcs) { try { x.s.stop(); } catch { /* */ } } tr.g.disconnect(); }, fade * 1000 + 300);
    }
    if (!key || !this.musicOn) return;
    void this.decode('music', key).then((b) => {
      if (!b || tok !== this.musicTok || !this.ctx) return;
      // keep at most the two most recent songs decoded (each is ~30 MB of samples)
      for (const id of [...this.bufs.keys()]) if (id.startsWith('music/') && id !== 'music/' + key && id !== this.lastSong) this.bufs.delete(id);
      this.lastSong = 'music/' + key;
      const g = this.ctx.createGain(); g.gain.value = o.vol ?? 1; g.connect(this.musicBus);
      const tr: Track = { key, g, srcs: [], timer: 0, loop: o.loop !== false };
      this.track = tr;
      this.startSong(tr, b, fade);
    });
  }
  private lastSong = '';
  private startSong(tr: Track, b: AudioBuffer, fadeIn: number) {
    const ctx = this.ctx!; const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = b;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + Math.max(0.05, fadeIn));
    s.connect(g).connect(tr.g); s.start(t);
    const prev = tr.srcs[tr.srcs.length - 1];
    tr.srcs.push({ s, g });
    if (prev) { prev.g.gain.setValueAtTime(1, t); prev.g.gain.linearRampToValueAtTime(0.0001, t + fadeIn); setTimeout(() => { try { prev.s.stop(); } catch { /* */ } tr.srcs.splice(tr.srcs.indexOf(prev), 1); }, fadeIn * 1000 + 200); }
    // crossfade into the next pass a few seconds before the end (songs end with a tail)
    const XF = 4;
    if (tr.loop) tr.timer = window.setTimeout(() => { if (this.track === tr) this.startSong(tr, b, XF); }, Math.max(5, b.duration - XF - 0.5) * 1000);
  }
  /** 0..1: how built-up the mission music is (filter opens, level rises). */
  musicLevel(v: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime; v = clamp(v, 0, 1);
    this.musicFilter.frequency.setTargetAtTime(500 * Math.pow(40, v), t, 0.6);
    this.musicLevelG.gain.setTargetAtTime(0.7 + 0.3 * v, t, 0.6);
  }
  setMusicOn(on: boolean) {
    this.musicOn = on;
    const k = this.musicKey;
    if (!on) { const o = this.musicOpts; this.music(null); this.musicKey = k; this.musicOpts = o; }
    else if (k && !this.track) { this.musicKey = null; this.music(k, this.musicOpts); }
  }

  // ---- voices: Rivet (cheerful, a bit robotic) and the helmet computer (radio-filtered, calm)
  private vc: Record<Who, { cur: AudioBufferSourceNode | null; queue: string[] }> = { rivet: { cur: null, queue: [] }, computer: { cur: null, queue: [] } };
  /** Reverb on voices (hangar on, open sky off). */
  voiceRoom(v: number) { if (this.ctx) this.voiceRev.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2); }
  /** Say a voice line (r_* Rivet, c_* helmet computer). Computer lines queue unless interrupt. */
  /** recorded lines that still say the old name (SKYFORGE); kept silent until they are recorded again */
  private oldName = new Set(['r_mk1', 'r_full', 'c_os']);
  speak(key: string, interrupt = false) {
    if (this.oldName.has(key)) { if (key === 'r_full') key = 'r_got'; else return; }
    if (!this.ctx || !this.voicesOn || !this.has('voice', key)) return;
    const who: Who = key.startsWith('c_') ? 'computer' : 'rivet';
    const ch = this.vc[who];
    if (who === 'rivet' || interrupt) { ch.queue = []; if (ch.cur) { const c = ch.cur; ch.cur = null; c.onended = null; try { c.stop(); } catch { /* */ } } }
    else if (ch.cur) { ch.queue = [...ch.queue.slice(-1), key]; return; }
    const b = this.buf('voice', key);
    if (b) this.voice(b, who); else void this.decode('voice', key).then((x) => { if (x) this.voice(x, who); });
  }
  private voice(b: AudioBuffer, who: Who) {
    const ctx = this.ctx!; const t = ctx.currentTime; const ch = this.vc[who];
    const s = ctx.createBufferSource(); s.buffer = b;
    const g = ctx.createGain(); g.connect(this.voiceBus);
    if (who === 'rivet') {
      s.playbackRate.value = 1.03;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
      s.connect(hp).connect(g);
      // light flanger for a friendly robot shimmer
      const d = ctx.createDelay(0.05); d.delayTime.value = 0.009;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.9; const lg = ctx.createGain(); lg.gain.value = 0.0025;
      lfo.connect(lg).connect(d.delayTime); lfo.start(t); lfo.stop(t + b.duration + 0.5);
      const wet = ctx.createGain(); wet.gain.value = 0.4; hp.connect(d).connect(wet).connect(g);
      g.gain.value = 0.95;
    } else {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2400; pk.gain.value = 5; pk.Q.value = 0.8;
      s.connect(hp).connect(lp).connect(pk).connect(g);
      const d = ctx.createDelay(0.2); d.delayTime.value = 0.075; const fb = ctx.createGain(); fb.gain.value = 0.22;
      pk.connect(d); d.connect(fb).connect(d); d.connect(g);
      g.gain.value = 0.9;
      this.tone('sine', 1900, 1900, t, 0.002, 0.035, 0.05, this.voiceBus);
      this.tone('sine', 1400, 1400, t + b.duration + 0.05, 0.002, 0.03, 0.05, this.voiceBus);
    }
    s.start(t + (who === 'computer' ? 0.06 : 0));
    ch.cur = s;
    this.musicDuck.gain.setTargetAtTime(0.42, t, 0.08);
    s.onended = () => {
      if (ch.cur === s) ch.cur = null;
      if (!this.vc.rivet.cur && !this.vc.computer.cur && this.ctx) this.musicDuck.gain.setTargetAtTime(1, this.ctx.currentTime, 0.35);
      const next = ch.queue.shift(); if (next) this.speak(next);
    };
  }
  /** Stop all voices (skipping a scene). */
  hush() {
    for (const ch of Object.values(this.vc)) { ch.queue = []; if (ch.cur) { const c = ch.cur; ch.cur = null; c.onended = null; try { c.stop(); } catch { /* */ } } }
    if (this.ctx) this.musicDuck.gain.setTargetAtTime(1, this.ctx.currentTime, 0.3);
  }
  get speaking() { return !!(this.vc.rivet.cur || this.vc.computer.cur); }
  get rivetSpeaking() { return !!this.vc.rivet.cur; }

  // ---- looping beds (waves, traffic, hangar hum, rain)
  private amb = new Map<string, { s: AudioBufferSourceNode | null; g: GainNode }>();
  private loopSrc(key: string, rate = 1) {
    const ctx = this.ctx!; const b = this.buf('sfx', key); if (!b) return null;
    const m = bank.meta[key] || {}; const pad = (m.pad || 0) / 2;
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate;
    if (m.loop) { s.loopStart = pad; s.loopEnd = pad + m.loop; }
    s.start(ctx.currentTime, pad + Math.random() * (m.loop || 1) * 0.9);
    return s;
  }
  ambience(key: string, level: number, vol = 1) {
    const ctx = this.ctx; if (!ctx) return;
    let a = this.amb.get(key);
    if (!a) { if (level <= 0.001) return; const g = ctx.createGain(); g.gain.value = 0; g.connect(this.master); a = { s: null, g }; this.amb.set(key, a); }
    if (!a.s && level > 0.001) { a.s = this.loopSrc(key); if (a.s) a.s.connect(a.g); }
    a.g.gain.setTargetAtTime(clamp(level, 0, 1) * vol, ctx.currentTime, 0.5);
  }
  ambienceOff() { for (const k of this.amb.keys()) this.ambience(k, 0); this.cityBed(0, 0); this.waterfall(0); }

  // ---- the Palm Cove waterfall: a synthesised roar (deep rumble + white-water hiss), level 0..1
  private fall: { g: GainNode } | null = null;
  waterfall(level: number) {
    const ctx = this.ctx; if (!ctx) return;
    if (!this.fall) {
      if (level < 0.01) return;
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.master);
      const a = this.noiseSrc(true), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.4;
      const ag = ctx.createGain(); ag.gain.value = 1.1; a.connect(lp).connect(ag).connect(g); a.start();
      const b = this.noiseSrc(true), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.5;
      const bg = ctx.createGain(); bg.gain.value = 0.35; b.connect(bp).connect(bg).connect(g); b.start(ctx.currentTime, 0.37);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23; const lg = ctx.createGain(); lg.gain.value = 0.12; lfo.connect(lg).connect(ag.gain); lfo.start();
      this.fall = { g };
    }
    this.fall.g.gain.setTargetAtTime(clamp(level, 0, 1) * 0.5, ctx.currentTime, 0.4);
  }

  // ---- city sounds (Version 14), all synthesised: crowd murmur, the fountain, car horns, buses, pigeons
  private city: { fG: GainNode; cG: GainNode; voices: { f1: BiquadFilterNode; f2: BiquadFilterNode; g: GainNode; next: number }[] } | null = null;
  /** levels 0..1 for the plaza fountain splash and people chattering nearby; call every frame */
  cityBed(fountain: number, chatter: number) {
    const ctx = this.ctx; if (!ctx) return;
    if (!this.city) {
      if (fountain < 0.01 && chatter < 0.01) return;
      const fG = ctx.createGain(); fG.gain.value = 0; fG.connect(this.master);
      const fn = this.noiseSrc(true); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 2600; bp.gain.value = 6;
      fn.connect(hp).connect(bp).connect(fG); fn.start();
      // a wobble so the water splashes rather than hisses
      const lfo = ctx.createOscillator(); lfo.frequency.value = 7.3; const lg = ctx.createGain(); lg.gain.value = 1400; lfo.connect(lg).connect(bp.frequency); lfo.start();
      const cG = ctx.createGain(); cG.gain.value = 0; cG.connect(this.out(0.25));
      const voices = [];
      for (let i = 0; i < 6; i++) {
        const n = this.noiseSrc(true);
        const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 7; f1.frequency.value = 500;
        const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 9; f2.frequency.value = 1500;
        const g = ctx.createGain(); g.gain.value = 0;
        const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        n.connect(f1).connect(g); n.connect(f2).connect(g);
        if (pn) { pn.pan.value = (i / 5 - 0.5) * 1.4; g.connect(pn).connect(cG); } else g.connect(cG);
        n.start(ctx.currentTime, Math.random() * 2);
        voices.push({ f1, f2, g, next: 0 });
      }
      this.city = { fG, cG, voices };
    }
    const c = this.city, t = ctx.currentTime;
    c.fG.gain.setTargetAtTime(clamp(fountain, 0, 1) * 0.22, t, 0.3);
    c.cG.gain.setTargetAtTime(clamp(chatter, 0, 1) * 0.9, t, 0.4);
    if (chatter < 0.01) return;
    // babble: each voice says a syllable now and then, moving its two formants like vowels do
    for (const v of c.voices) {
      if (t < v.next) continue;
      const syl = 0.09 + Math.random() * 0.16, pause = Math.random() < 0.25 ? 0.3 + Math.random() * 0.6 : 0.02;
      v.next = t + syl + pause;
      const hi = Math.random() < 0.5 ? 1.25 : 1;
      v.f1.frequency.setTargetAtTime((300 + Math.random() * 550) * hi, t, 0.03);
      v.f2.frequency.setTargetAtTime((900 + Math.random() * 1600) * hi, t, 0.03);
      v.g.gain.setTargetAtTime(0.5 + Math.random() * 0.6, t, 0.025);
      v.g.gain.setTargetAtTime(0, t + syl, 0.04);
    }
  }
  /** where a positional synth sound sits: volume, pan, and false when too far */
  private place(pos: V3, ref: number, max: number) {
    const l = this.lis; const dx = pos.x - l.p.x, dy = pos.y - l.p.y, dz = pos.z - l.p.z;
    const d = Math.hypot(dx, dy, dz) || 1; if (d > max) return null;
    return { vol: Math.min(1, ref / Math.max(ref, d)) ** 0.9, pan: ((dx * l.r.x + dy * l.r.y + dz * l.r.z) / d) * 0.85, lp: 16000 / (1 + d / 90) };
  }
  private placed(p: { vol: number; pan: number; lp: number }) {
    const ctx = this.ctx!; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = p.lp;
    const g = ctx.createGain(); g.gain.value = p.vol; f.connect(g);
    if (ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = clamp(p.pan, -1, 1); g.connect(pn).connect(this.out(0.15)); } else g.connect(this.out(0.15));
    return f;
  }
  /** a friendly car horn (beep, or beep-beep); bus horns are lower */
  carHorn(pos: V3, big = false) {
    if (!this.ctx) return; const p = this.place(pos, 25, 260); if (!p) return;
    const d = this.placed(p), t = this.ctx.currentTime, f = big ? 290 : 420 + Math.random() * 60;
    const n = Math.random() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const t0 = t + k * 0.22, len = n === 2 ? 0.13 : 0.32;
      for (const m of [1, 1.26]) {
        const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = f * m;
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.06, t0 + 0.015); g.gain.setValueAtTime(0.06, t0 + len); g.gain.linearRampToValueAtTime(0, t0 + len + 0.03);
        o.connect(g).connect(d); o.start(t0); o.stop(t0 + len + 0.05);
      }
    }
  }
  /** a bus pulling past: low diesel rumble and the hiss of its air brakes */
  busPass(pos: V3, brake: boolean) {
    if (!this.ctx) return; const p = this.place(pos, 15, 120); if (!p) return;
    const d = this.placed(p), t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(48, t); o.frequency.linearRampToValueAtTime(62, t + 1.4);
    const lf = this.ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 220;
    const g = this.ctx.createGain(); this.env(g, t, 0.3, 0.32, 1.6); o.connect(lf).connect(g).connect(d); o.start(t); o.stop(t + 2.1);
    if (brake) this.noiseHit('highpass', 4000, 2500, t + 0.2, 0.02, 0.12, 0.6, d);
  }
  /** a flock of pigeons clattering up into the air */
  pigeonsUp(pos: V3) {
    if (!this.ctx) return; const p = this.place(pos, 12, 90); if (!p) return;
    const d = this.placed(p), t = this.ctx.currentTime;
    for (let k = 0; k < 22; k++) this.noiseHit('bandpass', 1300 + Math.random() * 900, 900, t + k * 0.035 + Math.random() * 0.02, 0.004, 0.16 * (1 - k / 26), 0.05, d, 1.2);
  }
  thunder(dist01 = Math.random()) {
    this.playAny(['thunder1', 'thunder2'], { vol: 0.95 - dist01 * 0.55, rate: 0.85 + Math.random() * 0.2, lp: 9000 - dist01 * 7000, pan: (Math.random() - 0.5) * 1.2 });
  }
  /** Mission feedback */
  ringStreak(n: number) {
    // climbing major scale: each ring in a streak chimes one step higher
    const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];
    const base = 659.3 * Math.pow(2, scale[Math.min(scale.length - 1, n - 1)] / 12);
    this.chime([base, base * 1.5, base * 2], 0.055, 0.15);
    if (n >= 3) this.chime([base * 2, base * 3], 0.04, 0.05);
  }
  cheer(big = false) { this.play(big ? 'cheer2' : 'cheer1', { vol: big ? 0.6 : 0.4, rate: 1.05 + Math.random() * 0.1 }); }
  fanfare() { if (!this.play('fanfare', { vol: 0.65, rev: 0.2 })) this.win(); }
  medal(kind: 'gold' | 'silver' | 'bronze' | null) {
    if (!this.ctx) return;
    const k = kind === 'gold' ? 1.5 : kind === 'silver' ? 1.26 : 1;
    this.play('clank1', { vol: 0.6, rate: 1.4 * k });
    setTimeout(() => this.chime([784 * k, 1175 * k, 1568 * k, 2349 * k], 0.07, kind === 'gold' ? 0.16 : 0.12), 90);
    if (kind === 'gold') setTimeout(() => this.play('tada', { vol: 0.45 }), 350);
  }
  door() { this.play('door', { vol: 0.8, rev: 0.6, rate: 0.85 }); }
  clamp() { this.play('clamp', { vol: 0.45, rev: 0.4, rate: 1.1 + Math.random() * 0.15 }); }
  splash(v = 1) { this.play('splash', { vol: 0.35 + v * 0.4, rate: 0.9 + Math.random() * 0.25 }); }
  sonic() { this.play('sonic', { vol: 0.9 }); this.boomSub(); }
  horn(pos: V3, vel: V3, big: boolean) { this.at('horn', pos, { vol: 0.9, ref: 60, max: 900, rate: big ? 0.82 : 1.15, vel }); }
  private reverb: ConvolverNode | null = null;
  /** A gain node to the speakers, with an optional send to the hangar reverb. */
  private out(rev = 0) {
    const g = this.ctx!.createGain();
    g.connect(this.master);
    if (rev > 0 && this.reverb) { const s = this.ctx!.createGain(); s.gain.value = rev; g.connect(s).connect(this.reverb); }
    return g;
  }
  private tone(type: OscillatorType, f0: number, f1: number, t: number, a: number, peak: number, dcy: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + a + dcy);
    const g = ctx.createGain(); this.env(g, t, a, peak, dcy);
    o.connect(g).connect(dest); o.start(t); o.stop(t + a + dcy + 0.05);
    return o;
  }
  private noiseHit(type: BiquadFilterType, f0: number, f1: number, t: number, a: number, peak: number, dcy: number, dest: AudioNode, q = 1) {
    const ctx = this.ctx!;
    const n = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + dcy);
    const g = ctx.createGain(); this.env(g, t, a, peak, dcy);
    n.connect(f).connect(g).connect(dest); n.start(t, Math.random()); n.stop(t + a + dcy + 0.05);
  }

  // ---------------------------------------------------------------- suit-up cinematic sounds
  powerDown() {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.6);
    this.tone('sawtooth', 240, 30, t, 0.01, 0.12, 0.9, o);
    this.tone('sine', 90, 40, t, 0.005, 0.5, 0.5, o);
    this.noiseHit('lowpass', 900, 100, t, 0.003, 0.4, 0.4, o);
  }
  /** Huge spotlight CLANG. */
  spotOn(pitch = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.9);
    this.tone('sine', 70 * pitch, 40, t, 0.004, 0.8, 0.6, o);
    this.noiseHit('lowpass', 4000, 300, t, 0.002, 0.7, 0.35, o);
    for (const f of [311, 467, 733, 1046]) this.tone('triangle', f * pitch, f * pitch * 0.98, t, 0.002, 0.05, 1.2, o);
  }
  bassHit(heavy = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.7);
    this.tone('sine', 85, 26, t, 0.004, 0.95 * heavy, 1.2 + heavy * 0.3, o);
    this.tone('triangle', 170, 45, t, 0.004, 0.3 * heavy, 0.5, o);
    this.noiseHit('lowpass', 2500, 80, t, 0.002, 0.55 * heavy, 0.7, o);
  }
  /** Heroic brass stab chord. */
  sting(notes = [261.6, 329.6, 392, 523.3, 587.3]) {
    if (!this.ctx) return; const ctx = this.ctx; const t = ctx.currentTime; const o = this.out(0.8);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(3800, t + 0.12); f.frequency.exponentialRampToValueAtTime(900, t + 1.6);
    f.connect(o);
    for (const n of notes) for (const det of [-6, 6]) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = n; osc.detune.value = det;
      const g = ctx.createGain(); this.env(g, t, 0.03, 0.05, 1.8);
      osc.connect(g).connect(f); osc.start(t); osc.stop(t + 2);
    }
    this.tone('sine', notes[0] / 2, notes[0] / 2, t, 0.02, 0.4, 1.6, o);
  }
  hiss(dur = 0.45) {
    if (!this.ctx) return;
    if (this.play('hiss', { vol: 0.32, rev: 0.4, rate: 1.1 + Math.random() * 0.2 })) return;
    const t = this.ctx.currentTime; this.noiseHit('highpass', 3000, 6000, t, 0.01, 0.28, dur, this.out(0.4));
  }
  servo(dur = 0.5, up = true) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.3);
    const a = up ? 160 : 420, b = up ? 520 : 160;
    for (const [type, k, v] of [['sawtooth', 1, 0.05], ['square', 1.5, 0.025]] as const) {
      const osc = this.ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(a * k, t); osc.frequency.linearRampToValueAtTime(b * k, t + dur);
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.5;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.06); g.gain.setValueAtTime(v, t + dur - 0.08); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      osc.connect(f).connect(g).connect(o); osc.start(t); osc.stop(t + dur + 0.05);
    }
  }
  /** Rising power hum (core charging). */
  powerHum(dur = 1.2) {
    if (!this.ctx) return; const ctx = this.ctx; const t = ctx.currentTime; const o = this.out(0.5);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(5000, t + dur); f.connect(o);
    for (const [k, v] of [[1, 0.12], [2.01, 0.06], [3.02, 0.03]]) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(45 * k, t); osc.frequency.exponentialRampToValueAtTime(330 * k, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur * 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
      osc.connect(g).connect(f); osc.start(t); osc.stop(t + dur + 0.3);
    }
  }
  blip(f = 1800, v = 0.07) { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone('sine', f, f, t, 0.002, v, 0.06, this.out(0)); }
  alarm(times = 3) {
    if (!this.ctx) return; const t0 = this.ctx.currentTime; const o = this.out(0.7);
    for (let i = 0; i < times * 2; i++) this.tone('square', i % 2 ? 460 : 620, i % 2 ? 455 : 615, t0 + i * 0.32, 0.01, 0.07, 0.3, o);
  }
  countBeep(final = false) { if (!this.ctx) return; const t = this.ctx.currentTime; const f = final ? 1320 : 880; this.tone('square', f, f, t, 0.003, 0.1, final ? 0.5 : 0.18, this.out(0.4)); }
  rumble(dur = 2) {
    if (!this.ctx) return; const ctx = this.ctx; const t = ctx.currentTime; const o = this.out(0.6);
    const n = this.noiseSrc(true); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.55, t + 0.3); g.gain.setValueAtTime(0.55, t + dur - 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g).connect(o); n.start(t); n.stop(t + dur + 0.1);
    this.tone('sine', 42, 38, t, 0.2, 0.35, dur, o);
  }
  launchRoar(heavy = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.6);
    this.noiseHit('lowpass', 300, 4000, t, 0.25, 0.9, 1.4, o, 0.7);
    this.noiseHit('bandpass', 800, 2400, t + 0.1, 0.3, 0.4, 1.2, o, 1.2);
    this.tone('sawtooth', 60, 180, t, 0.2, 0.12 * heavy, 1.4, o);
    this.bassHit(heavy);
  }
  /** (Version 34) a giant robot kaiju's roar: a deep sliding growl with metal grind on top (pitch < 1 = bigger) */
  roar(pitch = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.7);
    this.tone('sawtooth', 120 * pitch, 42 * pitch, t, 0.25, 0.32, 2.6, o);
    this.tone('square', 76 * pitch, 33 * pitch, t + 0.06, 0.3, 0.16, 2.4, o);
    this.tone('sawtooth', 240 * pitch, 150 * pitch, t + 0.1, 0.35, 0.08, 2.2, o);
    this.noiseHit('bandpass', 520 * pitch, 160 * pitch, t, 0.3, 0.9, 2.6, o, 2.2);
    this.noiseHit('lowpass', 1600, 220, t + 0.05, 0.2, 0.55, 2.2, o);
    this.noiseHit('highpass', 2600, 1800, t + 0.2, 0.4, 0.12, 1.6, o);
    this.rumble(3);
  }
  /** the slow-motion kill cam starting: a deep whoomp that drops away */
  slowmo() {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.8);
    this.tone('sine', 320, 28, t, 0.01, 0.6, 2.2, o);
    this.noiseHit('lowpass', 3000, 90, t, 0.01, 0.5, 2.0, o);
    this.bassHit(1.6);
  }
  zap() {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.4);
    this.tone('sawtooth', 2400, 300, t, 0.003, 0.12, 0.25, o);
    this.tone('square', 1200, 150, t, 0.003, 0.05, 0.3, o);
  }
  /** armoured footstep */
  step(heavy = 1) {
    if (!this.ctx) return;
    this.playAny(['clank1', 'clank2'], { vol: 0.13 * heavy, rate: 1.5 / heavy + Math.random() * 0.15 });
    const t = this.ctx.currentTime;
    this.tone('sine', 120 / heavy, 50, t, 0.003, 0.18 * heavy, 0.12, this.out(0));
  }
  /** wrist blaster shot: a short bright "pew", panned to the arm that fired */
  pew(side = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = this.out(0.05);
    let dest: AudioNode = o;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = side * 0.35; p.connect(o); dest = p; }
    const f = 1700 + Math.random() * 300;
    this.tone('square', f, 380, t, 0.002, 0.045, 0.085, dest);
    this.tone('sine', f * 0.5, 160, t, 0.002, 0.08, 0.09, dest);
    this.noiseHit('highpass', 3000, 1500, t, 0.001, 0.05, 0.03, dest);
  }
  /** lock-on beep, rising a little with each target */
  lockBeep(n = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const f = 1250 + n * 140;
    this.tone('square', f, f, t, 0.002, 0.04, 0.05, this.out(0));
    this.tone('sine', f * 2, f * 2, t, 0.002, 0.03, 0.04, this.out(0));
  }
  /** rising whine while the big laser charges */
  chargeUp(dur = 0.35) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const o = this.out(0.2);
    this.tone('sawtooth', 220, 1900, t, dur * 0.9, 0.05, 0.08, o);
    this.tone('sine', 440, 3200, t, dur * 0.9, 0.06, 0.06, o);
  }
  pop() { if (!this.ctx) return; if (this.playAny(['pop1', 'pop2'], { vol: 0.75, rate: 0.85 + Math.random() * 0.35 })) return; const t = this.ctx.currentTime; const o = this.out(0.2); this.noiseHit('bandpass', 1500, 600, t, 0.001, 0.5, 0.12, o, 1.5); this.tone('sine', 700, 200, t, 0.002, 0.15, 0.12, o); }

  private noiseSrc(loop = false) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise; s.loop = loop;
    s.loopStart = 0; s.loopEnd = this.noise.duration;
    return s;
  }

  private env(g: GainNode, t: number, a: number, peak: number, dcy: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy);
  }

  /** Metal clunk when a part locks on. */
  clunk(pitch = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    this.playAny(['clank1', 'clank2'], { vol: 0.42, rate: 0.75 * pitch + Math.random() * 0.1, rev: 0.25 });
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(140 * pitch, t); o.frequency.exponentialRampToValueAtTime(55 * pitch, t + 0.12);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); this.env(g, t, 0.004, 0.5, 0.22);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 0.3);
    const n = this.noiseSrc(); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2400 * pitch; nf.Q.value = 3;
    const ng = ctx.createGain(); this.env(ng, t, 0.002, 0.35, 0.08);
    n.connect(nf).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.15);
    // ring
    const r = ctx.createOscillator(); r.type = 'sine'; r.frequency.value = 1240 * pitch;
    const rg = ctx.createGain(); this.env(rg, t + 0.01, 0.002, 0.06, 0.35);
    r.connect(rg).connect(this.master); r.start(t); r.stop(t + 0.45);
  }

  /** Servo whirr for robot arms. */
  whirr(dur = 0.35) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t); o.frequency.linearRampToValueAtTime(420, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 800; f.Q.value = 2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.05); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  /** Welding arc: a crackling electric buzz with a hiss, `dur` seconds. */
  weld(dur = 0.8) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 37; const lg = ctx.createGain(); lg.gain.value = 0.5;
    const og = ctx.createGain(); og.gain.value = 0;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.2;
    lfo.connect(lg).connect(og.gain);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.07, t + 0.03); g.gain.setValueAtTime(0.07, t + dur - 0.08); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(og).connect(bp).connect(g).connect(this.master);
    const n = this.noiseSrc(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 3000;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.05, t + 0.03); ng.gain.setValueAtTime(0.05, t + dur - 0.08); ng.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(nf).connect(ng).connect(this.master);
    o.start(t); lfo.start(t); n.start(t, Math.random());
    o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05); n.stop(t + dur + 0.05);
  }

  sparks() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const n = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4000 + Math.random() * 3000;
      const g = ctx.createGain(); const st = t + i * 0.03 + Math.random() * 0.02; this.env(g, st, 0.001, 0.12, 0.05);
      n.connect(f).connect(g).connect(this.master); n.start(st, Math.random()); n.stop(st + 0.08);
    }
  }

  click() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(600, t + 0.05);
    const g = ctx.createGain(); this.env(g, t, 0.002, 0.12, 0.06);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1);
  }

  /** a friendly dog: two quick "wuf"s (Version 23) */
  woof() {
    const ctx = this.ctx; if (!ctx) return;
    const t0 = ctx.currentTime, p = 0.85 + Math.random() * 0.4;
    for (let i = 0; i < 2; i++) {
      const t = t0 + i * 0.2;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(330 * p, t); o.frequency.exponentialRampToValueAtTime(150 * p, t + 0.13);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650 * p; f.Q.value = 1.4;
      const g = ctx.createGain(); this.env(g, t, 0.008, 0.28, 0.12);
      o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 0.22);
      const n = this.noiseSrc(); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1100 * p;
      const ng = ctx.createGain(); this.env(ng, t, 0.004, 0.1, 0.07);
      n.connect(nf).connect(ng).connect(this.master); n.start(t, Math.random()); n.stop(t + 0.12);
    }
  }

  /** a phone camera shutter */
  shutter() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    for (const [dt, fq] of [[0, 5200], [0.06, 3600]]) {
      const n = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = 2;
      const g = ctx.createGain(); this.env(g, t + dt, 0.001, 0.07, 0.03);
      n.connect(f).connect(g).connect(this.master); n.start(t + dt, Math.random()); n.stop(t + dt + 0.06);
    }
  }

  chime(notes = [880, 1320], gap = 0.08, vol = 0.18) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    notes.forEach((fq, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = fq;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = fq * 2;
      const g = ctx.createGain(); this.env(g, t + i * gap, 0.005, vol, 0.5);
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o.connect(g); o2.connect(g2).connect(g); g.connect(this.master);
      o.start(t + i * gap); o.stop(t + i * gap + 0.6); o2.start(t + i * gap); o2.stop(t + i * gap + 0.6);
    });
  }

  ring() { this.chime([988, 1319, 1976], 0.06, 0.16); }
  rescue() { this.chime([659, 784, 988, 1319], 0.09, 0.16); }
  win() { this.chime([523, 659, 784, 1047, 1319, 1568], 0.11, 0.18); }
  bad() { this.chime([330, 247], 0.12, 0.12); }

  boom() {
    if (!this.ctx) return;
    this.playAny(['boom1', 'boom2'], { vol: 0.8, rate: 0.9 + Math.random() * 0.2 });
    this.boomSub();
  }
  private boomSub() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.6);
    const g = ctx.createGain(); this.env(g, t, 0.005, 0.9, 0.7);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.8);
    const n = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.8);
    const ng = ctx.createGain(); this.env(ng, t, 0.003, 0.6, 0.9);
    n.connect(f).connect(ng).connect(this.master); n.start(t); n.stop(t + 1);
  }

  whoosh() {
    const ctx = this.ctx; if (!ctx) return;
    if (this.play('whoosh2', { vol: 0.55, rate: 0.9 + Math.random() * 0.25 })) return;
    const t = ctx.currentTime;
    const n = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2500, t + 0.25); f.frequency.exponentialRampToValueAtTime(600, t + 0.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + 0.7);
  }

  // ---- flight engine: a recorded loop per back pack, a boots layer, wind by speed; the Guardian adds a sub rumble
  private eng: Engine | null = null;
  private engCfg = { pack: 'twinjets', boots: 'hover', heavy: false };
  startEngine(cfg?: { pack: string; boots: string; heavy: boolean }) {
    if (cfg) this.engCfg = cfg;
    const ctx = this.ctx; if (!ctx || this.eng) return;
    const c = this.engCfg;
    const mk = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.master); return g; };
    const windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.Q.value = 0.6; windF.frequency.value = 500;
    const windG = mk(); const windP = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (windP) { windF.connect(windP).connect(windG); } else windF.connect(windG);
    const subG = mk();
    let sub: OscillatorNode | null = null;
    if (c.heavy) { sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 44; sub.connect(subG); sub.start(); }
    this.eng = {
      mainKey: c.pack === 'rocket' ? 'eng_rocket' : c.pack === 'wings' ? 'eng_turbine' : 'eng_jet',
      bootsKey: c.boots === 'jet' ? 'eng_jet' : c.boots === 'mag' ? 'hum' : c.boots === 'hover' ? 'eng_turbine' : null,
      heavy: c.heavy, main: null, boots: null, wind: null, mainG: mk(), bootsG: mk(), windG, windF, windP, sub, subG,
    };
  }
  setEngine(thrust: number, speed01: number, boost: boolean, turn = 0) {
    const e = this.eng; if (!this.ctx || !e) return;
    const t = this.ctx.currentTime;
    const h = e.heavy ? 0.74 : 1;
    if (!e.main) { e.main = this.loopSrc(e.mainKey); e.main?.connect(e.mainG); }
    if (!e.boots && e.bootsKey) { e.boots = this.loopSrc(e.bootsKey); e.boots?.connect(e.bootsG); }
    if (!e.wind) { e.wind = this.loopSrc('wind'); e.wind?.connect(e.windF); }
    const rate = h * (0.78 + thrust * 0.34 + (boost ? 0.24 : 0));
    if (e.main) e.main.playbackRate.setTargetAtTime(rate, t, 0.12);
    e.mainG.gain.setTargetAtTime((0.04 + thrust * 0.3 + (boost ? 0.22 : 0)) * (e.heavy ? 1.15 : 1), t, 0.08);
    if (e.boots) e.boots.playbackRate.setTargetAtTime(h * (e.bootsKey === 'hum' ? 1.6 : 1.55) * (0.85 + thrust * 0.3), t, 0.12);
    e.bootsG.gain.setTargetAtTime(thrust > 0.01 ? 0.03 + thrust * 0.09 : 0.015, t, 0.1);
    e.windG.gain.setTargetAtTime(speed01 * speed01 * 0.6 + (boost ? 0.08 : 0), t, 0.2);
    e.windF.frequency.setTargetAtTime(300 + speed01 * 2600, t, 0.2);
    if (e.windP) e.windP.pan.setTargetAtTime(clamp(turn * 0.45, -0.6, 0.6), t, 0.25);
    if (e.sub) { e.sub.frequency.setTargetAtTime(38 + thrust * 18 + (boost ? 10 : 0), t, 0.1); e.subG.gain.setTargetAtTime(0.06 + thrust * 0.22 + (boost ? 0.12 : 0), t, 0.1); }
  }
  /** Rain bed (0 = off). */
  setRain(v: number) { this.ambience('rain', v, 0.6); }
  /** Soft rushing puff when you burst through a cloud. */
  cloudPuff() {
    const ctx = this.ctx; if (!ctx) return;
    if (this.play('whoosh2', { vol: 0.3, rate: 0.6, lp: 2500 })) return;
    const t = ctx.currentTime;
    this.noiseHit('bandpass', 500, 1400, t, 0.12, 0.35, 0.7, this.out(0), 0.6);
  }
  /** Seagull cries, placed in the world when a position is given. */
  gull(pos?: V3) {
    const ctx = this.ctx; if (!ctx) return;
    const key = Math.random() < 0.5 ? 'gull1' : 'gull2';
    if (pos ? this.at(key, pos, { vol: 0.55, ref: 35, max: 300, rate: 0.9 + Math.random() * 0.3 }) : this.play(key, { vol: 0.3 })) return;
    const t = ctx.currentTime;
    const o = this.out(0);
    for (let i = 0; i < 2; i++) this.tone('sawtooth', 1500 - i * 80, 900, t + i * 0.22, 0.02, 0.025, 0.18, o);
  }
  stopEngine() {
    const e = this.eng; if (!e) return;
    this.eng = null;
    for (const s of [e.main, e.boots, e.wind, e.sub]) { try { s?.stop(); } catch { /* */ } }
    for (const g of [e.mainG, e.bootsG, e.windG, e.subG]) g.disconnect();
  }
}

export const sfx = new Sfx();
