export const states = {
  OPEN: "可进入", CLOSED: "暂未开放", OFFLINE: "维护中", FULL: "已满", HIDDEN: "隐藏"
};
export const status = p => p.image ? p.state : "MISSING";
export const caption = p => p.subtitle.trim() || (p.group === "PLAYER" ? "建造者 · " + p.author.trim() : "公共地点");
export function matches(p, tab, query, group) {
  const match = tab === "ALL" || (tab === "PAUSED" ? ["OFFLINE", "CLOSED", "FULL"].includes(status(p)) : status(p) === tab);
  return match && (!group || p.group === group) &&
    [p.id, p.name, p.author, caption(p)].join(" ").toLowerCase().includes(query.trim().toLowerCase());
}
export function labels({revision, name, author, subtitle, group, state, order}) {
  return {revision, name: name.trim(), author: author.trim(), subtitle: subtitle.trim(), group, state, order: Number(order)};
}
export function ordered(items) {
  return [...items].sort((a,b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export function validDraft(p, storage) {
  const order = Number(p.order);
  return Boolean(p.name.trim() && (p.group !== "PLAYER" || p.author.trim()) &&
    (p.image || p.state === "HIDDEN") && (storage || p.state !== "OPEN") &&
    String(p.order).trim() && Number.isInteger(order) && order >= 0 && order <= 9999);
}
// A selection refers to a particular revision. Never apply an old selection to a newly recorded pose.
export function plan(items, selected, drafts, state) {
  const rows = [], skipped = [];
  for (const p of items) {
    if (!selected.has(p.id)) continue;
    if (drafts.has(p.id) || selected.get(p.id) !== p.revision || !p.image || p.state === state) skipped.push(p);
    else rows.push({...p, state});
  }
  return {rows, skipped};
}
export async function publish(rows, write) {
  const saved = [], failed = [];
  for (const p of rows) {
    try {
      await write(p.id, labels(p));
      saved.push(p.id);
    } catch (e) {
      failed.push({id:p.id, name:p.name, message:e.message});
    }
  }
  return {saved, failed};
}

// A disconnected upload can still commit. Reconcile with a read, never an
// automatic second write. Explicit retries retain the original revision.
export async function saveTravelImage(client,path,point,file) {
  const url=path+"/"+point.id+"/image?revision="+point.revision;
  try {
    const {data}=await client.request(url,{method:"PUT",body:file,signal:AbortSignal.timeout(60000)});
    return data;
  } catch(error) {
    if(error.status>=400&&error.status<500&&error.status!==409)throw error;
    try {
      const {data}=await client.request(path);
      const latest=data.items.find(p=>p.id===point.id);
      if(latest?.revision>point.revision&&latest.image){
        const sum=await globalThis.crypto.subtle.digest("SHA-256",await file.arrayBuffer());
        const hash=Array.from(new Uint8Array(sum),x=>x.toString(16).padStart(2,"0")).join("");
        if(hash===latest.image)return latest;
      }
    }catch{/* Keep the original error and file if reconciliation was unavailable. */}
    throw error;
  }
}
