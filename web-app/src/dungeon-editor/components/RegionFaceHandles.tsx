import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { Matrix4, type Camera } from 'three';
import { REGION_FACES, faceDragDistance, moveRegionFace, projectRegionFace, supportsFace,
  projectRegionCenter, regionTranslationDrag, translateRegion, type FaceProjection, type RegionFace } from '../regionResize';
import type { Region } from '../types';
import { Icon } from './Icon';

interface Props {
  region: Region;
  cameraRef: RefObject<Camera>;
  freeMove?:boolean;
  onPreview: (region: Region | null) => void;
  onDragActive: (active: boolean) => void;
  onCommit: (before: Region, after: Region) => void;
}

interface Drag {
  button: HTMLButtonElement;
  pointerId: number;
  x: number;
  y: number;
  operation: { kind: 'face'; face: RegionFace; projection: FaceProjection }
    | { kind: 'move'; offset: NonNullable<ReturnType<typeof regionTranslationDrag>> };
  initial: Region;
  preview: Region;
}

export function RegionFaceHandles({ region, cameraRef, freeMove, onPreview, onDragActive, onCommit }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const lines = useRef<Array<SVGLineElement | null>>([]);
  const projections = useRef<Array<FaceProjection | null>>([]);
  const drag = useRef<Drag | null>(null);
  const centerButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const container = layer.current!;
    const matrix = new Matrix4();
    const cancel = () => {
      const active = drag.current;
      if (!active) return;
      drag.current = null;
      if (active.button.hasPointerCapture(active.pointerId)) active.button.releasePointerCapture(active.pointerId);
      delete active.button.dataset.dragging;
      onPreview(null);
      onDragActive(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const camera = cameraRef.current;
      if (!camera) return;
      camera.updateMatrixWorld();
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const width = container.clientWidth;
      const height = container.clientHeight;
      const shown = drag.current?.preview ?? region;
      const center = projectRegionCenter(shown, matrix, width, height);
      if (centerButton.current) {
        centerButton.current.hidden = !center || center.x < 0 || center.x > width || center.y < 0 || center.y > height;
        if (center) centerButton.current.style.transform = `translate(${center.x}px, ${center.y}px) translate(-50%, -50%)`;
      }
      REGION_FACES.forEach((face, index) => {
        const button = buttons.current[index];
        const line = lines.current[index];
        if (!button || !line) return;
        const planView=camera.type==='OrthographicCamera';
        const projection = planView && face.axis==='y' ? null : projectRegionFace(shown, face, matrix, width, height);
        projections.current[index] = projection;
        if (projection) {
          const x = projection.x + (planView ? 46 : 19) * projection.dx;
          const y = projection.y + (planView ? 35 : 19) * projection.dy;
          const visible = x >= 0 && x <= width && y >= 0 && y <= height;
          button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
          button.hidden = !visible && drag.current?.button !== button;
          line.style.visibility = visible ? 'visible' : 'hidden';
          line.setAttribute('x1', String(projection.x));
          line.setAttribute('y1', String(projection.y));
          line.setAttribute('x2', String(x));
          line.setAttribute('y2', String(y));
        } else {
          button.hidden = drag.current?.button !== button;
          line.style.visibility = 'hidden';
        }
      });
    };
    draw();
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape, true);
    const resize = new ResizeObserver(() => cancel());
    resize.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', escape, true);
      cancel();
    };
  }, [region, cameraRef, onPreview, onDragActive]);

  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.x, dy = event.clientY - active.y;
    const operation = active.operation;
    let next: Region;
    if (operation.kind === 'move') {
      const offset = operation.offset(dx, dy);
      if (!offset) return;
      next = translateRegion(active.initial, offset);
    } else {
      const distance = faceDragDistance(operation.projection, dx, dy);
      if (distance == null) return;
      next = moveRegionFace(active.initial, operation.face, distance);
    }
    if ((['x', 'y', 'z'] as const).every(axis => next.min[axis] === active.preview.min[axis]
      && next.max[axis] === active.preview.max[axis])) return;
    active.preview = next;
    onPreview(next === active.initial ? null : next);
  }

  function start(event: PointerEvent<HTMLButtonElement>, operation: Drag['operation']) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    event.preventDefault();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    button.dataset.dragging = 'true';
    drag.current = { button, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      operation, initial: region, preview: region };
    onDragActive(true);
  }

  function finish(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (commit) move(event);
    drag.current = null;
    delete active.button.dataset.dragging;
    if (active.button.hasPointerCapture(active.pointerId)) active.button.releasePointerCapture(active.pointerId);
    onPreview(null);
    onDragActive(false);
    if (commit && active.preview !== active.initial) onCommit(active.initial, active.preview);
  }

  return (
    <div className="region-face-handles" ref={layer}>
      <svg className="region-handle-lines" aria-hidden="true">
        {REGION_FACES.map((face, index) => supportsFace(region, face) &&
          <line key={index} data-axis={face.axis} ref={node => { lines.current[index] = node; }} />)}
      </svg>
      <button type="button" className="region-face-handle region-move-handle" ref={centerButton} hidden
        aria-label="整体平移区域" title="默认锁定 Y 平移 · 按住 Shift 开始拖动只调整高度 · Esc 取消"
        onPointerDown={event => {
          const camera = cameraRef.current, rect = layer.current?.getBoundingClientRect();
          if (!camera || !rect) return;
          const offset = regionTranslationDrag(region, camera, rect.width, rect.height,
            event.clientX - rect.left, event.clientY - rect.top, event.shiftKey, freeMove);
          if (offset) start(event, { kind: 'move', offset });
        }}
        onPointerMove={move} onPointerUp={event => finish(event, true)}
        onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
        <Icon name="move" /><span>平移</span>
      </button>
      {REGION_FACES.map((face, index) => {
        if (!supportsFace(region, face)) return null;
        const direction = face.axis.toUpperCase() + (face.side === 'min' ? '−' : '+');
        const label = region.type === 'POINT' ? `沿 ${direction} 移动点` : `拖动 ${direction} 面`;
        return <button type="button" className="region-face-handle" key={index} data-axis={face.axis}
          ref={node => { buttons.current[index] = node; }}
          hidden title={label} aria-label={label}
          onPointerDown={event => {
            const projection = projections.current[index];
            if (projection) start(event, { kind: 'face', face, projection });
          }}
          onPointerMove={move} onPointerUp={event => finish(event, true)}
          onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
          onKeyDown={event => {
            if (drag.current || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const outward = event.key === 'ArrowUp' || event.key === 'ArrowRight';
            const next = moveRegionFace(region, face, outward ? 1 : -1);
            if (next !== region) onCommit(region, next);
          }}>{direction}</button>;
      })}
    </div>
  );
}
