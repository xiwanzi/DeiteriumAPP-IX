import {useState} from 'react';
import {BACK,END,outlets,rollExit} from '../dialogueGraph';
import type {DialogueScript} from '../missionDialogue';

export function DialoguePreview({doc,onVisit}:{doc:DialogueScript;onVisit:(id:string)=>void}){
  const start=doc.start||doc.entries[0]?.id||'';
  const [at,visit]=useState(start),[history,remember]=useState<string[]>([]),[ending,finish]=useState('');
  const line=doc.entries.find(l=>l.id===at);
  const show=(id:string)=>{visit(id);onVisit(id);};
  const follow=(to:string,choice=false)=>{
    if(!line)return;
    if(to===BACK){const previous=history.at(-1);if(previous){remember(history.slice(0,-1));show(previous);}return;}
    if(to===END){finish(line.ending||'对话结束');visit('');return;}
    if(choice)remember([...history,line.id]);show(to);
  };
  return <section className="dialogue-preview" aria-label="对话预演"><div><small>{doc.title||doc.id}</small>
    {line?<>{line.document?<article className={'story-paper-preview '+(line.document.type==='REPORT'?'report':'letter')}>
      <small>{line.document.type==='REPORT'?'现场报告':'往来信件'}　{line.document.reference}</small>
      <h3>{line.document.title}</h3>{line.document.issuer&&<small>{line.document.issuer}</small>}<p>{line.text}</p>
    </article>:<><h3>{line.speaker||'旁白'}</h3><p>{line.text}</p></>}<div className="dialogue-preview-answers">
      {line.options?.length?outlets(doc,line).map((o,i)=><button className="button" key={o.id} disabled={o.to===BACK&&!history.length}
        onClick={()=>follow(o.to,true)}>{i+1}　{o.label}</button>):
      <button className="button" disabled={line.back&&!history.length} onClick={()=>follow(line.random?rollExit(line,Math.random()):outlets(doc,line)[0].to)}>
        {line.back?'返回上一个选择':outlets(doc,line)[0]?.to===END?(line.document?(line.document.type==='REPORT'?'读毕 · 合上报告':'读毕 · 收好信件'):'结束对话'):'继续'}</button>}
    </div></>:<><h3>{ending}</h3><button className="button" onClick={()=>{remember([]);show(start);}}>重新预演</button></>}
  </div></section>;
}
