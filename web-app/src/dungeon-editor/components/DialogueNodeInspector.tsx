import {addBranch,appendSuccessor,BACK,connectExit,END,modeOf,outlets,reaches,type ExitMode} from '../dialogueGraph';
import {choicesOf,removeLine,type DialogueLine,type DialogueScript} from '../missionDialogue';

type Props={doc:DialogueScript;selected:string;locked:boolean;radio:boolean;accept:string;completion:boolean;
  setAccept:(id:string)=>void;select:(id:string)=>void;change:(fn:(d:DialogueScript)=>void)=>void};

export function DialogueNodeInspector({doc,selected,locked,radio,completion,accept,setAccept,select,change}:Props){
  const line=doc.entries.find(n=>n.id===selected),lines=doc.entries;
  const lineLabel=(l:DialogueLine,i:number)=>`${i+1} · ${l.speaker||'旁白'} · ${l.text||'待填写台词'}`;
  if(!line)return <fieldset className="story-node-inspector dialogue-fields" disabled={locked}>
    <h3>流程设置</h3>
    <label>脚本名称<input value={doc.title||''} maxLength={128} onChange={e=>change(d=>{d.title=e.target.value;})}/></label>
    <label>起始台词<select value={doc.start||lines[0]?.id||''} onChange={e=>change(d=>{d.start=e.target.value;})}>
      {lines.map((l,i)=><option key={l.id} value={l.id}>{lineLabel(l,i)}</option>)}</select></label>
    {completion&&<label>任务完成条件<select value={accept} onChange={e=>setAccept(e.target.value)}>
      <option value="">正常谈完即可</option>{choicesOf(doc).map(o=><option key={o.line+'/'+o.id} value={o.id}>选过「{o.text||o.id}」并谈完</option>)}</select></label>}
  </fieldset>;

  const mode=modeOf(doc,line), index=lines.indexOf(line);
  const mutate=(fn:(l:DialogueLine,d:DialogueScript)=>void)=>change(d=>fn(d.entries.find(n=>n.id===line.id)!,d));
  const add=(choice:boolean)=>mutate((l,d)=>{addBranch(d,l,choice);});
  const switchMode=(next:ExitMode)=>{
    if(mode===next)return;
    if((mode==='choice'||mode==='random')&&!window.confirm('替换这个节点的出口？已有后续台词会保留在画布上。'))return;
    mutate((l,d)=>{
      delete l.options;delete l.random;delete l.back;if(next!=='end')delete l.ending;
      if(next==='choice'||next==='random'){addBranch(d,l,next==='choice');return;}
      delete l.next;l.end=true;
      if(next==='next'){const child=appendSuccessor(d,l.id);select(child);}
      else if(next==='back'){delete l.end;l.back=true;}
    });
  };
  const nextControl=(id:string,to:string,caption:string,random=false)=><div className="story-target">
    <label>{caption}<select aria-label={caption} value={to} onChange={e=>mutate((l,d)=>connectExit(d,l.id,id,e.target.value))}>
      {!random&&<option value={END}>结束这条分支</option>}
      {!random&&!radio&&<option value={BACK}>返回上一个选择</option>}
      {lines.map((l,i)=><option key={l.id} value={l.id} disabled={reaches(doc,l.id,line.id)}>{lineLabel(l,i)}</option>)}
    </select></label>
    <div className="story-target-actions">
      {lines.some(l=>l.id===to)&&<button type="button" className="button small quiet" onClick={()=>select(to)}>编辑后继</button>}
      <button type="button" className="button small quiet" disabled={lines.length>=256} onClick={()=>mutate((l,d)=>select(appendSuccessor(d,l.id,id)))}>插入后续台词</button>
    </div></div>;
  const del=(isChoice:boolean,i:number)=>{if(!window.confirm('移除这个出口？后续节点会保留，可重新连线。'))return;
    mutate(l=>{if(isChoice){const opt=l.options!.splice(i,1)[0];if(opt.id===accept)setAccept('');if(!l.options!.length)delete l.options;}
      else {l.random!.splice(i,1);if(!l.random!.length)delete l.random;}
      if(!l.options&&!l.random)l.end=true;});};
  return <fieldset className="story-node-inspector dialogue-fields" disabled={locked}>
    <div className="dialogue-section-head"><h3>第 {index+1} 句</h3><button type="button" className="button small quiet"
      disabled={lines.length<=1} onClick={()=>{if(window.confirm('删除这句台词并重新连接入口？'))change(d=>{removeLine(d,line.id);select(d.start||d.entries[0].id);});}}>删除节点</button></div>
    <label>说话人<input value={line.speaker||''} maxLength={128} onChange={e=>mutate(l=>{l.speaker=e.target.value;})}/></label>
    {!radio&&<label>呈现形式<select value={line.document?.type||'SPEECH'} onChange={e=>mutate(l=>{
      const value=e.target.value;if(value==='SPEECH')delete l.document;else l.document={...l.document,type:value as 'LETTER'|'REPORT',title:l.document?.title||''};
    })}><option value="SPEECH">场景对话</option><option value="LETTER">打开信件</option><option value="REPORT">打开报告</option></select></label>}
    {line.document&&<>
      <label>文书标题<input maxLength={96} value={line.document.title} onChange={e=>mutate(l=>{l.document!.title=e.target.value;})}/></label>
      <label>档案编号<input maxLength={64} value={line.document.reference||''} onChange={e=>mutate(l=>{l.document!.reference=e.target.value;})}/></label>
      <label>署名<input maxLength={96} value={line.document.issuer||''} onChange={e=>mutate(l=>{l.document!.issuer=e.target.value;})}/></label>
    </>}
    <label>{line.document?'正文':'台词'}<textarea aria-label={line.document?'正文':'台词'} rows={line.document?7:3} maxLength={2048} value={line.text} onChange={e=>mutate(l=>{l.text=e.target.value;})}/></label>
    <label>台词结束后<select aria-label="转移方式" value={mode} onChange={e=>switchMode(e.target.value as ExitMode)}>
      <option value="next">接下一句</option>{!radio&&<><option value="choice">让玩家选择</option><option value="random">按权重随机转移</option>
      <option value="back">返回上一个选择</option></>}<option value="end">结束这条剧情</option></select></label>
    {mode==='end'&&<label>结局名称<input value={line.ending||''} maxLength={128} placeholder="可选" onChange={e=>mutate(l=>{l.ending=e.target.value;})}/></label>}
    {mode==='next'&&nextControl('next',outlets(doc,line)[0].to,'下一句')}
    {mode==='choice'&&line.options?.map((o,i)=><section key={o.id} className="story-branch-fields">
      <div className="dialogue-section-head"><strong>选项 {i+1}</strong><button type="button" className="button small quiet" aria-label={'删除选项 '+(i+1)} onClick={()=>del(true,i)}>移除</button></div>
      <label>选项文字<input aria-label={'选项 '+(i+1)} value={o.text} maxLength={512} onChange={e=>mutate(l=>{l.options![i].text=e.target.value;})}/></label>
      {nextControl('choice:'+o.id,o.back?BACK:o.end?END:o.target||'','选项 '+(i+1)+' 的后继')}
    </section>)}
    {mode==='random'&&line.random?.map((r,i)=><section key={i} className="story-branch-fields">
      <div className="dialogue-section-head"><strong>随机出口 {i+1}</strong><button type="button" className="button small quiet" aria-label={'删除随机出口 '+(i+1)} onClick={()=>del(false,i)}>移除</button></div>
      <label>权重<input aria-label={'出口 '+(i+1)+' 权重'} type="number" min="1" max="1000" value={r.weight} onChange={e=>mutate(l=>{l.random![i].weight=Number(e.target.value);})}/></label>
      {nextControl('random:'+i,r.target,'出口 '+(i+1)+' 的后继',true)}
    </section>)}
    <div className="story-commands">
      {(mode==='end'||mode==='next'||mode==='back')&&<button type="button" className="button" disabled={lines.length>=256} onClick={()=>mutate((l,d)=>select(appendSuccessor(d,l.id)))}>接写台词</button>}
      {!radio&&mode!=='random'&&<button type="button" className="button" disabled={(line.options?.length||0)>=32||lines.length>=256} onClick={()=>add(true)}>添加选项</button>}
      {mode==='random'&&<button type="button" className="button" disabled={line.random!.length>=32||lines.length>=256} onClick={()=>add(false)}>添加随机出口</button>}
    </div>
  </fieldset>;
}
