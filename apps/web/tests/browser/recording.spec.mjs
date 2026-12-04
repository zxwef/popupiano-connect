import { test, expect } from '@playwright/test';

test('records PC input including held keys at stop, restores, replays and exports a take', async ({ page }) => {
  await page.goto('./');
  async function openRecorder() {
    await page.getByRole('button', { name: 'Settings' }).click();
    if (!await page.locator('#record-take').isVisible()) await page.getByText('Performance recording', { exact: true }).click();
  }
  await openRecorder();
  await page.getByRole('button', { name: 'Record performance' }).click();
  await page.keyboard.down('KeyA');
  await page.keyboard.down('KeyD');
  await page.keyboard.up('KeyA');
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await page.keyboard.up('KeyD');
  const notes = await page.evaluate(() => JSON.parse(localStorage.getItem('popuconnect.lastTake')));
  expect(notes.map(n => n.pitch)).toEqual([60, 64]);
  expect(notes.every(n => n.end > n.start)).toBe(true);
  await page.reload();
  await openRecorder();
  await expect(page.locator('#take-status')).toContainText('2 notes');
  await page.getByRole('button', { name: 'Play recording' }).click();
  await expect(page.getByRole('button', { name: 'Play recording' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download MIDI' }).click();
  expect((await download).suggestedFilename()).toBe('PopuConnect-performance.mid');
});

test('keeps the original attack and release times when Web MIDI messages arrive in a batch', async ({ page }) => {
  await page.addInitScript(() => {
    const input = { id: 'piano', name: 'PopuPiano', state: 'connected' };
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      value: async () => ({ inputs: new Map([[input.id, input]]), outputs: new Map() }),
    });
    window.deliverRecordedChord = async () => {
      const first = performance.now();
      await new Promise(resolve => setTimeout(resolve, 150));
      for (const [bytes, elapsed] of [
        [[0x90, 60, 81], 0], [[0x90, 64, 72], 20],
        [[0x80, 60, 0], 120], [[0xb0, 123, 0], 150],
      ]) {
        const event = new MIDIMessageEvent('midimessage', { data: Uint8Array.from(bytes) });
        Object.defineProperty(event, 'timeStamp', { value: first + elapsed });
        input.onmidimessage(event);
      }
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Connect MIDI' }).click();
  await expect(page.locator('#midi-status')).toHaveText('MIDI input selected');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Performance recording', { exact: true }).click();
  await page.getByRole('button', { name: 'Record performance' }).click();
  await page.evaluate(() => window.deliverRecordedChord());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  const [c, e] = await page.evaluate(() => JSON.parse(localStorage.getItem('popuconnect.lastTake')));
  expect([c.pitch, e.pitch, c.velocity, e.velocity]).toEqual([60, 64, 81, 72]);
  expect(e.start - c.start).toBe(20);
  expect(c.end - c.start).toBe(120);
  expect(e.end - e.start).toBe(130);
});

test('schedules short recorded notes ahead on the audio clock', async ({ page }) => {
  await page.addInitScript(() => {
    const take = [
      { pitch: 60, velocity: 60, start: 45, end: 80 },
      { pitch: 74, velocity: 105, start: 200, end: 400 },
    ];
    localStorage.setItem('popuconnect.lastTake', JSON.stringify(take));
    window.takeStarts = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, ...args) {
      window.takeStarts.push({ when, queued: this.context.currentTime });
      return start.call(this, when, ...args);
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Performance recording', { exact: true }).click();
  await page.getByRole('button', { name: 'Play recording' }).click();
  await expect.poll(() => page.evaluate(() => window.takeStarts.length)).toBe(2);
  const [first, second] = await page.evaluate(() => window.takeStarts);
  expect(first.when - first.queued).toBeGreaterThan(0.035);
  expect(second.when - second.queued).toBeGreaterThan(0.12);
  expect(second.when - first.when).toBeCloseTo(0.155, 4);
});
