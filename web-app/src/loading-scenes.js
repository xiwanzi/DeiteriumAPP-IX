export const scenes = {
  global:"通用默认", pve_enter:"PVE · 进入", pve_zone:"PVE · 战区空投", pve_wave:"PVE · 波次挑战", pve_return:"PVE · 返回",
  resource_enter:"资源世界 · 进入", resource_return:"资源世界 · 返回"
};
export const endpoint="/api/v1/admin/travel/loading";
export function validScene(key) {
  return /^[a-z][a-z0-9_-]{0,31}$/.test(key)&&!(key in Object.prototype);
}
export function emptyScene(){return {images:[],tips:[]};}
export function previewScene(doc,key,at=null){
  const base={...emptyScene(),mode:"random",art:{},fromImages:"",fromTips:""};
  const row=doc[key]||emptyScene(),mode=row.mode||"random";
  const active=r=>at===null||!r?.disabled&&(!r?.starts||r.starts<=at)&&(!r?.ends||r.ends>at);
  const art=row.art||{},images=row.images.filter(h=>active(art[h]));
  const tips=row.tips.filter(t=>active(t)&&(mode!=="paired"||at===null||images.includes(t.image)));
  const parent=key==="global"?base:previewScene(doc,["pve_zone","pve_wave"].includes(key)?"pve_enter":"global",at);
  if(!images.length&&!tips.length)return parent;
  const fallback=mode==="paired"||parent.mode==="paired"?base:parent;
  return {images:images.length?images:fallback.images,tips:tips.length?tips:fallback.tips,
    art:images.length?art:fallback.art,mode,
    fromImages:images.length?key:fallback.fromImages,fromTips:tips.length?key:fallback.fromTips};
}
export function resolve(doc,key){
  const {images,tips}=previewScene(doc,key);return {images,tips};
}
export function imagesOf(doc){return new Set(Object.values(doc).flatMap(x=>x.images));}
export function combine(current,photos) {
  const seen=new Set(current);
  for(const p of photos)seen.add(p);
  return [...seen];
}
export function validate(doc){
  if(Object.values(doc).reduce((n,s)=>n+s.images.length+s.tips.length,0)>4096)return "同一版最多 4096 项图文引用。";
  if(Object.keys(doc).length>24)return "最多可以设置 24 个场景。";
  if(imagesOf(doc).size>512)return "全部场景最多使用 512 张不同的图片。选择已有图片可以共享名额。";
  for(const [key,value] of Object.entries(doc)){
    const label=scenes[key]||key;
    const validRule=r=>(!r.ends||!r.starts||r.starts<r.ends)&&(!r.weight||Number.isInteger(r.weight)&&r.weight>=1&&r.weight<=100);
    if(Object.values(value.art||{}).some(x=>!validRule(x)))return label+"背景时间或权重无效。";
    if(!validScene(key))return "场景编号格式不正确。";
    if(value.images.length>512||value.tips.length>2048)return label+"最多配置 512 张图和 2048 组提示。";
    for(const [i,t] of value.tips.entries()){
      const where=label+" · 提示 "+(i+1);
      if(!validRule(t))return where+" 的时段或权重无效。";
      if(value.mode==="paired"&&!value.images.includes(t.image))return where+" 需选择本场景的一张图片。";
      if(value.mode==="category"&&!t.category?.trim())return where+" 需填写分类。";
      if(!t.title.trim()||[...t.title.trim()].length>18||t.title.includes("*"))return where+" 需要 1 至 18 字的标题，标题里不能包含星号。";
      if(!t.lines[0]?.trim())return where+" 需要填写第一行。";
      for(const text of t.lines){
        if(!text.trim())continue;
        if([...text.trim()].length>36||!text.replaceAll("*","").trim()||text.includes("**")||(text.match(/\*/g)||[]).length%2)
          return where+" 每行最多 36 字，高亮星号需成对使用。";
      }
    }
  }
  return "";
}
export function payload(doc,revision){
  const data={};
  for(const [key,v] of Object.entries(doc)){
    if(!v.images.length&&!v.tips.length&&Object.hasOwn(scenes,key))continue;
    const row={images:v.images,tips:v.tips.map(t=>{
      const item={...t,title:t.title.trim(),lines:t.lines.map(l=>l.trim()).filter(Boolean)};
      if(item.category)item.category=item.category.trim();
      if(v.mode!=="paired")delete item.image;
      return item;
    })};
    if(v.mode)row.mode=v.mode;
    if(v.art)row.art=Object.fromEntries(v.images.filter(h=>v.art[h]).map(h=>[h,{...v.art[h],category:(v.art[h].category||"").trim()}]));
    data[key]=row;
  }
  return {revision,scenes:data};
}

export function countTips(doc){
  return Object.values(doc).reduce((total,s)=>total+s.tips.length,0);
}
export function sourceOf(doc,key,field,at=null){
  const p=previewScene(doc,key,at),source=field==="tips"?p.fromTips:p.fromImages;
  return !source?"未配置":source===key?"当前场景":scenes[source]||source;
}
// Only prepare an unpublished draft. No write is attempted until all files validate.
export async function readArchive(fileList){
  const files=new Map(fileList.map(f=>[f.name,f]));
  if(files.size!==fileList.length)throw new Error("包含同名文件，请重新选择。");
  for(const name of ["images.json","scenes.json"]){
    if(!files.get(name)||files.get(name).size>96*1024)throw new Error("需同时选择两份清单和对应的图片文件。");
  }
  const doc=JSON.parse(await files.get("scenes.json").text());
  const images=JSON.parse(await files.get("images.json").text());
  const data=doc?.scenes;
  if(!data||typeof data!=="object"||Array.isArray(data)||!Object.keys(data).length||doc.revision!==0)
    throw new Error("仅接受初始场景清单。");
  for(const [key,v] of Object.entries(data)){
    if(!validScene(key)||!Array.isArray(v?.images)||!Array.isArray(v?.tips)||
       v.tips.some(t=>typeof t?.title!=="string"||!Array.isArray(t.lines)||t.lines.length>2||t.lines.some(s=>typeof s!=="string"))||
       new Set(v.images).size!==v.images.length)throw new Error("场景格式错误。");
  }
  const reason=validate(data);if(reason)throw new Error(reason);
  const expected=imagesOf(data);
  if(Object.keys(images).length!==expected.size)throw new Error("图片清单与场景引用数量不一致。");
  const ready=[];
  for(const hash of expected){
    const f=files.get(images[hash]);
    if(!/^[0-9a-f]{64}$/.test(hash)||!f?.size||f.size>8388608||!["image/jpeg","image/png","image/webp"].includes(f.type))
      throw new Error("缺少图片或图片格式错误。");
    const real=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await f.arrayBuffer()))].map(b=>b.toString(16).padStart(2,"0")).join("");
    if(hash!==real)throw new Error("有图片与原始摘要不符，未导入。");
    ready.push([hash,f]);
  }
  return {data,ready};
}

export function readTips(text){
 const tips=[],errors=[];
 text.split(/\r?\n/).forEach((line,index)=>{
   if(!line.trim())return;
   const cells=line.split(line.includes("\t")?"\t":"|").map(t=>t.trim());
   const [title,one,two,category]=cells;
   const row={title,lines:[one,two].filter(Boolean),category:category||""};
   const error=cells.length>4||!one||[...row.category].length>24?"需要标题、第一行、可选第二行和分类":validate({global:{images:[],tips:[row]}});
   if(error)errors.push("第 "+(index+1)+" 行　"+error);else tips.push(row);
 });
 return {tips,errors};
}
