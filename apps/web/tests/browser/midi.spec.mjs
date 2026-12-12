import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const practiceScore = fileURLToPath(new URL('../fixtures/practice.musicxml', import.meta.url));

async function setup(page, inputs = {}, outputs = {}) {
  await page.addInitScript(({ inputs, outputs }) => {
    const sent = [];
    const requests = [];
    const ports = names => new Map(Object.entries(names).map(([id, name]) => [id, {
      id, name, state: 'connected', async open() {}, async close() {},
      send(bytes) { sent.push([id, ...bytes]); },
    }]));
    const access = { inputs: ports(inputs), outputs: ports(outputs), sysexEnabled: false };
    window.midi = {
      requests, sent, deny: false,
      receive(id, data) {
        access.inputs.get(id).onmidimessage?.({ data: new Uint8Array(data), timeStamp: performance.now() });
      },
      state(type, id, state) {
        access[type].get(id).state = state;
        access.onstatechange();
      },
    };
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async ({ sysex }) => {
      requests.push(sysex);
      if (window.midi.deny) throw new DOMException('Denied', 'NotAllowedError');
      access.sysexEnabled = sysex;
      return access;
    } });
  }, { inputs, outputs });
  await page.goto('./');
  await page.locator('#connect-midi').click();
}

async function settings(page) {
  await page.locator('#open-settings').click();
  await page.locator('#midi-settings').evaluate(element => { element.open = true; });
}

async function done(page) {
  await page.locator('#app-settings').getByRole('button', { name: 'Done' }).click();
}

function receive(page, id, ...messages) {
  return page.evaluate(({ id, messages }) => {
    for (const data of messages) window.midi.receive(id, data);
  }, { id, messages });
}

const frames = page => page.evaluate(() => window.midi.sent);
const key = (page, name) => page.locator('#keys [aria-label="' + name + '"]');

test('restores a calibrated Yamaha and a separate output without guessing a replacement', async ({ page }) => {
  await setup(page, { synth: 'Yamaha PSR-S650', controller: 'Keyboard' }, { out: 'USB MIDI', other: 'Other' });
  await page.locator('#input').selectOption('synth');
  await page.locator('#output').selectOption('out');
  await expect(page.locator('#keys button:visible')).toHaveCount(61);
  await expect(page.locator('.lights')).toBeHidden();
  await settings(page);
  await page.locator('#calibrate').click();
  await receive(page, 'synth', [0x90, 37, 100], [0x91, 37, 100], [0x90, 37, 0], [0x92, 85, 100]);
  await expect(page.locator('#range-low')).toHaveValue('37');
  await expect(page.locator('#range-high')).toHaveValue('85');
  await done(page);
  await expect(page.locator('#keys button:visible')).toHaveCount(49);
  await expect(page.locator('.keyboard__key--playing')).toHaveCount(0);
  await expect(key(page, 'C2')).toBeHidden();
  await page.locator('#input').selectOption('controller');
  await expect(page.locator('#keys button:visible')).toHaveCount(53);
  await page.locator('#input').selectOption('synth');
  await page.reload();
  await page.locator('#connect-midi').click();
  await expect(page.locator('#input')).toHaveValue('synth');
  await expect(page.locator('#output')).toHaveValue('out');
  await expect(page.locator('#keys button:visible')).toHaveCount(49);
  await receive(page, 'synth', [0xb0, 64, 127], [0x90, 60, 75], [0x80, 60, 0], [0x90, 62, 90]);
  await expect(key(page, 'C4')).toHaveClass(/sustained/);
  await page.evaluate(() => window.midi.state('inputs', 'synth', 'disconnected'));
  await expect(page.locator('.keyboard__key--playing, .keyboard__key--sustained')).toHaveCount(0);
  await expect(page.locator('#sustain')).toHaveAttribute('aria-pressed', 'false');
  await receive(page, 'controller', [0x90, 60, 95]);
  await expect(key(page, 'C4')).not.toHaveClass(/playing/);
  await page.evaluate(() => window.midi.state('inputs', 'synth', 'connected'));
  await receive(page, 'synth', [0x90, 60, 95]);
  await expect(key(page, 'C4')).toHaveClass(/playing/);
  expect(await frames(page)).toEqual([]);
});

test('pedal CC64 is channel-specific, CC121 releases tails and CC120 stops a channel', async ({ page }) => {
  await setup(page, { keys: 'USB Controller' });
  await expect(page.locator('#output')).toBeHidden();
  await receive(page, 'keys', [0xb0, 64, 64], [0x90, 60, 80], [0x90, 60, 0],
    [0x91, 62, 55], [0x81, 62, 0], [0x90, 64, 55]);
  await expect(key(page, 'C4')).toHaveClass(/sustained/);
  await expect(key(page, 'D4')).not.toHaveClass(/sustained/);
  await receive(page, 'keys', [0xb0, 64, 63]);
  await expect(key(page, 'C4')).not.toHaveClass(/sustained/);
  await expect(key(page, 'E4')).toHaveClass(/playing/);
  await receive(page, 'keys', [0xb0, 64, 127], [0x80, 64, 0], [0x90, 64, 120]);
  await expect(key(page, 'E4')).not.toHaveClass(/sustained/);
  await receive(page, 'keys', [0x80, 64, 0], [0xb0, 121, 0]);
  await expect(key(page, 'E4')).not.toHaveClass(/sustained/);
  await receive(page, 'keys', [0x90, 60, 127], [0x91, 62, 127], [0xb0, 120, 0]);
  await expect(key(page, 'C4')).not.toHaveClass(/playing/);
  await expect(key(page, 'D4')).toHaveClass(/playing/);
});

test('routes only CC64 from a separate pedal to the selected keyboard channel', async ({ page }) => {
  await setup(page, { keys: 'Synth', foot: 'Foot Control' });
  await page.locator('#input').selectOption('keys');
  await settings(page);
  await page.locator('#pedal-input').selectOption('foot');
  await page.locator('#pedal-channel').selectOption('2');
  await done(page);
  await receive(page, 'foot', [0xbf, 64, 127], [0x92, 67, 55]);
  await receive(page, 'keys', [0x92, 60, 80], [0x82, 60, 0], [0x90, 62, 90], [0x80, 62, 0]);
  await expect(key(page, 'C4')).toHaveClass(/sustained/);
  await expect(key(page, 'D4')).not.toHaveClass(/sustained/);
  await expect(key(page, 'G4')).not.toHaveClass(/playing/);
  await receive(page, 'foot', [0xbf, 64, 0]);
  await expect(key(page, 'C4')).not.toHaveClass(/sustained/);
  await settings(page);
  await page.locator('#receive-channel').selectOption('2');
  await done(page);
  await receive(page, 'keys', [0x90, 60, 80], [0xb0, 64, 127], [0x92, 64, 100]);
  await expect(key(page, 'C4')).not.toHaveClass(/playing/);
  await expect(page.locator('#sustain')).toHaveAttribute('aria-pressed', 'false');
  await expect(key(page, 'E4')).toHaveClass(/playing/);
  await receive(page, 'foot', [0xbf, 64, 127]);
  await receive(page, 'keys', [0x82, 64, 0]);
  await expect(key(page, 'E4')).toHaveClass(/sustained/);
  await page.evaluate(() => window.midi.state('inputs', 'foot', 'disconnected'));
  await expect(key(page, 'E4')).not.toHaveClass(/sustained/);
  await receive(page, 'keys', [0x92, 60, 80]);
  await expect(key(page, 'C4')).toHaveClass(/playing/);
});

test('Space and pointer sustain, blur, focus protection and disabling the shortcut', async ({ page }) => {
  await page.goto('./');
  const pedal = page.locator('#sustain');
  await page.keyboard.down('Space');
  await page.keyboard.press('a');
  await expect(key(page, 'C4')).toHaveClass(/sustained/);
  await page.keyboard.up('Space');
  await expect(key(page, 'C4')).not.toHaveClass(/sustained/);
  await pedal.hover();
  await page.mouse.down();
  await expect(pedal).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  await expect(pedal).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.down('Space');
  await page.keyboard.down('a');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(pedal).toHaveAttribute('aria-pressed', 'false');
  await expect(key(page, 'C4')).not.toHaveClass(/playing|sustained/);
  await page.keyboard.up('a');
  await page.keyboard.up('Space');
  await page.locator('#open-settings').focus();
  await page.keyboard.down('Space');
  await expect(pedal).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.up('Space');
  await page.locator('#midi-settings summary').click();
  await page.locator('#space-sustain').uncheck();
  await done(page);
  await page.reload();
  await page.keyboard.down('Space');
  await expect(pedal).toHaveAttribute('aria-pressed', 'false');
});

test('sends virtual notes and sustain to an output-only instrument and stops them on route changes', async ({ page }) => {
  await setup(page, {}, { yamaha: 'Yamaha PSR-S650' });
  await expect(page.locator('#input')).toBeHidden();
  await settings(page);
  await page.locator('#sound-source').selectOption('midi');
  await page.locator('#send-channel').selectOption('15');
  await done(page);
  await page.locator('#open-settings').blur();
  await page.keyboard.down('Space');
  await page.keyboard.down('a');
  await page.locator('#output').selectOption('');
  expect(await frames(page)).toEqual([
    ['yamaha', 0xbf, 64, 127], ['yamaha', 0x9f, 60, 94], ['yamaha', 0x8f, 60, 0], ['yamaha', 0xbf, 64, 0],
  ]);
  await page.keyboard.up('a');
  await page.keyboard.up('Space');
  await page.reload();
  await page.locator('#connect-midi').click();
  await expect(page.locator('#output')).toHaveValue('');
});

test('SysEx denial keeps basic MIDI working and authorized lighting never reaches generic ports', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('popuconnect.practiceLightOutputs', '["other","yamaha"]'));
  await setup(page, { keys: 'Yamaha PSR-S650' }, { yamaha: 'Yamaha PSR-S650', popu: 'PopuPiano', other: 'MIDI' });
  await page.locator('#output').selectOption('yamaha');
  await expect(page.locator('#allow-lights')).toBeHidden();
  await page.locator('#output').selectOption('popu');
  await page.evaluate(() => { window.midi.deny = true; });
  await page.locator('#allow-lights').click();
  await expect(page.locator('#connection-feedback')).toContainText('SysEx unavailable');
  await receive(page, 'keys', [0x90, 60, 61]);
  await expect(key(page, 'C4')).toHaveClass(/playing/);
  await page.evaluate(() => { window.midi.deny = false; });
  await page.locator('#allow-lights').click();
  await page.locator('#lights-off').click();
  await expect.poll(async () => (await frames(page)).length).toBe(2);
  expect(await page.evaluate(() => window.midi.requests)).toEqual([false, true, true]);
  for (const id of ['yamaha', 'other']) {
    await page.locator('#output').selectOption(id);
    await expect(page.locator('.lights')).toBeHidden();
    await page.locator('#lights-off').evaluate(button => button.click());
  }
  expect((await frames(page)).every(([id, status]) => id === 'popu' && status === 0xf0)).toBe(true);
});

test('MIDI output has no input echo and cancels scheduled score playback; Silent still accepts practice', async ({ page }) => {
  await setup(page, { input: 'Yamaha PSR-S650' }, { output: 'Yamaha PSR-S650' });
  await settings(page);
  await page.locator('#sound-source').selectOption('midi');
  await done(page);
  await receive(page, 'input', [0xb0, 64, 127], [0x90, 60, 90], [0x80, 60, 0], [0xb0, 64, 0]);
  expect(await frames(page)).toEqual([]);
  await page.locator('#open-score').click();
  await page.locator('#score-file').setInputFiles(practiceScore);
  await expect(page.locator('#keys button:visible')).toHaveCount(61);
  await page.locator('#score-play').click();
  await expect.poll(async () => (await frames(page)).some(([, status]) => status === 0x90)).toBe(true);
  await page.locator('#score-play').click();
  const stopped = await frames(page);
  await page.waitForTimeout(350);
  expect(await frames(page)).toEqual(stopped);
  expect(stopped.filter(([, status]) => status === 0x90).length).toBe(stopped.filter(([, status]) => status === 0x80).length);
  await settings(page);
  await page.locator('#sound-source').selectOption('silent');
  await page.locator('#score-range').selectOption('88');
  await page.locator('#practice-toggle').click();
  await expect(page.locator('#keys button:visible')).toHaveCount(88);
  await receive(page, 'input', [0xb0, 64, 127], [0x90, 48, 77], [0x80, 48, 0]);
  await expect(key(page, 'C3')).toHaveClass(/sustained/);
  await expect(page.locator('#score-expected')).toContainText('C4');
  expect(await frames(page)).toEqual(stopped);
});

test('Web Audio stops sustained voices on pedal up and keeps a held key sounding', async ({ page }) => {
  await page.addInitScript(() => {
    window.stops = [];
    const stop = AudioScheduledSourceNode.prototype.stop;
    AudioScheduledSourceNode.prototype.stop = function (at) {
      window.stops.push(at - this.context.currentTime);
      return stop.call(this, at);
    };
  });
  // Keep the live oscillator active so sample replacement cannot add an unrelated stop.
  await page.route(/\.mp3$/, route => route.abort());
  await setup(page, { keys: 'Keys' });
  await receive(page, 'keys', [0xb0, 64, 127], [0x90, 60, 92], [0x90, 64, 110], [0x90, 60, 0]);
  expect(await page.evaluate(() => window.stops)).toEqual([]);
  await receive(page, 'keys', [0xb0, 64, 0]);
  const stops = await page.evaluate(() => window.stops);
  expect(stops).toHaveLength(1);
  expect(stops[0]).toBeGreaterThan(1);
  await expect(key(page, 'E4')).toHaveClass(/playing/);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  expect(await page.evaluate(() => window.stops)).toHaveLength(2);
  await expect(key(page, 'E4')).not.toHaveClass(/playing/);
});

test('a sustained pitch does not complete the next practice chord without a new attack', async ({ page }) => {
  await setup(page, { input: 'Keyboard' });
  await page.locator('#open-score').click();
  await page.locator('#score-file').setInputFiles(practiceScore);
  await expect(page.locator('#score-play')).toBeVisible();
  await settings(page);
  await page.locator('#practice-toggle').click();
  await receive(page, 'input', [0xb0, 64, 127], [0x90, 48, 77], [0x80, 48, 0], [0x90, 60, 95], [0x80, 60, 0]);
  await expect(key(page, 'C3')).toHaveClass(/sustained/);
  for (const pitch of [61, 63, 67]) await receive(page, 'input', [0x90, pitch, 91], [0x80, pitch, 0]);
  await expect(page.locator('#practice-status')).toContainText('3 of 4 notes matched');
  await receive(page, 'input', [0x90, 48, 87]);
  await expect(page.locator('#score-expected')).toContainText('F2');
});

test('88 keys fit a desktop, scroll on a phone and allow a custom range with black endpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await settings(page);
  await page.locator('#score-range').selectOption('88');
  await done(page);
  const viewport = page.locator('.keyboard__scroll');
  await expect(page.locator('#keys button:visible')).toHaveCount(88);
  expect(await viewport.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 375, height: 700 });
  expect(await viewport.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await settings(page);
  await page.locator('#score-range').selectOption('custom');
  await page.locator('#range-low').selectOption('37');
  await page.locator('#range-high').selectOption('49');
  await done(page);
  await page.reload();
  await expect(page.locator('#keys button:visible')).toHaveCount(13);
  expect(await page.locator('#keys').evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return [...el.querySelectorAll('button:not([hidden])')].every(button => {
      const key = button.getBoundingClientRect();
      return key.left >= bounds.left - 1 && key.right <= bounds.right + 1;
    });
  })).toBe(true);
});

test('MIDI permission denial can be retried without requesting SysEx', async ({ page }) => {
  await page.addInitScript(() => {
    const requests = [];
    window.requests = requests;
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async options => {
      requests.push(options.sysex);
      if (requests.length === 1) throw new DOMException('Denied', 'NotAllowedError');
      return { inputs: new Map(), outputs: new Map() };
    } });
  });
  await page.goto('./');
  await page.locator('#connect-midi').click();
  await expect(page.locator('#midi-status')).toHaveText('MIDI access denied');
  await page.locator('#connect-midi').click();
  await expect(page.locator('#midi-status')).toHaveText('No MIDI ports found');
  expect(await page.evaluate(() => window.requests)).toEqual([false, false]);
});

test('octave shift transposes C2 to C3 in practice and playback without moving the Yamaha keyboard', async ({ page }) => {
  await setup(page, { synth: 'Yamaha PSR-S650' }, { out: 'Yamaha PSR-S650' });
  await page.locator('#octave-up').click();
  await expect(page.locator('.keyboard__range')).toHaveText('C2–C7 · 61 keys');
  await page.reload();
  await page.locator('#connect-midi').click();
  await expect(page.locator('#octave-reset')).toHaveText('Octave +1');
  await settings(page);
  await page.locator('#sound-source').selectOption('midi');
  await page.locator('#learning-hints').check();
  await done(page);
  const xml = '<score-partwise version="4.0"><part-list><score-part id="p"><part-name>Piano</part-name></score-part></part-list>'
    + '<part id="p"><measure number="1"><attributes><divisions>1</divisions><clef><sign>F</sign><line>4</line></clef></attributes>'
    + '<note><pitch><step>C</step><octave>2</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>';
  await page.locator('#open-score').click();
  await page.locator('#score-file').setInputFiles({ name: 'bass.xml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('#score-play')).toBeVisible();
  await expect(page.locator('#score-expected')).toHaveText('Expected notes: C3');
  await expect(key(page, 'C3')).toHaveClass(/expected/);
  await page.locator('#score-play').click();
  await expect.poll(async () => (await frames(page))[0]?.slice(0, 3)).toEqual(['out', 0x90, 48]);
  await page.locator('#score-play').click();
  await page.locator('#octave-reset').click();
  await expect(page.locator('#score-expected')).toHaveText('Expected notes: C2');
  await settings(page);
  await page.locator('#practice-toggle').click();
  await page.locator('#octave-up').click();
  await receive(page, 'synth', [0x90, 36, 90], [0x80, 36, 0]);
  await expect(page.locator('#practice-status')).toContainText('incorrect');
  await receive(page, 'synth', [0x90, 48, 90]);
  await expect(page.locator('#practice-status')).toHaveText('Practice complete.');
});
