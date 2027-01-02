import type { RewardEntry } from './types';
import { rewardError } from './rewards.ts';

export interface Scope { template:string; difficulty:string; post:string; box:string; point:string }
export interface Drop { id:string; count:number; chance:number }
export type LootRule = {scope:Scope; mode:'MERGE'|'REPLACE'; entries:Drop[]; rewards?:RewardEntry[]};
export type LootEdit = {version:string; inherit:boolean; rule:LootRule};
export type LootBox = {id:string; kind:'OUTPOST'|'EXPLORE'|'SUPPLY'; post:string; points:string[]};
type Materials = Record<string,number>;
type Tier = {
  gunChance:number; accessoryChance:number; gunEnds:number[]; points:number;
  weights:Record<string,{guns:Materials;accessories:Materials}>;
  loot:Record<string,{halves:Materials; extra:string; period:number; amount:number;credits:number}>;
};
export interface LootView {
  scoreOnly?:boolean;
  machine?:boolean; payouts?:import('./encounters').Pay[];
  version:string; wave:boolean; basicCard:string; advancedCard:string; tiers:{name:string;level:number}[]; posts:{id:string;name:string}[];
  boxes:LootBox[]; catalog:Record<string,string[]>; rules:LootRule[]; maxEntries:number; maxCount:number; maxSupply:number;
  base:{
    boxes:number; weaponCard:number; basicShare:number; tiers:Record<string,Tier>;
    discount:number;minWeight:number;newCount:number;firstGuns:number;gunWindow:number;gunClasses:number;
    accessoryWindow:number;accessoryClasses:number;accessoryEnds:number[];
    arena:{cards:number[];rewardsByTier:{advanced:number;practice:number;items:Materials;rotation:string[]}[]};
  };
}

export const sameScope = (a:Scope,b:Scope) => a.template===b.template && a.difficulty===b.difficulty &&
  a.post===b.post && a.box===b.box && a.point===b.point;

export function selectLoot(data:LootView, scope:Scope):LootEdit {
  const rule = data.rules.find(r=>sameScope(r.scope,scope));
  return {version:data.version,inherit:!rule,rule:rule??{scope,mode:'MERGE',entries:[]}};
}

export function inherited(data:LootView, target:Scope) {
  const supply = data.boxes.some(b=>b.id===target.box && b.kind==='SUPPLY');
  const path:Scope[]=[];
  if (!supply) path.push({...target,post:'',box:'',point:''});
  if (target.post) path.push({...target,box:'',point:''});
  if (target.box) path.push({...target,point:''});
  const rows = new Map<string,Drop>();
  const rewards:RewardEntry[]=[];
  let base = true;
  for (const scope of path) {
    if (sameScope(scope,target)) continue;
    const rule = data.rules.find(r=>sameScope(r.scope,scope));
    if (!rule || supply&&rule.rewards?.length || rule.entries.some(e=>Boolean(data.catalog['临时补给']?.includes(e.id))!==supply)) continue;
    if (rule.mode==='REPLACE') {rows.clear();base=false;rewards.length=0;}
    rewards.push(...(rule.rewards??[]));
    for (const row of rule.entries) {
      if (!target.post && data.catalog['战区资产']?.includes(row.id)) continue;
      rows.set(row.id,row);
    }
  }
  return {base, rows:[...rows.values()], ...(rewards.length?{rewards}:{})};
}

export function groups(data:LootView,scope:Scope) {
  const box = data.boxes.find(b=>b.id===scope.box);
  return Object.entries(data.catalog).filter(([group])=>box?.kind==='SUPPLY' ? group==='临时补给'
    : group!=='临时补给' && (group!=='战区资产' || !box || !!scope.post));
}

export function lootError(data:LootView,edit:LootEdit):string {
  const {scope,entries}=edit.rule;
  if (!data.tiers.some(t=>t.name===scope.difficulty) || (scope.post && !data.posts.some(p=>p.id===scope.post))
    || (scope.box && !data.boxes.some(b=>b.post===scope.post && b.id===scope.box && (!scope.point||b.points.includes(scope.point))))
    || (scope.point&&!scope.box)) return '该位置尚未发布或已移除，请重新选择。';
  if (edit.inherit) return '';
  const choices = new Set(groups(data,scope).flatMap(([,ids])=>ids));
  const rolls=edit.rule.rewards??[];
  if (entries.length+rolls.length>data.maxEntries) return '本层最多可配置 '+data.maxEntries+' 项。';
  if (rolls.length&&data.boxes.some(b=>b.id===scope.box&&b.kind==='SUPPLY'))return '补给箱只能使用临时补给。';
  for (const [i,reward] of rolls.entries()) {
    const issue=rewardError(reward);
    if(issue)return '独立奖励 '+(i+1)+' · '+issue;
  }
  if(new TextEncoder().encode(JSON.stringify(edit)).byteLength>65536)return '本层数据超过 64 KiB，请精简物品数据或拆分到不同范围。';
  if (entries.some(r=>!choices.has(r.id))) return '当前箱型不支持所选物品。';
  if (new Set(entries.map(r=>r.id)).size!==entries.length) return '同一物品只能设置一次。';
  if(data.machine&&entries.some(r=>r.count!==1&&(data.catalog['枪械']?.includes(r.id)||data.catalog['配件']?.includes(r.id))))return '指定整枪或配件每次仅发一件。';
  const limit = data.boxes.find(b=>b.id===scope.box)?.kind==='SUPPLY' ? data.maxSupply : data.maxCount;
  if (entries.some(r=>!Number.isInteger(r.count)||r.count<1||r.count>limit)) return '数量须为 1 至 '+limit+' 的整数。';
  if (entries.some(r=>!Number.isFinite(r.chance)||r.chance<0||r.chance>1)) return '概率须在 0% 至 100% 之间。';
  return '';
}

export function percentage(chance:number) {
  return Number.isFinite(chance) ? String(Number((chance*100).toFixed(8))) : '';
}
