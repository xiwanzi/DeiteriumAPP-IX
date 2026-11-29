import { useEffect, useState } from 'react';
import { api, type ItemPreview } from './api';
import { sessionScope } from './editorSession';
import type { RewardStack } from './types';

export function stackKey({ itemId, stackData }: RewardStack) {
  return JSON.stringify([itemId, stackData ?? '']);
}

// Only previews for rows that were displayed. A preview never changes the saved stack.
const cache = new Map<string, ItemPreview>();
const MAX_CACHE = 256;

export function useRewardItemPreviews(stacks: RewardStack[]) {
  const keys = JSON.stringify([...new Set(stacks.filter(stack => stack.itemId).map(stackKey))]);
  const scope = sessionScope();
  const [loaded, setLoaded] = useState<{ scope: string; values: Map<string, ItemPreview> }>();
  useEffect(() => {
    let cancelled = false;
    const requested: string[] = JSON.parse(keys);
    const values = new Map<string, ItemPreview>();
    const pending: { key: string; stack: RewardStack }[] = [];
    for (const key of requested) {
      const preview = cache.get(scope + key);
      if (preview) {
        values.set(key, preview);
      } else {
        const [itemId, stackData] = JSON.parse(key) as [string, string];
        if (itemId.length <= 256 && stackData.length <= 65_536) pending.push({ key, stack: { itemId, stackData } });
      }
    }
    setLoaded({ scope, values: new Map(values) });
    void (async () => {
      let offset = 0;
      while (offset < pending.length && !cancelled) {
        const batch: typeof pending = [];
        let size = 0;
        while (offset < pending.length && batch.length < 12) {
          const next = pending[offset];
          if (size + next.stack.stackData.length > 262_144) break;
          batch.push(next);
          size += next.stack.stackData.length;
          offset++;
        }
        const previews = await api.itemPreviews(batch.map(({ stack }) => stack));
        if (cancelled) return;
        batch.forEach(({ key }, index) => {
          const preview = previews[index];
          if (!preview) return;
          values.set(key, preview);
          cache.set(scope + key, preview);
        });
        while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
        setLoaded({ scope, values: new Map(values) });
      }
    })().catch(() => { /* The raw saved stack remains inspectable when previews are unavailable. */ });
    return () => { cancelled = true; };
  }, [keys, scope]);
  return (stack: RewardStack) => {
    const key = stackKey(stack);
    return (loaded?.scope === scope ? loaded.values.get(key) : undefined) ?? cache.get(scope + key);
  };
}
