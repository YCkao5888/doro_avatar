import test from 'node:test';
import assert from 'node:assert';
import { createNotes } from '../model.js';

test('notes are saved, changed, emptied and restored', () => {
  const saved = [], s = createNotes({ save: d => saved.push(d), now: () => new Date(1000) });
  s.put('a', '第一則\n第二行'); s.put('b', 'B'); s.put('a', '改過'); s.put('a', '改過');
  assert.equal(saved.length, 3, 'nothing is written when nothing changed');
  assert.deepEqual(s.notes.map(n => n.text), ['改過', 'B']);
  s.put('a', '  '); assert.deepEqual(s.notes.map(n => n.id), ['b']);
  assert.equal(s.restore(), 'a'); assert.equal(s.notes[0].text, '改過'); assert.equal(s.restore(), null);
  assert.throws(() => s.put('c', 'x'.repeat(20001))); assert.throws(() => s.put(null, 'x'));
  assert.deepEqual(createNotes({ data: JSON.parse(JSON.stringify(saved.at(-1))) }).notes, s.notes);
  assert.equal(createNotes({ data: { notes: [null, { id: 1, text: 'x' }, { id: 'q', text: 'ok' }, { id: 'q', text: 'twice' }] } }).notes.length, 1);
});
