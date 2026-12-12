import { audioContext, enableSound } from './sound';

export function mountMetronome() {
  const tempo = document.querySelector<HTMLInputElement>('#beat-tempo')!;
  const count = document.querySelector<HTMLInputElement>('#beat-count')!;
  const toggle = document.querySelector<HTMLButtonElement>('#metronome-toggle')!;
  const status = document.querySelector<HTMLElement>('#metronome-status')!;
  const stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.className = 'button button--secondary button--small';
  stopButton.hidden = true;
  stopButton.title = 'Stop metronome';
  document.querySelector('#open-settings')!.before(stopButton);

  let active = false;
  let session = 0;
  let beat = 0;
  let next = 0;
  let timer: number | undefined;
  const clicks = new Set<OscillatorNode>();
  let bpm = 100;
  let beatsPerBar = 4;
  for (const field of [tempo, count]) {
    try {
      const saved = localStorage.getItem(field.id);
      if (saved !== null) field.value = saved;
    } catch { /* Settings can be used without storage. */ }
    if (!field.value || !field.validity.valid) field.value = field.defaultValue;
    if (field === tempo) bpm = field.valueAsNumber;
    else beatsPerBar = field.valueAsNumber;
    field.addEventListener('change', () => {
      if (!field.value || !field.validity.valid) field.value = field.defaultValue;
      if (field === tempo) bpm = field.valueAsNumber;
      else beatsPerBar = field.valueAsNumber;
      try { localStorage.setItem(field.id, field.value); } catch { /* Session-only preference. */ }
      if (active) {
        stop();
        void start();
      }
    });
  }

  function stop(): void {
    session++;
    active = false;
    window.clearTimeout(timer);
    for (const click of clicks) click.stop();
    clicks.clear();
    toggle.textContent = 'Start metronome';
    stopButton.hidden = true;
  }

  function schedule(): void {
    const context = audioContext();
    const beatSeconds = 60 / bpm;
    if (next < context.currentTime) {
      const skipped = Math.ceil((context.currentTime - next) / beatSeconds);
      next += skipped * beatSeconds;
      beat = (beat + skipped) % beatsPerBar;
    }
    while (next < context.currentTime + 0.12) {
      const click = context.createOscillator();
      const gain = context.createGain();
      click.frequency.value = beat === 0 ? 1300 : 850;
      gain.gain.setValueAtTime(0.0001, next);
      gain.gain.exponentialRampToValueAtTime(0.19, next + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, next + 0.045);
      click.connect(gain).connect(context.destination);
      clicks.add(click);
      click.onended = () => { clicks.delete(click); click.disconnect(); gain.disconnect(); };
      click.start(next);
      click.stop(next + 0.05);
      next += beatSeconds;
      beat = (beat + 1) % beatsPerBar;
    }
    timer = window.setTimeout(schedule, 25);
  }

  async function start(): Promise<void> {
    const request = ++session;
    active = true;
    toggle.textContent = 'Stop metronome';
    stopButton.textContent = 'Stop · ' + tempo.value + ' BPM';
    stopButton.hidden = false;
    status.hidden = true;
    try {
      await enableSound();
      if (request !== session) return;
      beat = 0;
      next = audioContext().currentTime + 0.025;
      schedule();
    } catch {
      if (request !== session) return;
      stop();
      status.textContent = 'Could not start the metronome. Check browser audio and try again.';
      status.hidden = false;
    }
  }
  toggle.addEventListener('click', () => { if (active) stop(); else void start(); });
  stopButton.addEventListener('click', stop);
  window.addEventListener('pagehide', stop);
  return {
    mute(muted: boolean) {
      if (muted && active) stop();
      toggle.disabled = muted;
    },
  };
}
