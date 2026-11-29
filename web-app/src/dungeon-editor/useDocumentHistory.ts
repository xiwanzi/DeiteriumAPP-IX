import { useCallback, useEffect, useRef, useState } from 'react';
import { DocumentHistory } from './documentHistory';

export function useDocumentHistory<T>() {
  const history = useRef(new DocumentHistory<T>()).current;
  const inputSession=useRef<object>();
  useEffect(()=>{
    const focus=(event:FocusEvent)=>{const target=event.target;inputSession.current=target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement && target.type==='text' ? {}:undefined;};
    const blur=()=>{inputSession.current=undefined;};
    document.addEventListener('focusin',focus);document.addEventListener('focusout',blur);
    return ()=>{document.removeEventListener('focusin',focus);document.removeEventListener('focusout',blur);};
  },[]);
  const [, render] = useState(0);
  const mutate = useCallback((mutator: (value: T) => void) => {
    if (history.update(mutator,inputSession.current)) render((revision) => revision + 1);
  }, [history]);
  const reset = useCallback((value: T | null) => {
    history.reset(value);
    render((revision) => revision + 1);
  }, [history]);
  const undo = useCallback(() => { if (history.undo()) render((revision) => revision + 1); }, [history]);
  const redo = useCallback(() => { if (history.redo()) render((revision) => revision + 1); }, [history]);
  return { content: history.current, history, mutate, reset, undo, redo,
    canUndo: history.canUndo, canRedo: history.canRedo };
}
