import {useEffect, useRef, useState} from 'react';
import {api, ApiError, type GameReview} from './api';
import type {DungeonDraft, TemplateContent} from './types';

export function useDungeonReview(draft: DungeonDraft|null, content: TemplateContent|null) {
  const [result, setResult] = useState<GameReview|null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const lastTicket = useRef<GameReview|null>(null);
  const source =
      useRef<{id: string; revision: number; scene?: string | null; stored: boolean; content: TemplateContent}|null>(
          null);
  const valid = source.current && source.current.id === draft?.id && source.current.content === content &&
      source.current.revision === draft.draftRevision && source.current.scene === draft.sceneSha256;
  useEffect(() => () => {
    sequence.current++;
  }, []);
  async function run(base: DungeonDraft, snapshot: TemplateContent, stored = false) {
    const version = ++sequence.current;
    const prior = source.current, ticket = lastTicket.current;
    const resume = prior?.id === base.id && prior.revision === base.draftRevision &&
        prior.scene === base.sceneSha256 && prior.content === snapshot && prior.stored === stored &&
        ticket?.targets.some(node => !ticket.results[node]);
    if (!resume) lastTicket.current = null;
    source.current = {id: base.id, revision: base.draftRevision, scene: base.sceneSha256, stored, content: snapshot};
    setPending(true);
    setResult(null);
    setError('');
    try {
      const start = () => api.review(base.id, base.draftRevision, stored ? null : snapshot);
      let next = resume && ticket ? await api.reviewStatus(base.id,ticket.id).catch(reason=>{if(reason instanceof ApiError && reason.status===404)return start();throw reason;}) : await start();
      const until = Date.now() + 15000;
      while (version === sequence.current) {
        setResult(next);
        lastTicket.current = next;
        if (next.targets.every(node => next.results[node]) || Date.now() >= until) return next;
        await new Promise(resolve => setTimeout(resolve, 500));
        if (version === sequence.current) next = await api.reviewStatus(base.id, next.id);
      }
      throw new Error('已切换预检版本');
    } catch (reason) {
      if (version === sequence.current) setError(reason instanceof Error ? reason.message : String(reason));
      throw reason;
    } finally {
      if (version === sequence.current) setPending(false);
    }
  }
  return {run, result: valid ? result : null, pending: Boolean(valid && pending), error: valid ? error : ''};
}
