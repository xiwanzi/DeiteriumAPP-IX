// One camera at a time. Five-frame display windows are independent of
// five-, ten- or twenty-frame IDR intervals. The page keeps two windows.
const pageSize=20,indexBytes=65536,maxFile=192*1024*1024,windowSize=5;
const historyBytes=10*1024*1024;
const pages=new Map();
// On a fast reverse pass through a long full-HD shot, decoding the last
// window of a GOP also produces the preceding frames. Reuse this prefix
// once instead of decoding it again for each backwards step.
const prefix=new Map();
let reusePrefix=false,firstKept=-1,releaseTimer;
function releasePrefix(){
  firstKept=-1;
  for(const frame of prefix.values())frame.close();
  prefix.clear();
}
function restorePrefix(next){
  const filled=new Map();
  clearTimeout(releaseTimer);
  firstKept=next[1]===next[0]-windowSize?frames[next[1]].key:-1;
  for(const [i,frame] of prefix){
    const block=i-i%windowSize;
    if(next.includes(block)){
      prefix.delete(i);
      filled.set(block,(filled.get(block)||0)+1);
      self.postMessage({i,frame},[frame]);
    }else if(firstKept<0||i<firstKept||i>=next[1]){
      prefix.delete(i);
      frame.close();
    }
  }
  if(firstKept>=0)releaseTimer=setTimeout(releasePrefix,250);
  return filled;
}
let input=[], frames, decoder, wanted=[], failed=false, lastSent=-1, kept=0;
let source,version,whole;
function abandon(){
  if(failed)return;
  failed=true;
  for(const page of pages.values())page.controller.abort();
  pages.clear();
  clearTimeout(releaseTimer);
  releasePrefix();
  try{decoder?.close()}catch{}
  self.postMessage({failed:true});
}
async function range(start,end,signal){
  const headers={Range:'bytes='+start+'-'+(end-1)};
  if(version)headers['If-Range']=version;
  const r=await fetch(source,{mode:'same-origin',cache:'no-store',credentials:'omit',headers,signal});
  const size=Number(r.headers.get('Content-Length'));
  if(size<1||size>maxFile)throw Error();
  if(r.status===200&&!start){
    // A simple static server might ignore the initial Range header.
    whole={start:0,bytes:new Uint8Array(await r.arrayBuffer())};
    if(whole.bytes.length!==size)throw Error();
    return [whole.bytes.buffer,size];
  }
  const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range'));
  if(r.status!==206||!m||+m[1]!==start||+m[2]+1!==end||size!==end-start||
      +m[3]<end||+m[3]>maxFile)throw Error();
  const tag=r.headers.get('ETag');
  if(version&&tag!==version)throw Error();
  if(!start&&tag?.startsWith('"'))version=tag;
  const data=await r.arrayBuffer();
  if(data.byteLength!==size)throw Error();
  return [data,+m[3]];
}
function trimHistory(){
  const center=wanted[0]-wanted[0]%pageSize;
  for(const [start,page] of pages){
    if(kept<=historyBytes)break;
    if(!page.bytes||Math.abs(start-center)<=pageSize)continue;
    kept-=page.bytes.byteLength;
    pages.delete(start);
  }
}
function pageAt(i){
  if(whole)return whole;
  const first=i-i%pageSize;
  const cached=pages.get(first);
  if(cached){
    pages.delete(first);
    pages.set(first,cached);
    return cached;
  }
  const {start}=frames[first],end=frames[Math.min(first+pageSize,frames.length)-1].end;
  const controller=new AbortController(),page={start,controller};
  pages.set(first,page);
  range(start,end,controller.signal).then(([data])=>{
    if(failed||controller.signal.aborted)return;
    page.bytes=new Uint8Array(data);
    kept+=page.bytes.byteLength;
    trimHistory();
    issue();
  }).catch(()=>{if(!controller.signal.aborted)abandon()});
  return page;
}
function issue(){
  if(!decoder||failed)return;
  try{
    while(input.length&&decoder.decodeQueueSize<4){
      const job=input[0];
      // A scroll jump may skip a display window within a single GOP.
      // Continue that same decode chain if its prefix is already submitted.
      if(lastSent>=job.cursor&&lastSent<job.window)job.cursor=lastSent+1;
      const i=job.cursor,sample=frames[i],page=pageAt(i);
      if(!page.bytes)return;
      if(++job.cursor===job.end)input.shift();
      const data=page.bytes.subarray(sample.start-page.start,sample.end-page.start);
      decoder.decode(new EncodedVideoChunk({type:i===sample.key?'key':'delta',
        timestamp:Math.round(i*1e6/48),data}));
      lastSent=i;
    }
  }catch{abandon()}
}
function plan(next){
  if(!frames||failed)return;
  const restored=reusePrefix?restorePrefix(next):null;
  input=input.filter(job=>next.includes(job.window));
  const center=next[0]-next[0]%pageSize;
  for(const [start,page] of pages){
    if(!page.bytes&&Math.abs(start-center)>pageSize){
      page.controller.abort();
      pages.delete(start);
    }
  }
  for(const window of next){
    if(wanted.includes(window)||restored?.get(window)===windowSize)continue;
    input.push({window,cursor:frames[window].key,end:Math.min(window+windowSize,frames.length)});
  }
  // A backwards jump can request two fresh windows in one GOP. Decode
  // their shared prefix once, forwarding both windows to the same cache.
  if(input.length===2&&input[1].end===input[0].window&&
     input[0].cursor===input[1].cursor&&lastSent!==input[0].window-1)input.reverse();
  wanted=next;
  issue();
  // Fetch the next compressed block just before an edge. The hardware
  // decoder can then continue across that edge without waiting for I/O.
  const ahead=next[1]*2-next[0];
  if(!failed&&ahead>=0&&ahead<frames.length)pageAt(ahead);
}
async function init(url,limit){
  source=url;
  const [header,size]=await range(0,indexBytes);
  const {samples,config}=readReel(header,size);
  if(samples.length!==limit||![5,10,pageSize].some(span=>samples.every(({key},i)=>key===i-i%span)))throw Error();
  if(!(await VideoDecoder.isConfigSupported(config)).supported)throw Error();
  frames=samples;
  // At most 15 extra worker frames on desktop during reverse motion.
  reusePrefix=config.codedWidth>=1920&&limit>=20*48&&(self.navigator.deviceMemory||4)>=8;
  decoder=new VideoDecoder({
    output:frame=>{
      const i=Math.round(frame.timestamp*48/1e6);
      if(firstKept>=0&&i>=firstKept&&i<wanted[1]){
        prefix.get(i)?.close();
        prefix.set(i,frame);
      }else if(!wanted.includes(i-i%windowSize))frame.close();
      else self.postMessage({i,frame},[frame]);
      issue();
    },error:abandon
  });
  decoder.ondequeue=issue;
  decoder.configure(config);
  self.postMessage({ready:true});
}
self.onmessage=e=>{
  if(e.data.url)init(e.data.url,e.data.limit).catch(abandon);
  else plan(e.data.groups);
};
