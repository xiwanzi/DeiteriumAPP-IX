import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeContent, bindTemplateCheckpoint, INITIAL_CHECKPOINT} from './dungeon-editor/model.ts';
import {validateContent} from './dungeon-editor/validation.ts';

const source = JSON.parse(readFileSync(new URL('../../backend-next/internal/dungeoneditor/testdata/wave-arena.json', import.meta.url), 'utf8'));

test('wave arenas keep the authored graph, spawn point and distinct type', () => {
  const draft = normalizeContent(source);
  assert.equal(draft.orchestrationMode, 'WAVE_ARENA');
  assert.deepEqual(validateContent(draft), []);
  assert.deepEqual(normalizeContent(draft), draft);
  bindTemplateCheckpoint(draft, INITIAL_CHECKPOINT, 'gate');
  assert.equal(draft.taskGraph.start.spawnPointRef, 'gate');
});

test('wave checks reject optional waves, unguarded exits, duplicates and obsolete roles', () => {
  for (const edit of [
    w => w.tasks[0].optional = true,
    w => w.edges[0].to = '$end',
    w => w.rules.wave_1.completion.type = 'IMMEDIATE',
    w => w.rules.wave_1.onStart.push({...w.rules.wave_1.onStart[0]}),
    w => w.rules.wave_1.onStart[0].entityRef = 'unknown',
  ]) {
    const draft = normalizeContent(source);
    edit(draft.taskGraph);
    assert.ok(validateContent(draft).some(v => v.severity === 'ERROR'), String(edit));
  }
});
