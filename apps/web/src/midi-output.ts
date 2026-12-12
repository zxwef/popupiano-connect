// This output only receives virtual keys and explicit playback. There is no MIDI Thru.
export type SoundSource = 'browser' | 'midi' | 'silent';

class MidiOutput {
  onError?: () => void;
  private port?: MIDIOutput;
  private channel = 0;
  private notes = new Map<number, Set<() => void>>();
  private timers = new Set<number>();
  private pedal = false;

  configure(port: MIDIOutput | undefined, channel: number): void {
    this.reset();
    this.port = port;
    this.channel = channel;
  }

  private send(status: number, data: number, value: number): boolean {
    if (this.port?.state !== 'connected') return false;
    try {
      this.port.send([status | this.channel, data, value]);
      return true;
    } catch {
      this.onError?.();
      return false;
    }
  }

  press(note: number, velocity: number): () => void {
    const voices = this.notes.get(note) ?? new Set();
    if (voices.size) this.send(0x80, note, 0);
    if (!this.send(0x90, note, velocity)) return () => {};
    const release = () => {
      if (!voices.delete(release) || voices.size) return;
      this.notes.delete(note);
      this.send(0x80, note, 0);
    };
    voices.add(release);
    this.notes.set(note, voices);
    return release;
  }

  sustain(down: boolean): void {
    if (this.pedal !== down && this.send(0xb0, 64, down ? 127 : 0)) this.pedal = down;
  }

  reset(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    for (const voices of this.notes.values()) {
      for (const release of voices) release();
    }
    this.sustain(false);
    this.pedal = false;
  }

  // Keep the score, preview and recording independently cancellable on a shared output.
  playback() {
    const pending = new Set<number>();
    const sounding = new Set<() => void>();
    const now = () => performance.now() / 1000;
    const schedule = (at: number, action: () => void) => {
      const id = window.setTimeout(() => {
        pending.delete(id);
        this.timers.delete(id);
        action();
      }, Math.max(0, at - now()) * 1000);
      pending.add(id);
      this.timers.add(id);
    };
    return {
      get now() { return now(); },
      play: (pitch: number, at: number, duration: number, _elapsed = 0, velocity = 94) => {
        if (soundSource !== 'midi' || !this.port) return;
        schedule(at, () => {
          if (at + duration <= now()) return;
          const release = this.press(pitch, velocity);
          sounding.add(release);
          schedule(at + duration, () => {
            release();
            sounding.delete(release);
          });
        });
      },
      silence: () => {
        for (const id of pending) {
          window.clearTimeout(id);
          this.timers.delete(id);
        }
        pending.clear();
        for (const release of sounding) release();
        sounding.clear();
      },
    };
  }
}

export const midiOutput = new MidiOutput();
export let soundSource: SoundSource = 'browser';

export function setSoundSource(source: SoundSource): void {
  soundSource = source;
}
