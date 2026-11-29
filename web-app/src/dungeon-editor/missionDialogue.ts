import type { TaskGraph } from './taskGraph.ts';

export type DialogueOption = { id: string; text: string; target?: string; end?: boolean; back?: boolean };
export type RandomExit = {target:string;weight:number};
export type StoryDocument = {type:'LETTER'|'REPORT';title:string;reference?:string;issuer?:string};
export type DialogueLine = { id: string; speaker?: string; text: string; next?: string; end?: boolean; ending?:string; back?:boolean; options?: DialogueOption[]; random?:RandomExit[];document?:StoryDocument };
export type DialogueScript = { id: string; title?: string; start?: string; entries: DialogueLine[];positions?:Record<string,{x:number;y:number}> };
export type DialogueLibrary = {node: string | null; scripts: Record<string,DialogueScript>; external: Record<string,string>};
export const noDialogueLibrary: DialogueLibrary = {node:null,scripts:{},external:{}};
export function uniqueDialogueId(prefix:string,used:Iterable<string>) {
  const ids=new Set(used); let id=prefix; for(let n=2;ids.has(id);n++)id=prefix+'_'+n;
  return id;
}
export function newDialogue(id:string, narration:boolean):DialogueScript {
  return {id,title:narration?'新旁白':'新对话',entries:[{id:'line_1',speaker:'',text:'',end:true}]};
}
export function nextLine(doc:DialogueScript,line:DialogueLine) {
  return line.end || line.back || line.random?.length || line.options?.length ? '' : line.next || doc.entries[doc.entries.findIndex(e=>e.id===line.id)+1]?.id || '';
}
export function choicesOf(doc:DialogueScript) { return doc.entries.flatMap(e=>(e.options||[]).map(o=>({id:o.id,text:o.text,line:e.id}))); }

export function removeLine(doc:DialogueScript,id:string) {
  const index=doc.entries.findIndex(e=>e.id===id);
  if(index<0 || doc.entries.length<=1)return;
  const line=doc.entries[index], after=nextLine(doc,line);
  const replacement=after===id?'':after;
  doc.entries.splice(index,1);
  if(doc.positions)delete doc.positions[id];
  if(doc.start===id)doc.start=replacement||doc.entries[0].id;
  for(const entry of doc.entries) {
    if(entry.next===id){delete entry.next;if(replacement)entry.next=replacement;else entry.end=true;}
    for(const option of entry.options||[])if(option.target===id){delete option.target;if(replacement)option.target=replacement;else option.end=true;}
    if(entry.random){entry.random=entry.random.flatMap(exit=>exit.target!==id?[exit]:replacement?[{...exit,target:replacement}]:[]);
      if(!entry.random.length){delete entry.random;entry.end=true;}}
  }
}
export function dialogueProblems(doc:DialogueScript,narration=false):string[] {
  const issues:string[]=[];const idOk=(v:string)=>/^[A-Za-z0-9_.:/-]{1,96}$/.test(v);
  if(!idOk(doc.id))issues.push('脚本编号无效');
  if(!doc.entries.length || doc.entries.length>256) return ['需要 1–256 段台词'];
  const ids=new Set(doc.entries.map(n=>n.id)), routes=new Map<string,string[]>(), endings=new Set<string>();
  const returns=new Set<string>(), menus=new Set<string>();
  if(ids.size!==doc.entries.length||doc.entries.some(e=>!idOk(e.id)))issues.push('台词编号无效或重复');
  for(const [i,e] of doc.entries.entries()) {
    const at='第 '+(i+1)+' 句';const exits:string[]=[];routes.set(e.id,exits);
    if(!e.text.trim()||e.text.length>2048)issues.push(at+'需要填写 1–2048 字台词');
    if((e.speaker?.length||0)>128)issues.push(at+'的说话人过长');
    if(e.document){
      if(narration)issues.push(at+'的文书需要玩家主动打开');
      if(!['LETTER','REPORT'].includes(e.document.type)||!e.document.title?.trim()||e.document.title.length>96||
          (e.document.reference?.length||0)>64||(e.document.issuer?.length||0)>96)issues.push(at+'需要有效的文书类型、标题和署名');
    }
    if(e.ending&&(!e.end||e.ending.length>128))issues.push(at+'的结局名称须置于结束节点，最多 128 字');
    if(e.back){
      if(e.next||e.end||e.options?.length||e.random)issues.push(at+'的返回与其他出口冲突');
      if(narration)issues.push('旁白不能返回选择');returns.add(e.id);
    } else if(e.random){
      if(narration)issues.push('旁白需要按顺序播放');
      if(!e.random.length||e.random.length>32||e.next||e.end||e.options?.length)issues.push(at+'的随机出口无效');
      for(const exit of e.random){if(!ids.has(exit.target)||!Number.isInteger(exit.weight)||exit.weight<1||exit.weight>1000)issues.push(at+'的随机分支需要后继和 1–1000 的整数权重');else exits.push(exit.target);}
    } else if(e.options?.length) {
      menus.add(e.id);
      if(narration)issues.push('旁白需要自动播放，请移除选项');
      if(e.options.length>32||new Set(e.options.map(o=>o.id)).size!==e.options.length)issues.push(at+'选项过多或编号重复');
      for(const opt of e.options) {
        if(!idOk(opt.id)||!opt.text.trim()||opt.text.length>512)issues.push(at+'的选项文字或编号无效');
        if(opt.back&&!opt.end&&!opt.target)returns.add(e.id);
        else if(opt.back)issues.push(at+'的返回选项不能同时连接后继');
        else if(opt.end&&!opt.target)endings.add(e.id);
        else if(opt.target&&ids.has(opt.target)&&!opt.end)exits.push(opt.target);
        else issues.push(at+'有选项尚未连接到台词或结束');
      }
    } else {
      const next=nextLine(doc,e);if(!next)endings.add(e.id);else if(ids.has(next))exits.push(next);else issues.push(at+'的后继不存在');
    }
  }
  const start=doc.start||doc.entries[0].id;if(!ids.has(start))issues.push('起始台词不存在');
  if(!issues.length){
    const seen=new Set<string>(), stack=[start];while(stack.length){const id=stack.pop()!;if(!seen.has(id)){seen.add(id);stack.push(...(routes.get(id)||[]));}}
    if(seen.size!==ids.size)issues.push('存在从起点无法到达的台词');
    let size;do{size=endings.size;for(const [from,to] of routes)if(to.some(n=>endings.has(n)))endings.add(from);}while(size!==endings.size);
    const incoming=new Map([...ids].map(id=>[id,0]));
    for(const exits of routes.values())for(const to of exits)incoming.set(to,incoming.get(to)!+1);
    const ready=[...ids].filter(id=>incoming.get(id)===0);
    for(let i=0;i<ready.length;i++)for(const to of routes.get(ready[i])||[]){
      const n=incoming.get(to)!-1;incoming.set(to,n);if(n===0)ready.push(to);
    }
    if(ready.length!==ids.size)issues.push('剧情分支不能连回此前的台词；解释对话请使用“返回上一个选择”');
    const canReturn=new Set(returns);
    do{size=canReturn.size;for(const [from,to] of routes)if(!menus.has(from)&&to.some(n=>canReturn.has(n)))canReturn.add(from);}while(size!==canReturn.size);
    if(!endings.has(start)||[...seen].some(n=>!endings.has(n)&&!canReturn.has(n)))issues.push('存在无法结束的对话分支');
    const plain=new Set<string>(),queue=[start];for(let i=0;i<queue.length;i++){const id=queue[i];if(plain.has(id))continue;plain.add(id);if(!menus.has(id))queue.push(...(routes.get(id)||[]));}
    if([...returns].some(n=>plain.has(n)))issues.push('返回前必须经过一个玩家选择');
  }
  return [...new Set(issues)];
}
export function scriptReferences(graph:TaskGraph,id:string){return graph.tasks.filter(t=>t.dialog===id||t.narration===id);}
