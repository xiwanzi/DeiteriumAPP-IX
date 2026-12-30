import test from 'node:test';
import assert from 'node:assert/strict';
import {operationError,loadout,acceptsGun,changeLoadout,copyEdit,editableRoster,encounterError,fieldError,line,lineup,missiles,occupied,patchStats,setLimit} from './dungeon-editor/encounters.ts';
import {inherited,lootError,selectLoot} from './dungeon-editor/loot.ts';

const row = {enemy:'unit',count:1};
const map = {
  template:'arena',revision:13,version:'a'.repeat(64),maxRevives:99,maxTime:86400,
  tiers:['简单','中等','困难','噩梦'].map((name,i)=>({name,level:i*20+1})),
  defaults:{timeLimitSeconds:1800,reviveLimit:1},
  models:{unit:{name:'主武器测试'},other:{name:'副武器测试'}},
  areas:[{kind:'waves',id:'arena',name:'场内',points:[{id:'one'},{id:'two'}]}],
  scenario:{waves:[[row],[{...row,enemy:'other'}]]}
};
test('map capacity can inherit, disable prebuilding or grow on demand',()=>{
  const edit=copyEdit(map);
  for(const [initialCount,maximumCount] of [[0,-1],[256,-1],[0,1],[3,3]]){
    edit.scenario.arena={initialCount,maximumCount};
    assert.equal(encounterError(map,edit),'');
    assert.deepEqual(copyEdit(edit).scenario.arena,edit.scenario.arena);
  }
  for(const [initialCount,maximumCount] of [[-1,-1],[257,-1],[1.5,3],[2,1],[1,0],[1,-2],[1,257]]){
    edit.scenario.arena={initialCount,maximumCount};
    assert.match(encounterError(map,edit),/槽位|预建/);
  }
  delete edit.scenario.arena;
  assert.equal(encounterError(map,edit),'');
});
test('per-difficulty zero revives stays explicit and clearing a time override resumes inheritance',()=>{
  const edit=copyEdit(map);
  setLimit(edit,4,0,'reviveLimit',0);
  setLimit(edit,4,1,'timeLimitSeconds',86400);
  assert.equal(encounterError(map,edit),'');
  assert.deepEqual(edit.scenario.limits,[{reviveLimit:0},{timeLimitSeconds:86400},{},{}]);
  for (const [k,v] of [['timeLimitSeconds',0],['timeLimitSeconds',86401],['reviveLimit',-1],['reviveLimit',100],['reviveLimit',.5]]) {
    setLimit(edit,4,2,k,v);
    assert.ok(encounterError(map,edit).includes('困难'));
    setLimit(edit,4,2,k,undefined);
  }
  setLimit(edit,4,0,'reviveLimit',undefined);setLimit(edit,4,1,'timeLimitSeconds',undefined);
  assert.deepEqual(edit.scenario,map.scenario);
});
test('a legacy map gains only the selected deployment with no copied limits, rewards or other difficulties',()=>{
  const edit=copyEdit(map);
  setLimit(edit,4,0,'reviveLimit',2);
  const hard=editableRoster(edit,'困难');
  hard.waves[0][0].count=2;
  assert.equal(occupied(line(lineup(edit.scenario,'简单'),map.areas[0],0)),1);
  assert.equal(occupied(line(lineup(edit.scenario,'困难'),map.areas[0],0)),2);
  assert.deepEqual(Object.keys(hard),['waves']);
  assert.equal(encounterError(map,edit),'');
  hard.waves[0][0].count=3;
  assert.match(encounterError(map,edit),/困难.*超过/);
  assert.equal(map.scenario.waves[0][0].count,1);
  assert.equal(lineup(edit.scenario,'中等').waves[0][0].count,1);
});
test('one engine plate override is scoped by tier and missile controls may be disabled separately',()=>{
  const zone={...map,carrier:{parts:{left_arm:{}}},areas:[],
    scenario:{outposts:{},patrols:{},carrierParts:{left_arm:{armor:1}},rosters:{'噩梦':{outposts:{},patrols:{}}}}};
  const edit=copyEdit(zone);
  const mid=editableRoster(edit,'中等');
  mid.carrierParts.left_arm.armor=2;
  assert.equal(lineup(edit.scenario,'简单').carrierParts.left_arm.armor,1);
  assert.equal(lineup(edit.scenario,'噩梦').carrierParts,undefined);
  assert.equal(encounterError(zone,edit),'');
  mid.carrierParts.left_arm.armor=11;
  assert.match(encounterError(zone,edit),/中等.*运输舰/);
  assert.equal(fieldError({missileTracking:0,missileFuseRadius:0},missiles),'');
  assert.match(fieldError({missileTracking:1.5},missiles),/跟踪/);
  assert.match(fieldError({missileFuseRadius:3.1},missiles),/近炸/);
});
test('editing one wave has no effect on another and checks pad conflicts, fire interval and accuracy',()=>{
  const edit=copyEdit(map);
  const squad=line(edit.scenario,map.areas[0],0);
  patchStats(squad[0],'fire','accuracy',.875);
  patchStats(squad[0],'fire','ticks',[19,18,17,16]);
  patchStats(squad[0],'fire','intervalTicks',32);
  assert.deepEqual(squad[0].fire,{accuracy:.875,intervalTicks:32});
  patchStats(squad[0],'secondary','accuracy',0);
  assert.equal(encounterError(map,edit),'');
  assert.deepEqual(edit.scenario.waves[1],map.scenario.waves[1]);
  assert.equal(map.scenario.waves[0][0].fire,undefined);
  patchStats(squad[0],'fire','accuracy',1.001);
  assert.match(encounterError(map,edit),/精准度/);
  patchStats(squad[0],'fire','accuracy',1);
  squad[0].point='one';squad.push({...row,point:'one'});
  assert.match(encounterError(map,edit),/出生点/);
  squad[1].point='two';assert.equal(encounterError(map,edit),'');
  squad.push({...row});assert.equal(occupied(squad),3);assert.match(encounterError(map,edit),/超过/);
  assert.match(encounterError(map,{...edit,revision:9}),/版本/);
});
test('full ItemStack rows survive inheritance and pool weights stay exact',()=>{
  const scope={template:'site',difficulty:'简单',post:'',box:'',point:''};
  const fixed={itemId:'minecraft:diamond',mode:'FIXED',minCount:1,maxCount:1,chance:1,stackData:'{id:"minecraft:diamond",count:1}'};
  const prize=(id,weight)=>({itemId:id,count:1,stackData:'',weight});
  const pool={itemId:'minecraft:chest',stackData:'',mode:'POOL',minCount:1,maxCount:1,chance:1,
    pool:{name:'双选',prizes:[prize('minecraft:diamond',2500),prize('minecraft:emerald',7500)]}};
  const data={version:'v',tiers:map.tiers,posts:[{id:'gate'}],boxes:[{id:'sup',kind:'SUPPLY',post:'',points:[]}],
    catalog:{'临时补给':['MEDKIT']},maxEntries:4,maxCount:4096,
    rules:[{scope,mode:'MERGE',entries:[],rewards:[fixed,pool]}]};
  const edit=selectLoot(data,scope);
  assert.equal(lootError(data,edit),'');
  assert.deepEqual(inherited(data,{...scope,post:'gate'}).rewards,[fixed,pool]);
  assert.equal(inherited(data,{...scope,box:'sup'}).rewards,undefined);
  assert.match(lootError(data,{...edit,rule:{...edit.rule,scope:{...scope,box:'sup'}}}),/补给箱/);
  assert.match(lootError(data,{...edit,rule:{...edit.rule,rewards:[{...fixed,stackData:'x'.repeat(65536)}]}}),/64 KiB/);
  const invalid=structuredClone(edit);
  invalid.rule.rewards[1].pool.prizes[0].weight++;
  assert.match(lootError(data,invalid),/100%/);
});

test('legacy and new equipment policies admit future packs independently from loot',()=>{
  const edit=copyEdit(map);
  assert.ok(acceptsGun(loadout(edit.scenario,'简单'),'dlc:rifle'));
  changeLoadout(edit,'default',r=>Object.assign(r,{mode:'ALLOW',guns:['tacz:m4a1','dlc:*'],rounds:{'dlc:rifle':300}}));
  changeLoadout(edit,'噩梦',r=>{r.mode='DENY';r.guns=['tacz:m4a1'];r.rounds['dlc:rifle']=500});
  assert.equal(encounterError(map,edit),'');
  assert.equal(loadout(edit.scenario,'中等').rounds['dlc:rifle'],300);
  assert.ok(acceptsGun(loadout(edit.scenario,'简单'),'dlc:future'));
  assert.ok(!acceptsGun(loadout(edit.scenario,'简单'),'dlc2:future'));
  assert.ok(!acceptsGun(loadout(edit.scenario,'噩梦'),'tacz:m4a1'));
  assert.ok(acceptsGun(loadout(edit.scenario,'噩梦'),'other:rifle'));
  assert.equal(map.scenario.loadouts,undefined);
  assert.deepEqual(edit.scenario.waves,map.scenario.waves);
  for(const guns of [[],['*'],['abc'],['a:b','a:b'],['a:b:c'],['tacz:*bad']]){
    changeLoadout(edit,'噩梦',r=>r.guns=guns);
    assert.ok(encounterError(map,edit));
  }
});
test('loadout and timing boundaries validate explicit zero and invalid settings',()=>{
  const edit=copyEdit(map);
  edit.scenario.settings={graceSeconds:180,arrival:{seconds:0,movement:.6},failureMinimumSeconds:0};
  changeLoadout(edit,'default',r=>{r.kit={grenades:0,batteries:0,medkits:1};r.maxWeapons=3});
  assert.equal(encounterError(map,edit),'');
  edit.scenario.settings.graceSeconds=0;
  assert.match(encounterError(map,edit),/暂离/);
  edit.scenario.settings.graceSeconds=180;
  edit.scenario.settings.field={consoleDistance:5};
  assert.match(encounterError(map,edit),/玩法/);
  delete edit.scenario.settings.field;
  changeLoadout(edit,'default',r=>r.maxWeapons=4);
  assert.match(encounterError(map,edit),/携枪/);
  changeLoadout(edit,'default',r=>{r.maxWeapons=1;r.rounds={'dlc:*':200}});
  assert.match(encounterError(map,edit),/备弹/);
});

test('zone limits must cover all difficulties before checking the extraction hold',()=>{
  const zone={...map,areas:[],extractionSeconds:10,scenario:{outposts:{},patrols:{}}};
  const edit=copyEdit(zone);
  edit.scenario.limits=[{}];
  assert.match(encounterError(zone,edit),/每个难度/);
  edit.scenario.limits=[{},{},{},{timeLimitSeconds:10}];
  assert.match(encounterError(zone,edit),/噩梦.*地面撤离/);
  edit.scenario.limits[3].timeLimitSeconds=11;
  assert.equal(encounterError(zone,edit),'');
});

test('exposed core transfer remains optional and does not change legs or the other weak spots',()=>{
  const boss={plates:{hull:2,lens:0,radiator:0},legHealthFraction:.25,weakMultiplier:1.15,
    orders:{range:112,overdriveAt:.5,recoveryScale:1,pursuitScale:1,rotarySpreadDegrees:2.25,
      guardSpreadDegrees:1.5,flakSpreadDegrees:1.1},
    tiers:map.tiers.map((t,i)=>({level:t.level,health:9600*(2**i),shield:0,attack:1}))};
  const data={...map,scenario:{waves:[[row]]},boss};
  const edit=copyEdit(data);
  assert.equal(encounterError(data,edit),'');
  edit.boss.coreTransfer=1.5;
  assert.equal(encounterError(data,edit),'');
  assert.equal(edit.boss.weakMultiplier,1.15);
  assert.equal(edit.boss.legHealthFraction,.25);
  for(const n of [0, -1, 10.1, NaN]){
    edit.boss.coreTransfer=n;
    assert.match(encounterError(data,edit),/核心/);
  }
  assert.equal(boss.coreTransfer,undefined);
});

test('tempo and field operations validate complete numeric settings without changing the map roster',()=>{
  const edit=copyEdit(map);
  const tempo={movement:1.2,bulletInterval:.75,missileSpeed:1.35,suppression:1.35};
  edit.scenario.settings={tempo};
  assert.equal(encounterError(map,edit),'');
  tempo.missileSpeed=5;
  assert.match(encounterError(map,edit),/导弹速度/);
  const point=x=>({x,y:42,z:10});
  const site=post=>({post,terminal:point(1)});
  const rules={jammer:site('market'),launcher:site('basin'),archive:site('mill'),power:site('sun'),
    reactor:point(22),impacts:[point(1),point(2),point(3)],silos:[point(4),point(5),point(6)],
    stairways:[[{x:1,y:33,z:4},point(1),point(2)]],defenseSeconds:120,downloadSeconds:6,
    launchSeconds:10,defenseRadius:20,targetSeconds:20,sceneTicks:100,salvoTicks:180,squadSize:6,
    defenseInterval:35,detectionScale:.65,rangeScale:.75,gunSteps:[0,.25,.55,1],doubledLoot:2,
    dryProtection:2,kits:2,batteries:2,cacheKits:1,cacheBatteries:1};
  assert.equal(operationError(rules),'');
  const terminal={health:[12000,19000,30000,45000],repairSeconds:10};
  assert.equal(operationError({...rules,terminal}),'');
  for(const health of [[1,2], [1,2,3,0], [1,2,3,4.2], [1,2,3,100000001], [1,2,3,NaN]]) {
    assert.match(operationError({...rules,terminal:{...terminal,health}}),/终端生命值/);
  }
  for(const repairSeconds of [0,601,1.5,NaN])
    assert.match(operationError({...rules,terminal:{...terminal,repairSeconds}}),/终端修复/);
  assert.match(operationError({...rules,gunSteps:[0,.75,.5,1]}),/出枪/);
  assert.match(operationError({...rules,gunSteps:[0,.25,.5,.75]}),/出枪/);
  assert.match(operationError({...rules,impacts:[point(1),point(2),point(2)]}),/打击点/);
  const six={...rules,silos:[4,5,6,7,8,9].map(n=>point(n)),courtyard:[10,11,12].map(n=>point(n)),
    archiveRadius:12,archiveGraceSeconds:5,downloadSeconds:60};
  assert.equal(operationError(six),'');
  for(const reinforcementLimit of [32,128,256])assert.equal(operationError({...six,reinforcementLimit}),'');
  for(const reinforcementLimit of [31,128.5,257])assert.match(operationError({...six,reinforcementLimit}),/上限/);
  for(const reinforcementClearPercent of [0,1,50,100])assert.equal(operationError({...six,reinforcementClearPercent}),'');
  for(const reinforcementClearPercent of [-1,50.5,101])assert.match(operationError({...six,reinforcementClearPercent}),/增援清理比例/);
  const routes=[20,60,100].map(x=>({entry:{x,y:62,z:20},landing:{x,y:32,z:72},alternate:{x:x+6,y:32,z:72}}));
  const fleet={minimumAircraft:3,routes};
  const check=(patch={},id='mill')=>operationError({...six,squadSize:18,airlifts:{[id]:{...fleet,...patch}}});
  assert.equal(check(),'');
  assert.equal(check({troops:9},'sun'),'');
  assert.match(check({troops:1}),/人数/);
  assert.match(check({troops:19}),/人数/);
  assert.match(check({minimumAircraft:4}),/架/);
  assert.match(check({troops:9},'market'),/编组/);
  assert.match(check({},'mistyped'),/未知据点/);
  assert.match(check({routes:[routes[0],routes[1],routes[1]]}),/独立/);
  assert.match(check({routes:routes.map(r=>({...r,landing:{...r.landing,y:62}}))}),/高差/);
  const damageSite={craterRadius:8,craterDepth:4,breachRadius:6,breaches:[point(3),point(5)]};
  assert.equal(operationError({...six,damageSite}),'');
  const strike={post:'mill',reduction:50,impacts:six.impacts,courtyard:six.courtyard,observer:point(9),damage:damageSite};
  const air={health:180,range:90,minAltitude:9,lockTicks:38,cooldownTicks:130,speed:1.55,steer:.038,
    trackingTicks:15,fuse:1.18,life:80,damage:24};
  const security={doorHeight:6,unlockTicks:9,slideTicks:47,gates:[{center:point(4),outward:'south',halfWidth:6}],
    launchers:[{post:'sun',at:point(45)}],air,guns:[{at:point(20),center:point(15),radius:47}],
    sentry:{range:86,warningTicks:20,interval:4,damage:36,ceiling:26}};
  const complete={...six,security,fireMissions:[strike,{...strike,post:'sun'}],
    damageSite:{...damageSite,breaches:Array.from({length:24},(_,i)=>point(i))}};
  assert.equal(operationError(complete),'');
  for(const custom of [{post:'market'},{post:'basin'},{reduction:0},{reduction:91},{observer:null},
    {impacts:six.courtyard},{damage:{...damageSite,breaches:Array.from({length:25},(_,i)=>point(i))}}]){
    assert.ok(operationError({...complete,fireMissions:[{...strike,...custom}]}));
  }
  assert.match(operationError({...complete,fireMissions:[strike,strike]}),/重复/);
  for(const invalid of [{air:{...air,trackingTicks:81}},{air:{...air,steer:.4}},
    {gates:[{...security.gates[0],outward:'up'}]},{slideTicks:0},
    {launchers:[{post:'else',at:point(46)}]},{launchers:[{post:'sun',at:point(20)}]},
    {guns:[{...security.guns[0],radius:97}]},{sentry:{...security.sentry,interval:0}}]){
    assert.ok(operationError({...complete,security:{...security,...invalid}}));
  }
  assert.match(operationError({...six,damageSite:{...damageSite,craterRadius:4}}),/弹坑/);
  assert.match(operationError({...six,damageSite:{...damageSite,breaches:[point(3),point(3)]}}),/建筑破损/);
  assert.match(operationError({...six,silos:six.silos.slice(0,5)}),/发射井/);
  assert.match(operationError({...six,courtyard:[point(1),point(10),point(11)]}),/地面打击点/);
  assert.match(operationError({...six,defenseInterval:4}),/增援间隔/);
  assert.ok(!operationError({...six,defenseInterval:5,archiveGraceSeconds:0,archiveRadius:0}));
  assert.match(operationError({...rules,launcher:rules.power}),/不同据点/);
  assert.match(operationError({...rules,defenseSeconds:0}),/入侵防守/);
  assert.match(operationError({...rules,launchSeconds:121}),/连续接管/);
});
