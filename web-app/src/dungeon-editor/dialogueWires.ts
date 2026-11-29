type Point={x:number;y:number};
export type NodeBox={id?:string;x:number;y:number;width:number;height:number};

function rounded(points:Point[]) {
  let path='M '+points[0].x+' '+points[0].y;
  for(let i=1;i<points.length-1;i++){
    const prev=points[i-1],p=points[i],next=points[i+1];
    const before=Math.hypot(prev.x-p.x,prev.y-p.y),after=Math.hypot(next.x-p.x,next.y-p.y);
    if(!before||!after)continue;
    const r=Math.min(8,before/2,after/2);
    path+=' L '+(p.x+(prev.x-p.x)*r/before)+' '+(p.y+(prev.y-p.y)*r/before);
    path+=' Q '+p.x+' '+p.y+' '+(p.x+(next.x-p.x)*r/after)+' '+(p.y+(next.y-p.y)*r/after);
  }
  const end=points[points.length-1];return path+' L '+end.x+' '+end.y;
}

function bezierClear(p0:Point,c1:Point,c2:Point,p3:Point,boxes:NodeBox[]):boolean {
  if(!boxes.length)return true;
  const minX=Math.min(p0.x,c1.x,c2.x,p3.x)-12,maxX=Math.max(p0.x,c1.x,c2.x,p3.x)+12;
  const minY=Math.min(p0.y,c1.y,c2.y,p3.y)-12,maxY=Math.max(p0.y,c1.y,c2.y,p3.y)+12;
  const near=boxes.filter(r=>r.x+r.width>=minX&&r.x<=maxX&&r.y+r.height>=minY&&r.y<=maxY);
  if(!near.length)return true;
  const steps=Math.max(12,Math.min(120,Math.ceil((Math.abs(p3.x-p0.x)+Math.abs(p3.y-p0.y))/18)));
  for(let i=1;i<steps;i++){
    const t=i/steps,s=1-t;
    const x=s*s*s*p0.x+3*s*s*t*c1.x+3*s*t*t*c2.x+t*t*t*p3.x;
    const y=s*s*s*p0.y+3*s*s*t*c1.y+3*s*t*t*c2.y+t*t*t*p3.y;
    if(near.some(r=>x>=r.x-6&&x<=r.x+r.width+6&&y>=r.y-6&&y<=r.y+r.height+6))return false;
  }
  return true;
}

function segCrosses(x1:number,y1:number,x2:number,y2:number,r:NodeBox) {
  return Math.max(x1,x2)>r.x-6&&Math.min(x1,x2)<r.x+r.width+6&&Math.max(y1,y2)>r.y-6&&Math.min(y1,y2)<r.y+r.height+6;
}

type Side = 'left' | 'right';
const START_OFFSET = 6;
const END_OFFSET = 8;

function portPoint(box: NodeBox, side: Side, offset: number): Point {
  return {
    x: side === 'right' ? box.x + box.width + offset : box.x - offset,
    y: box.y + box.height / 2,
  };
}

function preferFromSide(from: NodeBox, to: NodeBox, incomingBoxes: NodeBox[]): Side {
  const fcx = from.x + from.width / 2;
  const tcx = to.x + to.width / 2;
  let leftIn = 0, rightIn = 0;
  for (const b of incomingBoxes) {
    const cx = b.x + b.width / 2;
    if (cx < fcx - 24) leftIn++;
    else if (cx > fcx + 24) rightIn++;
  }
  if (leftIn > rightIn) return 'right';
  if (rightIn > leftIn) return 'left';
  return tcx >= fcx ? 'right' : 'left';
}

function preferToSide(from: NodeBox, to: NodeBox, outgoingBoxes: NodeBox[]): Side {
  const fcx = from.x + from.width / 2;
  const tcx = to.x + to.width / 2;
  let leftOut = 0, rightOut = 0;
  for (const b of outgoingBoxes) {
    const cx = b.x + b.width / 2;
    if (cx < tcx - 24) leftOut++;
    else if (cx > tcx + 24) rightOut++;
  }
  if (leftOut > rightOut) return 'right';
  if (rightOut > leftOut) return 'left';
  return tcx >= fcx ? 'left' : 'right';
}

/** Smooth C1-continuous dual-Bézier detour through a horizontal lane between rows (no sharp corners). */
function smoothLaneCurve(a: Point, b: Point, outA: number, outB: number, laneY: number): { path: string; label: { x: number; y: number } } {
  const midX = (a.x + b.x) / 2;
  const ax = a.x + outA;
  const bx = b.x + outB;
  const path = `M ${a.x} ${a.y} C ${ax} ${a.y}, ${ax} ${laneY}, ${midX} ${laneY} C ${bx} ${laneY}, ${bx} ${b.y}, ${b.x} ${b.y}`;
  return { path, label: { x: midX, y: laneY - 10 } };
}

function pickClearLane(a: Point, b: Point, from: NodeBox, to: NodeBox, obstacles: NodeBox[]): number {
  const minX = Math.min(a.x, b.x) - 48;
  const maxX = Math.max(a.x, b.x) + 48;
  const span = [...obstacles, from, to].filter(r => r.x + r.width >= minX && r.x <= maxX);
  const candidates: number[] = [];
  // Prefer the natural horizontal corridor directly between from and to when on different rows
  if (to.y >= from.y + from.height + 12) {
    candidates.push((from.y + from.height + to.y) / 2);
  } else if (from.y >= to.y + to.height + 12) {
    candidates.push((to.y + to.height + from.y) / 2);
  }
  for (const r of span) {
    candidates.push(r.y - 24, r.y + r.height + 24);
  }
  const mid = (a.y + b.y) / 2;
  candidates.sort((u, v) => (Math.abs(a.y - u) + Math.abs(b.y - u) + Math.abs(mid - u) * 0.05) - (Math.abs(a.y - v) + Math.abs(b.y - v) + Math.abs(mid - v) * 0.05));
  const best = candidates.find(y => !span.some(r => y >= r.y - 10 && y <= r.y + r.height + 10));
  return best ?? Math.max(...span.map(r => r.y + r.height)) + 28;
}

/**
 * Smooth node-graph wire router: attaches to left/right node ports with fluid Bézier curves,
 * compact balanced arcs on serpentine turns, and smooth lane splines around obstacles.
 */
export function taskWire(
  from: NodeBox,
  to: NodeBox,
  obstacles: NodeBox[],
  incomingToFrom: NodeBox[] = [],
  outgoingFromTo: NodeBox[] = []
): { path: string; label: { x: number; y: number } } {
  const fcy = from.y + from.height / 2;
  const tcy = to.y + to.height / 2;
  const sameRowBand = Math.abs(tcy - fcy) < Math.max(from.height, to.height) * 0.9;

  let fromSide: Side;
  let toSide: Side;

  if (to.x >= from.x + from.width - 12 && sameRowBand) {
    fromSide = 'right';
    toSide = 'left';
  } else if (from.x >= to.x + to.width - 12 && sameRowBand) {
    fromSide = 'left';
    toSide = 'right';
  } else if (to.x >= from.x + from.width + 24) {
    fromSide = 'right';
    toSide = 'left';
  } else if (from.x >= to.x + to.width + 24) {
    fromSide = 'left';
    toSide = 'right';
  } else {
    fromSide = preferFromSide(from, to, incomingToFrom);
    toSide = preferToSide(from, to, outgoingFromTo);
  }

  const a = portPoint(from, fromSide, START_OFFSET);
  const b = portPoint(to, toSide, END_OFFSET);

  // Same-side smooth arc (serpentine row turn: right->right or left->left)
  if (fromSide === toSide) {
    const dir = fromSide === 'right' ? 1 : -1;
    const dy = b.y - a.y;
    const out = Math.min(62, Math.max(38, Math.abs(dy) * 0.22));
    const edgeX = dir > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x);
    const cx = edgeX + dir * out;
    const c1 = { x: cx, y: a.y + Math.sign(dy) * Math.min(14, Math.abs(dy) * 0.08) };
    const c2 = { x: cx, y: b.y - Math.sign(dy) * Math.min(14, Math.abs(dy) * 0.08) };
    if (bezierClear(a, c1, c2, b, obstacles)) {
      const midX = 0.125 * a.x + 0.75 * cx + 0.125 * b.x;
      return {
        path: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`,
        label: { x: midX, y: (a.y + b.y) / 2 - 10 },
      };
    }
    const marginObs = obstacles.filter(
      r => r.y + r.height >= Math.min(a.y, b.y) - 16 && r.y <= Math.max(a.y, b.y) + 16
    );
    const railX = dir > 0
      ? Math.max(edgeX + 46, ...marginObs.filter(r => r.x + r.width >= edgeX - 12).map(r => r.x + r.width + 30))
      : Math.min(edgeX - 46, ...marginObs.filter(r => r.x <= edgeX + 12).map(r => r.x - 30));
    const midY = (a.y + b.y) / 2;
    return {
      path: `M ${a.x} ${a.y} C ${railX} ${a.y}, ${railX} ${a.y}, ${railX} ${midY} C ${railX} ${b.y}, ${railX} ${b.y}, ${b.x} ${b.y}`,
      label: { x: railX, y: midY - 10 },
    };
  }

  // Forward Left -> Right smooth S-curve
  if (fromSide === 'right' && toSide === 'left') {
    if (b.x >= a.x - 6) {
      const bend = Math.min(120, Math.max(42, (b.x - a.x) * 0.48));
      const c1 = { x: a.x + bend, y: a.y };
      const c2 = { x: b.x - bend, y: b.y };
      if (bezierClear(a, c1, c2, b, obstacles)) {
        return {
          path: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`,
          label: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 10 },
        };
      }
    }
    const laneY = pickClearLane(a, b, from, to, obstacles);
    return smoothLaneCurve(a, b, 46, -46, laneY);
  }

  // Reverse Right -> Left smooth S-curve
  if (a.x >= b.x - 6) {
    const bend = Math.min(120, Math.max(42, (a.x - b.x) * 0.48));
    const c1 = { x: a.x - bend, y: a.y };
    const c2 = { x: b.x + bend, y: b.y };
    if (bezierClear(a, c1, c2, b, obstacles)) {
      return {
        path: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`,
        label: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 10 },
      };
    }
  }
  const laneY = pickClearLane(a, b, from, to, obstacles);
  return smoothLaneCurve(a, b, -46, 46, laneY);
}

function routeCorridor(a:Point,b:Point,outA:number,outB:number,obstacles:NodeBox[]):{path:string;label:{x:number;y:number}} {
  const sx=a.x+outA, ex=b.x+outB, mid=(a.y+b.y)/2;
  const span=obstacles.filter(r=>r.x+r.width>=Math.min(sx,ex)-24&&r.x<=Math.max(sx,ex)+24);
  const lanes=span.flatMap(r=>[r.y-18,r.y+r.height+18]);
  lanes.push(Math.min(a.y,b.y)-24,Math.max(a.y,b.y)+24);
  const cost=(y:number)=>Math.abs(a.y-y)+Math.abs(b.y-y)+Math.abs(mid-y)*0.01;
  lanes.sort((u,v)=>cost(u)-cost(v));
  const lane=lanes.find(y=>!span.some(r=>segCrosses(sx,a.y,sx,y,r)||segCrosses(sx,y,ex,y,r)||segCrosses(ex,y,ex,b.y,r)))
    ??Math.max(a.y,b.y,...span.map(r=>r.y+r.height))+24;
  return {
    path:rounded([a,{x:sx,y:a.y},{x:sx,y:lane},{x:ex,y:lane},{x:ex,y:b.y},b]),
    label:{x:(sx+ex)/2,y:lane-9}
  };
}

/** Normal neighbours use a Bézier. Longer forward links pass through an empty lane between cards. */
export function dialogueWire(a:Point,b:Point,boxes:NodeBox[]) {
  const bend=Math.max(55,Math.abs(b.x-a.x)*.45);
  const curve=`M ${a.x} ${a.y} C ${a.x+bend} ${a.y}, ${b.x-bend} ${b.y}, ${b.x} ${b.y}`;
  const span=boxes.filter(r=>r.x+r.width>=Math.min(a.x,b.x)-32&&r.x<=Math.max(a.x,b.x)+32);
  if(b.x>a.x){
    const steps=Math.max(12,Math.min(160,Math.ceil((Math.abs(b.x-a.x)+Math.abs(b.y-a.y))/16)));
    let clear=true;
    for(let i=1;i<steps&&clear;i++){
      const t=i/steps,s=1-t;
      const x=s*s*s*a.x+3*s*s*t*(a.x+bend)+3*s*t*t*(b.x-bend)+t*t*t*b.x;
      const y=s*s*s*a.y+3*s*s*t*a.y+3*s*t*t*b.y+t*t*t*b.y;
      clear=!span.some(r=>x>=r.x-8&&x<=r.x+r.width+8&&y>=r.y-8&&y<=r.y+r.height+8);
    }
    if(clear)return curve;
  }
  const sx=a.x+22,ex=b.x-22,mid=(a.y+b.y)/2;
  const lanes=span.flatMap(r=>[r.y-18,r.y+r.height+18]);
  lanes.push(Math.min(a.y,b.y)-24,Math.max(a.y,b.y)+24);
  const crosses=(x1:number,y1:number,x2:number,y2:number,r:NodeBox)=>
    Math.max(x1,x2)>r.x-8&&Math.min(x1,x2)<r.x+r.width+8&&Math.max(y1,y2)>r.y-8&&Math.min(y1,y2)<r.y+r.height+8;
  const cost=(y:number)=>Math.abs(a.y-y)+Math.abs(b.y-y)+Math.abs(mid-y)*.01;
  lanes.sort((u,v)=>cost(u)-cost(v));
  const lane=lanes.find(y=>!span.some(r=>crosses(sx,a.y,sx,y,r)||crosses(sx,y,ex,y,r)||crosses(ex,y,ex,b.y,r)))
    ??Math.max(a.y,b.y,...span.map(r=>r.y+r.height))+24;
  return rounded([a,{x:sx,y:a.y},{x:sx,y:lane},{x:ex,y:lane},{x:ex,y:b.y},b]);
}
