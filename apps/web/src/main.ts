import './styles.css';
import { mountMetronome } from './metronome';
import { chordNotes, chords, firstNote, noteName, pitchClasses, scaleNotes, scales } from './music';
import { lightsOffFrames, patternFrames, popuPianoPorts, sendFrames, type LightingOutput } from './lighting';
import { chooseBluetoothPiano, connectBluetoothPiano, type BluetoothMidiConnection } from './bluetooth';
import { waitForBrowser } from './browser-request';
import { savedPort, savePort, selectPort, channelSelect } from './midi-ports';
import { readNoteEvent } from './midi-input';
import { mountRecorder } from './performance-recorder';
import { midiOutput, soundSource, setSoundSource, type SoundSource } from './midi-output';
import { Sustain } from './sustain';
import { closeBrowserAudio, enableSound, holdNote, playNotes } from './sound';
import { mountSheetMusic } from './sheet-music/sheet-music';
import { extraPianoNotes, isPopuPiano } from './lighting';
import { rememberPreference } from './preferences';
import { renderPlayedStaff } from './played-staff';

const controls = {
  chord: document.querySelector<HTMLButtonElement>('#mode-chord')!,
  scale: document.querySelector<HTMLButtonElement>('#mode-scale')!,
  tonic: document.querySelector<HTMLSelectElement>('#tonic')!,
  pattern: document.querySelector<HTMLSelectElement>('#pattern')!,
  inversion: document.querySelector<HTMLSelectElement>('#inversion')!,
  inversionField: document.querySelector<HTMLLabelElement>('#inversion-field')!,
  listen: document.querySelector<HTMLButtonElement>('#listen')!,
  audioStatus: document.querySelector<HTMLParagraphElement>('#audio-status')!,
  keyboard: document.querySelector<HTMLDivElement>('#keys')!,
  computerOctave: document.querySelector<HTMLSelectElement>('#computer-octave')!,
  noteList: document.querySelector<HTMLUListElement>('#note-list')!,
  customColor: document.querySelector<HTMLInputElement>('#custom-color')!,
  swatches: document.querySelectorAll<HTMLButtonElement>('.palette__swatch'),
  noteColors: document.querySelector<HTMLDivElement>('#note-colors')!,
  resetColors: document.querySelector<HTMLButtonElement>('#reset-colors')!,
  connect: document.querySelector<HTMLButtonElement>('#connect-midi')!,
  bluetooth: document.querySelector<HTMLButtonElement>('#connect-bluetooth')!,
  connectionFeedback: document.querySelector<HTMLParagraphElement>('#connection-feedback')!,
  midiWarning: document.querySelector<HTMLElement>('#midi-warning')!,
  midiStatus: document.querySelector<HTMLSpanElement>('#midi-status')!,
  output: document.querySelector<HTMLSelectElement>('#output')!,
  outputField: document.querySelector<HTMLLabelElement>('#output-field')!,
  input: document.querySelector<HTMLSelectElement>('#input')!,
  allowLights: document.querySelector<HTMLButtonElement>('#allow-lights')!,
  lights: document.querySelector<HTMLElement>('.lights')!,
  sustain: document.querySelector<HTMLButtonElement>('#sustain')!,
  inputField: document.querySelector<HTMLLabelElement>('#input-field')!,
  ports: document.querySelector<HTMLDivElement>('#midi-ports')!,
  lightsHint: document.querySelector<HTMLParagraphElement>('#lights-hint')!,
  lightsStatus: document.querySelector<HTMLParagraphElement>('#lights-status')!,
  apply: document.querySelector<HTMLButtonElement>('#apply-lights')!,
  off: document.querySelector<HTMLButtonElement>('#lights-off')!,
  sysex: document.querySelector<HTMLPreElement>('#sysex')!,
};

let mode: 'chord' | 'scale' = 'chord';
const choices = { chord: 0, scale: 0, inversion: 0 };
let scheduledNotes: number[] = [];
let highlightedNotes: number[] = [];
let midiAccess: MIDIAccess | undefined;
let bluetooth: BluetoothMidiConnection | undefined;
let connectionPrompt: { transport: 'MIDI' | 'Bluetooth'; controller: AbortController } | undefined;
let switchingTransport = false;
let outputId = savedPort('output');
let inputId = savedPort('input');
let pedalId = savedPort('pedal');
let inputPort: MIDIInput | undefined;
let pedalPort: MIDIInput | undefined;
let outputPort: MIDIOutput | undefined;
let manualLights: AbortController | undefined;
const pianoKeys = new Map<number, HTMLButtonElement>();
const playingTimers = new Map<number, number>();
const sustain = new Sustain();
interface HeldKey {
  note: number;
  channel?: number;
  release?: (fast?: boolean) => void;
  midiOff?: () => void;
}
const heldKeys = new Map<string, HeldKey>();
const noteColors = new Map<number, string>();
const notePickers = new Map<number, HTMLInputElement>();
const computerKeys = 'awsedftgyhujk';
const blackClasses = new Set([1, 3, 6, 8, 10]);

function paintPressed(note: number): void {
  const active = playingTimers.has(note) || [...heldKeys.values()].some(key => key.note === note);
  pianoKeys.get(note)?.classList.toggle('keyboard__key--playing', active);
}

function paintPedal(): void {
  controls.sustain.setAttribute('aria-pressed', String(sustain.active));
  const sustained = sustain.sustainedNotes();
  for (const [note, key] of pianoKeys) key.classList.toggle('keyboard__key--sustained', sustained.has(note));
}

function virtualPedal(source: string, down: boolean): void {
  sustain.setVirtual(source, down);
  if (soundSource === 'midi') midiOutput.sustain(sustain.virtualDown);
  paintPedal();
}

function releaseKey(source: string, releasedAt: number, fast = false): void {
  const held = heldKeys.get(source);
  if (!held) return;
  heldKeys.delete(source);
  recorder.release(source, releasedAt);
  held.midiOff?.();
  sustain.release(held, fast);
  if (sustain.active) paintPedal();
  paintPressed(held.note);
  updatePlayedStaff();
}

function releaseKeys(prefix: string, releasedAt: number, fast = false): void {
  for (const source of heldKeys.keys()) {
    if (source.startsWith(prefix)) releaseKey(source, releasedAt, fast);
  }
}

function resetLiveNotes(): void {
  releaseKeys('', performance.now(), true);
  sustain.reset();
  paintPedal();
  if (soundSource === 'midi') {
    stopPlayback();
    midiOutput.reset();
  }
}

function stopPlayback(): void {
  sheetMusic.pausePlayback();
  recorder.stopReplay();
}

function audioError(): void {
  controls.audioStatus.textContent = 'The browser could not play audio. Try pressing a key again.';
  controls.audioStatus.hidden = false;
}

function pressKey(source: string, note: number, velocity: number, attackedAt: number, duration?: number, channel?: number): void {
  const newPress = duration !== undefined || heldKeys.get(source)?.note !== note;
  releaseKey(source, attackedAt);
  controls.audioStatus.hidden = true;
  sustain.retrigger(note, channel);
  if (sustain.active) paintPedal();
  const held: HeldKey = { note, channel };
  heldKeys.set(source, held);
  recorder.press(source, note, velocity, attackedAt);
  paintPressed(note);
  updatePlayedStaff();
  try {
    if (soundSource === 'browser') held.release = holdNote(note, velocity, audioError);
    if (soundSource === 'midi' && channel === undefined) held.midiOff = midiOutput.press(note, velocity);
  } catch {
    audioError();
  }
  if (duration !== undefined) {
    window.setTimeout(() => {
      if (heldKeys.get(source) === held) releaseKey(source, attackedAt + duration);
    }, duration);
  }
  if (newPress) sheetMusic.pressNote(note, attackedAt);
}

function animateNote(note: number, duration = 280): void {
  window.clearTimeout(playingTimers.get(note));
  playingTimers.set(note, window.setTimeout(() => {
    playingTimers.delete(note);
    paintPressed(note);
  }, duration));
  paintPressed(note);
}

async function play(notes: readonly number[], step = 0): Promise<void> {
  controls.audioStatus.hidden = true;
  try {
    await playNotes(notes, step);
    notes.forEach((note, index) => window.setTimeout(() => animateNote(note), index * step * 1000));
  } catch {
    audioError();
  }
}

controls.tonic.replaceChildren(...pitchClasses.map((name, index) => new Option(name, String(index))));

for (let note = 0; note < 128; note++) {
  const name = noteName(note);
  const black = blackClasses.has(note % 12);
  const key = document.createElement('button');
  key.type = 'button';
  key.className = 'keyboard__key' + (black ? ' keyboard__key--sharp' : '');
  key.setAttribute('aria-label', name);
  key.title = name;
  key.hidden = true;
  key.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    controls.keyboard.focus({ preventScroll: true });
    key.setPointerCapture(event.pointerId);
    pressKey('pointer:' + event.pointerId, note, 94, event.timeStamp);
  });
  const releasePointer = (event: PointerEvent) => releaseKey('pointer:' + event.pointerId, event.timeStamp);
  key.addEventListener('pointerup', releasePointer);
  key.addEventListener('pointercancel', releasePointer);
  key.addEventListener('lostpointercapture', releasePointer);
  key.addEventListener('click', event => {
    if (event.detail === 0) pressKey('button:' + note, note, 94, event.timeStamp, 180);
  });
  pianoKeys.set(note, key);
  controls.keyboard.append(key);
}

controls.keyboard.tabIndex = -1;
const keyboardRange = document.querySelector<HTMLParagraphElement>('.keyboard__range')!;
let displayedNotes: readonly number[] = [];
let extendedRange = false;

function setKeyboardRange(notes: readonly number[]): void {
  displayedNotes = notes;
  const low = notes[0];
  const high = notes.at(-1)!;
  // Reserve space for a partial white key at either black-key boundary.
  let whiteKeys = blackClasses.has(low % 12) ? 1 : 0;
  let whiteCount = whiteKeys + notes.filter(note => !blackClasses.has(note % 12)).length;
  if (blackClasses.has(high % 12)) whiteCount++;
  for (const [note, key] of pianoKeys) {
    key.hidden = note < low || note > high;
    if (key.hidden) continue;
    if (blackClasses.has(note % 12)) key.style.setProperty('--position', (whiteKeys / whiteCount * 100) + '%');
    else key.style.gridColumn = String(++whiteKeys);
    key.textContent = note % 12 === 0 || note === high ? noteName(note) : '';
  }

  const range = noteName(low) + '–' + noteName(high);
  keyboardRange.textContent = range + ' · ' + notes.length + ' keys';
  controls.keyboard.setAttribute('aria-label', 'Virtual keyboard from ' + range);
  controls.keyboard.style.setProperty('--white-key-count', String(whiteCount));

  const octave = Number(controls.computerOctave.value);
  const octaves = [];
  for (let start = low; start < high || start === low; start += 12 - start % 12) {
    const end = Math.min(start + 12, high);
    octaves.push(new Option(noteName(start) + '–' + noteName(end), String(start)));
  }
  controls.computerOctave.replaceChildren(...octaves);
  const selected = octaves.find(option => Number(option.value) === octave) ?? octaves.find(option => option.value === '60');
  if (selected) controls.computerOctave.value = selected.value;
}

controls.keyboard.closest('.keyboard')!.after(controls.audioStatus);
const sheetMusic = mountSheetMusic(pianoKeys, setKeyboardRange, renderPattern, selectedOutput);
const metronome = mountMetronome();
const recorder = mountRecorder();
const pedalInput = document.querySelector<HTMLSelectElement>('#pedal-input')!;
const pedalRouting = document.querySelector<HTMLElement>('#pedal-routing')!;
pedalInput.add(new Option('Connect MIDI to select a pedal', ''));
pedalInput.disabled = true;
const receiveChannel = channelSelect('#receive-channel', 'All channels (Omni)');
const pedalChannel = channelSelect('#pedal-channel', 'All keyboard channels');
const sendChannel = channelSelect('#send-channel');
const soundSelect = document.querySelector<HTMLSelectElement>('#sound-source')!;
const spaceSustain = document.querySelector<HTMLInputElement>('#space-sustain')!;
const soundHint = document.querySelector<HTMLElement>('#midi-sound-hint')!;

function configureSound(): void {
  if (soundSelect.value !== soundSource) {
    stopPlayback();
    metronome.mute(true);
    if (soundSource === 'browser') closeBrowserAudio();
    setSoundSource(soundSelect.value as SoundSource);
  }
  metronome.mute(soundSource === 'silent');
  soundHint.hidden = soundSource !== 'midi';
  controls.midiWarning.hidden = soundSource !== 'midi' || Boolean(outputPort);
  controls.midiWarning.textContent = 'MIDI Output needs a connected output. Select a port or choose Browser Audio in Settings.';
  midiOutput.configure(soundSource === 'midi' ? outputPort : undefined, Number(sendChannel.value));
  sustain.target = pedalChannel.value ? Number(pedalChannel.value) : undefined;
  controls.sustain.title = spaceSustain.checked ? 'Hold for sustain. Space works when no score is open.' : 'Hold for sustain';
}

for (const field of [soundSelect, sendChannel, receiveChannel, pedalChannel, spaceSustain]) {
  rememberPreference(field.id, field);
  field.addEventListener('change', () => {
    resetLiveNotes();
    configureSound();
  });
}
configureSound();
midiOutput.onError = () => {
  controls.midiWarning.textContent = 'Could not send MIDI. Check the selected output and reconnect the device.';
  controls.midiWarning.hidden = false;
};

function renderPattern(): void {
  if (!showChordsAndScales.checked || workbench.hasAttribute('data-score-open')) return;
  const notes = sheetMusic.range.notes();
  const low = notes[0];
  const high = notes.at(-1)!;
  extendedRange = extraPianoNotes.some(note => notes.includes(note));
  let root = firstNote + Number(controls.tonic.value) + sheetMusic.range.semitones();
  while (root < low) root += 12;
  while (root > high || (root + 12 > high && root - 12 >= low)) root -= 12;
  const color = controls.customColor.value;
  const group = mode === 'chord' ? chords[choices.chord] : scales[choices.scale];
  if (mode === 'chord') {
    const names = ['Root position', 'First inversion', 'Second inversion', 'Third inversion', 'Fourth inversion'];
    const inversion = Math.min(choices.inversion, group.intervals.length - 1);
    controls.inversion.replaceChildren(...group.intervals.map((_, index) => new Option(names[index], String(index))));
    controls.inversion.value = String(inversion);
    choices.inversion = inversion;
    scheduledNotes = chordNotes(root, group.intervals, inversion, high).filter(note => note >= low);
    highlightedNotes = scheduledNotes;
  } else {
    scheduledNotes = [...group.intervals.map(interval => root + interval), root + 12].filter(note => note >= low && note <= high);
    highlightedNotes = scaleNotes(root, group.intervals, low, high);
  }
  const labels = mode === 'chord' ? scheduledNotes.map(noteName) : group.intervals.map(interval => pitchClasses[(root + interval + 12) % 12]);
  controls.noteList.replaceChildren(...labels.map(label => {
    const item = document.createElement('li');
    item.className = 'keyboard__note';
    item.textContent = label;
    return item;
  }));
  for (const [note, key] of pianoKeys) {
    key.classList.toggle('keyboard__key--selected', highlightedNotes.includes(note));
    key.style.setProperty('--note-color', noteColors.get(note % 12) ?? color);
  }
  controls.sysex.textContent = patternFrames(highlightedNotes, color, noteColors, extendedRange)
    .map(frame => frame.map(byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ')).join('\n\n');
}

function setMode(next: typeof mode): void {
  mode = next;
  for (const [name, button] of [['chord', controls.chord], ['scale', controls.scale]] as const) {
    const active = name === mode;
    button.classList.toggle('mode-switch__button--active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  const patterns = mode === 'chord' ? chords : scales;
  controls.pattern.replaceChildren(...patterns.map((pattern, index) => new Option(pattern.label, String(index))));
  controls.pattern.value = String(choices[mode]);
  controls.inversionField.hidden = mode !== 'chord';
  renderPattern();
}

controls.chord.addEventListener('click', () => setMode('chord'));
controls.scale.addEventListener('click', () => setMode('scale'));
controls.tonic.addEventListener('change', renderPattern);
controls.pattern.addEventListener('change', () => {
  choices[mode] = Number(controls.pattern.value);
  renderPattern();
});
controls.inversion.addEventListener('change', () => {
  choices.inversion = Number(controls.inversion.value);
  renderPattern();
});
controls.listen.addEventListener('click', async () => {
  const notes = [...scheduledNotes];
  const step = mode === 'scale' ? 0.22 : 0;
  controls.listen.disabled = true;
  await play(notes, step);
  window.setTimeout(() => { controls.listen.disabled = false; }, step ? notes.length * step * 1000 : 400);
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]') ||
    (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]'))) return;
  if (event.code === 'Space' && spaceSustain.checked) {
    if (event.target instanceof Element && event.target.closest('button, a, summary, [role="button"], [role="slider"]')) return;
    event.preventDefault();
    if (!event.repeat) virtualPedal('space', true);
    return;
  }
  if (event.repeat || !event.code.startsWith('Key')) return;
  const index = computerKeys.indexOf(event.code.slice(3).toLowerCase());
  if (index < 0) return;
  const note = Number(controls.computerOctave.value) + index;
  if (!displayedNotes.includes(note)) return;
  event.preventDefault();
  pressKey('pc:' + event.code, note, 94, event.timeStamp);
});
document.addEventListener('keyup', event => {
  if (event.code === 'Space') virtualPedal('space', false);
  else releaseKey('pc:' + event.code, event.timeStamp);
});
controls.sustain.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  controls.sustain.setPointerCapture(event.pointerId);
  virtualPedal(String(event.pointerId), true);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  controls.sustain.addEventListener(type, event => virtualPedal(String(event.pointerId), false));
}
controls.sustain.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || (event.code === 'Space' && !spaceSustain.checked)) return;
  if (event.code === 'Space' || event.code === 'Enter') virtualPedal(event.code, true);
});
controls.sustain.addEventListener('keyup', event => virtualPedal(event.code, false));
controls.sustain.addEventListener('blur', () => {
  virtualPedal('Enter', false);
  virtualPedal('Space', false);
});
window.addEventListener('blur', resetLiveNotes);
window.addEventListener('pagehide', resetLiveNotes);

function setColor(color: string): void {
  controls.customColor.value = color;
  document.documentElement.style.setProperty('--note-color', color);
  for (const swatch of controls.swatches) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color));
  for (const [pitch, picker] of notePickers) {
    if (!noteColors.has(pitch)) picker.value = color;
  }
  renderPattern();
}

for (const swatch of controls.swatches) {
  swatch.addEventListener('click', () => setColor(swatch.dataset.color!));
}
controls.customColor.addEventListener('input', () => setColor(controls.customColor.value));

for (const [pitch, name] of pitchClasses.entries()) {
  const field = document.createElement('label');
  field.className = 'palette-editor__note';
  field.textContent = name;
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'palette-editor__input';
  picker.setAttribute('aria-label', name + ' note color');
  picker.value = controls.customColor.value;
  picker.addEventListener('input', () => {
    noteColors.set(pitch, picker.value);
    renderPattern();
  });
  notePickers.set(pitch, picker);
  field.append(picker);
  controls.noteColors.append(field);
}
controls.resetColors.addEventListener('click', () => {
  noteColors.clear();
  setColor(controls.customColor.value);
});

const workbench = document.querySelector<HTMLElement>('.workbench')!;
const showPlayedStaff = document.querySelector<HTMLInputElement>('#show-played-staff')!;
const playedStaffPanel = document.querySelector<HTMLElement>('.played-staff')!;
const playedStaff = document.querySelector<SVGSVGElement>('#played-staff')!;
controls.keyboard.closest('.keyboard')!.before(playedStaffPanel);
const showChordsAndScales = document.querySelector<HTMLInputElement>('#show-chords-scales')!;

function updatePlayedStaff(): void {
  if (showPlayedStaff.checked) {
    renderPlayedStaff(playedStaff, Array.from(heldKeys.values(), key => key.note));
  }
}

function updatePlayedStaffVisibility(): void {
  playedStaffPanel.hidden = !showPlayedStaff.checked;
  workbench.toggleAttribute('data-show-played-staff', showPlayedStaff.checked);
  updatePlayedStaff();
}

rememberPreference('showPlayedStaff', showPlayedStaff);
showPlayedStaff.addEventListener('change', updatePlayedStaffVisibility);
updatePlayedStaffVisibility();

function updatePatternVisibility(): void {
  const enabled = showChordsAndScales.checked;
  workbench.toggleAttribute('data-show-patterns', enabled);
  if (enabled) renderPattern();
  else {
    for (const key of pianoKeys.values()) key.classList.remove('keyboard__key--selected');
  }
}

rememberPreference('showChordsAndScales', showChordsAndScales);
showChordsAndScales.addEventListener('change', updatePatternVisibility);
workbench.toggleAttribute('data-show-patterns', showChordsAndScales.checked);

const topbar = document.querySelector<HTMLElement>('.topbar')!;
topbar.inert = workbench.inert = true;
document.body.dataset.appLoading = 'restoring';
void sheetMusic.ready.then(() => {
  topbar.inert = workbench.inert = false;
  document.body.removeAttribute('data-app-loading');
});

function selectedOutput(): LightingOutput | undefined {
  if (switchingTransport) return;
  if (bluetooth) return bluetooth.output;
  if (midiAccess?.sysexEnabled && outputPort && isPopuPiano(outputPort.name)) return outputPort;
}

function handleMidiMessage(data: ArrayLike<number> | null, at = performance.now(), separate = false): void {
  const event = readNoteEvent(data);
  if (!event) return;
  const channel = event.channel;
  if (!separate && receiveChannel.value && channel !== Number(receiveChannel.value)) return;
  if (event.kind === 'sustain' || event.kind === 'resetControllers') {
    sustain.setPedal(channel, event.kind === 'sustain' && event.down, separate);
    paintPedal();
    return;
  }
  if (separate) return;
  const prefix = 'midi:' + channel + ':';
  if (event.kind === 'releaseChannel') {
    const allSoundOff = data?.[1] === 120;
    releaseKeys(prefix, at, allSoundOff);
    if (allSoundOff) {
      sustain.reset(channel);
      paintPedal();
    }
  } else if (event.kind === 'release') {
    releaseKey(prefix + event.note, at);
  } else if (sheetMusic.range.calibrating()) {
    sheetMusic.range.capture(event.note);
  } else {
    pressKey(prefix + event.note, event.note, event.velocity, at, undefined, channel);
  }
}

async function listenOn(input?: MIDIInput, pedal?: MIDIInput): Promise<void> {
  if (inputPort === input && pedalPort === pedal) return;
  const old = [inputPort, pedalPort];
  if (inputPort || pedalPort) resetLiveNotes();
  inputPort = input;
  pedalPort = pedal;
  for (const port of old) {
    if (port) port.onmidimessage = null;
  }
  if (input) input.onmidimessage = event => {
    if (inputPort === input) handleMidiMessage(event.data, event.timeStamp);
  };
  if (pedal) pedal.onmidimessage = event => {
    if (pedalPort === pedal) handleMidiMessage(event.data, event.timeStamp, true);
  };
  for (const port of old) {
    if (!port || port === inputPort || port === pedalPort) continue;
    await port.close().catch(() => {});
    // A timed-out Bluetooth switch can select the port while its close is still pending.
    if ((inputPort === port || pedalPort === port) && port.connection === 'closed') await port.open().catch(() => {});
  }
}

function updateMidiButtons(): void {
  const canLight = Boolean(selectedOutput());
  const lightingDevice = isPopuPiano(bluetooth?.name ?? outputPort?.name);
  controls.lights.hidden = !lightingDevice && Boolean(midiAccess || bluetooth);
  controls.allowLights.hidden = !lightingDevice || Boolean(bluetooth) || canLight;
  controls.allowLights.disabled = Boolean(connectionPrompt) || switchingTransport;
  workbench.toggleAttribute('data-lighting-output', canLight);
  controls.apply.disabled = controls.off.disabled = Boolean(manualLights) || !canLight;
  controls.connect.disabled = switchingTransport || Boolean(bluetooth) || connectionPrompt?.transport === 'MIDI';
  controls.bluetooth.disabled = switchingTransport;
  controls.bluetooth.textContent = connectionPrompt?.transport === 'Bluetooth' ? 'Cancel Bluetooth request'
    : bluetooth ? 'Disconnect Bluetooth' : 'Connect Bluetooth';
}

function showLightsStatus(message: string): void {
  controls.lightsStatus.textContent = message;
  controls.lightsStatus.hidden = !message;
}

function connectionFeedback(message: string): void {
  controls.connectionFeedback.textContent = message;
  controls.connectionFeedback.hidden = !message;
}

async function requestBrowserAccess<T>(
  transport: 'MIDI' | 'Bluetooth', request: (signal: AbortSignal) => Promise<T>,
): Promise<T | undefined> {
  connectionPrompt?.controller.abort();
  const prompt = { transport, controller: new AbortController() };
  connectionPrompt = prompt;
  updateMidiButtons();
  connectionFeedback(transport === 'Bluetooth'
    ? 'Waiting for the browser’s Bluetooth device picker. Select PopuPiano there.'
    : 'Waiting for MIDI permission. Check your browser’s permission prompt.');
  try {
    const result = await request(prompt.controller.signal);
    prompt.controller.signal.throwIfAborted();
    return result;
  } catch (error) {
    if (!prompt.controller.signal.aborted) throw error;
  } finally {
    if (connectionPrompt === prompt) {
      connectionPrompt = undefined;
      updateMidiButtons();
    }
  }
}

async function refreshPorts(): Promise<boolean> {
  const outputs = midiAccess ? [...midiAccess.outputs.values()].filter(port => port.state === 'connected') : [];
  const inputs = midiAccess ? [...midiAccess.inputs.values()].filter(port => port.state === 'connected') : [];
  if (outputId === undefined && outputs.length === 1) outputId = savePort('output', outputs[0].id);
  if (inputId === undefined && inputs.length === 1 && inputs[0].id !== pedalId) inputId = savePort('input', inputs[0].id);

  const direct = switchingTransport || Boolean(bluetooth);
  const input = selectPort(controls.input, inputs, inputId, 'No MIDI input');
  const output = selectPort(controls.output, outputs, outputId, 'No MIDI output');
  const pedalOptions = inputs.filter(port => port !== input);
  const pedal = selectPort(pedalInput, pedalOptions, pedalId, 'No separate pedal');
  pedalInput.disabled = !pedalOptions.length && !pedalId;
  pedalRouting.hidden = !pedalId;
  controls.outputField.hidden = !outputs.length && !outputId;
  controls.inputField.hidden = !inputs.length && !inputId;
  controls.ports.hidden = direct || (controls.outputField.hidden && controls.inputField.hidden);
  const inputClosed = listenOn(direct ? undefined : input, switchingTransport ? undefined : pedal);
  const previousOutput = outputPort;
  const nextOutput = direct ? undefined : output;
  if (outputPort !== nextOutput) {
    manualLights?.abort();
    if (soundSource === 'midi') resetLiveNotes();
    outputPort = nextOutput;
    configureSound();
  }
  const keyboard = bluetooth ?? inputPort;
  const deviceId = keyboard ? 'input:' + keyboard.id : outputPort ? 'output:' + outputPort.id : '';
  sheetMusic.range.setDevice(deviceId, keyboard?.name ?? outputPort?.name ?? '');

  // Pending practice light cleanup must never target a generic (or unauthorized) port.
  const availableOutputs: LightingOutput[] = bluetooth
    ? (bluetooth.output ? [bluetooth.output] : [])
    : midiAccess?.sysexEnabled ? popuPianoPorts(outputs) : [];
  const lightsUpdated = sheetMusic.outputChanged(availableOutputs);
  const selected = selectedOutput();
  controls.midiStatus.textContent = switchingTransport ? 'Switching connection…'
    : bluetooth ? bluetooth.name + (selected ? ' · Bluetooth connected' : ' · Bluetooth input only')
    : outputPort && inputPort ? 'MIDI input and output selected'
    : outputPort ? 'MIDI output selected' : inputPort ? 'MIDI input selected'
    : outputs.length || inputs.length ? 'Select a MIDI port' : midiAccess ? 'No MIDI ports found' : 'MIDI disconnected';
  controls.midiStatus.classList.toggle('topbar__status--ready', !switchingTransport && Boolean(outputPort || inputPort || bluetooth));
  controls.lightsHint.textContent = selected
    ? 'Light up notes applies the pattern to the selected key range.'
    : 'Turn on PopuPiano and connect it to the device running this browser.';
  updateMidiButtons();
  const [, lightsCleared] = await Promise.all([inputClosed, lightsUpdated]);
  // Closing a port earlier can discard a scheduled lights-off message.
  if (!direct && previousOutput && previousOutput !== outputPort && previousOutput.connection === 'open') {
    void previousOutput.close().catch(() => {});
  }
  return lightsCleared;
}

async function connectMidi(sysex: boolean): Promise<void> {
  if (switchingTransport || bluetooth || connectionPrompt?.transport === 'MIDI') return;
  connectionFeedback('');
  if (!navigator.requestMIDIAccess) {
    controls.midiStatus.textContent = 'Web MIDI unavailable';
    connectionFeedback('Open the site over HTTPS or localhost in a browser that supports Web MIDI.');
    return;
  }
  if (soundSource === 'browser') void enableSound().catch(audioError);
  try {
    if (!midiAccess || sysex) {
      const access = await requestBrowserAccess('MIDI', signal =>
        waitForBrowser(navigator.requestMIDIAccess({ sysex }), { timeout: 30000, signal }));
      if (!access) return;
      if (sysex && !access.sysexEnabled) throw new Error('SysEx unavailable');
      if (midiAccess) midiAccess.onstatechange = null;
      midiAccess = access;
      midiAccess.onstatechange = () => {
        if (!switchingTransport) void refreshPorts();
      };
    } else {
      connectionPrompt?.controller.abort();
    }
    connectionFeedback('');
    controls.connect.textContent = 'Refresh ports';
    showLightsStatus('');
    void refreshPorts();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      connectionFeedback('MIDI permission timed out. Close any pending browser prompt and try again.');
      return;
    }
    if (sysex) {
      connectionFeedback('SysEx unavailable. MIDI still works without PopuPiano lighting.');
    } else {
      controls.midiStatus.textContent = 'MIDI access denied';
      connectionFeedback('Allow MIDI access in the site settings.');
    }
  }
}

controls.connect.addEventListener('click', () => void connectMidi(false));
controls.allowLights.addEventListener('click', () => {
  if (isPopuPiano(outputPort?.name)) void connectMidi(true);
});

async function choosePiano(signal: AbortSignal): Promise<BluetoothDevice> {
  const reminder = window.setTimeout(() => {
    connectionFeedback('Still waiting for your selection. Choose PopuPiano in the Bluetooth picker or cancel the request.');
  }, 30000);
  try {
    return await waitForBrowser(chooseBluetoothPiano(), { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError' && !/disabled|blocked/i.test(error.message)) {
      const availability = navigator.bluetooth.getAvailability?.();
      if (availability && await waitForBrowser(availability, { timeout: 1500, signal }).catch(() => undefined) === false) {
        throw new Error('The browser could not access a Bluetooth adapter. Check that Bluetooth is on.');
      }
    }
    throw error;
  } finally {
    window.clearTimeout(reminder);
  }
}

async function switchToBluetooth(device: BluetoothDevice, signal: AbortSignal): Promise<BluetoothMidiConnection> {
  await refreshPorts();
  signal.throwIfAborted();
  for (const output of midiAccess?.outputs.values() ?? []) {
    if (output.connection === 'open') {
      await output.close();
      signal.throwIfAborted();
    }
  }
  connectionFeedback('Connecting to ' + (device.name || 'the selected keyboard') + '…');
  return connectBluetoothPiano(device, (data, at) => {
    if (bluetooth && !switchingTransport) handleMidiMessage(data, at);
  }, reason => {
    if (!bluetooth) return;
    bluetooth = undefined;
    manualLights?.abort();
    resetLiveNotes();
    connectionFeedback(reason ?? 'Bluetooth disconnected. Turn on the keyboard and select Connect Bluetooth to reconnect.');
    void refreshPorts();
  }, signal);
}

async function disconnectBluetooth(connection: BluetoothMidiConnection, interruptedLights: boolean): Promise<void> {
  let cleared = false;
  try {
    // Let queued SysEx finish and clear both modules if a manual command was interrupted.
    const manualClear = interruptedLights && connection.output ? sendFrames(connection.output, lightsOffFrames()) : undefined;
    const [practiceCleared] = await waitForBrowser(Promise.all([refreshPorts(), manualClear]), { timeout: 2000 });
    cleared = practiceCleared;
    if (!cleared && bluetooth === connection) cleared = await waitForBrowser(refreshPorts(), { timeout: 2000 });
  } catch {
    // Disconnect even if the device can no longer acknowledge its lights.
  }
  if (bluetooth !== connection) return;
  connection.disconnect();
  bluetooth = undefined;
  if (!cleared) {
    connectionFeedback('Bluetooth disconnected. The keyboard lights may still be on. Reconnect and select Turn off lights.');
  }
}

controls.bluetooth.addEventListener('click', async () => {
  if (switchingTransport) return;
  if (connectionPrompt?.transport === 'Bluetooth') {
    connectionPrompt.controller.abort();
    connectionFeedback('Bluetooth request cancelled. Close the browser picker if it is still open.');
    return;
  }
  if (!navigator.bluetooth) {
    connectionFeedback('Direct Bluetooth requires Web Bluetooth. Open the site over HTTPS or localhost in Chrome or Edge with Bluetooth enabled.');
    return;
  }
  if (soundSource === 'browser') void enableSound().catch(audioError);
  let device: BluetoothDevice | undefined;
  let changingRoute = false;
  try {
    if (!bluetooth) {
      device = await requestBrowserAccess('Bluetooth', choosePiano);
      if (!device) return;
    }
    changingRoute = switchingTransport = true;
    const interruptedLights = Boolean(manualLights);
    manualLights?.abort();
    connectionFeedback('');
    resetLiveNotes();
    if (bluetooth) {
      await disconnectBluetooth(bluetooth, interruptedLights);
    } else if (device) {
      const setup = new AbortController();
      try {
        bluetooth = await waitForBrowser(switchToBluetooth(device, setup.signal), { timeout: 15000 });
        connectionFeedback('');
      } catch (error) {
        setup.abort();
        throw error;
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      connectionFeedback('Bluetooth connection timed out. Check the keyboard and try again, or use Connect MIDI.');
    } else if (!device && error instanceof DOMException && error.name === 'NotFoundError') {
      connectionFeedback(/disabled|blocked/i.test(error.message)
        ? 'Web Bluetooth is disabled or blocked in this browser. Try Chrome or Edge.'
        : 'No keyboard selected. Turn on Bluetooth and make PopuPiano discoverable to try again.');
    } else {
      connectionFeedback('Could not connect via Bluetooth. Check Bluetooth permissions, close other apps using the piano, and try again. ' +
        (error instanceof Error ? error.message : ''));
    }
  } finally {
    if (changingRoute) {
      switchingTransport = false;
      void refreshPorts();
    }
  }
});
controls.output.addEventListener('change', () => {
  outputId = savePort('output', controls.output.value);
  showLightsStatus('');
  void refreshPorts();
});
controls.input.addEventListener('change', () => {
  inputId = savePort('input', controls.input.value);
  if (pedalId === inputId) pedalId = savePort('pedal', '');
  void refreshPorts();
});
pedalInput.addEventListener('change', () => {
  pedalId = savePort('pedal', pedalInput.value);
  void refreshPorts();
});

async function applyLights(frames: number[][]): Promise<void> {
  const output = selectedOutput();
  if (!output || manualLights) return;
  const controller = new AbortController();
  manualLights = controller;
  updateMidiButtons();
  showLightsStatus('');
  try {
    const sent = await sheetMusic.applyManualLights(output, frames, controller.signal);
    if (!controller.signal.aborted) showLightsStatus(sent ? 'Commands sent to the selected MIDI output.'
      : 'Could not send the lighting commands. Check the MIDI output and SysEx permission.');
  } catch {
    if (!controller.signal.aborted) showLightsStatus('Could not send the lighting commands. Check the MIDI output and SysEx permission.');
  } finally {
    manualLights = undefined;
    updateMidiButtons();
  }
}

controls.apply.addEventListener('click', () => void applyLights(patternFrames(highlightedNotes, controls.customColor.value, noteColors, extendedRange)));
controls.off.addEventListener('click', () => void applyLights(lightsOffFrames()));
setMode('chord');
