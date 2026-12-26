// Privacy voice mask for Coal Explorer.
// A moderate pitch shift and gentle EQ make speakers less recognizable while
// keeping speech understandable. This is a playful privacy effect, not a guarantee
// of anonymity and not a tool for impersonating a specific person.
class Mask extends AudioWorkletProcessor {
  constructor() {
    super();
    this.hpX = 0;
    this.hpY = 0;
    this.lpY = 0;
    this.lpAlpha = 1 - Math.exp(-2 * Math.PI * 4300 / sampleRate);
    this.hpR = Math.exp(-2 * Math.PI * 115 / sampleRate);

    // Two overlapping delay taps create a smooth pitch shift without a
    // robotic vocoder. The delay ramp changes pitch by roughly -4.7 semitones.
    this.grain = Math.max(256, Math.floor(sampleRate * 0.085));
    this.minDelay = Math.floor(sampleRate * 0.018);
    this.pitchSlope = 0.24;
    this.phaseStep = this.pitchSlope / this.grain;
    this.phaseA = 0;
    this.phaseB = 0.5;
    this.ring = new Float32Array(this.grain + this.minDelay + 8);
    this.writeAt = 0;

    this.out = [];
    this.step = sampleRate / 16000;
    this.acc = 0;
    this.sum = 0;
    this.count = 0;
    this.hang = 0;
  }

  readDelay(delay) {
    const size = this.ring.length;
    let pos = this.writeAt - delay;
    while (pos < 0) pos += size;
    const i0 = Math.floor(pos) % size;
    const i1 = (i0 + 1) % size;
    const frac = pos - Math.floor(pos);
    return this.ring[i0] * (1 - frac) + this.ring[i1] * frac;
  }

  tap(phase) {
    const delay = this.minDelay + phase * this.grain;
    const window = Math.sin(Math.PI * phase);
    return { sample: this.readDelay(delay), weight: window * window };
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;

    for (const x of input) {
      const hp = x - this.hpX + this.hpR * this.hpY;
      this.hpX = x;
      this.hpY = hp;
      this.lpY += this.lpAlpha * (hp - this.lpY);

      this.ring[this.writeAt] = this.lpY;
      const a = this.tap(this.phaseA);
      const b = this.tap(this.phaseB);
      const weight = a.weight + b.weight;
      const shifted = weight > 0.0001
        ? (a.sample * a.weight + b.sample * b.weight) / weight
        : this.lpY;

      this.phaseA += this.phaseStep;
      this.phaseB += this.phaseStep;
      if (this.phaseA >= 1) this.phaseA -= 1;
      if (this.phaseB >= 1) this.phaseB -= 1;
      this.writeAt = (this.writeAt + 1) % this.ring.length;

      // Light compression/limiting keeps quiet words audible without clipping.
      const shaped = Math.tanh(shifted * 1.35) / Math.tanh(1.35);
      const y = Math.max(-1, Math.min(1, shaped * 1.08));

      this.sum += y;
      this.count++;
      this.acc++;
      if (this.acc >= this.step) {
        this.acc -= this.step;
        this.out.push(this.sum / this.count);
        this.sum = 0;
        this.count = 0;
        if (this.out.length === 640) this.flush();
      }
    }
    return true;
  }

  flush() {
    const pcm = new Int16Array(640);
    let energy = 0;
    for (let i = 0; i < 640; i++) {
      const sample = Math.max(-1, Math.min(1, this.out[i]));
      energy += sample * sample;
      pcm[i] = sample * 32767;
    }
    this.out = [];
    const level = Math.sqrt(energy / 640);
    if (level > 0.009) this.hang = 10;
    if (this.hang-- > 0) this.port.postMessage(pcm.buffer, [pcm.buffer]);
  }
}
registerProcessor('mask', Mask);
