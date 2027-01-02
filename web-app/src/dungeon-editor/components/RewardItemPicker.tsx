import { SelectMenu } from './SelectMenu';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, type ItemCatalogPage, type ItemPreview } from '../api';
import type { RewardStack } from '../types';
import { stackError } from '../rewards';
import { useRewardItemPreviews } from '../useRewardItemPreviews';
import { Icon } from './Icon';
import { ItemTooltip, type TooltipAnchor, type TooltipRun } from './ItemTooltip';

interface ItemSample extends RewardStack {
  name: string;
  count: number;
  slot?: number;
  tooltip?: TooltipRun[][];
  preview?: ItemPreview;
}

interface ItemSource {
  kind: 'creative' | 'inventory';
  name: string;
  items: ItemSample[];
  icons: Map<string, string>;
}

interface CatalogRequest {
  query: string;
  page: number;
  category: string;
}

// Kept in this tab only; unused player items never become part of the draft or browser storage.
let sources: ItemSource[] = [];
const PAGE_SIZE = 63;

function nativeSample(stack: RewardStack) {
  for (const source of sources) {
    const item = source.items.find(item => item.itemId === stack.itemId && item.stackData === stack.stackData);
    if (item) return item;
  }
}

// A dedicated node without the optional client catalogue can only return translation keys.
// Prefer the live resource name. These labels mirror the MMO client language files.
const itemLabels:Record<string,string>={
  'deuterium_pve:weapon_xp_card_basic':'初级武器经验卡',
  'deuterium_pve:weapon_xp_card_advanced':'中级武器经验卡',
  'deuterium_pve:weapon_xp_card_rare':'高级武器经验卡',
  'deuterium_pve:weapon_core_nuclear_chain':'连环核爆',
  'deuterium_pve:weapon_core_infinite_frenzy':'无限狂热',
  'deuterium_pve:weapon_core_reaper_execution':'死神处决',
  'deuterium_materials:weapon_exp_module':'武器经验模块',
  'deuterium_materials:weapon_exp_module_high':'高级武器经验模块',
  'deuterium_materials:weapon_inspector':'武器检查装置',
  'deuterium_materials:weapon_inspector_high':'高级武器检查装置',
  'deuterium_materials:blue_iron_ore':'蓝铁矿',
  'deuterium_materials:advanced_promotion_material':'高级晋升材料',
  'deuterium_materials:skill_mastery_material':'技能专精材料'
};

export function rewardItemName(stack: RewardStack, preview?: ItemPreview) {
  const name = nativeSample(stack)?.name || preview?.name;
  return name && name!==stack.itemId && !/^(?:item|block)\./.test(name) ? name : itemLabels[stack.itemId] ?? stack.itemId;
}

export function rewardItemTitle(stack: RewardStack, preview?: ItemPreview) {
  const sample = nativeSample(stack);
  const lines = sample?.tooltip?.length
    ? sample.tooltip.map(line => line.map(run => run.text).join(''))
    : [rewardItemName(stack, preview), ...(preview?.lines ?? [])];
  return [...lines, preview?.variant, stack.itemId, preview?.problem].filter(Boolean).join('\n');
}

export function RewardItemIcon({ stack, preview }: { stack: RewardStack; preview?: ItemPreview }) {
  const url = preview?.icon ? 'data:image/png;base64,' + preview.icon
    : sources.find(source => source.icons.has(stack.itemId))?.icons.get(stack.itemId);
  return url ? <img className="reward-item-icon" src={url} alt="" /> : <Icon name="cube" />;
}

function readSource(data: any): ItemSource {
  if (!data || data.format !== 'deuterium.reward-items.v1'
    || !['creative', 'inventory'].includes(data.kind) || typeof data.name !== 'string'
    || !data.name.trim() || data.name.length > 128 || !Array.isArray(data.items) || data.items.length > 50_000) {
    throw new Error('请选择由游戏导出的奖励物品 JSON。');
  }
  return {
    kind: data.kind,
    name: data.name,
    icons: new Map(Object.entries(data.icons ?? {}).filter((entry): entry is [string, string] =>
      typeof entry[1] === 'string' && entry[1].length <= 32_768 && /^iVBORw0KGgo[A-Za-z\d+/]+=*$/.test(entry[1]))
      .map(([id, png]) => [id, 'data:image/png;base64,' + png])),
    items: data.items.map((item: ItemSample) => {
      if (!item || typeof item.itemId !== 'string' || typeof item.stackData !== 'string'
        || !item.stackData.trim() || typeof item.name !== 'string' || item.name.length > 2048
        || !Number.isSafeInteger(item.count) || item.count < 1 || stackError(item)
        || (item.slot != null && (!Number.isInteger(item.slot) || item.slot < 0 || item.slot > 40))) {
        throw new Error('物品快照包含无效的物品数据。');
      }
      const tooltip = Array.isArray(item.tooltip) ? item.tooltip.slice(0, 64).map(line =>
        Array.isArray(line) ? line.slice(0, 128).filter(run => run && typeof run.text === 'string' && run.text.length <= 2048) : []) : undefined;
      return { itemId: item.itemId, stackData: item.stackData, name: item.name, count: item.count, slot: item.slot, tooltip };
    })
  };
}

export function RewardItemPicker({ initial, onPick, onBack, pendingLabel = '正在保存' }: {
  initial?: RewardStack; onPick: (sample: RewardStack, count: number, name?: string) => void | Promise<void>;
  onBack: () => void; pendingLabel?: string;
}) {
  const [kind, setKind] = useState<'creative' | 'inventory' | 'manual'>('creative');
  const [creativeSource, setCreativeSource] = useState<'client' | 'snapshot'>('client');
  const [player, setPlayer] = useState(sources.find(source => source.kind === 'inventory')?.name ?? '');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('minecraft:buildingBlocks');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ItemSample>();
  const [hovered, setHovered] = useState<{ item: ItemSample; anchor: TooltipAnchor }>();
  const [itemId, setItemId] = useState(initial?.itemId ?? '');
  const [stackData, setStackData] = useState(initial?.stackData ?? '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const pickerBody = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState<CatalogRequest & { data: ItemCatalogPage }>();
  const [catalogFailure, setCatalogFailure] = useState<CatalogRequest & { message: string }>();
  const [catalogTabs, setCatalogTabs] = useState<ItemCatalogPage['categories']>([]);
  const [retry, setRetry] = useState(0);
  const itemViewport = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const inventory = sources.filter(source => source.kind === 'inventory');
  const hasCreativeSnapshot = sources.some(source => source.kind === 'creative');
  const usingClient = kind === 'creative' && creativeSource === 'client';
  const current = sources.find(source => source.kind === kind && (kind !== 'inventory' || source.name === player));
  const needle = query.trim().toLocaleLowerCase();
  const filtered = current?.items.filter(item => `${item.name} ${item.itemId}`.toLocaleLowerCase().includes(needle)) ?? [];
  const displayed = usingClient && catalog?.query === needle && catalog.category === category ? catalog.data : undefined;
  const failure = usingClient && catalogFailure?.query === needle && catalogFailure.category === category
    && catalogFailure.page === page ? catalogFailure.message : undefined;
  const waiting = usingClient && !failure && (!displayed || catalog?.page !== page);
  const shownPage = usingClient ? displayed?.page ?? 0 : page;
  const pages = usingClient ? displayed?.pages ?? 1 : Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible: ItemSample[] = usingClient ? displayed?.items ?? [] : filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const previewSnapshot = useRewardItemPreviews(usingClient ? [] : visible.filter(item => item.itemId.startsWith('tacz:')));
  const previewFor = (item: ItemSample) => item.preview ?? previewSnapshot(item);
  const resetSelection = () => { setSelected(undefined); setPage(0); setHovered(undefined); setError(''); };
  const categoryGroup = catalogTabs.find(tab => tab.id === category)?.group ?? (category ? 'vanilla' : 'search');
  function switchCategory(next: string) {
    setCategory(next);
    setQuery('');
    resetSelection();
  }

  function turnPage(next: number) {
    if (waiting || next < 0 || next >= pages) return;
    setHovered(undefined);
    if (failure && next === page) setRetry(value => value + 1);
    else setPage(next);
  }

  useEffect(() => {
    if (!usingClient) return;
    const abort = new AbortController();
    setCatalogFailure(undefined);
    const timer = window.setTimeout(() => {
      void api.itemCatalog(needle, page, category, abort.signal).then(data => {
        if (!abort.signal.aborted) {
          setCatalogTabs(previous => previous.length ? previous : data.categories);
          setCatalog({ query: needle, page, category, data });
        }
      }).catch((issue: Error) => {
        if (!abort.signal.aborted) setCatalogFailure({ query: needle, page, category, message: issue.message });
      });
    }, needle && !displayed ? 150 : 0);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [usingClient, needle, page, category, retry]);

  useLayoutEffect(() => {
    if (itemViewport.current) itemViewport.current.scrollTop = 0;
  }, [usingClient, displayed, current, needle, shownPage]);
  useLayoutEffect(() => {
    if (pickerBody.current) pickerBody.current.inert = applying;
  }, [applying]);

  async function load(file?: File) {
    if (!file) return;
    const sequence = ++request.current;
    setLoading(true);
    try {
      if (file.size > 32 * 1024 * 1024) throw new Error('物品快照不能超过 32 MB。');
      const source = readSource(JSON.parse(await file.text()));
      if (request.current !== sequence) return;
      sources = [...sources.filter(old => old.kind !== source.kind || (source.kind === 'inventory' && old.name !== source.name)), source];
      setKind(source.kind);
      if (source.kind === 'inventory') setPlayer(source.name);
      else setCreativeSource('snapshot');
      setQuery('');
      resetSelection();
    } catch (issue) {
      if (request.current === sequence) setError(issue instanceof SyntaxError ? '无法读取此 JSON 文件。' : (issue as Error).message);
    } finally {
      if (request.current === sequence) setLoading(false);
    }
  }

  async function confirm() {
    if (applyingRef.current || (kind !== 'manual' && !selected)) return;
    const sample = kind === 'manual' ? { itemId: itemId.trim(), stackData, count: 1 } : selected!;
    const issue = stackError(sample);
    if (issue) { setError(issue); return; }
    applyingRef.current = true;
    setApplying(true);
    setError('');
    try {
      await onPick({ itemId: sample.itemId, stackData: sample.stackData }, sample.count,
        kind === 'manual' ? undefined : selected?.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存物品失败，请重试。');
    } finally {
      applyingRef.current = false;
      setApplying(false);
    }
  }

  return <>
    <div ref={pickerBody} className={kind === 'manual' ? 'reward-form-body reward-picker-body reward-picker-body--manual' : 'reward-form-body reward-picker-body'}>
      <div className="reward-tools" aria-label="物品来源">
        {([['creative', '创造物品栏'], ['inventory', '玩家背包'], ['manual', '物品 ID / SNBT']] as const).map(([id, label]) =>
          <button key={id} type="button" className={kind === id ? 'button small outlined' : 'button small quiet'} aria-pressed={kind === id}
            onClick={() => { setKind(id); setQuery(''); resetSelection(); }}>{label}</button>)}
      </div>
      {kind === 'manual' ? <>
        <label className="reward-field">物品 ID<input value={itemId} onChange={event => setItemId(event.target.value)} placeholder="minecraft:diamond" /></label>
        <label className="reward-field">完整 ItemStack（SNBT，可留空）<textarea rows={5} value={stackData} onChange={event => setStackData(event.target.value)} /></label>
        <p className="hint">留空使用物品的默认组件；完整数据由游戏校验。</p>
      </> : <>
        {usingClient && catalogTabs.length > 0 && <div className="creative-tabs">
          <div className="creative-tab-groups" aria-label="创造栏分类组">
            {([['vanilla', 'Minecraft'], ['tacz', 'TaCZ'], ['mods', '其他模组'], ['search', '全局搜索']] as const).map(([group, label]) => {
              const firstTab = catalogTabs.find(tab => tab.group === group);
              if (group !== 'search' && !firstTab) return null;
              return <button key={group} type="button" aria-pressed={categoryGroup === group}
                onClick={() => switchCategory(firstTab?.id ?? '')}>{label}</button>;
            })}
          </div>
          {categoryGroup !== 'search' && <div className="creative-category-tabs" aria-label="创造栏物品分类">
            {catalogTabs.filter(tab => tab.group === categoryGroup).map(tab => (
              <button key={tab.id} type="button" aria-pressed={tab.id === category} onClick={() => switchCategory(tab.id)}>{tab.name}</button>
            ))}
          </div>}
        </div>}
        <div className="reward-tools">
          <label className="reward-field reward-search">搜索物品<input value={query} maxLength={120} onChange={event => { setQuery(event.target.value); resetSelection(); }}
            placeholder={usingClient && category ? '在当前分类内搜索' : '输入名称或物品 ID'} /></label>
          <label className="button small outlined reward-import"><Icon name="plus" />{loading ? '读取中…' : '导入游戏快照'}
            <input type="file" accept=".json,application/json" aria-label="导入游戏快照" onChange={event => {
              void load(event.currentTarget.files?.[0]); event.currentTarget.value = '';
            }} />
          </label>
        </div>
        {kind === 'creative' && hasCreativeSnapshot && <label className="reward-field">创造栏来源
          <SelectMenu value={creativeSource} onValueChange={choice => {
            setCreativeSource(choice as typeof creativeSource); resetSelection();
          }}>
            <option value="client">本机客户端目录</option><option value="snapshot">已导入的创造栏快照</option>
          </SelectMenu>
        </label>}
        {kind === 'inventory' && inventory.length > 0 && <label className="reward-field">选择玩家<SelectMenu value={player} onValueChange={choice => {
          setPlayer(choice); resetSelection();
        }}>{inventory.map(source => <option key={source.name}>{source.name}</option>)}</SelectMenu></label>}
        <div className="reward-item-viewport" ref={itemViewport} aria-busy={waiting}
          onScroll={() => setHovered(undefined)}>
          {visible.length > 0 ? (
            <div className="reward-item-grid">
              {visible.map((item, index) => <button type="button" key={`${shownPage}:${index}`} className="reward-item-cell" aria-pressed={selected === item}
                aria-label={`${item.name} · ${previewFor(item)?.variant ?? item.itemId}${item.slot == null ? '' : ' · 槽位 ' + item.slot}`}
                onMouseEnter={event => setHovered({ item, anchor: { x: event.clientX, y: event.clientY, shift: event.shiftKey } })}
                onMouseLeave={() => setHovered(undefined)}
                onFocus={event => {
                  if (!event.currentTarget.matches(':focus-visible')) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setHovered({ item, anchor: { x: rect.right, y: rect.top, shift: false } });
                }}
                onBlur={() => setHovered(undefined)} onClick={() => setSelected(item)}>
                <RewardItemIcon stack={item} preview={previewFor(item)} /><span>{item.name}</span>{item.count > 1 && <small>×{item.count}</small>}
              </button>)}
            </div>
          ) : failure ? <p className="reward-error" role="alert">读取本机物品目录失败：{failure}</p>
            : waiting ? <p className="hint" role="status">正在读取本机客户端物品目录…</p>
            : !usingClient && !current ? <p className="hint">
              导入玩家背包快照后可切换玩家。自己的背包使用 /deuterium-reward-items inventory；指定在线玩家由管理员从子服导出。
            </p>
            : <p className="hint">{needle ? '没有匹配的物品。' : usingClient ? '此分类没有可用物品。' : '这份快照没有物品。'}</p>}
        </div>
        <div className="reward-pagination">
          <span className="muted reward-page-summary ellipsis" title={failure} role="status">
            {failure && displayed ? '加载失败，可重试翻页' : usingClient
              ? displayed && `本机客户端 · ${displayed.total} 项`
              : current && `${current.name} · ${filtered.length} 项`}
          </span>
          <button type="button" className="button small outlined" disabled={shownPage === 0}
            aria-disabled={waiting || undefined} onClick={() => turnPage(shownPage - 1)}>上一页</button>
          <span className="reward-page-number">{shownPage + 1} / {pages}</span>
          <button type="button" className="button small outlined" disabled={shownPage + 1 >= pages}
            aria-disabled={waiting || undefined} onClick={() => turnPage(shownPage + 1)}>下一页</button>
        </div>
      </>}
      {error && <p className="reward-error" role="alert">{error}</p>}
    </div>
    <div className="reward-footer">
      {selected && kind !== 'manual' && <span className="ellipsis">已选：{selected.name}</span>}
      <button type="button" className="button outlined" disabled={applying} onClick={onBack}>返回奖励</button>
      <button type="button" className="button primary" disabled={applying || (kind !== 'manual' && !selected)}
        onClick={() => void confirm()}>{applying ? pendingLabel : '使用此物品'}</button>
    </div>
    {hovered && <ItemTooltip key={hovered.item.stackData} name={hovered.item.name} itemId={hovered.item.itemId}
      anchor={hovered.anchor} preview={previewFor(hovered.item)} native={hovered.item.tooltip} />}
  </>;
}
