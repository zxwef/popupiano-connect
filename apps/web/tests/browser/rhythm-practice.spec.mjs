import { expect, test } from '@playwright/test';

function quarter(step, chord = false) {
  return '<note>' + (chord ? '<chord/>' : '') + '<pitch><step>' + step +
    '</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>';
}
const xml = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <sound tempo="120"/>
    ${quarter('C')}<note><rest/><duration>1</duration><type>quarter</type></note>
    ${quarter('D')}${quarter('F', true)}<sound tempo="60"/>${quarter('E')}
  </measure><measure number="2">${['C', 'D', 'E', 'F'].map(step => quarter(step)).join('')}</measure></part>
</score-partwise>`;

// Deliver an ordinary computer-key attack at a known instant without including test-runner latency.
async function press(page, code, at) {
  await page.evaluate(({ code, at }) => {
    for (const type of ['keydown', 'keyup']) {
      const event = new KeyboardEvent(type, { code, bubbles: true });
      Object.defineProperty(event, 'timeStamp', { value: at });
      document.dispatchEvent(event);
    }
  }, { code, at });
}

test('checks the first chord tone at the written tempo across a rest and tempo change', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Load MusicXML' }).click();
  await page.locator('#score-file').setInputFiles({ name: 'rhythm.xml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('dialog', { name: 'Load MusicXML' })).toBeHidden();
  const settings = page.getByRole('button', { name: 'Settings' });
  const toggle = page.getByLabel('Check rhythm');
  const feedback = page.locator('#rhythm-feedback');
  await settings.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByLabel('Learning hints')).not.toBeChecked();
  await toggle.check();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await press(page, 'KeyD', 1200); // Wrong E4 does not start the clock.
  await expect(feedback).toBeHidden();
  await press(page, 'KeyA', 2000);
  await expect(feedback).toHaveText('Rhythm clock started.');
  await press(page, 'KeyS', 2880); // D4, expected after one quarter and a quarter rest.
  await expect(feedback).toHaveText('Rhythm: 120 ms early.');
  await press(page, 'KeyS', 3200);
  await press(page, 'KeyF', 3370); // Complete the chord without replacing its attack time.
  await expect(feedback).toHaveText('Rhythm: 120 ms early.');
  await press(page, 'KeyD', 3500);
  await expect(feedback).toHaveText('On time (0 ms).');
  await press(page, 'KeyA', 4650); // First beat at the new tempo lasts a full second.
  await expect(feedback).toHaveText('Rhythm: 150 ms late.');

  await settings.click();
  await page.getByRole('button', { name: 'Pause practice' }).click();
  await expect(feedback).toBeHidden();
  await page.getByRole('button', { name: 'Resume practice' }).click();
  await press(page, 'KeyS', 10000);
  await expect(feedback).toHaveText('Rhythm clock started.');
  await page.getByRole('button', { name: 'Previous notes' }).click();
  await expect(feedback).toBeHidden();
  await press(page, 'KeyS', 15000);
  await expect(feedback).toHaveText('Rhythm clock started.');
  await press(page, 'KeyD', 16085);
  await expect(feedback).toHaveText('On time (85 ms late).');

  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  await settings.click();
  await expect(toggle).toBeChecked();
  await expect(feedback).toBeHidden();
});

test('practice timing follows the selected playback speed', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Load MusicXML' }).click();
  await page.locator('#score-file').setInputFiles({ name: 'slow.xml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.getByRole('dialog', { name: 'Load MusicXML' })).toBeHidden();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Playback speed').selectOption('0.5');
  await page.getByLabel('Check rhythm').check();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await press(page, 'KeyA', 1000);
  await press(page, 'KeyS', 3000);
  await expect(page.locator('#rhythm-feedback')).toHaveText('On time (0 ms).');
});
