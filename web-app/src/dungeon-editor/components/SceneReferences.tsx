import type { Selection, TemplateContent } from '../types';
import { sceneReferences } from '../sceneReferences';
import { Icon } from './Icon';

export function SceneReferences({content,kind,id,onSelect}:{content:TemplateContent;kind:'region'|'entity';id:string;onSelect:(selection:Selection)=>void}) {
  const references=sceneReferences(content,kind,id);
  return references.length ? <>{references.map((reference,index)=><button key={index} className="entry-row" onClick={()=>onSelect(reference.selection)}>
    <Icon name="link" /><span className="entry-copy">{reference.label}</span><Icon name="chevron" /></button>)}</>
    : <p className="hint">没有对象引用此对象。</p>;
}
