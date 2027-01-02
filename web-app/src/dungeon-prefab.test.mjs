import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBinding, encodeBinding, inheritedValue } from './dungeon-editor/prefabBinding.ts';
import { snbtProblem } from './dungeon-editor/snbt.ts';

test('prefab scalar overrides survive the editor and game SNBT syntax', () => {
  const binding = {id:'deuterium:entities/automaton_hulk',params:{
    'parts.left_arm.health':123, 'ai.pursueBehindCover':false, 'visual.eyeColor':'#73aacc', 'movement.speed':0.24}};
  const patch = encodeBinding(binding);
  assert.equal(snbtProblem(patch),null);
  assert.deepEqual(readBinding(patch),binding);
  assert.equal(readBinding('{Silent:1b}'),null);
  assert.equal(readBinding('{"Other":true,"DeuteriumPrefab":{"id":"hulk"}}'),null);
  assert.equal(encodeBinding({id:'',params:{}}),'');
});

test('MMO base is scaled once, overridden part HP and zero shields are preserved', () => {
  const preset = {health:10,mmoCombat:{level:3,definition:{health:100,shield:0,growth:{health:.25,shield:.1},
    parts:{left_arm:{partHp:56}}}}};
  assert.equal(inheritedValue(preset,'health.max',500),150);
  assert.equal(inheritedValue(preset,'shield.max',200),0);
  assert.equal(inheritedValue(preset,'parts.left_arm.health',12),56);
});

test('catalog growth follows selected rank unless health was explicitly overridden', () => {
  const zombie = {name:'Zombie',role:'MELEE',healthGrowth:.08,shieldGrowth:.08};
  assert.equal(inheritedValue({},'health.max',75,zombie,3),87);
  assert.equal(inheritedValue({},'shield.max',0,zombie,3),0);
  assert.equal(inheritedValue({health:450},'health.max',75,zombie,3),450);
  assert.equal(inheritedValue({},'health.max',3600,zombie,1),3600);
  assert.equal(inheritedValue({mmoCombat:{level:1,definition:{health:50,growth:{health:.5}}}},
    'health.max',75,zombie,3),100);
});
