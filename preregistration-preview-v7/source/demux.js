// ISO-BMFF sample index for our local, constant-rate, no B-frame tracks.
// All other media, including downloaded assets, goes to the native video tag.
function readReel(buffer,length=buffer.byteLength){
  const data=new DataView(buffer);
  const u32=i=>data.getUint32(i);
  const type=i=>String.fromCharCode(...new Uint8Array(buffer,i,4));
  const boxes=({start,end})=>{
    const list=[];
    for(let n=start;n+8<=end;){
      const size=u32(n);
      if(size<8||n+size>end)throw Error('MP4 box range');
      list.push({type:type(n+4),start:n+8,end:n+size});
      n+=size;
    }
    return list;
  };
  const child=(node,t)=>boxes(node).find(b=>b.type===t);
  // faststart places the index before the (possibly very large) mdat.
  let movie;
  for(let i=0;i+8<=buffer.byteLength;){
    const size=u32(i);
    if(size<8||i+size>buffer.byteLength)throw Error('Incomplete movie index');
    if(type(i+4)==='moov'){movie={start:i+8,end:i+size};break}
    i+=size;
  }
  if(!movie)throw Error('No movie index');
  const track=boxes(movie).filter(x=>x.type==='trak').map(x=>child(x,'mdia')).find(x=>type(child(x,'hdlr').start+8)==='vide');
  const table=child(child(track,'minf'),'stbl');
  const sd=child(table,'stsd');
  if(child(table,'ctts')||type(sd.start+12)!=='avc1')throw Error('Expected seekable AVC');
  const w=data.getUint16(sd.start+40),h=data.getUint16(sd.start+42);
  const avc=child({start:sd.start+94,end:sd.end},'avcC');
  const desc=new Uint8Array(buffer,avc.start,avc.end-avc.start);
  const codec='avc1.'+Array.from(desc.slice(1,4),n=>n.toString(16).padStart(2,'0')).join('');
  const config={codec,description:desc,codedWidth:w,codedHeight:h,optimizeForLatency:true};
  const stsz=child(table,'stsz').start;
  const count=u32(stsz+8);
  const chunks=child(table,'stco').start,mapping=child(table,'stsc').start,keys=child(table,'stss')?.start;
  const formats=['1920x1080','1008x1792','1080x1920','900x1600','1600x900',
    '1152x648','648x1152','1280x720','720x1280'];
  if(count>1440||count<1||!formats.includes(w+'x'+h))throw Error('Unexpected reel size');
  const samples=[];
  let row=0,group=0,key=0;
  for(let j=1;j<=u32(chunks+4);j++){
    let offset=u32(chunks+4+j*4);
    if(row+1<u32(mapping+4)&&j>=u32(mapping+8+(row+1)*12))row++;
    const qty=u32(mapping+12+row*12);
    for(let k=0;k<qty;k++){
      const index=samples.length;
      const bytes=u32(stsz+4)||u32(stsz+12+4*index);
      if(!keys||(group<u32(keys+4)&&u32(keys+8+4*group)===index+1)){key=index;group++}
      if(index-key>=20||index>=count)throw Error('Unexpected reel cadence');
      if(!bytes||offset+bytes>length||offset<movie.end||offset<(samples.at(-1)?.end||0))throw Error('Invalid sample offset');
      samples.push({start:offset,end:offset+bytes,key});
      offset+=bytes;
    }
  }
  if(samples.length!==count)throw Error('Short reel');
  return {samples,config};
}
