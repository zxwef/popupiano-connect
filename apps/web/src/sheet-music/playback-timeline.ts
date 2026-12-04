import type { MusicSheet } from 'opensheetmusicdisplay';

export interface PlaybackNote {
  midi: number;
  start: number;
  end: number;
}

export interface PlaybackTimeline {
  notes: PlaybackNote[];
  bars: { start: number; end: number }[];
  secondsAt(wholeNotes: number): number;
}

// OSMD reports both the printed metronome mark and an explicit MusicXML sound tempo.
// Use the sound tempo and its playback offset when present.
function tempoMap(sheet: MusicSheet): (wholeNotes: number) => number {
  const changes = sheet.TimestampSortedTempoExpressionsList.map(mark => ({
    at: Math.max(0, mark.AbsolutePlaybackTimestamp.RealValue),
    bpm: mark.PlaybackTempoInBpm ?? mark.InstantaneousTempo?.TempoInQuarterNotesPerMinute,
  })).sort((left, right) => left.at - right.at);

  const segments = [{ at: 0, seconds: 0, bpm: 120 }];
  for (const { at, bpm } of changes) {
    if (!Number.isFinite(at) || !Number.isFinite(bpm) || bpm <= 0) continue;
    const previous = segments[segments.length - 1];
    if (at === previous.at) previous.bpm = bpm;
    else segments.push({ at, seconds: previous.seconds + (at - previous.at) * 240 / previous.bpm, bpm });
  }

  return wholeNotes => {
    let low = 0;
    let high = segments.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (segments[middle].at <= wholeNotes) low = middle;
      else high = middle;
    }
    const segment = segments[low];
    return segment.seconds + (wholeNotes - segment.at) * 240 / segment.bpm;
  };
}

const steps: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function partPlaybackNotes(part: Element, sheet: MusicSheet): PlaybackNote[] {
  const notes: PlaybackNote[] = [];
  const transposes = new Map<number, { semitones: number; doubling: number }>();
  const ties = new Map<string, PlaybackNote>();
  let divisions = 1;
  const measures = part.querySelectorAll(':scope > measure');
  for (let index = 0; index < measures.length && index < sheet.SourceMeasures.length; index++) {
    let cursor = sheet.SourceMeasures[index].AbsoluteTimestamp.RealValue;
    let chordStart = cursor;
    const entries: { element: Element; start: number; duration: number }[] = [];
    for (const element of Array.from(measures[index].children)) {
      if (element.localName === 'attributes') {
        const updated = Number(element.querySelector('divisions')?.textContent);
        if (updated > 0) divisions = updated;
        for (const transpose of element.querySelectorAll('transpose')) {
          entries.push({ element: transpose, start: cursor, duration: 0 });
        }
        continue;
      }
      if (element.localName !== 'note' && element.localName !== 'backup' && element.localName !== 'forward') continue;
      const duration = Number(element.querySelector('duration')?.textContent) / (4 * divisions);
      if (!Number.isFinite(duration) || duration <= 0) continue;
      if (element.localName === 'backup') cursor -= duration;
      else if (element.localName === 'forward') cursor += duration;
      else if (!element.querySelector('grace')) {
        if (!element.querySelector('chord')) {
          chordStart = cursor;
          cursor += duration;
        }
        if (element.querySelector('pitch') && !element.querySelector('cue')) {
          entries.push({ element, start: chordStart, duration });
        }
      }
    }
    // Read in musical order after <backup>. A zero-duration transpose comes before notes at its onset.
    entries.sort((left, right) => left.start - right.start || left.duration - right.duration);
    for (const { element, start, duration } of entries) {
      if (element.localName === 'transpose') {
        const staff = Number(element.getAttribute('number'));
        if (!staff) transposes.clear();
        const semitones = Number(element.querySelector('chromatic')?.textContent)
          + 12 * Number(element.querySelector('octave-change')?.textContent ?? 0);
        const double = element.querySelector('double');
        let doubling = 0;
        if (double) doubling = double.getAttribute('above') === 'yes' ? 12 : -12;
        transposes.set(staff, { semitones, doubling });
        continue;
      }
      const pitch = element.querySelector('pitch')!;
      const transpose = transposes.get(Number(element.querySelector('staff')?.textContent ?? 1)) ?? transposes.get(0);
      const midi = (Number(pitch.querySelector('octave')?.textContent) + 1) * 12
        + steps[pitch.querySelector('step')?.textContent?.trim() ?? '']
        + Number(pitch.querySelector('alter')?.textContent ?? 0) + (transpose?.semitones ?? 0);
      const pitches = transpose?.doubling ? [midi, midi + transpose.doubling] : [midi];
      const voice = element.querySelector('voice')?.textContent ?? ('staff-' + (element.querySelector('staff')?.textContent ?? '1'));
      // Sound ties can exist without a visible <tied> notation. Other scores encode only the notation.
      let tieElements = element.querySelectorAll(':scope > tie');
      if (!tieElements.length) tieElements = element.querySelectorAll('notations > tied');
      const types = Array.from(tieElements, tie => tie.getAttribute('type'));
      for (const sounding of pitches) {
        if (!Number.isInteger(sounding) || sounding < 0 || sounding > 127) continue;
        const key = voice + ':' + sounding;
        const previous = ties.get(key);
        let note: PlaybackNote;
        if ((types.includes('stop') || types.includes('continue')) && previous && Math.abs(previous.end - start) < 1e-7) {
          note = previous;
          note.end = start + duration;
        } else {
          note = { midi: sounding, start, end: start + duration };
          notes.push(note);
        }
        if (types.includes('start') || types.includes('continue')) ties.set(key, note);
        else if (note === previous) ties.delete(key);
      }
    }
  }
  return notes;
}

export function buildPlaybackTimeline(sheet: MusicSheet, xml: Document): PlaybackTimeline {
  const secondsAt = tempoMap(sheet);
  const bars = sheet.SourceMeasures.map(measure => {
    const start = measure.AbsoluteTimestamp.RealValue;
    return { start: secondsAt(start), end: secondsAt(start + measure.Duration.RealValue) };
  });
  const notes = Array.from(xml.querySelectorAll('score-partwise > part'), part => partPlaybackNotes(part, sheet))
    .flat().sort((left, right) => left.start - right.start || left.midi - right.midi);
  for (const note of notes) {
    note.start = secondsAt(note.start);
    note.end = secondsAt(note.end);
  }
  return { notes, bars, secondsAt };
}
