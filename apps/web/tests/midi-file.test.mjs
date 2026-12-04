import assert from 'node:assert/strict';
import test from 'node:test';
import { exportMidi } from '../src/midi-file.ts';

test('exports timed overlapping unisons on separate channels with original velocities', () => {
  const bytes = exportMidi([{ pitch: 60, velocity: 90, start: 0, end: 160 },
    { pitch: 60, velocity: 64, start: 150, end: 180 }]);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'MThd');
  assert.equal(new DataView(bytes.buffer).getUint32(18), bytes.length - 22);
  assert.deepEqual([...bytes.slice(29)], [
    0, 0x90, 60, 90, 0x81, 0x16, 0x91, 60, 64, 10, 0x80, 60, 0, 20, 0x81, 60, 0, 0, 255, 47, 0,
  ]);
});
