let audio, out, wind, hiss;

export function makeSound(context) {
  audio = context;
  out = audio.createDynamicsCompressor();
  out.connect(audio.destination);
  hiss = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const source = audio.createBufferSource(), filter = audio.createBiquadFilter();
  wind = audio.createGain();
  wind.gain.value = 0;
  filter.type = "bandpass";
  filter.frequency.value = 420;
  filter.Q.value = 0.6;
  source.buffer = hiss;
  source.loop = true;
  source.connect(filter).connect(wind).connect(out);
  source.start();
}

function noise(at, long, loud, type, frequency) {
  const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
  source.buffer = hiss;
  filter.type = type;
  filter.frequency.value = frequency;
  gain.gain.setValueAtTime(loud, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
  source.connect(filter).connect(gain).connect(out);
  source.start(at, Math.random() * 1.2, long);
}

function tinkle(at) {
  const base = 2400 + Math.random() * 4800, long = 0.08 + Math.random() * 0.4, pan = audio.createStereoPanner();
  pan.pan.value = Math.random() * 1.6 - 0.8;
  pan.connect(out);
  [1, 2.76].forEach((times, i) => {
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = base * times;
    gain.gain.setValueAtTime((0.015 + Math.random() * 0.03) / (i + 1), at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + long / (i + 1));
    tone.connect(gain).connect(pan);
    tone.start(at);
    tone.stop(at + long);
  });
}

export function crackSound() {
  if (!audio) return;
  let at = audio.currentTime + 0.01;
  for (let i = 0; i < 9; i++) {
    noise(at, 0.02 + Math.random() * 0.03, 0.12 + Math.random() * 0.2, "bandpass", 2500 + Math.random() * 3500);
    at += 0.02 + Math.random() * 0.06;
  }
}

export function shatterSound(wait = 0) {
  if (!audio) return;
  const at = audio.currentTime + 0.01 + wait;
  noise(at, 0.22, 0.7, "lowpass", 260);
  noise(at, 0.7, 0.35, "highpass", 2600);
  for (let i = 0; i < 46; i++) tinkle(at + Math.pow(Math.random(), 1.7) * 2.6);
}

export function windSound(speed) {
  if (!audio) return;
  const now = audio.currentTime, gain = wind.gain;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(Math.min(0.09, speed * 0.0022), now, 0.12);
  gain.setTargetAtTime(0, now + 0.14, 0.4);
}
