import React, {useEffect, useId, useRef} from 'react'
import {X} from 'lucide-react'

export default function BackupDialog({title, onClose, busy, children}) {
  const ref = useRef(null)
  const id = useId()
  useEffect(()=>{
    const dialog = ref.current
    dialog.showModal()
    return ()=>dialog.close()
  }, [])
  return <dialog className="bk-dialog" ref={ref} aria-labelledby={id}
    onCancel={event=>{event.preventDefault(); if (!busy) onClose()}}>
    <div className="bk-row">
      <h3 id={id}>{title}</h3>
      <button type="button" className="bk-icon" aria-label="关闭" disabled={busy} onClick={onClose}><X size={18}/></button>
    </div>
    {children}
  </dialog>
}
