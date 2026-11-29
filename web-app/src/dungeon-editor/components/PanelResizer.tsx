import { useRef } from 'react';

export function PanelResizer({ side }: { side: 'left' | 'right' }) {
  const gesture = useRef<{ x: number; width: number } | null>(null);
  const resize = (element: HTMLElement, width: number) => {
    const editor = element.closest('.editor') as HTMLElement;
    editor.style.setProperty('--' + side + '-width', Math.max(210, Math.min(480, width)) + 'px');
  };
  return <div id={side + '-resizer'} className={'resizer ' + side} role="separator" tabIndex={0}
    aria-orientation="vertical" aria-label={side === 'left' ? '调整大纲宽度' : '调整属性宽度'}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      const editor = event.currentTarget.closest('.editor')!;
      const panel = editor.querySelector(side === 'left' ? '.outline-panel' : '.inspector-panel')!;
      gesture.current = { x: event.clientX, width: panel.getBoundingClientRect().width };
      event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
    }}
    onPointerMove={(event) => {
      if (!gesture.current) return;
      if (!event.buttons) { gesture.current = null; return; }
      resize(event.currentTarget, gesture.current.width + (event.clientX - gesture.current.x) * (side === 'left' ? 1 : -1));
    }}
    onPointerUp={(event) => {
      gesture.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onLostPointerCapture={() => { gesture.current = null; }}
    onPointerCancel={() => { gesture.current = null; }}
    onDoubleClick={(event) => resize(event.currentTarget, side === 'left' ? 260 : 356)}
    onKeyDown={(event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const panel = event.currentTarget.closest('.editor')!.querySelector(side === 'left' ? '.outline-panel' : '.inspector-panel')!;
      resize(event.currentTarget, panel.getBoundingClientRect().width + (event.key === 'ArrowRight' ? 16 : -16) * (side === 'left' ? 1 : -1));
    }} />;
}
