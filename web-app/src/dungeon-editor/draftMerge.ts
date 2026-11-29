export interface DraftConflict {
  path: string;
  mine: unknown;
  remote: unknown
}
/** Ordered lists are indivisible so a merge cannot silently change execution order. */
export function mergeDraft<T>(base: T, local: T, remote: T, choices: Record < string, 'local' | 'remote' >= {}) {
  const conflicts: DraftConflict[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const record = (v: unknown): v is Record<string, unknown >=>v != null && typeof v === 'object' && !Array.isArray(v);
  function merge(a: unknown, b: unknown, c: unknown, path: string): unknown {
    if (same(b, c) || same(a, c)) return b;
    if (same(a, b)) return c;
    if (record(a) && record(b) && record(c)) {
      const result: Record < string, unknown >= Object.create(null);
      for (const key of new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])) {
        const part = key.replaceAll('~', '~0').replaceAll('/', '~1');
        const value = merge(a[key], b[key], c[key], path + '/' + part);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    conflicts.push({path, mine: b, remote: c});
    return choices[path] === 'remote' ? c : b;
  }
  return {value: merge(base, local, remote, '') as T, conflicts};
}
