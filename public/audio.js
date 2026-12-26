// Microphone, voice playback and synthesised sound effects (no audio files needed)
export let ctx = null;
let micOn = false, noiseBuf = null, recog = null, wantRecog = false;
const speakers = new Map();

export async function startMic(onFrame, onText) {
  if (micOn) return;
  if (!navigator.mediaDevices) throw new Error('The mic only works on https:// or http://localhost.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  ctx = new AudioContext();
  await ctx.resume();
  await ctx.audioWorklet.addModule('voice-worklet.js');
  const node = new AudioWorkletNode(ctx, 'mask');
  node.port.onmessage = e => onFrame(e.data);
  ctx.createMediaStreamSource(stream).connect(node);
  const mute = ctx.createGain(); mute.gain.value = 0;
  node.connect(mute).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  micOn = true;

  // live captions, where the browser supports speech recognition (Chrome, Edge)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    recog = new SR();
    recog.continuous = true;
    recog.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
    };
    recog.onend = () => { if (wantRecog) setTimeout(() => { try { recog.start(); } catch {} }, 500); };
    recog.onerror = e => { if (e.error === 'not-allowed' || e.error === 'network') wantRecog = false; };
    wantRecog = true;
    try { recog.start(); } catch {}
  }
}

// play 40 ms of 16 kHz audio from one speaker
export function playVoice(id, pcm, vol, pan) {
  if (!ctx) return;
  let s = speakers.get(id);
  if (!s) {
    const gain = ctx.createGain(), panner = ctx.createStereoPanner();
    gain.connect(panner).connect(ctx.destination);
    speakers.set(id, s = { gain, panner, next: 0 });
  }
  s.gain.gain.value = vol; s.panner.pan.value = pan;
  const buf = ctx.createBuffer(1, pcm.length, 16000), ch = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(s.gain);
  if (s.next < ctx.currentTime || s.next > ctx.currentTime + 1) s.next = ctx.currentTime + 0.12;
  src.start(s.next); s.next += buf.duration;
}

function out(vol, pan) {
  const g = ctx.createGain(), p = ctx.createStereoPanner();
  g.gain.value = vol; p.pan.value = pan;
  g.connect(p).connect(ctx.destination);
  return g;
}
function noise(dest, when, dur, type, f0, f1, vol, q = 1) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, when); f.frequency.exponentialRampToValueAtTime(f1, when + dur);
  g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  s.connect(f).connect(g).connect(dest);
  s.start(when, Math.random()); s.stop(when + dur);
}
function tone(dest, when, dur, type, f0, f1, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(f1, when + dur);
  g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  o.connect(g).connect(dest); o.start(when); o.stop(when + dur);
}

export function sound(name, vol = 1, pan = 0) {
  if (!ctx || vol <= 0.01) return;
  const d = out(vol, pan), t = ctx.currentTime;
  switch (name) {
    case 'wet': noise(d, t, 0.09, 'lowpass', 1800, 300, 0.9, 6); noise(d, t + 0.06, 0.22, 'bandpass', 900, 250, 0.7, 4); tone(d, t, 0.1, 'sine', 140, 50, 0.5); break;
    case 'step': noise(d, t, 0.08, 'lowpass', 500, 120, 0.35); break;
    case 'skitter': for (let i = 0; i < 5; i++) noise(d, t + i * 0.045, 0.025, 'highpass', 3000, 2000, 0.4); break;
    case 'screech': for (const f of [920, 1390, 2110]) tone(d, t, 1.4, 'sawtooth', f, f * 0.35, 0.22); noise(d, t, 1.4, 'bandpass', 3500, 700, 0.6, 3); break;
    case 'lunge': noise(d, t, 0.4, 'highpass', 800, 5000, 0.7); tone(d, t, 0.35, 'square', 300, 900, 0.15); break;
    case 'swing': noise(d, t, 0.15, 'bandpass', 500, 1500, 0.25); break;
    case 'clink': tone(d, t, 0.25, 'triangle', 1700, 1500, 0.4); noise(d, t, 0.06, 'highpass', 2500, 2000, 0.5); break;
    case 'pistol': noise(d, t, 0.03, 'highpass', 3000, 2000, 0.5); noise(d, t + 0.05, 0.5, 'lowpass', 5000, 120, 1.5); tone(d, t + 0.05, 0.2, 'sine', 160, 50, 0.7); break;
    case 'musket': noise(d, t, 0.04, 'highpass', 3000, 2000, 0.5); noise(d, t + 0.07, 1.1, 'lowpass', 3500, 60, 2); tone(d, t + 0.07, 0.5, 'sine', 110, 25, 1.3); break;
    case 'click': noise(d, t, 0.03, 'highpass', 4000, 3000, 0.6); tone(d, t, 0.05, 'square', 600, 300, 0.1); break;
    case 'heart': tone(d, t, 0.14, 'sine', 70, 38, 1.2); tone(d, t + 0.2, 0.14, 'sine', 62, 34, 0.9); break;
    case 'whisper': for (let i = 0; i < 6; i++) noise(d, t + i * 0.16 + Math.random() * 0.08, 0.14, 'bandpass', 1500 + Math.random() * 2000, 900, 0.3, 9); break;
    case 'knock': for (let i = 0; i < 3; i++) tone(d, t + i * 0.55, 0.3, 'triangle', 190, 70, 0.7); break;
    case 'creak': tone(d, t, 1.3, 'sawtooth', 95, 62, 0.08); noise(d, t, 1.2, 'bandpass', 420, 300, 0.35, 14); break;
    case 'moan': tone(d, t, 2.6, 'sine', 180, 92, 0.25); tone(d, t, 2.6, 'sine', 187, 90, 0.2); break;
    case 'boom': noise(d, t, 1.6, 'lowpass', 1500, 40, 2); tone(d, t, 1, 'sine', 80, 20, 1.4); break;
    case 'fuse': noise(d, t, 3, 'highpass', 5000, 6000, 0.15); break;
    case 'cash': tone(d, t, 0.12, 'square', 988, 988, 0.15); tone(d, t + 0.1, 0.3, 'square', 1319, 1319, 0.15); break;
    case 'die': tone(d, t, 1, 'sawtooth', 220, 40, 0.4); break;
    case 'kill': noise(d, t, 0.7, 'bandpass', 1200, 100, 0.9, 5); break;
    case 'drip': tone(d, t, 0.15, 'sine', 1200, 400, 0.12); break;
  }
}
let drone = null;
export function ambience(on) {
  if (!ctx) return;
  if (!on) { drone?.forEach(n => n.stop()); drone = null; return; }
  if (drone) return;
  const g = out(0.05, 0);
  drone = [41, 43.5, 61].map(f => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
    const lp = ctx.createBiquadFilter(); lp.frequency.value = 160; o.connect(lp).connect(g); o.start(); return o; });
}
