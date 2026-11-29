import type { Problem, TemplateContent } from './types.ts';
import { choicesOf, dialogueProblems, type DialogueScript } from './missionDialogue.ts';

export const taskNames = { ARRIVE:'抵达区域', KILL:'击杀怪物', INTERACT:'交互物品', WAIT:'等待', CHALLENGE:'区域坚守', DIALOGUE:'主动交谈', LISTEN:'听旁白', ACTION:'执行动作', CHECKPOINT:'保存检查点', JUNCTION:'汇合' } as const;
export const taskDescriptions: Record<keyof typeof taskNames, string> = {
  ARRIVE: '玩家进入指定的场景点或体积区域即完成',
  KILL: '生成并击败指定数量的目标敌人',
  INTERACT: '与场景内的装置、按钮或物品方块交互',
  WAIT: '经过指定秒数后自动推进后续流程',
  CHALLENGE: '在目标区域内连续驻留守点指定时长',
  DIALOGUE: '与场景中的指定 NPC 展开 VNDialog 剧情对话',
  LISTEN: '播放一段旁白或广播演出后推进',
  ACTION: '触发实体刷新、发送提示消息等规则动作',
  CHECKPOINT: '保存复活检查点，死亡后从此定位点重生',
  JUNCTION: '汇合多条前置分支后再继续推进后续任务',
};
export const guideNames = { NONE:'无标记', RING:'目的地光圈', MACHINE:'机器白色描边', ITEM:'小物品箭头和光柱', NPC:'NPC 描边' } as const;
export type TaskKind = keyof typeof taskNames;
export type Guide = keyof typeof guideNames;
export const isConversationTask = (kind:TaskKind) => kind==='DIALOGUE' || kind==='INTERACT';
export interface Task {
  id:string; kind:TaskKind; name:string; optional:boolean; folder:string; region:string; target:string;
  guide:Guide; entity:string; count:number; seconds:number; dialog:string; acceptOption:string; narration:string; hud:string; expireOn:string;
  keepNpc?:boolean;
}
export interface TaskAction { type:'SPAWN_ENTITY'|'SEND_MESSAGE'; entityRef:string; regionRef:string; count:number; message:string }
export interface TaskRule {
  trigger?:{type:string;regionRef?:string;entityRef?:string}; completion?:{type:string;regionRef?:string;timeoutTicks?:number};
  onStart?:TaskAction[]; onComplete?:TaskAction[]; cohort?:number; carry?:boolean; visible?:boolean; release?:string[];
}
export interface TaskRoute {id:string;label:string;mode:'AUTOMATIC'|'PLAYER_CHOICE';condition:string;reference:string;priority:number}
export interface TaskEdge { from:string; to:string; optional:boolean; route?:TaskRoute }
export interface TaskGraph { start?: { spawnPointRef: string }; rules?:Record<string,TaskRule>; dialogues?:Record<string,DialogueScript>; tasks:Task[]; edges:TaskEdge[]; folders:string[]; positions:Record<string,{x:number;y:number}> }
export const emptyTasks = ():TaskGraph => ({tasks:[], edges:[], folders:[], positions:{}});
export const edgeId = (e:TaskEdge) => e.from+'>'+e.to+(e.route?'@'+e.route.id:'');
export const taskGuide = (kind:TaskKind):Guide => ({ARRIVE:'RING', KILL:'RING', INTERACT:'ITEM', WAIT:'NONE', CHALLENGE:'RING', DIALOGUE:'NPC', LISTEN:'NONE', ACTION:'NONE', CHECKPOINT:'NONE', JUNCTION:'NONE'} as const)[kind];
export function makeTask(id:string,kind:TaskKind):Task {
  return {id,kind,name:'',optional:false,folder:'',region:'',target:'',guide:taskGuide(kind),entity:'',count:1,seconds:5,
    dialog:'',acceptOption:'',narration:'',hud:'',expireOn:''};
}
export function completionText(task:Task,graph:TaskGraph,sources:Record<string,DialogueScript>={}) {
  const rule=graph.rules?.[task.id]?.completion;
  if(rule) {
    if(rule.type==='TIMEOUT')return '经过 '+(Number(rule.timeoutTicks||0)/20)+' 秒';
    if(rule.type==='ALL_EVENT_SPAWNED_ENTITIES_DEAD')return '击败本步生成的全部敌人';
    if(rule.type==='PLAYER_LEAVE_REGION')return '离开指定区域';
    if(rule.type==='IMMEDIATE')return '执行后立即完成';
  }
  if(isConversationTask(task.kind) && (task.kind==='DIALOGUE'||task.dialog)) {
    const script=graph.dialogues?.[task.dialog]||sources[task.dialog];
    const choice=script&&choicesOf(script).find(o=>o.id===task.acceptOption);
    return task.acceptOption?(choice?'选过「'+choice.text+'」并谈完':'选过指定回答并谈完'):'谈完对话';
  }
  switch(task.kind) {
    case 'ARRIVE':return '进入目标区域';
    case 'KILL':return '击败 '+task.count+' 个敌人';
    case 'WAIT':return '等待 '+task.seconds+' 秒';
    case 'CHALLENGE':return '连续驻留 '+task.seconds+' 秒';
    case 'INTERACT':return '与目标交互一次';
    case 'LISTEN':return '听完旁白';
    case 'CHECKPOINT':return '保存检查点';
    case 'JUNCTION':return '满足前置关系';
    default:return '执行完本步动作';
  }
}

export function connectTask(graph:TaskGraph, from:string, to:string, optional:boolean) {
  if (from===to || to==='$start' || from==='$end') return;
  const queue=[to],visited=new Set<string>();
  while(queue.length){const id=queue.pop()!;if(id===from)return false;if(visited.has(id))continue;visited.add(id);
    for(const e of graph.edges)if(e.from===id)queue.push(e.to);}
  if(!optional && from!=='$start') graph.edges=graph.edges.filter(e=>e.from!=='$start'||e.to!==to||e.optional||e.route);
  const previous=graph.edges.find(edge=>edge.from===from && edge.to===to);
  if(previous) previous.optional=optional;
  else graph.edges.push({from,to,optional});
  return true;
}
export function insertTaskAt(graph:TaskGraph,task:Task,pos:{x:number;y:number},selected:string,optional:boolean,autoConnect=true) {
  const parent=graph.tasks.find(t=>t.id===selected);
  task.optional=optional || Boolean(parent?.optional);
  task.folder=parent?.folder??'';
  graph.tasks.push(task);
  if(task.kind==='ACTION') (graph.rules??={})[task.id]={trigger:{type:'IMMEDIATE'},completion:{type:'IMMEDIATE'},onStart:[],onComplete:[]};
  graph.positions[task.id]={x:Math.round(pos.x),y:Math.round(pos.y)};
  if(autoConnect) {
    const from=parent?.id ?? (selected==='$start'?'$start':graph.tasks.filter(t=>t.id!==task.id&&!t.optional).at(-1)?.id??'$start');
    const next=graph.edges.filter(e=>e.from===from && !e.optional);
    if(!optional) graph.edges=graph.edges.filter(e=>!next.includes(e));
    connectTask(graph,from,task.id,false);
    const successors=next.length?next.map(e=>e.to):['$end'];
    if(!optional && next.length) {
      for(const edge of next) graph.edges.push({...edge,from:task.id});
    } else for(const to of new Set(successors))connectTask(graph,task.id,to,task.optional && !graph.tasks.find(t=>t.id===to)?.optional);
  }
}
export function insertTask(graph:TaskGraph,task:Task,selected:string,optional:boolean) {
  const parent=graph.tasks.find(t=>t.id===selected);
  const from=parent?.id ?? (selected==='$start'?'$start':graph.tasks.filter(t=>!t.optional).at(-1)?.id??'$start');
  const next=graph.edges.filter(e=>e.from===from && !e.optional);
  task.optional=optional || Boolean(parent?.optional); task.folder=parent?.folder??'';
  graph.tasks.push(task);
  if(task.kind==='ACTION') (graph.rules??={})[task.id]={trigger:{type:'IMMEDIATE'},completion:{type:'IMMEDIATE'},onStart:[],onComplete:[]};
  if(!optional) graph.edges=graph.edges.filter(e=>!next.includes(e));
  connectTask(graph,from,task.id,false);
  const successors=next.length?next.map(e=>e.to):['$end'];
  if(!optional && next.length) {
    for(const edge of next) graph.edges.push({...edge,from:task.id});
  } else for(const to of new Set(successors))connectTask(graph,task.id,to,task.optional && !graph.tasks.find(t=>t.id===to)?.optional);
  const base=graph.positions[from]??{x:70,y:90};
  graph.positions[task.id]={x:base.x+260, y:base.y+(optional?200:0)};
  for(const to of successors) {
    const p=graph.positions[to];
    if(!p || p.x<=base.x+260) graph.positions[to]={x:base.x+520,y:p?.y??base.y};
  }
}
export function removeTask(graph:TaskGraph,id:string) {
  graph.tasks=graph.tasks.filter(t=>t.id!==id);
  graph.edges=graph.edges.filter(e=>e.from!==id && e.to!==id);
  delete graph.positions[id];
  if(graph.rules){delete graph.rules[id]; for(const rule of Object.values(graph.rules))if(rule.release)rule.release=rule.release.filter(key=>key!==id);}
  for(const edge of graph.edges)if(edge.route?.reference===id && ['EVENT_COMPLETED','CHECKPOINT_SAVED'].includes(edge.route.condition))edge.route.reference='';
  for(const t of graph.tasks) if(t.expireOn===id)t.expireOn='';
}
export function taskProblems(content:TemplateContent):Problem[] {
  const g=content.taskGraph!, errors:Problem[]=[];
  const fail=(id:string,message:string)=>errors.push({severity:'ERROR',path:id?'Tasks/'+id:'Tasks',message});
  if(!Array.isArray(g.tasks)||(!g.tasks.length&&!g.edges.length)|| g.tasks.length>16384 || g.edges.length>65536) {fail('','任务图需要 1 至 16384 个任务，连线最多 65536 条');return errors;}
  for (const [id,doc] of Object.entries(g.dialogues||{})) {
    const bindings=g.tasks.filter(t=>t.dialog===id||t.narration===id);
    const dest=bindings[0],key=dest?.narration===id?'narration':'dialog';
    const path=dest?dest.id+'/'+key:'';
    if(!doc||doc.id!==id||!Array.isArray(doc.entries)){fail(path,'副本对话格式无效：'+id);continue;}
    for(const issue of dialogueProblems(doc,bindings.some(t=>t.narration===id||t.kind==='LISTEN'&&t.dialog===id)))fail(path,id+' · '+issue);
    for(const t of bindings)if(t.dialog===id&&isConversationTask(t.kind)&&t.acceptOption&&!choicesOf(doc).some(o=>o.id===t.acceptOption))
      fail(t.id+'/acceptOption','完成选项不存在：'+t.acceptOption);
  }
  const ids=new Map(g.tasks.map(t=>[t.id,t]));
  if(ids.size!==g.tasks.length)fail('','任务 ID 重复');
  const links=new Set<string>(), hard=new Map<string,string[]>(), back=new Map<string,string[]>(), all=new Map<string,string[]>();
  const add=(m:Map<string,string[]>,from:string,to:string)=>m.set(from,[...(m.get(from)??[]),to]);
  for(const e of g.edges) {
    if((!ids.has(e.from)&&e.from!=='$start')||(!ids.has(e.to)&&e.to!=='$end')||links.has(edgeId(e)))fail('', '连线重复或端点无效');
    if(e.route) {
      if(e.optional||!e.route.id||!['AUTOMATIC','PLAYER_CHOICE'].includes(e.route.mode))fail(e.from,'条件分支配置无效');
      if(e.route.condition==='PLAYER_IN_REGION'&&!content.regions[e.route.reference])fail(e.from,'分支区域不存在');
      if(['EVENT_COMPLETED','CHECKPOINT_SAVED'].includes(e.route.condition)&&!ids.has(e.route.reference))fail(e.from,'分支引用的任务不存在');
    }
    links.add(edgeId(e)); add(all,e.from,e.to);
    if(!e.optional) {
      add(hard,e.from,e.to);add(back,e.to,e.from);
      if(ids.get(e.from)?.optional&&!ids.get(e.to)?.optional)fail(e.from,'可选任务通向主线须使用虚线');
    }
  }
  const reach=(from:string,edges:Map<string,string[]>)=>{const seen=new Set<string>(),queue=[from];while(queue.length){
    const id=queue.pop()!;if(seen.has(id))continue;seen.add(id);queue.push(...(edges.get(id)??[]));}return seen;};
  const begun=reach('$start',hard),finishes=reach('$end',back);
  if(!begun.has('$end'))fail('','通关必须从入口沿实线可达');
  for(const t of g.tasks) {
    const rule=g.rules?.[t.id];
    const event=Boolean(rule?.completion);
    if(event&&rule) {
      for(const phase of ['onStart','onComplete'] as const) for(const [index,action] of (rule[phase]??[]).entries()) {
        const path=t.id+'/'+phase+'/'+index+'/';
        if(action.type==='SPAWN_ENTITY'){
          if(!content.entityPresets[action.entityRef])fail(path+'entityRef','动作引用的实体预设不存在');
          if(!content.regions[action.regionRef])fail(path+'regionRef','动作引用的区域不存在');
          if(action.count<1)fail(path+'count','动作生成数量无效');
        } else if(!action.message.trim())fail(path+'message','发送消息的内容为空');
      }
      if(rule.trigger?.type==='PLAYER_ENTER_REGION'&&!content.regions[rule.trigger.regionRef??''])fail(t.id,'触发区域不存在');
      if(rule.completion?.type==='PLAYER_LEAVE_REGION'&&!content.regions[rule.completion.regionRef??''])fail(t.id,'离开区域不存在');
      if(rule.completion?.type==='TIMEOUT'&&!(Number(rule.completion.timeoutTicks)>0))fail(t.id,'等待游戏刻须大于零');
    }
    if(!/^[a-zA-Z0-9_-]{1,128}$/.test(t.id)||!(t.kind in taskNames))fail(t.id,'任务 ID 或类型无效');
    if(!begun.has(t.id)||(!t.optional&&!finishes.has(t.id)))fail(t.id,'请连接入口和通关之间的必需前置');
    if((all.get(t.id)??[]).some(next=>reach(next,all).has(t.id)))fail(t.id,'任务图中存在循环');
    if(((!event && !['WAIT','LISTEN','JUNCTION','ACTION'].includes(t.kind))||t.guide!=='NONE')&&(!content.regions[t.region]||content.regions[t.region].unplaced))
      fail(t.id+'/region',t.kind==='DIALOGUE'?'请选择 NPC 刷新位置':'请选择已放置的场景区域');
    if(t.kind==='DIALOGUE'&&t.guide!=='NPC')fail(t.id+'/guide','主动交谈需要 NPC 指引');
    const bounds=content.regions[t.region];
    if(t.kind==='CHECKPOINT'&&bounds?.type!=='POINT')fail(t.id,'检查点须绑定已放置的定位点');
    if(t.guide==='MACHINE' && bounds && (['x','y','z'] as const).reduce((v,axis)=>v*(1+bounds.max[axis]-bounds.min[axis]),1)>512)
      fail(t.id,'机器轮廓最多覆盖 512 个方块');
    if(t.target&&(!content.regions[t.target]||content.regions[t.target].unplaced))fail(t.id,'交互位置不存在');
    if(((!event&&t.kind==='KILL')||t.guide==='NPC')&&!content.entityPresets[t.entity])
      fail(t.id+'/entity',t.guide==='NPC'?'请选择交谈 NPC':'请选择实体预设');
    if(!event&&t.kind==='KILL'&&(!Number.isInteger(t.count)||t.count<1||t.count>128))fail(t.id,'击杀数量须为 1 至 128');
    if(!event&&['WAIT','CHALLENGE'].includes(t.kind)&&(!Number.isInteger(t.seconds)||t.seconds<1||t.seconds>86400))fail(t.id,'持续时间须为 1 至 86400 秒');
    if(['DIALOGUE','LISTEN'].includes(t.kind)&&!t.dialog?.trim())fail(t.id,'缺少 VNDialog 脚本 ID');
    if(t.expireOn&&(!t.optional||!ids.has(t.expireOn)||t.id===t.expireOn))fail(t.id,'截止任务无效');
  }
  return errors;
}
