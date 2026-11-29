import { useLayoutEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export function EditorDialog({title,context,onClose,onApply,action='应用到草稿',disabled,children,footer,className='',dismissible=true}:{
  title:string;context?:string;onClose:()=>void;onApply?:()=>void;action?:string;disabled?:boolean;
  footer?:ReactNode;children:ReactNode;className?:string;dismissible?:boolean;
}) {
  const ref=useRef<HTMLDialogElement>(null), heading=useId();
  useLayoutEffect(()=>{const d=ref.current!;const previous=document.activeElement;d.showModal();
    return ()=>{d.close();if(previous instanceof HTMLElement && previous.isConnected)previous.focus();};},[]);
  return createPortal(<dialog ref={ref} className={'dungeon-editor-studio mission-modal '+className} aria-labelledby={heading}
    onCancel={e=>{e.preventDefault();if(dismissible)onClose();}} onKeyDown={e=>{
      e.stopPropagation();
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!disabled)onApply?.();}
    }}>
    <header className="mission-dialog-head"><div>{context&&<small>{context}</small>}<h2 id={heading}>{title}</h2></div>
      {dismissible&&<button className="icon-button" type="button" aria-label="关闭窗口" onClick={onClose}><Icon name="close"/></button>}</header>
    {children}
    <footer className="mission-dialog-footer"><div>{footer}</div>{dismissible&&<button type="button" className="button" onClick={onClose}>{onApply?'取消':'关闭'}</button>}
      {onApply&&<button type="button" className="button primary" onClick={onApply} disabled={disabled}>{action}</button>}</footer>
  </dialog>,document.body);
}
