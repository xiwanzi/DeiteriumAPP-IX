import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import './selectMenu.css';

type Choice = {value:string; text:string; disabled:boolean};
type Props = {value:string|number; children:ReactNode; onValueChange:(value:string)=>void; disabled?:boolean;
  id?:string; 'aria-label'?:string; title?:string; className?:string};

function optionText(node:ReactNode):string {
  return Array.isArray(node) ? node.map(optionText).join('') : String(node ?? '');
}

/** A keyboard-accessible editor picker. The list stays inside the owning modal's top layer. */
export function SelectMenu({value,children,onValueChange,disabled,id,className='',title,'aria-label':label}:Props) {
  const listId=useId();
  const button=useRef<HTMLButtonElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const search=useRef({text:'',time:0});
  const [open,show]=useState(false);
  const [active,highlight]=useState(0);
  const [bounds,place]=useState({left:0,top:0,width:120,maxHeight:240});
  const choices:Choice[]=Children.toArray(children).flatMap(child=>{
    if(!isValidElement<{value?:string|number;children?:ReactNode;disabled?:boolean}>(child))return [];
    const text=optionText(child.props.children);
    return [{value:String(child.props.value??text),text,disabled:!!child.props.disabled}];
  });
  const current=choices.findIndex(o=>o.value===String(value));
  function start(){
    if(disabled || !choices.length)return;
    highlight(current<0?Math.max(0,choices.findIndex(o=>!o.disabled)):current);show(true);
  }
  function choose(index:number) {
    const next=choices[index]; if(!next || next.disabled)return;
    show(false);button.current?.focus();if(next.value!==String(value))onValueChange(next.value);
  }
  useLayoutEffect(()=>{
    if(!open || !button.current)return;
    const font=document.createElement('canvas').getContext('2d');
    if(font && list.current)font.font=getComputedStyle(list.current).font;
    const labelWidth=font?Math.max(0,...choices.map(o=>font.measureText(o.text).width)):0;
    function position(){
      const b=button.current?.getBoundingClientRect();if(!b)return;
      const below=innerHeight-b.bottom-10,above=b.top-10,up=below<Math.min(200,choices.length*32+8) && above>below;
      const maxHeight=Math.max(32,Math.min(300,up?above:below));
      const width=Math.min(innerWidth-16, Math.max(b.width,Math.min(440,labelWidth+48),120));
      const height=Math.min(maxHeight,list.current?.scrollHeight||choices.length*32+8);
      place({left:Math.max(8,Math.min(b.left,innerWidth-width-8)),top:up?b.top-height-4:b.bottom+4,width,maxHeight});
    }
    position(); window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
    return ()=>{window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);};
  },[open,choices.length]);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{if(!button.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node))show(false);};
    document.addEventListener('pointerdown',outside,true);
    return ()=>document.removeEventListener('pointerdown',outside,true);
  },[open]);
  useLayoutEffect(()=>{if(open)list.current?.children[active]?.scrollIntoView({block:'nearest'});},[active,open]);
  function step(dir:number,startAt:number) {
    for(let n=0;n<choices.length;n++){
      const i=(startAt+dir*n+choices.length*2)%choices.length;
      if(!choices[i].disabled){highlight(i);break;}
    }
  }
  return <>
    <button ref={button} type="button" id={id} className={'ui-select '+className} title={title}
      role="combobox" data-value={String(value)} aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?listId:undefined}
      aria-activedescendant={open?listId+'-'+active:undefined} disabled={disabled || !choices.length}
      onClick={()=>open?show(false):start()} onBlur={()=>show(false)} onKeyDown={e=>{
        if(e.key==='Tab'){show(false);return;}
        if(e.key==='Escape' && open){e.preventDefault();e.stopPropagation();show(false);return;}
        if(['Enter',' ','ArrowDown','ArrowUp','Home','End'].includes(e.key)){
          e.preventDefault();e.stopPropagation();
          if(!open){start();return;}
          if(e.key==='Enter'||e.key===' ')choose(active);
          else if(e.key==='Home')step(1,0);else if(e.key==='End')step(-1,choices.length-1);
          else {const dir=e.key==='ArrowDown'?1:-1;step(dir,active+dir);}
        } else if(e.key.length===1 && !e.ctrlKey && !e.metaKey && !e.altKey){
          const now=Date.now();search.current={time:now,text:(now-search.current.time>650?'':search.current.text)+e.key.toLowerCase()};
          const i=choices.findIndex(o=>!o.disabled && o.text.toLowerCase().startsWith(search.current.text));
          if(i>=0){e.preventDefault();if(!open)start();highlight(i);}
        }
      }}><span>{choices[current]?.text??'请选择'}</span><Icon name="down"/></button>
    {open && createPortal(<div ref={list} id={listId} className="dungeon-editor-studio ui-select-list" role="listbox"
      aria-label={label||title||'选项'} style={bounds} onMouseDown={e=>e.preventDefault()}>
      {choices.map((o,i)=><div key={o.value} role="option" id={listId+'-'+i} data-value={o.value}
        aria-selected={i===current} aria-disabled={o.disabled} className={active===i?'active':''}
        onPointerMove={()=>!o.disabled && highlight(i)} onClick={e=>{e.preventDefault();e.stopPropagation();choose(i);}}>
        <span>{o.text}</span>{i===current && <Icon name="check"/>}</div>)}
    </div>,button.current?.closest('dialog')??document.body)}
  </>;
}
