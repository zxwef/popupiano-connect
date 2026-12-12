import { extraPianoNotes, mainPianoNotes } from './lighting.ts';
import { noteName } from './music.ts';

function span(low: number, high: number): number[] {
  return Array.from({ length: high - low + 1 }, (_, index) => low + index);
}

export const presets = new Map<string, number[]>([
  ['25', span(48, 72)],
  ['main', mainPianoNotes],
  ['32', span(41, 72)],
  ['37', span(48, 84)],
  ['49', span(36, 84)],
  ['extended', [...extraPianoNotes, ...mainPianoNotes]],
  ['61', span(36, 96)],
  ['76', span(28, 103)],
  ['88', span(21, 108)],
]);

export function rangeNotes(value: string): number[] | undefined {
  const preset = presets.get(value);
  if (preset) return preset;
  if (!/^custom:\d{1,3}:\d{1,3}$/.test(value)) return;
  const [, low, high] = value.split(':').map(Number);
  if (low <= high && high <= 127) return span(low, high);
}

export function mountKeyboardRange(select: HTMLSelectElement, changed: () => void, viewChanged: () => void) {
  const down = document.querySelector<HTMLButtonElement>('#octave-down')!;
  const up = document.querySelector<HTMLButtonElement>('#octave-up')!;
  const reset = document.querySelector<HTMLButtonElement>('#octave-reset')!;
  let octaves = 0;
  const custom = document.querySelector<HTMLElement>('#custom-range')!;
  const low = document.querySelector<HTMLSelectElement>('#range-low')!;
  const high = document.querySelector<HTMLSelectElement>('#range-high')!;
  const calibrate = document.querySelector<HTMLButtonElement>('#calibrate')!;
  const prompt = document.querySelector<HTMLElement>('#calibration-status')!;
  let firstKey: number | undefined;
  let listening = false;
  let deviceId = '';
  let scoreRange: string | undefined;
  let deviceRange: string | undefined;

  for (const [id, notes] of presets) {
    const bounds = noteName(notes[0]) + '–' + noteName(notes.at(-1)!);
    let name = notes.length + ' keys · ' + bounds;
    if (id === 'main') name = 'PopuPiano (29 keys)';
    if (id === 'extended') name = 'With ExtraPiano (53 keys)';
    select.add(new Option(name, id));
  }
  select.add(new Option('Custom range', 'custom'));
  for (const field of [low, high]) {
    for (let note = 0; note < 128; note++) field.add(new Option(noteName(note) + ' · ' + note, String(note)));
  }

  function savedRange(key: string): string | undefined {
    try {
      const value = localStorage.getItem(key);
      if (value && rangeNotes(value)) return value;
    } catch { /* Use the session range. */ }
  }

  let defaultRange = savedRange('popuconnect.keyRange') ?? 'extended';

  function stopCalibration(): void {
    firstKey = undefined;
    listening = false;
    calibrate.textContent = 'Calibrate with MIDI';
    prompt.textContent = '';
    prompt.hidden = true;
  }

  function display(value: string): void {
    stopCalibration();
    const notes = rangeNotes(value)!;
    select.value = presets.has(value) ? value : 'custom';
    low.value = String(notes[0]);
    high.value = String(notes.at(-1));
    custom.hidden = select.value !== 'custom';
    let saved = 0;
    try { saved = Number(localStorage.getItem(viewKey())); } catch { /* Start at the original octave. */ }
    setOctaves(Number.isInteger(saved) ? saved : 0);
  }

  function viewKey(): string {
    return 'popuconnect.octave.' + deviceId + '.' + value();
  }

  function setOctaves(next: number): void {
    const min = -Math.floor(Number(low.value) / 12);
    const max = Math.floor((127 - Number(high.value)) / 12);
    octaves = Math.max(min, Math.min(max, next));
    down.disabled = octaves === min;
    up.disabled = octaves === max;
    reset.disabled = octaves === 0;
    reset.textContent = 'Octave ' + (octaves > 0 ? '+' : '') + octaves;
  }

  function shift(next: number): void {
    setOctaves(next);
    try { localStorage.setItem(viewKey(), String(octaves)); } catch { /* Keep this view for the session. */ }
    viewChanged();
  }

  down.addEventListener('click', () => shift(octaves - 1));
  up.addEventListener('click', () => shift(octaves + 1));
  reset.addEventListener('click', () => shift(0));

  function value(): string {
    return select.value === 'custom' ? 'custom:' + low.value + ':' + high.value : select.value;
  }

  function commit(): void {
    const selection = value();
    display(selection);
    let key = 'popuconnect.keyRange';
    if (deviceId) {
      deviceRange = selection;
      key = 'popuconnect.range.' + deviceId;
    } else if (scoreRange !== undefined) {
      scoreRange = selection;
      changed();
      return;
    } else {
      defaultRange = selection;
    }
    try { localStorage.setItem(key, selection); } catch { /* Keep the current selection. */ }
    changed();
  }

  select.addEventListener('change', commit);
  for (const field of [low, high]) {
    field.addEventListener('change', () => {
      if (Number(low.value) > Number(high.value)) {
        if (field === low) high.value = low.value;
        else low.value = high.value;
      }
      commit();
    });
  }
  calibrate.addEventListener('click', () => {
    if (listening) return stopCalibration();
    listening = true;
    calibrate.textContent = 'Cancel calibration';
    prompt.hidden = false;
    prompt.textContent = 'Press the leftmost key on your MIDI keyboard.';
  });
  select.closest('dialog')!.addEventListener('close', stopCalibration);
  display(defaultRange);

  return {
    notes: () => rangeNotes(value())!,
    visibleNotes: () => span(Number(low.value) + octaves * 12, Number(high.value) + octaves * 12),
    scoreRange: () => scoreRange ?? defaultRange,
    loadScore(saved?: string) {
      scoreRange = saved && rangeNotes(saved) ? saved : defaultRange;
      display(deviceRange ?? scoreRange);
    },
    closeScore() {
      scoreRange = undefined;
      display(deviceRange ?? defaultRange);
    },
    setDevice(id: string, name: string) {
      if (deviceId === id) return;
      deviceId = id;
      calibrate.disabled = !id.startsWith('input:');
      deviceRange = undefined;
      if (id) {
        deviceRange = savedRange('popuconnect.range.' + id);
        if (!deviceRange && /\bPSR[\s-]*S650\b/i.test(name)) deviceRange = '61';
      }
      const previous = value();
      const previousOctaves = octaves;
      display(deviceRange ?? scoreRange ?? defaultRange);
      if (previous !== value()) changed();
      else if (previousOctaves !== octaves) viewChanged();
    },
    calibrating: () => listening,
    capture(note: number) {
      // Layered keyboards may send the same physical key on several channels.
      if (note === firstKey) return;
      if (firstKey === undefined || note < firstKey) {
        firstKey = note;
        prompt.textContent = 'Left key: ' + noteName(note) + '. Press the rightmost key.';
        return;
      }
      select.value = 'custom';
      low.value = String(firstKey);
      high.value = String(note);
      commit();
    },
  };
}
