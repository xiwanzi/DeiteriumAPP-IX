import { SelectMenu } from './SelectMenu';
import { useEffect, useId, useRef, useState } from 'react';
import type { RewardEntry, RewardPrize, RewardStack } from '../types';
import type { ItemPreview } from '../api';
import { useRewardItemPreviews } from '../useRewardItemPreviews';
import { equalWeight, MAX_REWARD_ENTRIES, percent, rewardError, rewardMode } from '../rewards';
import { Icon } from './Icon';
import { RewardItemIcon, rewardItemName, rewardItemTitle } from './RewardItemPicker';
import { getDungeonEditorClient } from '../editorSession';
import SupplyItemPickerModal from '../../SupplyItemPickerModal.jsx';
import './rewardEditor.css';

const modes = { FIXED: '固定数量', RANGE: '随机数量', PROBABILITY: '概率奖励', POOL: '独立掉落池' };
const empty = (): RewardEntry => ({ mode: 'FIXED', itemId: '', stackData: '', minCount: 1, maxCount: 1, chance: 1 });
const weightFromPercent = (value: number) => {
  const units = value * 100;
  return Math.abs(units - Math.round(units)) < 1e-8 ? Math.round(units) : units;
};

export function RewardList({ entries, onChange }: { entries: RewardEntry[]; onChange: (entries: RewardEntry[]) => void }) {
  const [edit, setEdit] = useState<number>();
  const previewFor = useRewardItemPreviews(entries.filter(entry => entry.mode !== 'POOL'));
  const label = (entry: RewardEntry) => {
    switch (rewardMode(entry)) {
      case 'POOL': return `${entry.pool?.prizes.length ?? 0} 个奖项 · 每次抽取 1 项`;
      case 'PROBABILITY': return `×${entry.minCount}${entry.minCount !== entry.maxCount ? '–' + entry.maxCount : ''} · ${percent(entry.chance * 10_000)}%`;
      case 'RANGE': return `×${entry.minCount}–${entry.maxCount} · 随机数量`;
      default: return `×${entry.minCount} · 固定数量`;
    }
  };
  return <div className="reward-list">
    {entries.length === 0 && <p className="hint">还没有添加奖励。</p>}
    {entries.map((entry, index) => {
      const preview = previewFor(entry);
      return (
        <div className="reward-card" key={index}>
          {entry.mode === 'POOL' ? <Icon name="gift" /> : <RewardItemIcon stack={entry} preview={preview} />}
          <span className="reward-label" title={entry.mode === 'POOL' ? undefined : rewardItemTitle(entry, preview)}>
            <strong className="ellipsis">{entry.mode === 'POOL' ? entry.pool?.name || '掉落池' : rewardItemName(entry, preview)}</strong>
            <small>{label(entry)}</small>
            {preview?.variant && <small className="ellipsis">{preview.variant}</small>}
            {preview?.problem && <small className="reward-error">{preview.problem}</small>}
          </span>
          <button type="button" className="icon-button" aria-label={`编辑奖励 ${index + 1}`} onClick={() => setEdit(index)}><Icon name="settings" /></button>
          <button type="button" className="icon-button" aria-label={`删除奖励 ${index + 1}`} onClick={() => onChange(entries.filter((_, row) => row !== index))}><Icon name="trash" /></button>
        </div>
      );
    })}
    <button type="button" className="button small outlined" disabled={entries.length >= MAX_REWARD_ENTRIES} onClick={() => setEdit(-1)}>
      <Icon name="plus" />添加奖励
    </button>
    {edit !== undefined && <RewardDialog initial={entries[edit]} close={() => setEdit(undefined)} save={reward => {
      onChange(edit === -1 ? [...entries, reward] : entries.map((old, index) => index === edit ? reward : old));
      setEdit(undefined);
    }} />}
  </div>;
}

function RewardDialog({ initial, close, save }: { initial?: RewardEntry; close: () => void; save: (entry: RewardEntry) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState<RewardEntry>(() => initial
    ? { ...structuredClone(initial), ...(initial.mode === 'POOL' ? { itemId: '', stackData: '' } : {}) }
    : empty());
  const [picker, setPicker] = useState<'main' | number>();
  const [error, setError] = useState('');
  const [trial, setTrial] = useState('');
  const mode = rewardMode(draft);
  const pool = draft.pool ?? { name: '掉落池', prizes: [] };
  const previewFor = useRewardItemPreviews(mode === 'POOL' ? pool.prizes : [draft]);
  const setPrizes = (prizes: RewardPrize[]) => { setDraft({ ...draft, pool: { ...pool, prizes } }); setTrial(''); };
  const patchPrize = (index: number, patch: Partial<RewardPrize>) => setPrizes(pool.prizes.map((old, row) => index === row ? { ...old, ...patch } : old));
  const changeMode = (next: NonNullable<RewardEntry['mode']>) => {
    setDraft({ ...draft, mode: next, maxCount: next === 'RANGE' ? Math.max(draft.minCount, draft.maxCount) : draft.minCount,
      chance: next === 'PROBABILITY' ? draft.chance : 1 });
    setTrial('');
    setError('');
  };
  useEffect(() => {
    if (picker === undefined && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
    }
  }, [picker]);

  function pick(stack: RewardStack, count: number) {
    if (picker === 'main') {
      setDraft({ ...draft, ...stack, ...(!draft.itemId ? { minCount: Math.min(count, 4096), maxCount: Math.max(Math.min(count, 4096), mode === 'RANGE' ? draft.maxCount : 1) } : {}) });
    } else if (picker === -1) {
      const prizes = [...pool.prizes, { ...stack, count: Math.min(count, 4096), weight: pool.prizes.length ? 0 : 10_000 }];
      setPrizes(prizes);
    } else if (picker !== undefined) {
      patchPrize(picker, stack);
    }
    setError('');
    setPicker(undefined);
  }

  function confirm() {
    const next = mode === 'POOL'
      ? { itemId: 'minecraft:chest', stackData: '', mode, minCount: 1, maxCount: 1, chance: 1, pool: { ...pool, name: pool.name.trim() || '掉落池' } }
      : { ...draft, pool: undefined };
    const issue = rewardError(next);
    if (issue) { setError(issue); return; }
    save(next);
  }

  function roll() {
    const issue = rewardError({ ...draft, pool });
    if (issue) { setError(issue); setTrial(''); return; }
    setError('');
    let cursor = Math.floor(Math.random() * 10_000);
    for (const prize of pool.prizes) {
      cursor -= prize.weight;
      if (cursor < 0) { setTrial(`试抽结果：${rewardItemName(prize, previewFor(prize))} ×${prize.count}`); break; }
    }
  }

  if (picker !== undefined) {
    const initialStack = picker === 'main' ? draft : picker >= 0 ? pool.prizes[picker] : undefined;
    return (
      <SupplyItemPickerModal
        client={getDungeonEditorClient()}
        scope="dungeon-reward"
        pickMode="reward"
        initialStack={initialStack}
        onPickReward={(stack: RewardStack, count: number) => pick(stack, count)}
        close={() => setPicker(undefined)}
      />
    );
  }

  return <dialog ref={dialog} className="dungeon-editor-studio reward-dialog" aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()} onCancel={event => {
      event.preventDefault();
      close();
    }}>
    <div className="reward-heading"><h2 id={title}>{initial ? '编辑奖励' : '添加奖励'}</h2>
      <button type="button" className="icon-button" aria-label="关闭奖励编辑" onClick={close}><Icon name="close" /></button></div>
    <>
      <div className="reward-form-body">
        <label className="reward-field">奖励方式<SelectMenu value={mode} onValueChange={choice => changeMode(choice as typeof mode)}>
          {Object.entries(modes).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </SelectMenu></label>
        {mode === 'POOL' ? <>
          <label className="reward-field">掉落池名称<input maxLength={80} value={pool.name} onChange={event => setDraft({ ...draft, pool: { ...pool, name: event.target.value } })} /></label>
          {pool.prizes.map((prize, index) => <div key={index} className="reward-prize">
            <StackButton stack={prize} preview={previewFor(prize)} choose={() => setPicker(index)} />
            <RewardNumber label={`奖项 ${index + 1} 数量`} value={prize.count} min={1} max={4096} onChange={count => patchPrize(index, { count })} />
            <RewardNumber label={`奖项 ${index + 1} 概率 %`} value={prize.weight / 100} min={0} max={100} step={0.01} onChange={value => patchPrize(index, { weight: weightFromPercent(value) })} />
            <button type="button" className="icon-button" aria-label={`删除奖项 ${index + 1}`} onClick={() => setPrizes(pool.prizes.filter((_, row) => row !== index))}><Icon name="trash" /></button>
            <StackData stack={prize} />
          </div>)}
          <div className="reward-tools">
            <button type="button" className="button small outlined" disabled={pool.prizes.length >= MAX_REWARD_ENTRIES} onClick={() => setPicker(-1)}><Icon name="plus" />添加奖项</button>
            <button type="button" className="button small outlined" disabled={!pool.prizes.length} onClick={() => setPrizes(pool.prizes.map((prize, index) => ({ ...prize, weight: equalWeight(pool.prizes.length, index) })))}>等概率</button>
            <span>合计 {pool.prizes.every(prize => Number.isFinite(prize.weight))
              ? percent(pool.prizes.reduce((total, prize) => total + prize.weight, 0)) + '%' : '—'}</span>
            <button type="button" className="button small outlined" onClick={roll}>试抽</button>
          </div>
          <p className="hint">每次只抽取一项。概率合计必须为 100%，允许 0%。</p>
          {trial && <p className="reward-trial" role="status">{trial}（仅预览）</p>}
        </> : <>
          <StackButton stack={draft} preview={previewFor(draft)} choose={() => setPicker('main')} />
          <div className="reward-inputs">
            <RewardNumber label={mode === 'RANGE' || (draft.mode == null && draft.minCount !== draft.maxCount) ? '最少数量' : '数量'}
              value={draft.minCount} min={1} max={4096} onChange={value => setDraft({ ...draft, minCount: value,
                maxCount: mode === 'RANGE' || (draft.mode == null && draft.minCount !== draft.maxCount) ? draft.maxCount : value })} />
            {(mode === 'RANGE' || (draft.mode == null && draft.minCount !== draft.maxCount)) &&
              <RewardNumber label="最多数量" value={draft.maxCount} min={1} max={4096} onChange={value => setDraft({ ...draft, maxCount: value })} />}
            {mode === 'PROBABILITY' && <RewardNumber label="发放概率 %" value={Number((draft.chance * 100).toFixed(6))} min={0} max={100} step={0.01}
              onChange={value => setDraft({ ...draft, chance: value / 100 })} />}
          </div>
          <StackData stack={draft} />
        </>}
        {error && <p className="reward-error" role="alert">{error}</p>}
      </div>
      <div className="reward-footer">
        <button type="button" className="button outlined" onClick={close}>取消</button>
        <button type="button" className="button primary" onClick={confirm}>保存奖励</button>
      </div>
    </>
  </dialog>;
}

function StackButton({ stack, preview, choose }: { stack: RewardStack; preview?: ItemPreview; choose: () => void }) {
  return <button type="button" className="reward-stack-button" onClick={choose} title={stack.itemId ? rewardItemTitle(stack, preview) : undefined}>
    <RewardItemIcon stack={stack} preview={preview} /><span className="reward-label"><strong className="ellipsis">{stack.itemId ? rewardItemName(stack, preview) : '选择物品样品'}</strong>
      {stack.itemId && <small className="ellipsis">{preview?.variant ?? stack.itemId}</small>}
      {preview?.problem && <small className="reward-error">{preview.problem}</small>}
    </span><Icon name="chevron" />
  </button>;
}

function StackData({ stack }: { stack: RewardStack }) {
  if (!stack.itemId) return null;
  return <details className="reward-stack-data"><summary>完整物品数据（SNBT）</summary>
    {stack.stackData?.trim() ? <pre>{stack.stackData}</pre> : <p className="hint">此条目没有保存额外的物品组件。</p>}
  </details>;
}

function RewardNumber({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void;
}) {
  const [text, setText] = useState<string>();
  return <label className="reward-field">{label}<input type="number" min={min} max={max} step={step}
    value={text ?? (Number.isFinite(value) ? value : '')} onChange={event => {
      const next = event.target.value;
      setText(next);
      onChange(next === '' ? NaN : Number(next));
    }} onBlur={() => setText(undefined)} /></label>;
}
