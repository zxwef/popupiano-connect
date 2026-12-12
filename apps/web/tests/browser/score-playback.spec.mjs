import { expect, test } from '@playwright/test';

const bars = ['C', 'D', 'E'].map((step, index) => `<measure number="${index + 1}">
  ${index === 0 ? '<attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><sound tempo="120"/>' : ''}
  <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
</measure>`).join('');
const xml = `<score-partwise version="4.0"><part-list><score-part id="p"><part-name>Piano</part-name></score-part></part-list><part id="p">${bars}</part></score-partwise>`;

async function openScore(page) {
  await page.addInitScript(() => {
    window.notesPlayed = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (at, offset, ...rest) {
      window.scoreContext = this.context;
      window.notesPlayed.push({ at, offset, rate: this.playbackRate.value });
      return start.call(this, at, offset, ...rest);
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Load MusicXML' }).click();
  await page.locator('#score-file').setInputFiles({ name: 'three-bars.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('dialog', { name: 'Load MusicXML' })).toBeHidden();
}

test('clicking a note pauses playback and Play resumes at the selected bar', async ({ page }) => {
  await openScore(page);
  const play = page.getByRole('button', { name: 'Play score', exact: true });
  await play.click();
  await page.waitForFunction(() => window.notesPlayed.length > 0);
  await page.locator('#score-window .vf-notehead').last().click();
  await expect(play).toBeVisible();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('2');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByLabel('Jump to bar')).toHaveValue('1');
  await page.evaluate(() => { window.notesPlayed.length = 0; });
  await play.click();
  await page.waitForFunction(() => window.notesPlayed.length > 0);
  expect(await page.evaluate(() => window.notesPlayed[0].rate)).toBeCloseTo(2 ** (-1 / 12), 5);
});

test('recovers from interrupted audio at the current bar without reloading', async ({ page }) => {
  await openScore(page);
  const play = page.getByRole('button', { name: 'Play score', exact: true });
  await play.click();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('1');
  await page.evaluate(async () => {
    window.previousOutput = window.scoreContext;
    await window.previousOutput.suspend();
  });
  await expect(play).toBeVisible();
  await expect(page.locator('#score-audio-status')).toContainText('Audio interrupted');
  await play.click();
  await page.waitForFunction(() => window.scoreContext !== window.previousOutput);
  await expect(page.getByLabel('Jump to bar')).toHaveValue('1');
  expect(await page.evaluate(() => window.previousOutput.state)).toBe('closed');
  expect(await page.evaluate(() => window.scoreContext.state)).toBe('running');
  await expect(page.locator('#score-audio-status')).toBeHidden();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('2');
});

test('Pause and Play restore the piano signal when the previous output silently fails', async ({ page }) => {
  await page.addInitScript(() => {
    const connect = GainNode.prototype.connect;
    GainNode.prototype.connect = function (destination, ...args) {
      if (destination === this.context.destination) {
        if (window.failedContext === this.context) return destination;
        if (!window.failedContext) {
          window.failedContext = this.context;
          return destination;
        }
        window.meter = this.context.createAnalyser();
        connect.call(this, window.meter);
      }
      return connect.call(this, destination, ...args);
    };
  });
  await openScore(page);
  const play = page.getByRole('button', { name: 'Play score', exact: true });
  await play.click();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('1');
  expect(await page.evaluate(() => window.failedContext.state)).toBe('running');
  await page.getByRole('button', { name: 'Pause playback' }).click();
  await play.click();
  await page.waitForFunction(() => {
    if (!window.meter) return false;
    const samples = new Float32Array(window.meter.fftSize);
    window.meter.getFloatTimeDomainData(samples);
    return samples.some(value => Math.abs(value) > 0.0001);
  }, undefined, { timeout: 5000 });
});

test('plays to the end, replays from the start and stops when practice begins', async ({ page }) => {
  await openScore(page);
  const play = page.getByRole('button', { name: 'Play score', exact: true });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause playback' })).toBeVisible();
  await expect(play).toBeVisible();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('2');
  const notes = await page.evaluate(() => window.notesPlayed);
  expect(notes).toHaveLength(3);
  expect(notes[1].at - notes[0].at).toBeCloseTo(0.5, 3);
  expect(notes[2].at - notes[1].at).toBeCloseTo(0.5, 3);

  await play.click();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('0');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(play).toBeVisible();
  const pressed = await page.evaluate(() => window.notesPlayed.length);
  await page.waitForTimeout(550);
  expect(await page.evaluate(() => window.notesPlayed.length)).toBe(pressed);
});

test('loops only the selected bar at the chosen speed and remembers the range after reload', async ({ page }) => {
  await openScore(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Playback speed').selectOption('2');
  await page.getByLabel('Loop bars').check();
  await page.getByLabel('From bar').selectOption({ label: '2' });
  await page.getByLabel('Through bar').selectOption({ label: '2' });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Play score', exact: true }).click();
  await page.waitForFunction(() => window.notesPlayed.length >= 3);
  await page.getByRole('button', { name: 'Pause playback' }).click();
  await expect(page.getByLabel('Jump to bar')).toHaveValue('1');
  const notes = await page.evaluate(() => window.notesPlayed);
  for (const [index, note] of notes.entries()) {
    expect(note.rate).toBeCloseTo(2 ** (-1 / 12), 5);
    if (index > 0) expect(note.at - notes[index - 1].at).toBeCloseTo(0.25, 3);
  }
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play score' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Playback speed')).toHaveValue('2');
  await expect(page.getByLabel('Loop bars')).toBeChecked();
  await expect(page.getByLabel('From bar')).toHaveValue('1');
  await expect(page.getByLabel('Through bar')).toHaveValue('1');
});

test('removing a score cancels playback while its recordings are loading', async ({ page }) => {
  await openScore(page);
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const sample = '**/assets/C4-*.mp3';
  await page.route(sample, async route => { await gate; await route.continue(); });
  const requested = page.waitForRequest(sample);
  await page.getByRole('button', { name: 'Play score' }).click();
  await requested;
  try {
    await expect(page.getByRole('button', { name: 'Cancel playback' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove score' }).click();
    await expect(page.locator('#sheet-music')).toBeHidden();
  } finally {
    resume();
  }
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => window.notesPlayed)).toEqual([]);
});
