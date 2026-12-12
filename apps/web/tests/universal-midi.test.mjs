import test from 'node:test';
import assert from 'node:assert/strict';
import { readNoteEvent } from '../src/midi-input.ts';
import { rangeNotes } from '../src/keyboard-range.ts';
import { Sustain } from '../src/sustain.ts';
import { isPopuPiano } from '../src/lighting.ts';

test('recognizes binary sustain, reset controllers and note-off on each channel', () => {
  for (let channel = 0; channel < 16; channel++) {
    for (const value of [0, 63, 64, 127]) {
      assert.deepEqual(readNoteEvent([0xb0 | channel, 64, value]), { kind: 'sustain', channel, down: value >= 64 });
    }
    assert.deepEqual(readNoteEvent([0xb0 | channel, 121, 0]), { kind: 'resetControllers', channel });
    assert.deepEqual(readNoteEvent([0x90 | channel, 64, 0]), { kind: 'release', channel, note: 64 });
  }
  assert.equal(readNoteEvent([0xb0, 66, 127]), undefined);
  assert.equal(readNoteEvent([0xb0, 64, 128]), undefined);
});

test('pedal up damps only released voices on the same channel, using their normal release', () => {
  const sustain = new Sustain();
  const stopped = [];
  const voice = (note, channel) => ({ note, channel, release: fast => stopped.push([note, channel, Boolean(fast)]) });
  sustain.setPedal(0, true);
  sustain.setPedal(1, true);
  sustain.release(voice(60, 0));
  sustain.release(voice(64, 0));
  sustain.release(voice(60, 1));
  sustain.release(voice(60, 2));
  assert.deepEqual(stopped, [[60, 2, false]]);
  sustain.setPedal(0, false);
  assert.deepEqual(stopped.slice(1), [[60, 0, false], [64, 0, false]]);
  assert.deepEqual([...sustain.sustainedNotes()], [60]);
  sustain.reset();
  assert.deepEqual(stopped.at(-1), [60, 1, true]);
  assert.equal(sustain.active, false);
});

test('virtual, main and routed pedal overlap without accumulating repeated voices', () => {
  const sustain = new Sustain();
  let stopped = 0;
  const voice = { note: 72, channel: 1, release: () => stopped++ };
  sustain.target = 1;
  sustain.setPedal(15, true, true);
  sustain.setPedal(1, true);
  sustain.setVirtual('space', true);
  for (let i = 0; i < 1000; i++) {
    sustain.retrigger(72, 1);
    sustain.release(voice);
  }
  assert.equal(stopped, 999);
  sustain.setVirtual('space', false);
  sustain.setPedal(1, false);
  assert.equal(stopped, 999);
  sustain.setPedal(15, false, true);
  assert.equal(stopped, 1000);
  assert.equal(sustain.sustainedNotes().size, 0);
});

test('all presets and custom ranges include both MIDI endpoints', () => {
  for (const [id, first, last] of [
    ['25', 48, 72], ['main', 48, 76], ['32', 41, 72], ['37', 48, 84], ['49', 36, 84],
    ['extended', 24, 76], ['61', 36, 96], ['76', 28, 103], ['88', 21, 108],
    ['custom:0:127', 0, 127], ['custom:37:37', 37, 37],
  ]) {
    assert.deepEqual(rangeNotes(id), Array.from({ length: last - first + 1 }, (_, i) => first + i));
  }
  for (const invalid of ['custom:10:9', 'custom:0:128', 'custom:-1:60', '', 'unknown']) {
    assert.equal(rangeNotes(invalid), undefined);
  }
});

test('manufacturer lighting is opt-in by known device identity only', () => {
  for (const name of ['PopuPiano', 'PopuPiano MIDI 1', 'USB Popu Piano']) assert.equal(isPopuPiano(name), true);
  for (const name of ['Yamaha PSR-S650', 'NotPopuPiano', 'Yamaha PopuPiano', 'Virtual PopuPiano', 'PopuPianoClone', 'MIDI', null]) {
    assert.equal(isPopuPiano(name), false);
  }
});
