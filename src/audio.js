// Web Audio playback: strings clips together into a transmission and runs it through a radio effect (band
// limiting, a little distortion, background hiss while the mic is keyed, a squelch tail when it unkeys).
// Cockpit and intercom lines skip the radio effect. Warning tones are synthesized, no samples.
//
//   const audio = new ChatterAudio({ baseUrl: 'audio/' });
//   await audio.load();                    // reads audio/manifest.json
//   audio.usePack({ baseUrl: 'locations/example-field/voices/', names: loc.names }); // optional place names
//   await audio.play(call);                // after a user gesture (browsers block sound before one)

import { voiceFor, RADIO_ROLES } from './voices.js';

const GAP_S = 0.035;    // between words
const KEY_S = 0.18;     // mic key-up before speech

export class ChatterAudio {
  constructor({ ctx = null, baseUrl = 'audio/', staticLevel = 0.25, volume = 0.9, speechFallback = true, fetchImpl = null } = {}) {
    this.ctx = ctx;
    this.baseUrl = baseUrl;
    this.staticLevel = staticLevel;
    this.volume = volume;
    this.speechFallback = speechFallback;
    this.fetch = fetchImpl || ((u) => fetch(u));
    this.manifest = null;
    this.pack = null;
    this.buffers = new Map();
    this.format = 'ogg';
    this.muted = false;
  }

  context() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    } else if (!this.master) {
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Read the core clip manifest. Without it, playback falls back to the browser's own speech voices. */
  async load() {
    try {
      const r = await this.fetch(this.baseUrl + 'manifest.json');
      if (r.ok) this.manifest = await r.json();
    } catch { this.manifest = null; }
    const probe = globalThis.document?.createElement?.('audio');
    if (probe && probe.canPlayType && !probe.canPlayType('audio/ogg; codecs=opus')) this.format = 'mp3';
    return Boolean(this.manifest);
  }

  /** Use a location pack's place-name clips (optional). names: [{ id, text }] from loadLocation(). */
  async usePack({ baseUrl = null, names = [] } = {}) {
    this.pack = { baseUrl, names: new Map(names.map((n) => [n.id, n.text])), manifest: null };
    if (baseUrl) {
      try {
        const r = await this.fetch(baseUrl + 'manifest.json');
        if (r.ok) this.pack.manifest = await r.json();
      } catch { /* no pack clips: names are spoken word by word */ }
    }
    return Boolean(this.pack.manifest);
  }

  /** Place-name clip ids this pack supplies (pass to createPhrasebook as nameClips). */
  nameClips() {
    const ids = new Set();
    for (const key of Object.keys(this.pack?.manifest?.clips || {})) ids.add(key.split('/')[1]);
    return ids;
  }

  /** Resolve one token to clip entries [{ url, seconds }] for a voice, falling back as described above. */
  resolve(token, voice) {
    const core = this.manifest?.clips || {};
    const entry = (clips, base, key) => {
      const c = clips[key];
      return c ? { url: base + c[this.format].file, seconds: c.seconds } : null;
    };
    if (token.startsWith('name:')) {
      const id = token.slice(5);
      const pm = this.pack?.manifest?.clips || {};
      const own = entry(pm, this.pack?.baseUrl || '', `${voice}/${id}`) || Object.keys(pm).filter((k) => k.endsWith('/' + id)).map((k) => entry(pm, this.pack.baseUrl, k))[0];
      if (own) return [own];
      const text = this.pack?.names.get(id) || id.replace(/-/g, ' ');
      return text.toLowerCase().split(/\s+/).flatMap((w) => this.resolveWord(w.replace(/[^a-z0-9-]/g, ''), voice));
    }
    if (token.startsWith('p-')) {
      const hit = entry(core, this.baseUrl, `${voice}/${token}`) || Object.keys(core).filter((k) => k.endsWith('/' + token)).map((k) => entry(core, this.baseUrl, k))[0];
      if (hit) return [hit];
      return token.slice(2).split('-').flatMap((w) => this.resolveWord(w, voice));
    }
    return this.resolveWord(token, voice);
  }

  resolveWord(w, voice) {
    if (!w) return [];
    const core = this.manifest?.clips || {};
    const c = core[`${voice}/${w}`] || core[Object.keys(core).find((k) => k.endsWith('/' + w) && k.split('/')[1] === w)];
    if (c) return [{ url: this.baseUrl + c[this.format].file, seconds: c.seconds }];
    // Unknown word: spell it.
    return w.replace(/[^a-z]/g, '').split('').map((ch) => core[`${voice}/l-${ch}`]).filter(Boolean)
      .map((x) => ({ url: this.baseUrl + x[this.format].file, seconds: x.seconds }));
  }

  /** Planned clips for a call. */
  plan(call, voice = voiceFor(call)) { return call.tokens.flatMap((t) => this.resolve(t, voice)); }

  /** Seconds a call will take (use as the scheduler's durationOf, times 1000). */
  duration(call) {
    if (!this.manifest) return 0.5 + call.tokens.length * 0.31;
    const clips = this.plan(call);
    return KEY_S + clips.reduce((s, c) => s + c.seconds + GAP_S, 0) + 0.15;
  }

  async buffer(url) {
    if (!this.buffers.has(url)) {
      this.buffers.set(url, this.fetch(url).then((r) => r.arrayBuffer()).then((b) => this.context().decodeAudioData(b)));
    }
    return this.buffers.get(url);
  }

  /** Play a call; resolves when it has finished. when: AudioContext time to start (default now). */
  async play(call, { when = null } = {}) {
    if (this.muted) return { seconds: 0 };
    const ctx = this.context();
    if (!ctx) return this.speak(call);
    if (!this.manifest) return this.speak(call);
    const clips = this.plan(call);
    const buffers = await Promise.all(clips.map((c) => this.buffer(c.url).catch(() => null)));
    const radio = RADIO_ROLES.has(call.role);
    const t0 = Math.max(ctx.currentTime + 0.02, when ?? 0);
    const chain = this.voiceChain(radio);
    let t = t0 + (radio ? KEY_S : 0.05);
    for (const b of buffers) {
      if (!b) continue;
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(chain.input);
      src.start(t);
      t += b.duration + GAP_S;
    }
    if (radio) this.hiss(t0, t + 0.05);
    const seconds = t - t0 + (radio ? 0.15 : 0);
    await new Promise((res) => setTimeout(res, Math.max(0, (t0 - ctx.currentTime + seconds) * 1000)));
    return { seconds };
  }

  voiceChain(radio) {
    const ctx = this.ctx;
    const input = ctx.createGain();
    if (!radio) { input.connect(this.master); return { input }; }
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 350;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(1.8);
    const out = ctx.createGain(); out.gain.value = 0.9;
    input.connect(hp); hp.connect(lp); lp.connect(shaper); shaper.connect(out); out.connect(this.master);
    return { input };
  }

  noiseBuffer() {
    if (!this._noise) {
      const ctx = this.ctx, len = ctx.sampleRate;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      let s = 12345;
      for (let i = 0; i < len; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
      this._noise = b;
    }
    return this._noise;
  }

  /** Background hiss while keyed, a click at key-up, and the squelch tail burst when the mic is released. */
  hiss(start, stop) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.6;
    const g = ctx.createGain();
    const lvl = 0.02 + 0.12 * this.staticLevel;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(lvl * 2.5, start + 0.01);   // key click
    g.gain.linearRampToValueAtTime(lvl, start + 0.06);
    g.gain.setValueAtTime(lvl, stop);
    g.gain.linearRampToValueAtTime(lvl * 3.2, stop + 0.01);    // squelch tail
    g.gain.linearRampToValueAtTime(0, stop + 0.14);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(start);
    src.stop(stop + 0.2);
  }

  /** Synthesized cockpit tones: stall-horn, gear-horn, autopilot-disconnect, altitude-alert. */
  tone(id, when = null) {
    const ctx = this.context();
    if (!ctx || this.muted) return 0;
    const t0 = Math.max(ctx.currentTime + 0.01, when ?? 0);
    const g = ctx.createGain(); g.gain.value = 0; g.connect(this.master);
    const osc = ctx.createOscillator();
    osc.connect(g);
    let dur = 1;
    if (id === 'stall-horn') {            // steady, buzzy reed-like horn
      osc.type = 'sawtooth'; osc.frequency.setValueAtTime(480, t0); dur = 0.9;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.22, t0 + 0.05); g.gain.setValueAtTime(0.22, t0 + dur - 0.05); g.gain.linearRampToValueAtTime(0, t0 + dur);
    } else if (id === 'gear-horn') {      // intermittent horn
      osc.type = 'square'; osc.frequency.setValueAtTime(700, t0); dur = 2;
      for (let i = 0; i < 4; i++) { g.gain.setValueAtTime(0.15, t0 + i * 0.5); g.gain.setValueAtTime(0, t0 + i * 0.5 + 0.25); }
    } else if (id === 'autopilot-disconnect') { // falling warble
      osc.type = 'triangle'; dur = 1.6;
      for (let i = 0; i < 8; i++) osc.frequency.setValueAtTime(i % 2 ? 1100 : 1500, t0 + i * 0.2);
      g.gain.setValueAtTime(0.18, t0); g.gain.linearRampToValueAtTime(0, t0 + dur);
    } else {                              // altitude-alert: two-tone chime
      osc.type = 'sine'; dur = 1.2;
      osc.frequency.setValueAtTime(880, t0); osc.frequency.setValueAtTime(660, t0 + 0.4);
      g.gain.setValueAtTime(0.2, t0); g.gain.linearRampToValueAtTime(0, t0 + dur);
    }
    osc.start(t0); osc.stop(t0 + dur + 0.05);
    return dur;
  }

  /** The browser's own speech voices, when no clips are available. */
  speak(call) {
    const synth = globalThis.speechSynthesis;
    if (!this.speechFallback || !synth || !globalThis.SpeechSynthesisUtterance) return Promise.resolve({ seconds: 0 });
    return new Promise((res) => {
      const u = new globalThis.SpeechSynthesisUtterance(call.text);
      u.rate = 1.1;
      u.onend = () => res({ seconds: 0 });
      u.onerror = () => res({ seconds: 0 });
      synth.speak(u);
    });
  }
}

function softClip(k) {
  const n = 256, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}
