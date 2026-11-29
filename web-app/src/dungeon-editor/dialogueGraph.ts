import {choicesOf,nextLine,uniqueDialogueId,type DialogueLine,type DialogueScript} from './missionDialogue.ts';

export type ExitMode='next'|'choice'|'random'|'back'|'end';
export type Outlet={id:string;label:string;to:string};
export const END='@end', BACK='@back';
export const modeOf=(doc:DialogueScript,line:DialogueLine):ExitMode=>
  line.back?'back':line.random?'random':line.options?.length?'choice':nextLine(doc,line)?'next':'end';

export function outlets(doc:DialogueScript,line:DialogueLine):Outlet[] {
  if(line.options?.length)return line.options.map((o,i)=>({id:'choice:'+o.id,label:o.text||'选项 '+(i+1),to:o.back?BACK:o.end?END:o.target||''}));
  if(line.random)return line.random.map((r,i)=>({id:'random:'+i,label:'权重 '+r.weight,to:r.target}));
  return [{id:'next',label:'下一句',to:line.back?BACK:nextLine(doc,line)||END}];
}

export function reaches(doc:DialogueScript,from:string,to:string) {
  const lines=new Map(doc.entries.map(l=>[l.id,l])),seen=new Set<string>(),queue=[from];
  while(queue.length){const id=queue.pop()!;if(id===to)return true;
    const line=lines.get(id);if(!line||seen.has(id))continue;seen.add(id);
    for(const out of outlets(doc,line))if(lines.has(out.to))queue.push(out.to);
  }
  return false;
}

/** Freeze old implicit list order before a graph edit so inserting a branch cannot change a sibling's path. */
export function explicitExits(doc:DialogueScript) {
  doc.start ||= doc.entries[0]?.id;
  for(const line of doc.entries) {
    if(line.options?.length||line.random||line.back){delete line.next;delete line.end;}
    else if(!line.next&&!line.end){const next=nextLine(doc,line);if(next)line.next=next;else line.end=true;}
  }
}

export function connectExit(doc:DialogueScript,from:string,port:string,to:string) {
  if(to!==END&&to!==BACK&&!doc.entries.some(l=>l.id===to))throw Error('目标台词不存在');
  if(from==='$start'){if(to===BACK||to===END)throw Error('请选择一段起始台词');doc.start=to;return;}
  const line=doc.entries.find(l=>l.id===from);
  if(!line)throw Error('来源台词不存在');
  if(to!==END&&to!==BACK&&reaches(doc,to,from))throw Error('这条连线会形成循环。解释分支请设为“返回上一个选择”。');
  if(port.startsWith('choice:')){
    const o=line.options?.find(o=>o.id===port.slice(7));if(!o)throw Error('选项不存在');
    delete o.end;delete o.back;delete o.target;
    if(to===END)o.end=true;else if(to===BACK)o.back=true;else o.target=to;
  }else if(port.startsWith('random:')){
    const exit=line.random?.[Number(port.slice(7))];if(!exit||to===END||to===BACK)throw Error('随机出口需要连接台词或结局节点');
    exit.target=to;
  }else{
    if(line.options?.length||line.random)throw Error('请使用具体分支的出口');
    delete line.next;delete line.back;delete line.end;if(to!==END)delete line.ending;
    if(to===END)line.end=true;else if(to===BACK)line.back=true;else line.next=to;
  }
}

function appendLine(doc:DialogueScript,speaker:string) {
  if(doc.entries.length>=256)throw Error('每段对话最多 256 个节点');
  const id=uniqueDialogueId('line_'+(doc.entries.length+1),doc.entries.map(e=>e.id));
  const line:DialogueLine={id,speaker,text:'',end:true};doc.entries.push(line);return line;
}
export function appendSuccessor(doc:DialogueScript,from:string,port='next') {
  const source=doc.entries.find(e=>e.id===from)!;
  const out=outlets(doc,source).find(o=>o.id===port);if(!out)throw Error('请选择一个剧情出口');
  const child=appendLine(doc,source.speaker||'');
  if(source.ending&&port==='next')child.ending=source.ending;
  if(out.to===BACK){delete child.end;child.back=true;}
  else if(out.to!==END&&out.to){delete child.end;child.next=out.to;}
  connectExit(doc,from,port,child.id);return child.id;
}
export function addBranch(doc:DialogueScript,line:DialogueLine,choice:boolean) {
  const list=choice?line.options:line.random;
  if((list?.length||0)>=32)throw Error('每个节点最多 32 个分支');
  const previous=nextLine(doc,line);
  const child=appendLine(doc,line.speaker||'');
  if(previous&&!list?.length){delete child.end;child.next=previous;}
  delete line.next;delete line.end;delete line.back;delete line.ending;
  if(choice){
    const id=uniqueDialogueId('choice_'+((line.options?.length||0)+1),choicesOf(doc).map(o=>o.id));
    (line.options??=[]).push({id,text:'',target:child.id});
  }else (line.random??=[]).push({target:child.id,weight:1});
  return child.id;
}

/** Convert an unambiguous legacy explanation which leads straight back to the question that offered it. */
export function projectLibraryScript(source:DialogueScript) {
  const doc=structuredClone(source), lines=new Map(doc.entries.map(l=>[l.id,l]));
  const incoming=new Map<string,number>();
  for(const line of doc.entries)for(const o of outlets(doc,line))incoming.set(o.to,(incoming.get(o.to)||0)+1);
  let changed=false;
  for(const question of doc.entries)for(const option of question.options||[]) {
    let line=lines.get(option.target||'');const seen=new Set<string>([question.id]);
    while(line&&!seen.has(line.id)&&incoming.get(line.id)===1&&!line.options?.length&&!line.random&&!line.back){
      seen.add(line.id);const next=nextLine(doc,line);
      if(next===question.id){delete line.next;delete line.end;line.back=true;changed=true;break;}
      line=lines.get(next);
    }
  }
  return changed?doc:source;
}

export function rollExit(line:DialogueLine,unit:number) {
  const exits=line.random||[],total=exits.reduce((sum,x)=>sum+x.weight,0);
  let roll=Math.floor(unit*total);
  for(const exit of exits){roll-=exit.weight;if(roll<0)return exit.target;}
  return '';
}
