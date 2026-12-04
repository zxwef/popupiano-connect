import { preparePianoPlayback } from '../sound';
import type { PlaybackTimeline } from './playback-timeline';

export class ScorePlayer {
  state: 'paused' | 'loading' | 'playing' = 'paused';
  private audio?: Awaited<ReturnType<typeof preparePianoPlayback>>;
  private timer?: number;
  private request = 0;
  private speed = 1;
  private loop = false;
  private start = 0;
  private end: number;
  private position = 0;
  private startedAt = 0;

  // The scheduler can already be queuing the next pass while the cursor is still in this one.
  private passAt = 0;
  private passFrom = 0;
  private nextNote = 0;
  private lastTick = 0;

  constructor(
    private readonly timeline: PlaybackTimeline,
    private readonly onPosition: (seconds: number) => void,
    private readonly onState: (error?: string) => void,
  ) {
    this.end = timeline.bars[timeline.bars.length - 1].end;
  }

  configure(speed: number, loop: boolean, first: number, last: number): void {
    const position = this.currentPosition();
    this.speed = speed;
    this.loop = loop;
    this.start = loop ? this.timeline.bars[first].start : 0;
    this.end = this.timeline.bars[loop ? last : this.timeline.bars.length - 1].end;
    if (this.end <= this.start) {
      this.pause();
      this.onState('Choose bars with a playable duration.');
      return;
    }
    this.seek(position);
  }

  seek(seconds: number): void {
    this.position = seconds < this.start || seconds >= this.end ? this.start : seconds;
    if (this.state === 'playing') this.startClock();
  }

  async play(): Promise<void> {
    if (this.state !== 'paused' || this.end <= this.start) return;
    const request = ++this.request;
    this.state = 'loading';
    this.onState();
    try {
      const audio = await preparePianoPlayback(this.timeline.notes.map(note => note.midi));
      if (request !== this.request) return;
      this.audio = audio;
      this.state = 'playing';
      if (this.position >= this.end) this.position = this.start;
      this.startClock();
      this.onState();
    } catch {
      if (request !== this.request) return;
      this.pause();
      this.onState('Could not play the score. Check browser audio and try again.');
    }
  }

  pause(): void {
    this.position = this.currentPosition();
    this.request++;
    window.clearTimeout(this.timer);
    this.audio?.silence();
    this.state = 'paused';
    this.onState();
  }

  private currentPosition(): number {
    if (this.end <= this.start) return this.start;
    if (this.state !== 'playing' || !this.audio) return this.position;
    const seconds = this.position + Math.max(0, this.audio.now - this.startedAt) * this.speed;
    if (seconds < this.end || !this.loop) return Math.min(seconds, this.end);
    return this.start + (seconds - this.end) % (this.end - this.start);
  }

  private startClock(): void {
    window.clearTimeout(this.timer);
    this.audio!.silence();
    this.startedAt = this.audio!.now + 0.025;
    this.passAt = this.startedAt;
    this.passFrom = this.position;
    this.nextNote = 0;
    this.lastTick = this.audio!.now;
    this.tick();
  }

  private tick(): void {
    const audio = this.audio!;
    const now = audio.now;
    const current = this.currentPosition();
    this.onPosition(current);
    if (!this.loop && current >= this.end) {
      this.position = this.end;
      this.state = 'paused';
      this.onState();
      return;
    }
    // After a suspended tab, resume at the audible position instead of replaying missed notes.
    if (now - this.lastTick > 0.15) {
      audio.silence();
      this.passFrom = current;
      this.passAt = now;
      this.nextNote = 0;
    }
    this.lastTick = now;
    const horizon = now + 0.15;
    const notes = this.timeline.notes;
    while (this.passAt < horizon) {
      while (this.nextNote < notes.length) {
        const note = notes[this.nextNote];
        if (note.start >= this.end) break;
        const from = Math.max(note.start, this.passFrom);
        const when = this.passAt + (from - this.passFrom) / this.speed;
        if (when >= horizon) break;
        this.nextNote++;
        const end = Math.min(note.end, this.end);
        if (end > from) audio.play(note.midi, when, (end - from) / this.speed, (from - note.start) / this.speed);
      }
      const boundary = this.passAt + (this.end - this.passFrom) / this.speed;
      if (!this.loop || boundary >= horizon || boundary <= this.passAt) break;
      this.passAt = boundary;
      this.passFrom = this.start;
      this.nextNote = 0;
    }
    this.timer = window.setTimeout(() => this.tick(), 25);
  }
}
