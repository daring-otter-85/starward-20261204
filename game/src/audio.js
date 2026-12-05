// All sound is synthesized with WebAudio: no audio files, nothing to download.
// A low ambient drone, a thrust rumble tied to the throttle, and short blips
// for scans, pickups, hits and alarms. Created lazily on the first user gesture
// so browsers allow it; muted with M.
export class SoundBank {
  constructor() {
    this.context = null;
    this.master = null;
    this.thrustGain = null;
    this.thrustSource = null;
    this.muted = false;
    this.droneStarted = false;
  }

  ensure() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return true;
    }
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      this.context = new Ctor();
      this.master = this.context.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.context.destination);
      this.startDrone();
      this.startThrustLoop();
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  startDrone() {
    if (this.droneStarted || !this.context) return;
    this.droneStarted = true;
    const ctx = this.context;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.05;
    droneGain.connect(this.master);
    for (const freq of [55, 82.5, 110.3]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 8;
      osc.connect(droneGain);
      osc.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);
    lfo.start();
  }

  startThrustLoop() {
    const ctx = this.context;
    const length = ctx.sampleRate * 1;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    this.thrustGain = ctx.createGain();
    this.thrustGain.gain.value = 0;
    source.connect(filter);
    filter.connect(this.thrustGain);
    this.thrustGain.connect(this.master);
    source.start();
    this.thrustSource = source;
  }

  setThrust(amount) {
    if (this.thrustGain && this.context) {
      const target = this.muted ? 0 : Math.min(0.16, amount * 0.16);
      this.thrustGain.gain.setTargetAtTime(target, this.context.currentTime, 0.08);
    }
  }

  blip(freq, duration, type, volume) {
    if (!this.context || this.muted) return;
    try {
      const ctx = this.context;
      const osc = ctx.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.6), ctx.currentTime + duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume || 0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start();
      osc.stop(ctx.currentTime + duration + 0.02);
    } catch {
      // Sound is garnish; never let it break the game.
    }
  }

  scanPing() { this.blip(880, 0.5, 'sine', 0.2); setTimeout(() => this.blip(1320, 0.4, 'sine', 0.14), 120); }
  mine() { this.blip(1900, 0.05, 'square', 0.05); }
  pickup() { this.blip(660, 0.12, 'triangle', 0.2); setTimeout(() => this.blip(990, 0.15, 'triangle', 0.18), 70); }
  coin() { this.blip(1046, 0.1, 'square', 0.1); setTimeout(() => this.blip(1568, 0.18, 'square', 0.08), 80); }
  laser() { this.blip(1400, 0.09, 'sawtooth', 0.07); }
  hit() { this.blip(180, 0.2, 'sawtooth', 0.22); }
  explosion() { this.blip(90, 0.5, 'sawtooth', 0.28); }
  alarm() { this.blip(520, 0.3, 'square', 0.12); setTimeout(() => this.blip(392, 0.3, 'square', 0.12), 180); }
  jump() { this.blip(220, 0.7, 'sine', 0.2); setTimeout(() => this.blip(440, 0.6, 'sine', 0.16), 150); }
  dock() { this.blip(523, 0.15, 'triangle', 0.18); setTimeout(() => this.blip(784, 0.25, 'triangle', 0.18), 120); }
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.4, 'triangle', 0.2), i * 160)); }
}
