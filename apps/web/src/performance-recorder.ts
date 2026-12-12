import { preparePianoPlayback } from './sound';
import { exportMidi, type RecordedNote } from './midi-file';

export function mountRecorder() {
  const record = document.querySelector<HTMLButtonElement>('#record-take')!;
  const play = document.querySelector<HTMLButtonElement>('#play-take')!;
  const save = document.querySelector<HTMLButtonElement>('#download-take')!;
  const summary = document.querySelector<HTMLElement>('#take-status')!;
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'button button--secondary button--small';
  document.querySelector('#open-score')!.before(stop);
  const storageKey = 'popuconnect.lastTake';
  let take: RecordedNote[] = [];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(stored) && stored.every(n => n && Number.isInteger(n.pitch) && n.pitch >= 0 && n.pitch <= 127 &&
      Number.isInteger(n.velocity) && n.velocity > 0 && n.velocity <= 127 && Number.isFinite(n.start) &&
      Number.isFinite(n.end) && n.start >= 0 && n.end >= n.start)) take = stored;
  } catch { /* A new take can still be recorded when storage is unavailable. */ }
  let mode: 'idle' | 'recording' | 'playing' = 'idle';
  let generation = 0;
  let began = 0;
  let draft: RecordedNote[] = [];
  const held = new Map<string, RecordedNote>();
  let playback: Awaited<ReturnType<typeof preparePianoPlayback>> | undefined;
  let timer: number | undefined;

  function render(message?: string): void {
    stop.hidden = mode === 'idle';
    stop.textContent = mode === 'recording' ? 'Stop recording' : 'Stop replay';
    record.textContent = mode === 'recording' ? 'Stop recording' : 'Record performance';
    record.disabled = mode === 'playing';
    play.textContent = mode === 'playing' ? 'Stop replay' : 'Play recording';
    play.disabled = !take.length || mode === 'recording';
    save.disabled = !take.length || mode === 'recording';
    const duration = take.reduce((last, note) => Math.max(last, note.end), 0);
    summary.textContent = message ?? (take.length ? take.length + ' notes · ' + (duration / 1000).toFixed(1) + ' s' : 'No recorded performance.');
  }

  function release(source: string, at: number): void {
    const note = held.get(source);
    if (!note) return;
    note.end = Math.max(note.start + 1, Math.round(at - began));
    held.delete(source);
  }

  function finish(message?: string, at = performance.now()): void {
    generation++;
    if (mode === 'recording') {
      for (const source of held.keys()) release(source, at);
      if (draft.length) {
        take = draft;
        try { localStorage.setItem(storageKey, JSON.stringify(take)); }
        catch { message = 'Recording is available for download in this tab. Browser storage is full or unavailable.'; }
      }
      draft = [];
    }
    mode = 'idle';
    window.clearTimeout(timer);
    playback?.silence();
    playback = undefined;
    render(message);
  }
  record.addEventListener('click', event => {
    if (mode === 'recording') { finish(undefined, event.timeStamp); return; }
    mode = 'recording';
    began = event.timeStamp;
    render('Recording…');
    document.querySelector<HTMLDialogElement>('#app-settings')!.close();
  });
  play.addEventListener('click', async () => {
    if (mode === 'playing') { finish(); return; }
    const session = ++generation;
    mode = 'playing';
    render();
    const failed = () => { if (session === generation) finish('Could not replay the recording. Check browser audio.'); };
    try {
      const notes = [...take].sort((a, b) => a.start - b.start);
      const audio = await preparePianoPlayback(notes.map(note => note.pitch));
      if (session !== generation) return;
      playback = audio;
      let origin = audio.now + 0.025;
      const end = notes.reduce((last, note) => Math.max(last, note.end), 0) / 1000;
      let index = 0;
      function schedule(): void {
        if (session !== generation) return;
        try {
          const now = audio.now;
          // Resume at the next attack if the tab was suspended beyond the scheduling window.
          if (index < notes.length && origin + notes[index].start / 1000 < now) {
            origin = now - notes[index].start / 1000;
          }
          while (index < notes.length && origin + notes[index].start / 1000 <= now + 0.25) {
            const note = notes[index++];
            audio.play(note.pitch, origin + note.start / 1000, (note.end - note.start) / 1000, 0, note.velocity);
          }
          if (index === notes.length && now >= origin + end) {
            playback = undefined;
            finish();
          } else {
            timer = window.setTimeout(schedule, 50);
          }
        } catch { failed(); }
      }
      schedule();
    } catch { failed(); }
  });
  save.addEventListener('click', () => {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([exportMidi(take)], { type: 'audio/midi' }));
    link.href = url;
    link.download = 'PopuConnect-performance.mid';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  stop.addEventListener('click', event => finish(undefined, event.timeStamp));
  window.addEventListener('pagehide', event => finish(undefined, event.timeStamp));
  render();
  return {
    stopReplay() {
      if (mode === 'playing') finish();
    },
    press(source: string, pitch: number, velocity: number, at: number) {
      if (mode !== 'recording' || at < began) return;
      release(source, at);
      const start = Math.round(at - began);
      const note = { pitch, velocity, start, end: start + 1 };
      draft.push(note);
      held.set(source, note);
    },
    release,
  };
}
