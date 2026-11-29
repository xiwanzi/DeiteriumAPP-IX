/** Local working-copy history. Saving does not clear it; changing dungeons does. */
export class DocumentHistory<T> {
  current: T | null = null;
  private past: T[] = [];
  private sizes:number[]=[];
  private retained=0;
  private serialized='';
  private lastGroup:unknown;
  private future: T[] = [];
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  reset(value: T | null) {
    this.current = value;
    this.sizes=[];this.retained=0;this.serialized=JSON.stringify(value);this.lastGroup=undefined;
    this.past = [];
    this.future = [];
  }
  update(mutator: (value: T) => void, group?:unknown) {
    if (this.current === null) return false;
    const next = structuredClone(this.current);
    mutator(next);
    const encoded=JSON.stringify(next);
    if(encoded===this.serialized)return false;
    if(group===undefined || group!==this.lastGroup || !this.past.length){
      const size=this.serialized.length*2;
      this.past.push(this.current);this.sizes.push(size);this.retained+=size;
      while(this.past.length>50 || this.retained>32*1024*1024){this.past.shift();this.retained-=this.sizes.shift()!;}
    }
    this.lastGroup=group;this.serialized=encoded;
    this.current = next;
    this.future = [];
    return true;
  }
  undo() {
    if (!this.canUndo || this.current === null) return false;
    this.future.push(this.current);
    this.current = this.past.pop()!;
    this.retained-=this.sizes.pop()!;this.serialized=JSON.stringify(this.current);this.lastGroup=undefined;
    return true;
  }
  redo() {
    if (!this.canRedo || this.current === null) return false;
    this.past.push(this.current);
    const size=this.serialized.length*2;this.retained+=size;this.sizes.push(size);
    this.current = this.future.pop()!;this.serialized=JSON.stringify(this.current);this.lastGroup=undefined;
    return true;
  }
}
