import test from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeContent, removeRegion, removeEntityPreset } from './dungeon-editor/model.ts';
import { validateContent } from './dungeon-editor/validation.ts';

const source = JSON.parse(readFileSync(new URL('../../backend-next/internal/dungeoneditor/testdata/open-zone.json', import.meta.url), 'utf8'));

test('the game and editor share an open zone with no stage completion edges', () => {
  const draft = normalizeContent(source);
  assert.deepEqual(draft.openZone, source.openZone);
  assert.deepEqual(validateContent(draft), []);
  assert.deepEqual(normalizeContent(draft), draft);
  assert.deepEqual(draft.checkpoints, {});
  assert.equal(draft.taskGraph.start.spawnPointRef, 'spawn');
});

test('zone references and single player requirements are checked before publishing', () => {
  for (const change of [
    d => { d.runPolicy.maxPlayers = 2; },
    d => { d.openZone.extractionRefs = []; },
    d => { d.openZone.outposts[0].reinforcementChance = 100; },
    d => { d.openZone.boxes[0].drawCount = 2; },
    d => { d.openZone.boxes[0].outpostId = 'missing'; },
    d => { d.openZone.boxes[0].kind = 'SUPPLY'; },
    d => { d.openZone.boxes[0].rewards[0].itemId = ''; },
    d => { d.openZone.boxes[0].pointRefs.push('cache'); },
    d => { d.taskGraph.tasks.push({}); },
    d => { removeRegion(d, 'spawn'); },
    d => { removeRegion(d, 'objective'); },
    d => { removeRegion(d, 'exit'); },
  ]) {
    const draft = normalizeContent(source);
    change(draft);
    assert.ok(validateContent(draft).some(v => v.severity === 'ERROR'), String(change));
  }
});

test('deleting scene objects clears all dependent references but preserves reward configuration', () => {
  const draft = normalizeContent(source);
  const post = draft.openZone.outposts[0];
  post.guards.push({entityRef:'guard',regionRef:'cache',count:1});
  removeRegion(draft, 'cache');
  removeEntityPreset(draft, 'guard');
  assert.deepEqual(post.guards[0], {entityRef:'',regionRef:'',count:1});
  assert.deepEqual(draft.openZone.boxes[0].pointRefs, []);
  assert.deepEqual(draft.openZone.boxes[0].rewards, source.openZone.boxes[0].rewards);
  assert.equal(normalizeContent({...source, openZone:undefined, orchestrationMode:'STAGE_ROUTES'}).openZone, undefined);
});

test('zone forms expose the correct reward boundary in editable and read-only views', async () => {
  const {createServer} = await import('vite');
  const {createElement} = await import('react');
  const {renderToStaticMarkup} = await import('react-dom/server');
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, server: {middlewareMode: true, hmr: false, watch: null}, optimizeDeps: {noDiscovery: true},
  });
  try {
    const {ZoneWorkspace} = await vite.ssrLoadModule('/src/dungeon-editor/components/ZoneWorkspace.tsx');
    const content = normalizeContent(source);
    function render(kind, id, readOnly = false) {
      return renderToStaticMarkup(createElement(ZoneWorkspace, {
        content, target: {kind, id}, readOnly, change: assert.fail, select: assert.fail,
      }));
    }
    assert.match(render('base', ''), /潜行即可开始撤离/);
    assert.match(render('base', '', true), /<fieldset disabled/);
    const post = render('post', 'post');
    assert.match(post, /攻占后保留/);
    assert.match(post, /增援追加/);
    assert.match(post, /先解除据点箱绑定/);
    assert.match(render('box', 'loot'), /成功撤离后获得/);
    const box = content.openZone.boxes[0];
    box.kind = 'EXPLORE';
    assert.match(render('box', 'loot'), /每人每局最多获得 2 枚/);
    box.kind = 'SUPPLY';
    assert.match(render('box', 'loot'), /请移除永久奖励/);
    box.rewards = [];
    const supplies = render('box', 'loot');
    assert.match(supplies, /仅局内补给/);
    assert.doesNotMatch(supplies, /添加奖励/);
  } finally {
    await vite.close();
  }
});
