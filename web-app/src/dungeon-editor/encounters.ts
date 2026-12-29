import type { Drop } from './loot';

export type Fields = Record<string, number>;
export type Fire = { [key:string]:number|number[]|string|Fire|undefined; ticks?:number[]; secondary?:Fire; type?:string; intervalTicks?:number; idealMin?:number; idealMax?:number; range?:number };
export type Group = {
  enemy:string; count:number; point?:string; name?:string;
  health?:number; shield?:number; armor?:number; weakArmor?:number; movementSpeed?:number; followRange?:number;
  fire?:Fire; secondary?:Fire; parts?:Record<string,Fields>;
  defense?:number; recovery?:Fields; reduction?:number; weakMultiplier?:number; controlResistance?:number; knockbackScale?:number;
};
export type Pay = {basic:number;advanced:number;ore:number;modules:number;inspectors:number;promotions:number;
  coreChance:number;gunChance:number;accessoryChance:number;extra:Drop[];
  corePool?:string[];gunPool?:string[];accessoryPool?:string[]};
export type Limits = {timeLimitSeconds?:number;reviveLimit?:number};
export type Roster = {outposts?:Record<string,{guards:Group[];reinforcements:Group[];reinforcementChance:number;reinforcementDelaySeconds?:number}>;
  patrols?:Record<string,Group[]>;waves?:Group[][];carrierParts?:Record<string,Fields>};
export type Loadout = {
  mode:'ALL'|'ALLOW'|'DENY'; guns:string[]; maxWeapons?:number;
  reserves?:Fields; rounds?:Fields; kit?:Fields;
};
export type ChallengeSettings = {
  graceSeconds?:number;cleanupSeconds?:number;failureMinimumSeconds?:number;
  arrival?:Fields;endurance?:Fields;field?:Fields;
};
export type Scenario = Roster & {limits?:Limits[];rewards?:Pay[];rosters?:Record<string,Roster>;
  loadouts?:Record<string,Loadout>;settings?:ChallengeSettings;guide?:string};
export type Siege = {plates:Fields; legHealthFraction:number; legTransfer?:number;weakMultiplier:number;coreTransfer?:number;
  defense?:number;reduction?:number;recovery?:Fields;
  orders:Fields;baseDamageByType:Fields;tiers:{level:number;health:number;shield:number;attack:number}[]};
export type Area = {id:string;name:string;kind:'guards'|'reinforcements'|'patrols'|'waves';points:{id:string;name:string;x:number;y:number;z:number}[]};
export type Model = {name:string;role:string;entityType:string;health:number;shield:number;armor:number;
  defense:number;recovery:Fields;
  fire?:Fire;weakPointMultiplier:number;controlResistance:number;taczKnockbackScale:number;reduction:number;
  parts:Record<string,{surface:{armorLevel:number;transferRate:number;pierceCost?:number};partHp:number;weakPoint:boolean;
    maxTransferDamage?:number;fatal:boolean;breakHealthFraction:number}>};
export type EncounterEdit = {template:string;revision:number;version:string;scenario:Scenario;boss?:Siege};
export type EncounterView = EncounterEdit & {endless:boolean;areas:Area[];models:Record<string,Model>;
  defaults:Required<Limits>;maxTime:number;maxRevives:number;extractionSeconds?:number;bossRecovery?:Fields;defaultOrders?:Fields;carrier?:Model;
  guideDefault?:string;gunIds?:string[];reserves?:Fields;kit?:Fields;settingsDefaults?:ChallengeSettings;cleanupSeconds?:number;
  deathLoss?:number;capturedBatteries?:number;reinforcementDelays?:Fields;
  baseRewards?:Pay[];catalog?:Record<string,string[]>;tiers:{name:string;level:number}[]};
export type FieldSpec = [string,string,number,number,number?,number?];
export const protection:FieldSpec[]=[['defense','防御力',0,1e6,.01],['reduction','减伤 %',0,99,.1,100]];
export const regeneration:FieldSpec[]=[
  ['delayTicks','受击后延迟（刻）',0,72000],['brokenDelayTicks','破盾后延迟（刻）',0,72000],
  ['intervalTicks','回盾间隔（刻）',1,72000],['shieldFraction','每次恢复 %',0,100,.01,100]
];
export const bodySpecs:FieldSpec[]=[
  ['armor','部位护甲',0,10],['transfer','伤害传导倍率',0,10,.01],['pierceCost','穿透阻力',0,1e6,.01],
  ['maxTransferDamage','累计传导上限',0,1e8,.01],['health','部位耐久',.01,1e8,.01],
  ['breakHealthFraction','损毁追加生命伤害 %',0,100,.01,100]
];
export const stats:FieldSpec[]=[
  ['health','基础生命',.01,1e8,.01],['shield','基础护盾',0,1e8,.01],['armor','主体护甲',0,10],['weakArmor','弱点护甲',-1,10],
  ['movementSpeed','基础移速属性',.001,2,.001],['followRange','追踪范围 · 格',.01,128,.1],
  ...protection,['weakMultiplier','弱点倍率',.01,10,.01],
  ['controlResistance','控制抗性 %',0,100,.1,100],['knockbackScale','枪击击退倍率',0,10,.01]
];
export const fireFields:FieldSpec[]=[
  ['accuracy','开火精准度 %',0,100,.1,100],['damage','基础伤害',.01,1e6,.01],['range','最大射程 · 格',.01,128,.1],
  ['detection','索敌距离 · 格',0,128,.1],['idealMin','交战距离下限',0,128,.1],['idealMax','交战距离上限',0,128,.1],
  ['speed','移动速度 · 格/秒',0,30,.1],['strafeScale','横移速度 %',.1,100,.1,100],['advantage','优势距离 · 格',0,128,.1],
  ['attackGrowth','攻击成长倍率',0,1000,.01],['cap','单次伤害上限',.01,1e6,.01],['period','成长周期 · 级',1,1000],
  ['weatherLimit','沙暴可视距离',.01,128,.1],['retention','远距伤害保留 %',.01,100,.1,100]
];
export const bossOrders:FieldSpec[]=[
  ['range','索敌与交战距离',1,128],['overdriveAt','过载生命阈值 %',0,100,.1,100],
  ['recoveryScale','技能冷却倍率',.25,4,.01],['pursuitScale','追击速度倍率',0,2,.01],
  ['rotarySpreadDegrees','旋炮散布角 °',0,15,.01],['guardSpreadDegrees','护卫炮散布角 °',0,15,.01],
  ['flakSpreadDegrees','防空炮散布角 °',0,15,.01]
];
export const missiles:FieldSpec[]=[
  ['missileTracking','导弹跟踪强度 %',0,100,.1,100],['missileFuseRadius','导弹近炸距离 · 格',0,3,.01],
  ['purgeHeight','机腹直伤高度 · 0 自动',0,64,.1],['purgeDepth','机腹向下覆盖 · 格',0,16,.1]
];
export const rewards:FieldSpec[]=[
  ['basic','初级经验卡',0,4096],['advanced','中级经验卡',0,4096],['ore','蓝铁矿',0,4096],
  ['modules','武器经验模块',0,4096],['inspectors','武器检查装置',0,4096],['promotions','高级晋升材料',0,4096]
];
export const pools = [['corePool','coreChance','武器核心'],['gunPool','gunChance','枪械'],['accessoryPool','accessoryChance','配件']] as const;

export function copyEdit(view:EncounterView):EncounterEdit {
  const {template,revision,version,scenario,boss}=view;
  return structuredClone({template,revision,version,scenario,...(boss?{boss}:{})});
}
export function setLimit(edit:EncounterEdit,tiers:number,i:number,key:keyof Limits,value?:number) {
  const rows=edit.scenario.limits??Array.from({length:tiers},():Limits=>({}));
  setValue(rows[i],key,value);
  setValue(edit.scenario,'limits',rows.some(row=>Object.keys(row).length)?rows:undefined);
}
// Maps authored before per-tier rosters have a single shared deployment.
// Materialize just the selected tier on first write. Never copy limits or rewards.
export function lineup(s:Scenario,tier:string):Roster {
  return s.rosters?.[tier]??s;
}
export function editableRoster(edit:EncounterEdit,tier:string):Roster {
  const s=edit.scenario;
  if(edit.boss)return s;
  s.rosters??={};
  if(!s.rosters[tier]){
    s.rosters[tier]=structuredClone(s.waves?{waves:s.waves}:
      {outposts:s.outposts,patrols:s.patrols,...(s.carrierParts?{carrierParts:s.carrierParts}:{})});
  }
  return s.rosters[tier];
}
export function line(s:Roster,a:Area,wave:number):Group[]{
  if(a.kind==='waves')return s.waves![wave];
  if(a.kind==='patrols')return s.patrols![a.id];
  return s.outposts![a.id][a.kind];
}
export function occupied(rows:Group[]) {return rows.reduce((total,row)=>total+row.count,0);}
export function setValue(row:any,k:string,value:unknown) {
  if(value===undefined||value==='')delete row[k];
  else row[k]=value;
}
export function patchStats(row:Group,which:'fire'|'secondary',field:string,value:unknown) {
  const obj=row[which]??{};
  if(field==='ticks' && value!==undefined)delete obj.intervalTicks;
  if(field==='intervalTicks' && value!==undefined)delete obj.ticks;
  setValue(obj,field,value);
  setValue(row,which,Object.keys(obj).length?obj:undefined);
}
export function fieldError(row:any,fields:FieldSpec[],required=false):string {
  for(const [key,name,min,max,step=1,scale=1] of fields){
    if(row?.[key]==null&&!required)continue;
    const value=row?.[key]*scale;
    if(!Number.isFinite(value)||value<min-1e-8||value>max+1e-8||(step===1&&!Number.isInteger(value)))return name+' 应在 '+min+' 至 '+max+' 之间';
  }
  return '';
}
function shieldError(row?:Fields) {
  if(!row)return '';
  return fieldError(row,regeneration,true)||(row.brokenDelayTicks<row.delayTicks?'破盾延迟不能短于受击延迟。':'');
}
export const ammoFields:FieldSpec[]=[
  ['rifle','步枪与精确射手',1,1000000],['machineGun','机枪',1,1000000],['sniper','狙击枪',1,1000000],
  ['explosive','爆炸弹药',1,1000000],['other','其他弹药',1,1000000]
];
export const kitFields:FieldSpec[]=[
  ['medkits','医疗包',0,64],['batteries','护盾电池',0,64],['grenades','投掷物',0,64]
];
export const timingFields:FieldSpec[]=[
  ['graceSeconds','暂离保留（秒）',1,86400],['cleanupSeconds','结算倒计时（秒）',1,86400],
  ['failureMinimumSeconds','失败结算最短（秒）',0,86400]
];
export const mechanicFields:Record<'arrival'|'endurance'|'field',FieldSpec[]>={
  arrival:[['seconds','开战准备（秒）',0,300],['movement','移动开战距离（格）',.01,32,.01]],
  endurance:[['restTicks','轮间休整（刻）',1,72000],['levelStep','每周期升级数',1,1000],
    ['minimumSeconds','最短时限（秒）',1,86400],['pressureSeconds','满级后每周期缩时（秒）',0,86400]],
  field:[['flightWarmupTicks','空投等待上限（刻）',1,1200],['consoleDistance','装置提示距离（格）',1,32,.1],
    ['explorationFragmentLimit','探索碎片上限',0,1000000],['extractionSeconds','地面撤离读条（秒）',1,60],
    ['deathLoss','死亡物资损失 %',0,100,.1,100],['capturedBatteries','据点箱电池',0,64]]
};

export function loadout(s:Scenario,scope:string):Loadout {
  return s.loadouts?.[scope]??s.loadouts?.default??{mode:'ALL',guns:[]};
}
export function changeLoadout(edit:EncounterEdit,scope:string,mutate:(row:Loadout)=>void){
  const next=structuredClone(loadout(edit.scenario,scope));
  mutate(next);
  (edit.scenario.loadouts??={})[scope]=next;
}
export function acceptsGun(rule:Loadout,gun:string) {
  const match=rule.guns.includes(gun)||rule.guns.includes(gun.split(':')[0]+':*');
  return rule.mode==='ALL'||(rule.mode==='ALLOW'?match:!match);
}
export function validGunId(id:string,pack=false) {
  return id.length<=160&&(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)||pack&&/^[a-z0-9_.-]+:[*]$/.test(id));
}
function loadoutError(rule:Loadout){
  if(!['ALL','ALLOW','DENY'].includes(rule.mode)||!Array.isArray(rule.guns))return '携枪规则无效';
  if((rule.mode==='ALL')!==!rule.guns.length)return rule.mode==='ALL'?'全部开放时请清空清单':'请至少选择一把枪或一个枪包';
  if(rule.guns.length>1024||new Set(rule.guns).size!==rule.guns.length||rule.guns.some(id=>!validGunId(id,true)))return '请检查枪械 ID、重复项和清单长度';
  const rounds=Object.entries(rule.rounds??{});
  if(rounds.length>1024||rounds.some(([id,n])=>!validGunId(id)||!Number.isInteger(n)||n<1||n>1000000))return '请检查单枪备弹';
  return fieldError(rule,[['maxWeapons','携枪上限',1,3]])||
    (rule.kit&&fieldError(rule.kit,kitFields,true))||(rule.reserves&&fieldError(rule.reserves,ammoFields,true))||'';
}

export function encounterError(data:EncounterView,edit:EncounterEdit):string{
  const {scenario:s,boss}=edit;
  if(edit.template!==data.template||edit.revision!==data.revision||edit.version!==data.version)return '地图或配置版本不一致，请重新读取。';
  for(const [scope,row] of Object.entries(s.loadouts??{})){
    if(scope!=='default'&&!data.tiers.some(t=>t.name===scope))return '未知的配装难度';
    const error=loadoutError(row);
    if(error)return (scope==='default'?'通用':scope)+' · '+error;
  }
  if(s.guide!=null&&(!s.guide.trim()||s.guide.length>44||/[\u0000-\u001f\u007f-\u009f]/.test(s.guide)))return '玩法介绍应为 1 至 44 个字符的单行文字';
  if(s.settings){
    const settings=s.settings;
    const err=fieldError(settings,timingFields);
    if(err)return err;
    for(const key of ['arrival','endurance','field'] as const){
      const section=settings[key];
      if(!section)continue;
      if(key==='endurance'&&!data.endless||key==='field'&&s.waves||key==='arrival'&&!s.waves)return '该玩法不支持此项';
      const error=fieldError(section,mechanicFields[key])||fieldError(section,mechanicFields[key].filter(([id])=>data.settingsDefaults?.[key]?.[id]!=null),true);
      if(error)return error;
    }
  }
  if(s.limits&&(s.limits.length!==data.tiers.length||s.limits.some(row=>!row)))return '时限与复活次数必须对应每个难度。';
  if(!s.waves&&data.extractionSeconds){
    const hold=s.settings?.field?.extractionSeconds??data.extractionSeconds;
    for(const [i,t] of data.tiers.entries())if((s.limits?.[i].timeLimitSeconds??data.defaults.timeLimitSeconds)<=hold)return t.name+' · 地面撤离时间须小于战区时限';
  }
  if(s.limits){
    for (const [i,row] of s.limits.entries()) {
      const error=fieldError(row,[['timeLimitSeconds','时限（秒）',1,data.maxTime],['reviveLimit','复活次数',0,data.maxRevives]]);
      if(error)return data.tiers[i].name+' · '+error;
    }
  }
  if(s.waves&&(!s.waves.length||s.waves.length>64))return '每个场地可设置 1 至 64 波。';
  if(boss) {
    if(s.waves?.length!==1||s.waves[0].length!==1||s.waves[0][0].count!==1)return '首领讨伐需要一个目标。';
    const err=fieldError(boss,protection)||shieldError(boss.recovery)||fieldError(boss.orders,missiles)||fieldError(boss.orders,bossOrders,true)||fieldError(boss.plates,[['hull','主体护甲',1,10],['lens','透镜',0,boss.plates.hull],['radiator','散热器',0,boss.plates.hull]],true)
      ||fieldError(boss,[['coreTransfer','暴露核心传导倍率',.01,10,.01]])
      ||fieldError(boss,[['legHealthFraction','单腿耐久 %',.01,100,.01,100],['weakMultiplier','弱点倍率',.01,10,.01]],true);
    if(err)return err;
    if(boss.legTransfer!==undefined&&(!Number.isFinite(boss.legTransfer)||boss.legTransfer<0||boss.legTransfer*boss.legHealthFraction*6>1.000001))return '六条腿累计传导超过总血量，请减小倍率或清空以自动分配。';
    if(boss.tiers.some(t=>fieldError(t,[['health','生命',1,1e8],['shield','护盾',0,1e8],['attack','伤害倍率',.01,1000,.01]],true)))return '请检查首领各难度的数值。';
  }
  for(const tier of data.tiers){
    const error=rosterError(data,lineup(s,tier.name));
    if(error)return tier.name+' · '+error;
  }
  for(const [index,pay] of (s.rewards??[]).entries()){
    const error=fieldError(pay,rewards,true);
    if(error)return data.tiers[index].name+' · '+error;
    for(const [ids,rate,title] of pools){
      if(!(pay[rate]>=0&&pay[rate]<=1))return title+'掉率应在 0% 到 100% 之间。';
      if(pay[ids]&&!pay[ids]!.length)return '请选择至少一项'+title+'，或恢复全部候选。';
    }
  }
  if(new TextEncoder().encode(JSON.stringify(edit)).byteLength>524288)return '配置超过 512 KiB，请精简编组。';
  return '';
}

function rosterError(data:EncounterView,s:Roster) {
  if(s.waves&&(!s.waves.length||s.waves.length>64))return '每个场地可设置 1 至 64 波。';
  for(const [part,values] of Object.entries(s.carrierParts??{})){
    if(!data.carrier?.parts[part])return '运输舰部位无效';
    const error=fieldError(values,bodySpecs);
    if(error)return '运输舰 · '+error;
  }
  for(const a of data.areas) {
    const waves=a.kind==='waves'?s.waves!:[line(s,a,0)];
    for(const [i,group] of waves.entries()) {
      const prefix=a.kind==='waves'?'第 '+(i+1)+' 波':a.name;
      if(!group.length && (a.kind==='guards'||a.kind==='waves'))return prefix+' 至少需要一个敌人。';
      if(a.kind==='reinforcements'){
        const delay=fieldError(s.outposts![a.id],[['reinforcementDelaySeconds','增援延迟（秒）',0,300]]);
        if(delay)return prefix+' · '+delay;
        const p=s.outposts![a.id].reinforcementChance;
        if(!Number.isInteger(p)||p<0||p>100||p>0&&!group.length)return prefix+' 增援概率或编组无效。';
      }
      if(occupied(group)>a.points.length)return prefix+' 的敌人超过了 '+a.points.length+' 个可用出生点。';
      const reserved=new Set<string>();
      for(const row of group) {
        const model=data.models[row.enemy];
        if(!model || !Number.isInteger(row.count)||row.count<1)return prefix+' 请检查敌人和数量。';
        if(row.point && (row.count!==1||reserved.has(row.point)||!a.points.some(p=>p.id===row.point)))return prefix+' 出生点不存在、重复或指定了多名敌人。';
        if(row.point)reserved.add(row.point);
        let err=fieldError(row,stats)||shieldError(row.recovery);
        if(row.name!==undefined&&(!row.name.trim()||row.name.length>48))err='敌人名称无效';
        for(const [key,part] of Object.entries(row.parts??{})){
          if(!model.parts?.[key])err='部位不存在';
          err ||=fieldError(part,bodySpecs);
        }
        for(const fire of [row.fire,row.secondary]){
          if(!fire)continue;
          err ||=fieldError(fire,fireFields);
          const ticks=fire.ticks??(fire.intervalTicks===undefined?[]:[fire.intervalTicks]);
          if(ticks.some(t=>!Number.isInteger(t)||t<1||t>1200))err='开火间隔须为 1 至 1200 刻的整数';
          if((fire.idealMin??0)>(fire.idealMax??128)||(fire.idealMax??0)>(fire.range??128))err='交战距离上下限与射程不匹配';
        }
        if(err)return prefix+' · '+model.name+' · '+err;
      }
    }
  }
  return '';
}
