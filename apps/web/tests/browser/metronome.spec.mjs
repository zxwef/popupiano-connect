import { expect, test } from '@playwright/test';

test('accents the first beat, keeps time after closing settings and stops from the toolbar', async ({ page }) => {
  await page.addInitScript(() => {
    window.beats = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at) {
      window.beats.push({ pitch: this.frequency.value, at });
      return start.call(this, at);
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Metronome', { exact: true }).click();
  await page.getByLabel('Tempo (BPM)').fill('240');
  await page.getByLabel('Beats per bar').fill('2');
  await page.getByRole('button', { name: 'Start metronome' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForFunction(() => window.beats.length >= 3);
  await page.getByRole('button', { name: 'Stop · 240 BPM' }).click();
  const beats = await page.evaluate(() => window.beats);
  expect(beats.slice(0, 3).map(b => b.pitch)).toEqual([1300, 850, 1300]);
  expect(beats[1].at - beats[0].at).toBeCloseTo(0.25, 3);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.beats)).toEqual(beats);
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Metronome', { exact: true }).click();
  await expect(page.getByLabel('Tempo (BPM)')).toHaveValue('240');
  await expect(page.getByRole('button', { name: 'Start metronome' })).toBeVisible();
});
