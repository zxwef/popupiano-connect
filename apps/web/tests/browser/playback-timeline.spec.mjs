import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Exercise the actual OSMD model and DOM parser while inspecting timings independently of audio hardware.
const renderer = fileURLToPath(import.meta.resolve('opensheetmusicdisplay'));
const source = readFileSync(new URL('../../src/sheet-music/playback-timeline.ts', import.meta.url), 'utf8');
const moduleUrl = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(ts.transpile(source, {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
}));

test('times a pickup, simultaneous parts, a tie across a tempo change and a final silent bar', async ({ page }) => {
  const xml = `<score-partwise version="4.0">
    <part-list>
      <score-part id="P1"><part-name>Piano</part-name></score-part>
      <score-part id="P2"><part-name>Clarinet</part-name></score-part>
    </part-list>
    <part id="P1">
      <measure number="0" implicit="yes">
        <attributes><divisions>2</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
        <direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>40</per-minute></metronome></direction-type><sound tempo="120"/></direction>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
        <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><voice>1</voice><type>quarter</type></note>
      </measure>
      <measure number="1">
        <direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>40</per-minute></metronome></direction-type></direction>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice><type>quarter</type></note>
        <sound tempo="240"/>
        <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
        <backup><duration>4</duration></backup>
        <note><rest/><duration>2</duration><voice>2</voice><type>quarter</type></note>
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>2</voice><type>quarter</type></note>
      </measure>
      <measure number="2"><note><rest measure="yes"/><duration>4</duration><voice>1</voice><type>half</type></note></measure>
    </part>
    <part id="P2">
      <measure number="0" implicit="yes">
        <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>
        <note><pitch><step>B</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
      </measure>
      <measure number="1"><note><rest measure="yes"/><duration>2</duration><type>half</type></note></measure>
      <measure number="2"><note><rest measure="yes"/><duration>2</duration><type>half</type></note></measure>
    </part>
  </score-partwise>`;
  await page.addScriptTag({ path: renderer });
  const result = await page.evaluate(async ({ xml, moduleUrl }) => {
    const { buildPlaybackTimeline } = await import(moduleUrl);
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    const display = new opensheetmusicdisplay.OpenSheetMusicDisplay(window.document.createElement('div'));
    await display.load(document);
    const timeline = buildPlaybackTimeline(display.Sheet, document);
    return { notes: timeline.notes, bars: timeline.bars, cursor: timeline.secondsAt(0.375) };
  }, { xml, moduleUrl });

  expect(result.notes).toEqual([
    { midi: 57, start: 0, end: 0.5 },
    { midi: 60, start: 0, end: 0.5 },
    { midi: 67, start: 0, end: 1.5 },
    { midi: 48, start: 1.5, end: 1.75 },
    { midi: 62, start: 1.5, end: 1.75 },
  ]);
  expect(result.bars).toEqual([{ start: 0, end: 0.5 }, { start: 0.5, end: 1.75 }, { start: 1.75, end: 2.25 }]);
  expect(result.cursor).toBe(1);
});
