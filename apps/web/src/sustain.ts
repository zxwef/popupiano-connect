type Voice = {
  note: number;
  channel?: number;
  release?: (fast?: boolean) => void;
};

export class Sustain {
  private keyboard = new Set<number>();
  private separate = new Set<number>();
  private virtual = new Set<string>();
  private deferred = new Map<string, Voice>();
  target?: number;

  get active(): boolean {
    return Boolean(this.keyboard.size || this.separate.size || this.virtual.size);
  }

  get virtualDown(): boolean {
    return this.virtual.size > 0;
  }

  setVirtual(source: string, down: boolean): void {
    if (down) this.virtual.add(source);
    else this.virtual.delete(source);
    this.dampReleased();
  }

  setPedal(channel: number, down: boolean, separate = false): void {
    const pedals = separate ? this.separate : this.keyboard;
    if (down) pedals.add(channel);
    else pedals.delete(channel);
    this.dampReleased();
  }

  private holds(channel?: number): boolean {
    if (this.virtualDown) return true;
    if (channel === undefined) return false;
    return this.keyboard.has(channel) || (this.separate.size > 0 && (this.target === undefined || this.target === channel));
  }

  private dampReleased(): void {
    for (const [id, voice] of this.deferred) {
      if (this.holds(voice.channel)) continue;
      this.deferred.delete(id);
      voice.release?.();
    }
  }

  // At most one released voice per pitch and channel, even with repeated attacks.
  retrigger(note: number, channel?: number): void {
    const id = channel + ':' + note;
    this.deferred.get(id)?.release?.(true);
    this.deferred.delete(id);
  }

  release(voice: Voice, fast = false): void {
    if (fast || !this.holds(voice.channel)) {
      voice.release?.(fast);
      return;
    }
    this.retrigger(voice.note, voice.channel);
    this.deferred.set(voice.channel + ':' + voice.note, voice);
    if (this.deferred.size > 128) {
      const oldest = this.deferred.entries().next().value!;
      this.deferred.delete(oldest[0]);
      oldest[1].release?.(true);
    }
  }

  sustainedNotes(): Set<number> {
    return new Set(Array.from(this.deferred.values(), voice => voice.note));
  }

  reset(channel?: number): void {
    if (channel === undefined) {
      this.keyboard.clear();
      this.separate.clear();
      this.virtual.clear();
    } else this.keyboard.delete(channel);
    for (const [id, voice] of this.deferred) {
      if (channel !== undefined && voice.channel !== channel) continue;
      this.deferred.delete(id);
      voice.release?.(true);
    }
  }
}
