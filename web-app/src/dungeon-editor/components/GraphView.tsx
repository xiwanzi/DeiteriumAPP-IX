import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import {dialogueWire, taskWire} from '../dialogueWires';
import { arrangeGraph, countGraphOverlaps, nodeWidth, type LayoutNode } from '../graphLayout';

export interface GraphNode {
  id: string;
  title: string;
  subtitle?: string;
  kind: 'event' | 'checkpoint' | 'boundary';
  x: number;
  y: number;
  eyebrow?: string;
  badge?: string;
  rows?: Array<{ label: string; value: string }>;
  footer?: string;
  storyText?: string;
  outlets?: {id:string;label:string}[];
  terminal?: boolean;
  icon?: string;
}
export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  outlet?: string;
  execution?: boolean;
  optional?: boolean;
  readOnly?: boolean;
  removalLabel?: string;
  description?: string;
}
interface Props {
  dialogueMap?: boolean;
  initialViewport?: GraphViewport;
  onViewportChange?: (viewport: GraphViewport) => void;
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedId: string | null;
  connectMode: boolean;
  fitRequest?: number;
  focusNode?:{id:string;serial:number}|null;
  readOnly?: boolean;
  onArrange?: (nodes: LayoutNode[]) => void;
  onSelect: (id: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onConnect: (from: string, to: string, outlet?: string) => void;
  onCancelConnect: () => void;
  onDeleteEdge: (id: string) => void;
  placingNode?: { title: string; badge?: string; eyebrow?: string } | null;
  onPlaceNode?: (x: number, y: number) => void;
  onCancelPlace?: () => void;
}
type View = { x: number; y: number; scale: number };
export interface GraphViewport extends View { width: number; height: number }
type Gesture = {
  pointerId: number; startX: number; startY: number; moved: boolean;
  node?: GraphNode; view: View; capturer: HTMLElement;
};
const clampScale = (scale: number) => Math.min(2.2, Math.max(0.15, scale));

export function GraphView({ dialogueMap = false, focusNode, nodes:sourceNodes, edges, selectedId, connectMode, fitRequest = 0, initialViewport, onViewportChange, readOnly:locked = false, onArrange, onSelect,
  onMoveNode, onConnect, onCancelConnect, onDeleteEdge, placingNode = null, onPlaceNode, onCancelPlace }: Props) {
  const markerPrefix = useId().replace(/:/g, '');
  const container = useRef<HTMLDivElement>(null);
  const lastFocus=useRef(initialViewport ? focusNode?.serial : undefined);
  const gesture = useRef<Gesture | null>(null);
  const [layoutPreview,setLayoutPreview]=useState<Record<string,{x:number;y:number}>|null>(null);
  const beforeLayout=useRef<View|null>(null);
  const nodes=useMemo(()=>layoutPreview ? sourceNodes.map(node=>({...node,...layoutPreview[node.id]})):sourceNodes,[sourceNodes,layoutPreview]);
  const readOnly=locked || Boolean(layoutPreview);
  const [view, setView] = useState<View>(initialViewport || { x: 40, y: 40, scale: 1 });
  const lastFitRequest = useRef<number | null>(initialViewport ? fitRequest : null);
  const viewportSize = useRef(initialViewport ? { width: initialViewport.width, height: initialViewport.height } : null);
  const [preview, setPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [pendingPort,setPendingPort]=useState<string>();
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [placePointer, setPlacePointer] = useState<{ x: number; y: number } | null>(null);
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [edgeMenu, setEdgeMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const visibleNodes = nodes.map((node) => preview?.id === node.id ? { ...node, ...preview } : node);
  const nodeMap = new Map(visibleNodes.map((node) => [node.id, node]));
  const nodeKey = nodes.map((node) => node.id).join('|');
  const widthOf = (node: GraphNode) => sizes[node.id]?.width || nodeWidth(node);
  const heightOf = (node: GraphNode) => sizes[node.id]?.height || (node.kind === 'boundary' ? 46 : 170);
  const measuredNodes = useMemo(() => nodes.map(node => ({ ...node, width: widthOf(node), height: heightOf(node) })), [nodes, sizes]);
  const overlaps = useMemo(() => countGraphOverlaps(measuredNodes), [measuredNodes]);
  const wireObstacles=visibleNodes.map(n=>({id:n.id,x:n.x,y:n.y,width:widthOf(n),height:heightOf(n)}));
  useEffect(() => { if (!placingNode) setPlacePointer(null); }, [placingNode]);
  const menuEdge = edges.find(edge => edge.id === edgeMenu?.id);
  useLayoutEffect(() => {
    const element = container.current;
    if (element?.clientWidth && element.clientHeight) onViewportChange?.({ ...view, width: element.clientWidth, height: element.clientHeight });
  }, [view, onViewportChange]);

  // Use rendered sizes: V2 text, rows and footers determine each card's height.
  useLayoutEffect(() => {
    const observer = new ResizeObserver((entries) => {
      setSizes((previous) => {
        const next = { ...previous };
        let changed = false;
        for (const entry of entries) {
          const element = entry.target as HTMLElement;
          const id = element.dataset.node!;
          const width = element.offsetWidth, height = element.offsetHeight;
          if (next[id]?.width !== width || next[id]?.height !== height) { next[id] = { width, height }; changed = true; }
        }
        return changed ? next : previous;
      });
    });
    container.current?.querySelectorAll('.graph-node').forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [nodeKey]);

  const fit = useCallback((openingDialogue=false) => {
    const element = container.current;
    if (!element || !nodes.length) return;
    const minX = Math.min(...nodes.map((node) => node.x));
    const minY = Math.min(...nodes.map((node) => node.y));
    const maxX = Math.max(...nodes.map((node) => node.x + widthOf(node)));
    const maxY = Math.max(...nodes.map((node) => node.y + heightOf(node)));
    const scale = Math.min(1, clampScale(Math.min(
      (element.clientWidth - 96) / (maxX - minX),
      (element.clientHeight - 140) / (maxY - minY)
    )));
    if(openingDialogue&&scale<.8){
      const start=nodes.find(n=>n.id==='$start')||nodes[0];
      setView({scale:.8,x:32-start.x*.8,y:element.clientHeight/2-(start.y+heightOf(start)/2)*.8});
    }else setView({ scale, x: (element.clientWidth - (maxX - minX) * scale) / 2 - minX * scale,
      y: (element.clientHeight - (maxY - minY) * scale) / 2 - minY * scale });
  }, [nodes, sizes]);
  const fitRef = useRef(fit);
  fitRef.current = fit;
  // Do not re-fit on every node move/addition: keep the user's working viewport.
  useEffect(() => {
    if (lastFitRequest.current === fitRequest) return;
    const handle = requestAnimationFrame(() => { fitRef.current(dialogueMap&&lastFitRequest.current===null); lastFitRequest.current = fitRequest; });
    return () => cancelAnimationFrame(handle);
  }, [fitRequest]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const width = element.clientWidth, height = element.clientHeight;
      if (!width || !height) return;
      const previous = viewportSize.current;
      viewportSize.current = { width, height };
      if (previous && !gesture.current && (previous.width !== width || previous.height !== height))
        setView(value => ({ ...value, x: value.x + (width - previous.width) / 2, y: value.y + (height - previous.height) / 2 }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const cancelGesture = useCallback(() => {
    const active = gesture.current;
    gesture.current = null;
    setPreview(null);
    if (active?.capturer.hasPointerCapture(active.pointerId)) {
      active.capturer.releasePointerCapture(active.pointerId);
    }
  }, []);
  const cancelConnection = () => { setPendingPort(undefined); setPending(null); setPointer(null); onCancelConnect(); };
  useEffect(() => {
    window.addEventListener('blur', cancelGesture);
    return () => window.removeEventListener('blur', cancelGesture);
  }, [cancelGesture]);
  useEffect(() => {
    if (!connectMode) { setPending(null); setPointer(null); }
  }, [connectMode]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if(layoutPreview)cancelLayout();
      if(placingNode)onCancelPlace?.();
      cableDrag.current=null; cancelGesture();
      setPending(null);
      setPointer(null);
      setEdgeMenu(null);
      onCancelConnect();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [cancelGesture, onCancelConnect, layoutPreview, placingNode, onCancelPlace]);

  useEffect(()=>{
    if (!focusNode || lastFocus.current===focusNode.serial) return;
    const node=nodes.find(value=>value.id===focusNode.id),element=container.current;if(!node||!element)return;
    lastFocus.current=focusNode.serial;
    setView(view=>{const scale=Math.max(1,view.scale);return {scale,x:element.clientWidth/2-(node.x+widthOf(node)/2)*scale,y:element.clientHeight/2-(node.y+heightOf(node)/2)*scale};});
  },[focusNode?.serial]);

  // Keep the current line on screen during a preview or a jump from the node inspector.
  useEffect(()=>{
    if(!dialogueMap||!selectedId)return;
    const node=nodes.find(n=>n.id===selectedId),el=container.current;if(!node||!el)return;
    setView(v=>{
      const left=v.x+node.x*v.scale,top=v.y+node.y*v.scale,margin=32;
      const right=left+widthOf(node)*v.scale,bottom=top+heightOf(node)*v.scale;
      const dx=left<margin?margin-left:right>el.clientWidth-margin?el.clientWidth-margin-right:0;
      const dy=top<margin?margin-top:bottom>el.clientHeight-margin?el.clientHeight-margin-bottom:0;
      return dx||dy?{...v,x:v.x+dx,y:v.y+dy}:v;
    });
  },[dialogueMap,selectedId]);

  useLayoutEffect(()=>{if(layoutPreview)fit();},[layoutPreview]);
  const cancelLayout=()=>{setLayoutPreview(null);if(beforeLayout.current)setView(beforeLayout.current);};
  const zoom = (factor: number, x?: number, y?: number) => {
    const element = container.current;
    if (!element) return;
    const mx = x ?? element.clientWidth / 2;
    const my = y ?? element.clientHeight / 2;
    setView((old) => {
      const scale = clampScale(old.scale * factor);
      return { scale, x: mx - (mx - old.x) * scale / old.scale,
        y: my - (my - old.y) * scale / old.scale };
    });
  };
  // React wheel handlers are passive in browsers; attach an explicitly non-passive one.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const element = container.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (gesture.current) return;
      const rect = element.getBoundingClientRect();
      zoomRef.current(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const cableDrag = useRef<{id:number; source:string; port?:string; x:number; y:number; active:boolean}|null>(null);
  const skipPortClick=useRef(false);
  const beginWire=(event:React.PointerEvent<HTMLButtonElement>,source:string,port?:string)=>{
    event.stopPropagation();
    if(event.button!==0 || readOnly)return;
    cableDrag.current={id:event.pointerId,source,port,x:event.clientX,y:event.clientY,active:false};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveWire=(event:React.PointerEvent<HTMLButtonElement>)=>{
    const cable=cableDrag.current;
    if(!cable || cable.id!==event.pointerId)return;
    if(!cable.active && Math.hypot(event.clientX-cable.x,event.clientY-cable.y)<4)return;
    cable.active=true;setPending(cable.source);setPendingPort(cable.port);
    const rect=container.current!.getBoundingClientRect();
    setPointer({x:(event.clientX-rect.left-view.x)/view.scale,y:(event.clientY-rect.top-view.y)/view.scale});
  };
  const endWire=(event:React.PointerEvent<HTMLButtonElement>)=>{
    const cable=cableDrag.current;cableDrag.current=null;
    if(!cable?.active)return;
    skipPortClick.current=true;
    const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('.node-port.input')?.closest<HTMLElement>('[data-node]')?.dataset.node;
    if(target && (target!==cable.source||dialogueMap) && !readOnly)onConnect(cable.source,target,cable.port);
    cancelConnection();
  };
  const pickNode = (node: GraphNode) => {
    if (pending) {
      if (pending === node.id && !dialogueMap) { cancelConnection(); return; }
      if (node.id === '$start') return;
      onConnect(pending, node.id, pendingPort);
      setPendingPort(undefined);
      setPending(null);
      setPointer(null);
    } else if (connectMode) {
      if (node.id !== '$end') setPending(node.id);
    } else onSelect(node.id === selectedId ? null : node.id);
  };
  const begin = (event: React.PointerEvent, node?: GraphNode) => {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    container.current?.focus({ preventScroll: true });
    setEdgeMenu(null);
    if (node && event.button === 0 && readOnly) { onSelect(node.id); return; }
    if (node && event.button === 0 && (connectMode || pending)) { pickNode(node); return; }
    if (node && event.button === 0 && event.shiftKey) {
      if (node.id !== '$end') setPending(node.id);
      return;
    }
    if (!node && event.button === 0) {
      onSelect(null);
      if (pending || connectMode) cancelConnection();
    }
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      view, moved: false, node: event.button === 0 ? node : undefined, capturer: event.currentTarget as HTMLElement };
    gesture.current.capturer.setPointerCapture(event.pointerId);
  };
  const move = (event: React.PointerEvent) => {
    const active = gesture.current;
    if (active) {
      if (active.pointerId !== event.pointerId) return;
      if (!(event.buttons & 5)) { cancelGesture(); return; }
      const dx = event.clientX - active.startX, dy = event.clientY - active.startY;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      if (!active.moved && active.node) onSelect(active.node.id);
      active.moved = true;
      if (active.node) setPreview({ id: active.node.id,
        x: Math.round(active.node.x + dx / active.view.scale),
        y: Math.round(active.node.y + dy / active.view.scale) });
      else setView({ ...active.view, x: active.view.x + dx, y: active.view.y + dy });
    } else if (pending) {
      const rect = container.current!.getBoundingClientRect();
      setPointer({ x: (event.clientX - rect.left - view.x) / view.scale,
        y: (event.clientY - rect.top - view.y) / view.scale });
    } else if (placingNode) {
      const rect = container.current!.getBoundingClientRect();
      setPlacePointer({ x: (event.clientX - rect.left - view.x) / view.scale,
        y: (event.clientY - rect.top - view.y) / view.scale });
    }
  };
  const finish = (event: React.PointerEvent) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    // End on the capturing root, before any child can stop pointerup propagation.
    gesture.current = null;
    if (active.node) {
      if (active.moved) onMoveNode(active.node.id,
        Math.round(active.node.x + (event.clientX - active.startX) / active.view.scale),
        Math.round(active.node.y + (event.clientY - active.startY) / active.view.scale));
      else onSelect(active.node.id);
    }
    setPreview(null);
    if (active.capturer.hasPointerCapture(event.pointerId)) active.capturer.releasePointerCapture(event.pointerId);
  };
  const outletHeight=32;
  const center = (node: GraphNode, output: boolean, port?:string) => {
    const index=output&&port?node.outlets?.findIndex(o=>o.id===port)??-1:-1;
    const y=index<0?heightOf(node)/2:heightOf(node)-1-((node.outlets?.length??0)-index-.5)*outletHeight;
    return {x:node.x+(output?widthOf(node):0),y:node.y+y};
  };
  const outputPort=(node:GraphNode,port?:{id:string;label:string})=><button
    className={'node-port output'+(pending===node.id&&pendingPort===port?.id?' connecting':'')}
    data-outlet={port?.id||'next'} title={port?'连接「'+port.label+'」的后续':'连接后续节点'}
    aria-label={node.title+'：输出'+(port?' '+port.label:'')} aria-hidden={dialogueMap&&readOnly||undefined} disabled={readOnly}
    onPointerDown={e=>beginWire(e,node.id,port?.id)} onPointerMove={moveWire} onPointerUp={endWire}
    onPointerCancel={()=>{cableDrag.current=null;cancelConnection();}}
    onClick={e=>{e.stopPropagation();if(skipPortClick.current){skipPortClick.current=false;return;}
      if(pending===node.id&&pendingPort===port?.id)cancelConnection();
      else{setPending(node.id);setPendingPort(port?.id);setPointer(null);onSelect(node.id);container.current?.focus();}
    }}/>;

  return (
    <div className="graph-stage" style={{ backgroundSize: 24 * view.scale + 'px ' + 24 * view.scale + 'px', backgroundPosition: view.x + 'px ' + view.y + 'px' }} ref={container} tabIndex={0} aria-label={dialogueMap?'对话节点画布':'编排节点画布'}
      data-connecting={Boolean(connectMode || pending) || undefined}
      data-placing={Boolean(placingNode) || undefined}
      onPointerDown={(event) => {
        if ((event.target as Element).closest('button, .graph-layout-tools, .graph-place-banner, .controls, .context-menu')) return;
        if (placingNode && event.button === 0 && !readOnly) {
          event.preventDefault();
          event.stopPropagation();
          const rect = container.current!.getBoundingClientRect();
          const gx = (event.clientX - rect.left - view.x) / view.scale;
          const gy = (event.clientY - rect.top - view.y) / view.scale;
          onPlaceNode?.(Math.round(gx - 118), Math.round(gy - 58));
          return;
        }
        if ((event.target as Element).closest('.wire, .graph-node')) return;
        begin(event);
      }}
      onPointerMove={move} onPointerUpCapture={finish} onPointerCancel={cancelGesture}
      onLostPointerCapture={cancelGesture}
      onContextMenu={(event) => { event.preventDefault(); cancelGesture(); cancelConnection(); if (placingNode) onCancelPlace?.(); }}
      onKeyDown={(event) => {
        if ((event.target as Element).closest('input,textarea,select,[role="combobox"],[role="option"]')) return;
        if (event.key==='Escape'&&placingNode){event.preventDefault();event.stopPropagation();onCancelPlace?.();return;}
        if (event.key==='Escape'&&pending){event.preventDefault();event.stopPropagation();cancelConnection();return;}
        if (event.key.toLowerCase() === 'f') { event.preventDefault(); fit(); }
        if (!readOnly && (event.key === 'Delete' || event.key === 'Backspace') && edges.some((edge) => edge.id === selectedId && !edge.readOnly)) {
          event.preventDefault(); event.stopPropagation(); onDeleteEdge(selectedId!); onSelect(null);
        }
      }}>
      {placingNode && (
        <div className="graph-place-banner" onPointerDown={event => event.stopPropagation()}>
          <span>点击画布放置「<strong>{placingNode.title}</strong>」{placingNode.badge ? `（${placingNode.badge}）` : ''} · 右键或 Esc 取消</span>
          <button type="button" className="button small quiet" onClick={() => onCancelPlace?.()}>取消放置</button>
        </div>
      )}
      <div className="graph-layout-tools" onPointerDown={event => event.stopPropagation()}>
        <span className={overlaps ? 'layout-warning' : ''} role="status">{overlaps ? `${overlaps} 处节点重叠` : '按真实执行关系编排'}</span>
        {overlaps>0 && !layoutPreview && !locked && <button className="button small" onClick={()=>{beforeLayout.current=view;setLayoutPreview(arrangeGraph(measuredNodes,edges));}}>预览整理</button>}
        {layoutPreview && <><button className="button small" onClick={cancelLayout}>取消预览</button><button className="button small" disabled={locked} onClick={()=>{onArrange?.(measuredNodes);setLayoutPreview(null);}}>应用布局</button></>}
        <button hidden={Boolean(layoutPreview)} type="button" className="button small outlined" aria-label="整理布局" disabled={!onArrange || readOnly}
          onClick={() => { cancelGesture(); cancelConnection(); setEdgeMenu(null); onArrange?.(measuredNodes); }}><Icon name="list" />整理布局</button>
      </div>
      <div className="graph-transform" style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' }}>
        <svg className="graph-wires" width="5000" height="3500" aria-label={dialogueMap ? '对话连线' : '编排连线'}>
          <defs>
            <marker id={`${markerPrefix}-arr`} viewBox="0 0 10 9" refX="8.5" refY="4.5" markerWidth="9.5" markerHeight="8.5" orient="auto" markerUnits="userSpaceOnUse">
              <path className="wire-arrow-fill" d="M 0 0.9 L 9.2 4.5 L 0 8.1 L 2.3 4.5 Z" />
            </marker>
            <marker id={`${markerPrefix}-arr-exec`} viewBox="0 0 10 9" refX="8.5" refY="4.5" markerWidth="9.5" markerHeight="8.5" orient="auto" markerUnits="userSpaceOnUse">
              <path className="wire-arrow-exec-fill" d="M 0 0.9 L 9.2 4.5 L 0 8.1 L 2.3 4.5 Z" />
            </marker>
            <marker id={`${markerPrefix}-arr-sel`} viewBox="0 0 10 9" refX="8.5" refY="4.5" markerWidth="10.5" markerHeight="9.5" orient="auto" markerUnits="userSpaceOnUse">
              <path className="wire-arrow-selected-fill" d="M 0 0.9 L 9.2 4.5 L 0 8.1 L 2.3 4.5 Z" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const from = nodeMap.get(edge.from), to = nodeMap.get(edge.to);
            if (!from || !to) return null;
            const others = wireObstacles.filter(n => n.id !== from.id && n.id !== to.id);
            let path: string;
            let labelPos: { x: number; y: number };
            if (dialogueMap) {
              const a = center(from, true, edge.outlet), b = center(to, false);
              path = dialogueWire(a, b, others);
              labelPos = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 9 };
            } else {
              const boxOf = (n: GraphNode) => ({ id: n.id, x: n.x, y: n.y, width: widthOf(n), height: heightOf(n) });
              const incomingToFrom = edges.filter(e => e.to === from.id && e.from !== to.id).map(e => nodeMap.get(e.from)).filter((n): n is GraphNode => Boolean(n)).map(boxOf);
              const outgoingFromTo = edges.filter(e => e.from === to.id && e.to !== from.id).map(e => nodeMap.get(e.to)).filter((n): n is GraphNode => Boolean(n)).map(boxOf);
              const routed = taskWire(boxOf(from), boxOf(to), others, incomingToFrom, outgoingFromTo);
              path = routed.path;
              labelPos = routed.label;
            }
            const isSelected = selectedId === edge.id || edgeMenu?.id === edge.id;
            const arrowId = isSelected ? `${markerPrefix}-arr-sel` : edge.execution ? `${markerPrefix}-arr-exec` : `${markerPrefix}-arr`;
            return <g key={edge.id} data-edge={edge.id} data-from={edge.from} data-to={edge.to} role="button" tabIndex={0}
              aria-label={`${dialogueMap ? '对话分支' : edge.optional ? '可选关联' : '任务连线'}：${from.title} → ${to.title}`}
              className={'wire' + (edge.optional ? ' optional' : '') + (edge.execution ? ' execution' : '') + (isSelected ? ' selected' : '')}
              onPointerDown={(event) => { event.stopPropagation(); if (event.button === 0) { onSelect(edge.id); setEdgeMenu(null); } }}
              onKeyDown={event => {
                if (event.key === 'Enter') onSelect(edge.id);
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault(); event.stopPropagation();
                  if (!readOnly && !edge.readOnly) onDeleteEdge(edge.id);
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault(); event.stopPropagation();
                if (readOnly || edge.readOnly) { onSelect(edge.id); return; }
                onSelect(edge.id);
                setEdgeMenu({ id: edge.id, x: event.clientX, y: event.clientY });
              }}>
              <title>{edge.description || (dialogueMap ? edge.label || '下一句' : '来源任务完成并满足条件后进入目标任务。')}</title>
              <path className="wire-hit" d={path} /><path className="wire-line" d={path} markerEnd={`url(#${arrowId})`} />
              {!dialogueMap && edge.label && <text x={labelPos.x} y={labelPos.y}>{edge.label}</text>}
            </g>;
          })}
          {pending && pointer && nodeMap.has(pending) && <path className="pending-wire"
            d={'M ' + center(nodeMap.get(pending)!, true, pendingPort).x + ' ' + center(nodeMap.get(pending)!, true, pendingPort).y + ' L ' + pointer.x + ' ' + pointer.y} />}
        </svg>
        {placingNode && placePointer && (
          <div className="graph-ghost-node" style={{ left: Math.round(placePointer.x - 118), top: Math.round(placePointer.y - 58) }}>
            <div className="node-header">
              <span className="node-icon"><Icon name="target" /></span>
              <span className="node-title">{placingNode.title}</span>
              {placingNode.badge && <span className="node-badge">{placingNode.badge}</span>}
            </div>
            <div className="node-subtitle">{placingNode.eyebrow || '点击此处放置任务节点'}</div>
          </div>
        )}
        {visibleNodes.map((node) => (
          <article key={node.id} data-node={node.id} aria-label={node.title}
            className={'graph-node ' + node.kind + (selectedId === node.id ? ' selected' : '')}
            style={{ left: node.x, top: node.y, width: nodeWidth(node) }}
            onPointerDown={(event) => begin(event, node)}>
            <div className="node-header">
              <span className="node-icon"><Icon name={node.icon || (node.kind === 'checkpoint' ? 'flag' : 'target')} /></span>
              <span className="node-title">{node.title}</span>
              {node.badge && <span className="node-badge">{node.badge}</span>}
            </div>
            {node.eyebrow && <div className="node-subtitle">{node.eyebrow}</div>}
            {!!node.rows?.length && <div className="node-properties">{node.rows.map((row, index) =>
              <button key={index} type="button" onPointerDown={(event) => event.stopPropagation()}
                onClick={() => { if (connectMode || pending) pickNode(node); else { onSelect(node.id);  } }}>
                <span>{row.label}</span><span title={row.value}>{row.value}</span><Icon name="chevron" />
              </button>)}</div>}
            {!node.rows?.length && node.subtitle && <div className="node-subtitle">{node.subtitle}</div>}
            {node.storyText!==undefined&&<div className="story-node-text">{node.storyText||'填写台词'}</div>}
            {node.outlets?.map(port=><div key={port.id} className="story-port-row" style={{height:outletHeight}}><span>{port.label}</span>{outputPort(node,port)}</div>)}
            {node.footer && <div className="node-footer">{node.footer}</div>}
            {node.id !== '$start' && <button className="node-port input" title={dialogueMap?'将剧情出口连到这里':'连接任务前置'} aria-label={node.title + '：输入'} disabled={readOnly}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); if (pending) pickNode(node); }} />}
            {node.id !== '$end' && !node.terminal && !node.outlets?.length && outputPort(node)}
          </article>
        ))}
      </div>
      <div className="canvas-bottom graph-bottom">
        <span className="help-line">{dialogueMap?'拖动出口连接后续 · 中键平移 · 滚轮缩放':'拖动节点 · 端口连线 · 中键平移 · 滚轮缩放 · Esc 取消 · 实线为必需前置，虚线不阻塞后继'}</span>
        <div className="controls" onPointerDown={(event) => event.stopPropagation()}>
          <button className="icon-button" aria-label="缩小" onClick={() => zoom(1 / 1.15)}><Icon name="minus" /></button>
          <button className="zoom" title="恢复 100%" onClick={() => zoom(1 / view.scale)}>{Math.round(view.scale * 100)}%</button>
          <button className="icon-button" aria-label="放大" onClick={() => zoom(1.15)}><Icon name="plus" /></button>
          <button className="icon-button" title="适应画布 F" aria-label="适应画布" onClick={()=>fit()}><Icon name="focus" /></button>
        </div>
      </div>
      {edgeMenu && menuEdge && <div className="context-menu" role="menu" style={{ left: edgeMenu.x, top: edgeMenu.y }}>
        <button onClick={() => { onDeleteEdge(edgeMenu.id); setEdgeMenu(null); onSelect(null); }}><Icon name="trash" />{menuEdge.removalLabel || '删除连线'}</button>
        <button onClick={() => setEdgeMenu(null)}>取消</button>
      </div>}
    </div>
  );
}
