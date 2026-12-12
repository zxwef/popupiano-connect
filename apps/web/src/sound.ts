import { midiOutput, soundSource } from './midi-output';
import { pianoSamples } from './piano-samples';

let audio: AudioContext | undefined;
const outputs = new WeakMap<AudioContext, DynamicsCompressorNode>();

const decodedSamples = new Map<string, AudioBuffer>();
const loadingSamples = new Map<string, Promise<AudioBuffer>>();

interface PianoSample {
  buffer: AudioBuffer;
  rate: number;
}

export function audioContext(): AudioContext {
  if (!audio || audio.state === 'closed') audio = new AudioContext();
  return audio;
}

function pianoOutput(context: AudioContext): DynamicsCompressorNode {
  const existing = outputs.get(context);
  if (existing) return existing;
  const output = context.createDynamicsCompressor();
  const dry = context.createGain();
  dry.gain.value = 0.82;
  output.connect(dry).connect(context.destination);

  // Match the light room reverb used by the PopuMusic piano.
  const reverb = context.createConvolver();
  const impulse = context.createBuffer(2, Math.round(context.sampleRate * 2.5), context.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let index = 0; index < data.length; index++) {
      data[index] = (2 * Math.random() - 1) * (1 - index / data.length) ** 3;
    }
  }
  reverb.buffer = impulse;
  const wet = context.createGain();
  wet.gain.value = 0.18;
  output.connect(reverb).connect(wet).connect(context.destination);
  outputs.set(context, output);
  return output;
}

export async function enableSound(): Promise<void> {
  const context = audioContext();
  if (context.state !== 'running') await context.resume();
}

async function fetchSample(context: AudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Could not load piano sample ' + url);
  return context.decodeAudioData(await response.arrayBuffer());
}

function recordingFor(note: number, samples: readonly (readonly [number, string])[] = pianoSamples) {
  const [sampleNote, url] = samples.reduce((nearest, sample) =>
    Math.abs(sample[0] - note) < Math.abs(nearest[0] - note) ? sample : nearest);
  return { url, rate: 2 ** ((note - sampleNote) / 12) };
}

function loadSample(context: AudioContext, url: string): Promise<AudioBuffer> {
  const ready = decodedSamples.get(url);
  if (ready) return Promise.resolve(ready);
  let loading = loadingSamples.get(url);
  if (!loading) {
    loading = fetchSample(context, url).then(buffer => {
      decodedSamples.set(url, buffer);
      return buffer;
    }).finally(() => loadingSamples.delete(url));
    loadingSamples.set(url, loading);
  }
  return loading;
}

function connectVoice(context: AudioContext, source: AudioScheduledSourceNode, at: number, strength: number, fadingIn = false) {
  const envelope = context.createGain();
  envelope.gain.value = fadingIn ? 0 : strength;
  if (fadingIn) envelope.gain.linearRampToValueAtTime(strength, at + 0.008);
  if (source instanceof OscillatorNode) envelope.gain.setTargetAtTime(0, at + 0.01, 0.65);
  source.connect(envelope).connect(pianoOutput(context));
  source.onended = () => {
    source.disconnect();
    envelope.disconnect();
  };
  let releaseTime = Infinity;
  return (releaseAt = context.currentTime, fast = false) => {
    const end = fast || releaseAt > context.currentTime ? releaseAt : Math.max(releaseAt, at + 0.045);
    if (end >= releaseTime && !fast) return;
    releaseTime = end;
    envelope.gain.cancelScheduledValues(end);
    envelope.gain.setTargetAtTime(0, end, fast ? 0.003 : 0.18);
    source.stop(fast && end < at ? end : end + (fast ? 0.015 : 1.2));
  };
}

function voice(context: AudioContext, sample: PianoSample, at: number, strength: number, offset = 0) {
  const source = context.createBufferSource();
  source.buffer = sample.buffer;
  source.playbackRate.value = sample.rate;
  const release = connectVoice(context, source, at, strength, offset > 0);
  source.start(at, offset);
  return { source, release };
}

export function holdNote(note: number, velocity: number, onError: () => void): (fast?: boolean) => void {
  const context = audioContext();
  const at = context.currentTime;
  const { url, rate } = recordingFor(note);
  const strength = 0.65 * (velocity / 127) ** 1.5;
  let held = true;
  const reportError = () => { if (held) onError(); };
  if (context.state !== 'running') void context.resume().catch(reportError);

  const buffer = decodedSamples.get(url);
  let release: ReturnType<typeof connectVoice>;
  if (buffer) {
    release = voice(context, { buffer, rate }, at, strength).release;
  } else {
    const nearby = pianoSamples.filter(([pitch, url]) => Math.abs(pitch - note) <= 6 && decodedSamples.has(url));
    if (nearby.length) {
      const available = recordingFor(note, nearby);
      release = voice(context, { buffer: decodedSamples.get(available.url)!, rate: available.rate }, at, strength).release;
    } else {
      // Even the first tap has an attack while the first nearby recording is loading.
      const attack = context.createOscillator();
      attack.type = 'triangle';
      attack.frequency.value = 440 * 2 ** ((note - 69) / 12);
      release = connectVoice(context, attack, at, strength * 0.32, true);
      attack.start(at);
    }
    void loadSample(context, url).then(buffer => {
      if (!held) return;
      const now = context.currentTime;
      const offset = (now - at) * rate;
      release(now, true);
      if (offset < buffer.duration) release = voice(context, { buffer, rate }, now, strength, offset).release;
    }).catch(reportError);
  }
  return fast => {
    held = false;
    release(context.currentTime, fast);
  };
}

export function closeBrowserAudio(): void {
  if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
  audio = undefined;
}

export async function playNotes(notes: readonly number[], step = 0): Promise<void> {
  if (soundSource !== 'browser') {
    const playback = midiOutput.playback();
    const start = playback.now;
    notes.forEach((note, index) => playback.play(note, start + step * index, step || 0.65));
    return;
  }
  await enableSound();
  const context = audio!;
  const samples = await Promise.all(notes.map(async note => {
    const { url, rate } = recordingFor(note);
    return { buffer: await loadSample(context, url), rate };
  }));
  if (context !== audio) return;
  const start = context.currentTime + 0.01;
  const strength = step ? 0.42 : 0.5 / Math.sqrt(samples.length);
  samples.forEach((sample, index) => {
    const at = start + index * step;
    voice(context, sample, at, strength).release(at + (step || 0.65));
  });
}

export async function preparePianoPlayback(pitches: Iterable<number>, output?: AudioContext) {
  if (soundSource !== 'browser') return midiOutput.playback();
  const context = output ?? audioContext();
  if (context.state !== 'running') await context.resume();
  const samples = new Map<number, PianoSample>();
  await Promise.all([...new Set(pitches)].map(async pitch => {
    const { url, rate } = recordingFor(pitch);
    samples.set(pitch, { buffer: await loadSample(context, url), rate });
  }));

  const voices = new Set<ReturnType<typeof voice>>();
  return {
    get now() { return context.currentTime; },
    play(pitch: number, at: number, duration: number, elapsed = 0, velocity?: number) {
      const sample = samples.get(pitch)!;
      const offset = elapsed * sample.rate;
      if (offset >= sample.buffer.duration) return;
      const strength = velocity === undefined ? 0.38 : 0.65 * (velocity / 127) ** 1.5;
      const note = voice(context, sample, at, strength, offset);
      voices.add(note);
      note.source.addEventListener('ended', () => voices.delete(note), { once: true });
      note.release(at + duration);
    },
    silence() {
      for (const note of voices) note.release(context.currentTime, true);
      voices.clear();
    },
  };
}
