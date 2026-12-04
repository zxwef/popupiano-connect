export interface RecordedNote {
  pitch: number;
  velocity: number;
  start: number;
  end: number;
}

export function exportMidi(notes: readonly RecordedNote[]): Uint8Array<ArrayBuffer> {
  const events: { time: number; status: number; pitch: number; velocity: number }[] = [];
  // Overlapping unisons from separate inputs need independent note-offs.
  const channelEnds = new Map<number, number[]>();
  for (const note of [...notes].sort((a, b) => a.start - b.start)) {
    const start = Math.round(note.start);
    const end = Math.max(start + 1, Math.round(note.end));
    const ends = channelEnds.get(note.pitch) ?? Array<number>(16).fill(0);
    let channel = ends.findIndex((until, index) => index !== 9 && until <= start);
    if (channel < 0) channel = 0;
    ends[channel] = end;
    channelEnds.set(note.pitch, ends);
    events.push({ time: start, status: 0x90 | channel, pitch: note.pitch, velocity: note.velocity });
    events.push({ time: end, status: 0x80 | channel, pitch: note.pitch, velocity: 0 });
  }
  events.sort((a, b) => a.time - b.time || a.status - b.status);
  // At 120 BPM and 500 ticks per quarter, one tick is one millisecond.
  const track = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20];
  let previous = 0;
  for (const event of events) {
    let delta = event.time - previous;
    const encoded = [delta % 128];
    while (delta >= 128) {
      delta = Math.floor(delta / 128);
      encoded.unshift(128 | (delta % 128));
    }
    track.push(...encoded, event.status, event.pitch, event.velocity);
    previous = event.time;
  }
  track.push(0, 0xff, 0x2f, 0);
  const header = [77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 244, 77, 84, 114, 107];
  const length = track.length;
  return Uint8Array.from([...header, length >>> 24, length >>> 16, length >>> 8, length, ...track]);
}
