import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeContent, removeEntityPreset, removeRegion} from './dungeon-editor/model.ts';
import {zoneProblems, reorderPoint, usesRoute, routesForArea} from './dungeon-editor/openZone.ts';

const raw = JSON.parse(readFileSync(new URL('../../backend-next/internal/dungeoneditor/testdata/open-zone.json', import.meta.url)));
function fixture() {
  const doc=normalizeContent(raw);
  const zone=doc.openZone;
  doc.entityPresets.foot={id:'foot',entityType:'deuterium_mmo_vfx:cha_berserker'};
  doc.regions.road={id:'road',type:'VOLUME',min:doc.regions.spawn.min,max:doc.regions.cache.min};
  zone.patrolRoutes=[{id:'line',name:'道路',pointRefs:['spawn','cache'],waitSeconds:1,loop:false}];
  zone.roadPatrols=[{id:'squad',name:'路巡',regionRef:'road',members:[{entityRef:'foot',regionRef:'spawn',count:1,routeRef:'line'}]}];
  zone.denseSandstorm=true;
  return doc;
}

test('road patrols retain point order, weather and ownership across normalization',()=>{
  const draft=fixture();
  assert.deepEqual(zoneProblems(draft),[]);
  const z=draft.openZone;
  assert.equal(usesRoute(z,'line'),1);
  const points=z.patrolRoutes[0].pointRefs;
  assert.deepEqual(reorderPoint(points,0,1),['cache','spawn']);
  assert.deepEqual(reorderPoint(points,0,-1),['spawn','cache']);
  assert.deepEqual(normalizeContent(draft).openZone,z);
  removeRegion(draft,'spawn');
  assert.deepEqual(z.patrolRoutes[0].pointRefs,['cache']);
  assert.equal(z.roadPatrols[0].members[0].regionRef,'');
  removeEntityPreset(draft,'foot');
  assert.equal(z.roadPatrols[0].members[0].entityRef,'');
  removeRegion(draft,'road');
  assert.equal(z.roadPatrols[0].regionRef,'');
  assert.ok(zoneProblems(draft).length);
});

test('cannot publish ambiguous, out of sector or orphaned patrols',()=>{
  for(const change of [
    (r,t,m)=>m.routeRef='missing',(r,t,m)=>m.sentry=true,(r,t,m)=>m.count=2,
    (r,t)=>t.id='post',(r,t)=>t.regionRef='exit',(r,t,m)=>t.members.push({...m}),
    r=>r.pointRefs.push('cache'),r=>r.loop=true,r=>r.waitSeconds=-1,
    r=>r.pointRefs=['spawn','exit'],(r,t,m,d)=>d.regions.road.max=d.regions.spawn.min,
    (r,t,m,d)=>d.entityPresets.foot.entityType='minecraft:zombie',
  ]) {
    const draft=fixture(),r=draft.openZone.patrolRoutes[0],t=draft.openZone.roadPatrols[0];
    change(r,t,t.members[0],draft);
    assert.ok(zoneProblems(draft).some(p=>p.code==='OPEN_ZONE_INVALID'),String(change));
  }
});

test('sector offers local patrols and retains a selection that now needs repair',()=>{
  const draft=fixture();
  const routes=draft.openZone.patrolRoutes;
  draft.regions.distant={...draft.regions.cache,min:{x:46,y:2,z:90},max:{x:46,y:2,z:90},id:'distant'};
  routes.push({...routes[0],id:'outside',pointRefs:['spawn','distant']});
  assert.deepEqual(routesForArea(draft,'road').map(p=>p.id),['line']);
  assert.deepEqual(routesForArea(draft,'road','outside').map(p=>p.id),['line','outside']);
  assert.equal(routesForArea(draft,'').length,2);
});

test('the per-run limit counts road patrols in addition to defenders', () => {
  const doc = fixture();
  const guards = doc.openZone.outposts[0].guards;
  for (let i = 0; i < 511; i += 32)
    guards.push({entityRef: 'foot', regionRef: 'spawn', count: Math.min(511 - i, 32)});
  assert.deepEqual(zoneProblems(doc), []);
  guards.at(-1).count++;
  assert.match(JSON.stringify(zoneProblems(doc)), /512 名敌人/);
});
