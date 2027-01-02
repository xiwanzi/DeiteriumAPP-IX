import test from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {groups,selectLoot,inherited,lootError,percentage} from './dungeon-editor/loot.ts';

const tier={template:'city',difficulty:'简单',post:'',box:'',point:''};
const post={...tier,post:'station'};
const box={...post,box:'reward'};
const point={...box,point:'north'};
const supply={...tier,box:'refill'};
const item=(id,count=1,chance=1)=>({id,count,chance});
const data={
  version:'original', tiers:[{name:'简单'},{name:'中等'}], posts:[{id:'station'}],
  boxes:[{id:'reward',post:'station',kind:'OUTPOST',points:['north']},{id:'refill',post:'',kind:'SUPPLY',points:['south']}],
  catalog:{'材料与经验卡':['iron','card'],'枪械':['gun'],'战区资产':['points'],'临时补给':['MEDKIT']},
  maxCount:20,maxSupply:5,maxEntries:4,
  rules:[{scope:tier,mode:'MERGE',entries:[item('iron',3),item('points')]},
    {scope:post,mode:'REPLACE',entries:[item('gun'),item('card',4,.375)]},
    {scope:box,mode:'MERGE',entries:[item('gun',1,0)]}]
};
test('loot editor saves one scope, distinguishes tiers and displays inheritance in runtime order',()=>{
  assert.equal(selectLoot(data,box).version,'original');
  assert.equal(selectLoot(data,box).rule.entries[0].chance,0);
  assert.equal(selectLoot(data,{...box,difficulty:'中等'}).inherit,true);
  assert.deepEqual(inherited(data,point),{base:false,rows:[item('gun',1,0),item('card',4,.375)]});
  assert.deepEqual(inherited(data,supply),{base:true,rows:[]});
  assert.equal(percentage(.375),'37.5');
  assert.equal(percentage(0),'0');
  assert.equal(percentage(1),'100');
});
test('refill and permanent rewards stay separate, invalid rows and missing positions cannot be submitted',()=>{
  const check=(scope,...entries)=>lootError(data,{version:data.version,inherit:false,rule:{scope,entries,mode:'MERGE'}});
  assert.deepEqual(groups(data,supply),[['临时补给',['MEDKIT']]]);
  assert.equal(check(supply,item('MEDKIT',3,.5)),'');
  assert.equal(check(point,item('gun'),item('card',1,0)),'');
  for(const entry of [item('MEDKIT'),item('iron',0),item('gun',1,.0-1),item('card',1,1.1),item('iron',1,NaN)]) assert.ok(check(box,entry));
  assert.ok(check(supply,item('card')));
  assert.ok(check(supply,item('MEDKIT',6)));
  assert.ok(check(post,item('iron'),item('iron')));
  assert.ok(check({...point,point:'gone'},item('gun')));
});

test('server-rendered loot form distinguishes reward items from temporary supplies',async()=>{
  const {createServer}=await import('vite');
  const {createElement}=await import('react');
  const {renderToStaticMarkup}=await import('react-dom/server');
  const vite=await createServer({root:fileURLToPath(new URL('../', import.meta.url)),configFile:false,
    server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  try {
    const {LootRows}=await vite.ssrLoadModule('/src/dungeon-editor/components/LootEditor.tsx');
    const view={...data,basicCard:'card',advancedCard:'advanced',base:{
      boxes:12,weaponCard:.2,tiers:{'简单':{loot:{},gunEnds:[4,8,12],points:24,gunChance:.3,accessoryChance:.4}},
      arena:{cards:[3],rewardsByTier:[{items:{iron:1},advanced:1,practice:5,rotation:[]}]}
    }};
    const render=(scope,model=view)=>renderToStaticMarkup(createElement(LootRows,{
      data:model,edit:selectLoot(model,scope),update:assert.fail}));
    const form=render(post);
    assert.match(form,/概率 %/);
    assert.match(form,/value="37.5"/);
    assert.match(form,/value="4"/);
    assert.match(form,/整表替换/);
    assert.doesNotMatch(form,/医疗包/);
    assert.match(render(supply),/医疗包/);
    assert.match(render({...tier,template:'wave'},{...view,wave:true}),/通关奖励/);
  } finally {await vite.close();}
});
