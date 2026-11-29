import {useMemo} from 'react';
import {GraphView,type GraphNode,type GraphEdge} from './GraphView';
import {arrangeGraph} from '../graphLayout';
import {BACK,END,modeOf,outlets,type Outlet} from '../dialogueGraph';
import type {DialogueScript} from '../missionDialogue';

type Props={doc:DialogueScript;selected:string;locked:boolean;select:(id:string)=>void;
  connect:(from:string,outlet:string,to:string)=>void;move:(id:string,x:number,y:number)=>void;arrange:()=>void};

export function DialogueFlowMap({doc,selected,locked,select,connect,move,arrange}:Props){
  const {nodes,edges}=useMemo(()=>{
    const nodes:GraphNode[]=[{id:'$start',kind:'boundary',title:'开始对话',x:0,y:0}];
    const first=doc.start||doc.entries[0]?.id;
    const edges:GraphEdge[]=first?[{id:'start',from:'$start',to:first,execution:true,readOnly:true}]:[];
    const label=(o:Outlet)=>o.label+(o.to===BACK?'　↩ 返回':o.to===END?'　· 结束':'');
    for(const [i,line] of doc.entries.entries()){
      const mode=modeOf(doc,line), outputs=outlets(doc,line), multiple=mode==='choice'||mode==='random';
      const terminal=mode==='back'||mode==='end';
      const badge=mode==='back'?'↩ 返回':mode==='end'?(line.ending||'结局'):mode==='random'?'随机':mode==='choice'?'玩家选择':'';
      nodes.push({id:line.id,kind:'event',title:line.document?.title||line.speaker||'旁白',eyebrow:(line.document?'文书 ':'台词 ')+(i+1),badge,
        storyText:line.text,terminal,outlets:multiple?outputs.map(o=>({id:o.id,label:label(o)})):undefined,x:0,y:0});
      for(const o of outputs)if(o.to&&o.to!==BACK&&o.to!==END)
        edges.push({id:JSON.stringify([line.id,o.id]),from:line.id,to:o.to,outlet:o.id,execution:true,description:o.label,
          removalLabel:'断开此出口',readOnly:mode==='random'});
    }
    const auto=arrangeGraph(nodes.map(n=>({...n,height:n.kind==='boundary'?48:122+(n.outlets?.length||0)*32})),edges);
    return {nodes:nodes.map(n=>({...n,...(doc.positions?.[n.id]||auto[n.id])})),edges};
  },[doc]);
  return <div className="dialogue-map" aria-label="对话分支图">
    <GraphView nodes={nodes} edges={edges} dialogueMap readOnly={locked} selectedId={selected} connectMode={false}
      onSelect={id=>{if(id==='$start'||doc.entries.some(l=>l.id===id))select(id!);}}
      onMoveNode={move} onConnect={(from,to,port)=>connect(from,port||'next',to)} onCancelConnect={()=>{}}
      onDeleteEdge={id=>{const e=edges.find(edge=>edge.id===id);if(e&&!e.readOnly)connect(e.from,e.outlet||'next',END);}}/>
    {!locked&&Object.keys(doc.positions||{}).length>0&&<button type="button" className="button small story-fit" onClick={arrange}>自动布局</button>}
  </div>;
}
