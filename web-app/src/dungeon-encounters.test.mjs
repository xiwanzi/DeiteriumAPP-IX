import test from 'node:test';
import assert from 'node:assert/strict';
import {loadout,acceptsGun,changeLoadout,copyEdit,editableRoster,encounterError,fieldError,line,lineup,missiles,occupied,patchStats,setLimit} from './dungeon-editor/encounters.ts';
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
