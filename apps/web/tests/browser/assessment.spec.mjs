import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('grades played and skipped notes, preserves a pause, and starts a fresh assessment on restart', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Load MusicXML' }).click();
  await page.locator('#score-file').setInputFiles(fileURLToPath(new URL('../fixtures/duet.xml', import.meta.url)));
  await page.getByRole('heading', { name: 'Two Parts' }).waitFor();
  async function action(name) {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name }).click();
  }
  await action('Start practice');
  await page.keyboard.press('KeyA');
  await action('Pause practice');
  await expect(page.locator('#assessment-progress')).toContainText('1 wrong');
  await page.getByRole('button', { name: 'Resume practice' }).click();
  await page.keyboard.press('KeyG');
  await expect(page.locator('#practice-results')).toContainText('50% · 1 correct · 1 wrong');
  await action('Restart practice');
  await page.getByRole('button', { name: 'Finish practice' }).click();
  await expect(page.locator('#practice-results')).toContainText('0% · 0 correct · 0 wrong · 1 missed');
});
