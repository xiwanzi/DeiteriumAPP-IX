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
export type LocalPoint = {x:number;y:number;z:number};
type Station = {post:string;terminal:LocalPoint};
export type SiteDamage={craterRadius:number;craterDepth:number;breachRadius:number;breaches:LocalPoint[]};
export type FieldSecurity={
  gates:{center:LocalPoint;outward:string;halfWidth:number}[];
  doorHeight:number;unlockTicks:number;slideTicks:number;
  launchers:{post:string;at:LocalPoint}[];air:Fields;
  guns:{at:LocalPoint;center:LocalPoint;radius:number}[];sentry:Fields;
};
export type ReliefRoute={entry:LocalPoint;landing:LocalPoint;alternate:LocalPoint};
export type ReliefFleet={minimumAircraft:number;troops?:number;routes:ReliefRoute[]};
export type FieldOperations = {
  airlifts?:Record<string,ReliefFleet>;
  jammer:Station;launcher:Station;power:Station;archive:Station;
  silos:LocalPoint[];impacts:LocalPoint[];courtyard?:LocalPoint[];reactor:LocalPoint;stairways:LocalPoint[][];
  terminal?:{health:number[];repairSeconds:number};
  damageSite?:SiteDamage;
  fireMissions?:{post:string;observer:LocalPoint;impacts:LocalPoint[];courtyard:LocalPoint[];damage:SiteDamage;reduction:number}[];
  security?:FieldSecurity;
  gunSteps:number[];launchSeconds:number;defenseSeconds:number;downloadSeconds:number;
  targetSeconds:number;defenseRadius:number;detectionScale:number;rangeScale:number;
  doubledLoot:number;dryProtection:number;kits:number;batteries:number;cacheKits:number;
  cacheBatteries:number;defenseInterval:number;reinforcementClearPercent?:number;reinforcementLimit?:number;squadSize:number;sceneTicks:number;salvoTicks:number;
};
export type ChallengeSettings = {
  graceSeconds?:number;cleanupSeconds?:number;failureMinimumSeconds?:number;
  arrival?:Fields;endurance?:Fields;tempo?:Fields;
  field?:{flightWarmupTicks:number;consoleDistance:number;explorationFragmentLimit:number;
    extractionSeconds?:number;deathLoss?:number;capturedBatteries?:number;operations?:FieldOperations};
};
type ArenaCapacity = {initialCount:number;maximumCount:number};
export type Scenario = Roster & {arena?:ArenaCapacity;limits?:Limits[];rewards?:Pay[];rosters?:Record<string,Roster>;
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
  arenaDefaults?:ArenaCapacity;guideDefault?:string;gunIds?:string[];reserves?:Fields;kit?:Fields;settingsDefaults?:ChallengeSettings;cleanupSeconds?:number;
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
export const tempoFields:FieldSpec[]=[
  ['movement','玩家移速 %',25,200,.1,100],['bulletInterval','射击间隔 %',25,400,.1,100],
  ['missileSpeed','导弹速度 %',25,300,.1,100],['suppression','压制时长 %',25,400,.1,100]
];
export const operationFields:FieldSpec[]=[
  ['launchSeconds','连续接管（秒）',1,120],['targetSeconds','选择目标（秒）',1,120],
  ['salvoTicks','齐射镜头（刻）',120,400],['doubledLoot','导弹营地奖励倍率',1,4],
  ['defenseSeconds','入侵防守（秒）',1,3600],['defenseRadius','防守半径（格）',3,96,.1],
  ['defenseInterval','增援间隔（秒）',5,3600],['reinforcementClearPercent','增援清理比例 %',0,100],
  ['reinforcementLimit','坚守增援在场及待命上限',32,256],
  ['squadSize','坚守每波增援人数',1,32],
  ['sceneTicks','熔毁镜头（刻）',20,300],['downloadSeconds','二楼坚守下载（秒）',1,3600],
  ['detectionScale','断联后索敌距离 %',1,100,.1,100],['rangeScale','断联后射程 %',1,100,.1,100],
  ['kits','补给箱医疗包',0,64],['batteries','补给箱电池',0,64],
  ['cacheKits','探索箱医疗包',0,64],['cacheBatteries','探索箱电池',0,64],
  ['dryProtection','首次保底据点序号',1,4]
];
export const gateFields:FieldSpec[]=[
  ['doorHeight','屏蔽门高度（格）',3,8],['unlockTicks','解锁时间（刻）',1,60],['slideTicks','滑开时间（刻）',12,150]
];
export const airFields:FieldSpec[]=[
  ['health','发射台耐久',1,100000],['range','锁定距离（格）',8,160],['minAltitude','最低相对高度（格）',3,96],
  ['lockTicks','锁定预警（刻）',8,200],['cooldownTicks','再锁定间隔（刻）',20,1200],
  ['speed','弹速（格/刻）',.2,6,.01],['steer','修正比例 %',0,20,.1,100],
  ['trackingTicks','追踪时长（刻）',0,240],['fuse','近炸半径（格）',.3,4,.01],
  ['life','弹体寿命（刻）',8,240],['damage','命中伤害',1,1000]
];
export const sentryFields:FieldSpec[]=[
  ['range','射程（格）',4,160],['warningTicks','开火预警（刻）',4,200],
  ['interval','射击间隔（刻）',2,100],['damage','每发伤害',1,1000],['ceiling','距屋面最大高度（格）',2,64]
];

export function operationError(row:FieldOperations) {
  const err=fieldError(row,operationFields.filter(([id])=>!id.startsWith('reinforcement')||row[id as keyof FieldOperations]!==undefined),true);
  if(err)return err;
  if(row.terminal!=null) {
    const {health,repairSeconds}=row.terminal;
    if(!Array.isArray(health)||health.length!==4||health.some(n=>!Number.isInteger(n)||n<1||n>100000000))
      return '侵入终端生命值须按四个难度填写，每档为 1 至 100000000 的整数。';
    if(!Number.isInteger(repairSeconds)||repairSeconds<1||repairSeconds>600)
      return '终端修复时间须为 1 至 600 秒的整数。';
  }
  if(!Array.isArray(row.gunSteps)||row.gunSteps.length!==4||row.gunSteps[3]!==1||
    row.gunSteps.some((v,i)=>!Number.isFinite(v)||v<0||v>1||(i>0&&v<row.gunSteps[i-1])))
    return '据点出枪增幅必须逐步提高，第四点必须达到 100%。';
  const point=(p:LocalPoint)=>p&&Number.isInteger(p.x)&&Number.isInteger(p.y)&&Number.isInteger(p.z);
  const damageError=(site:SiteDamage)=>{
    const {craterRadius,craterDepth,breachRadius,breaches}=site;
    if(!Number.isInteger(craterRadius)||craterRadius<3||craterRadius>11||!Number.isInteger(craterDepth)||
        craterDepth<1||craterDepth>6||craterDepth>=craterRadius) return '弹坑半径为 3 至 11，深度为 1 至 6 且必须小于半径。';
    if(!Number.isInteger(breachRadius)||breachRadius<2||breachRadius>8||!Array.isArray(breaches)||breaches.length>24||
        !breaches.every(point)||new Set(breaches.map(p=>[p.x,p.y,p.z].join(','))).size!==breaches.length)
      return '破损半径为 2 至 8，建筑破损点最多 24 处且不能重复。';
    return '';
  };
  if(row.damageSite!=null) {
    const err=damageError(row.damageSite);
    if(err)return err;
  }
  const stations=[row.jammer,row.launcher,row.power,row.archive];
  if(!stations.every(s=>s&&s.post&&point(s.terminal))||new Set(stations.map(s=>s.post)).size!==4)
    return '四座终端必须位于不同据点，坐标须为整数。';
  const distinct=(list:LocalPoint[])=>list.every(point)&&new Set(list.map(p=>[p.x,p.y,p.z].join(','))).size===list.length;
  if(row.airlifts!=null){
    for(const [post,fleet] of Object.entries(row.airlifts)){
      if(!fleet||!stations.some(s=>s.post===post))return '增援航线引用了未知据点。';
      const {minimumAircraft,routes,troops}=fleet;
      if(!Array.isArray(routes)||routes.length>8||!Number.isInteger(minimumAircraft)||minimumAircraft<1||
          minimumAircraft>routes.length)return '增援运输机至少 1 架，不能超过本据点的航线数，最多 8 条航线。';
      const holdout=post===row.power.post||post===row.archive.post;
      if(!holdout&&troops!=null)return '普通增援人数请在据点编组中设置。';
      const count=troops??row.squadSize;
      if(holdout&&(!Number.isInteger(count)||count<minimumAircraft||count>32||count>routes.length*6))
        return '每波增援人数不能小于架数，每架最多 6 人，每波最多 32 人。';
      if(routes.some(r=>!r)||!distinct(routes.map(r=>r.entry))||!distinct(routes.flatMap(r=>[r.landing,r.alternate])))
        return '增援航线需要独立的进场点、降落点和备用点，坐标须为整数。';
      for(const {entry,landing,alternate} of routes){
        const rise=entry.y-landing.y;
        if((entry.x===landing.x)===(entry.z===landing.z)||Math.hypot(entry.x-landing.x,entry.z-landing.z)>160||
           rise<8||rise>80||landing.y!==alternate.y||Math.hypot(landing.x-alternate.x,landing.z-alternate.z)>24)
          return '增援航线沿 X 或 Z 轴直飞，长度不超过 160 格，高差 8 至 80 格。备用点和降落点须同高并相距 24 格以内。';
      }
    }
  }
  if(!point(row.reactor)||!Array.isArray(row.impacts)||row.impacts.length!==3||!distinct(row.impacts)||
      !Array.isArray(row.silos)||![3,6].includes(row.silos.length)||!distinct(row.silos))
    return '请核对堆芯、发射井和三个设施打击点。';
  if(row.courtyard!=null&&(!Array.isArray(row.courtyard)||row.courtyard.length!==3||!distinct([...row.impacts,...row.courtyard])))
    return '院内需三个地面打击点，不能与设施重合。';
  if(row.fireMissions!=null) {
    if(!Array.isArray(row.fireMissions)||row.fireMissions.length>2||
        new Set(row.fireMissions.map(site=>site?.post)).size!==row.fireMissions.length)
      return '压制目标最多两个且不能重复。';
    for(const site of row.fireMissions) {
      if(!site||![row.power.post,row.archive.post].includes(site.post)||!point(site.observer)||
          !Number.isInteger(site.reduction)||site.reduction<1||site.reduction>90)
        return '压制目标只能是能源中枢或核心营地，需要观察点及 1 至 90 的减员百分比。';
      if(!Array.isArray(site.impacts)||site.impacts.length!==3||!Array.isArray(site.courtyard)||
          site.courtyard.length!==3||!distinct([...site.impacts,...site.courtyard])||!site.damage)
        return '每个压制目标需要六个不同落点及战损设置。';
      const err=damageError(site.damage);
      if(err)return err;
    }
  }
  const security=row.security;
  if(security!=null) {
    const {air,sentry,gates,guns,launchers}=security;
    const err=fieldError(security,gateFields,true)||fieldError(air,airFields,true)||fieldError(sentry,sentryFields,true);
    if(err)return err;
    if(air.trackingTicks>air.life)return '防空弹追踪时间不能超过弹体寿命。';
    if(!Array.isArray(gates)||gates.length>4||!distinct(gates.map(g=>g?.center))||
        gates.some(g=>!['north','south','east','west'].includes(g.outward)||
          !Number.isInteger(g.halfWidth)||g.halfWidth<2||g.halfWidth>8))
      return '最多四座屏蔽门，中心不能重复，半宽须为 2 至 8。';
    if(!Array.isArray(launchers)||launchers.length>16||!distinct(launchers.map(p=>p?.at))||
        launchers.some(p=>!stations.some(s=>s.post===p.post)))
      return '防空阵地最多 16 处，须属于已知据点且不能重叠。';
    if(!Array.isArray(guns)||guns.length>12||!distinct(guns.map(g=>g?.at))||
        guns.some(g=>!point(g.center)||!Number.isInteger(g.radius)||g.radius<3||g.radius>96))
      return '高点机枪最多 12 处，坐标不能重复，警戒半径须为 3 至 96。';
    if(!distinct([...launchers.map(p=>p.at),...guns.map(g=>g.at)]))return '防空阵地与高点机枪不能重叠。';
  }
  if(!Array.isArray(row.stairways)||!row.stairways.length||row.stairways.length>8||row.stairways.some(path=>
    !Array.isArray(path)||path.length<3||path.length>48||!path.every(point)||path[0].y>=path[path.length-1].y))
    return '请核对通往二楼的楼梯路径。';
  return '';
}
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
  if(s.arena){
    const {initialCount,maximumCount}=s.arena;
    if(!Number.isInteger(initialCount)||initialCount<0||initialCount>256)return '地图预建数应为 0 至 256 的整数。';
    if(maximumCount!==-1&&(!Number.isInteger(maximumCount)||maximumCount<1||maximumCount>256||maximumCount<initialCount))
      return '地图槽位上限应为 1 至 256 的整数，且不能低于预建数。';
  }
  for(const [scope,row] of Object.entries(s.loadouts??{})){
    if(scope!=='default'&&!data.tiers.some(t=>t.name===scope))return '未知的配装难度';
    const error=loadoutError(row);
    if(error)return (scope==='default'?'通用':scope)+' · '+error;
  }
  if(s.guide!=null&&(!s.guide.trim()||s.guide.length>44||/[\u0000-\u001f\u007f-\u009f]/.test(s.guide)))return '玩法介绍应为 1 至 44 个字符的单行文字';
  if(s.settings){
    const settings=s.settings;
    const err=fieldError(settings,timingFields)
      || (settings.tempo&&fieldError(settings.tempo,tempoFields,true))
      || (settings.field?.operations&&operationError(settings.field.operations));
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
