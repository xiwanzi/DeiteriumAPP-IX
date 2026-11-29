import { Icon } from './Icon';

export function InspectorIdentity({title,kind,id,icon,remove}:{title:string;kind:string;id:string;icon:string;remove?:()=>void}){
  return <div id="inspector-heading"><div className="inspector-identity"><span className="identity-icon"><Icon name={icon}/></span>
    <div className="identity-copy"><span className="identity-kind">{kind}</span><h2>{title}</h2><small>{id}</small></div>
    {remove&&<button type="button" className="icon-button" title="删除所选对象" aria-label="删除所选对象" onClick={remove}><Icon name="trash"/></button>}
  </div></div>;
}
export function InspectorTabs({labels,active,select}:{labels:string[];active:string;select:(name:string)=>void}){
  return <nav className="inspector-tabs" role="tablist" aria-label="属性分类">{labels.map(name=>
    <button type="button" role="tab" key={name} aria-selected={active===name} className={active===name?'active':''} onClick={()=>select(name)}>{name}</button>)}</nav>;
}
