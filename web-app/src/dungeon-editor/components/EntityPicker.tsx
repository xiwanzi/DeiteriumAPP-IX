import { useEffect, useId, useRef, useState } from 'react';
import { api, type EntityCatalogEntry, type EntityCatalogPage } from '../api';
import { Icon } from './Icon';
import './entityPicker.css';

const groups = [['', '全部'], ['vanilla', '原版'], ['mods', '模组']] as const;
const sourceNames = { vanilla: '1.21.1 原版目录', asset: '本地模组文件', client: '客户端注册表' };
type CatalogQuery = { query: string; page: number; source: string; category: string; revision: string };

export function useEntityCatalogRevision(active: boolean) {
  const [revision, setRevision] = useState('');
  useEffect(() => {
    if (!active) return;
    const request = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const status = await api.entityCatalogStatus(request.signal);
        if (!request.signal.aborted) setRevision(status.revision);
      } catch {
        // Keep the displayed catalog through a temporary connection failure.
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(poll, 2000);
      }
    }
    void poll();
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [active]);
  return revision;
}

export function useEntityDefinition(id: string | undefined, revision: string) {
  const [loaded, setLoaded] = useState<{ id: string; entity?: EntityCatalogEntry }>();
  useEffect(() => {
    if (!id?.trim()) return;
    const request = new AbortController();
    void api.entity(id, request.signal).then(entity => {
      if (!request.signal.aborted) setLoaded({ id, entity });
    })
      .catch(() => { if (!request.signal.aborted) setLoaded({ id }); });
    return () => request.abort();
  }, [id, revision]);
  return loaded?.id === id ? loaded?.entity : undefined;
}

export function useEntityNames(ids: string[], revision: string) {
  const key = JSON.stringify([...new Set(ids.filter(id => id?.trim() && id.length <= 256))].sort());
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const ids = JSON.parse(key) as string[];
    if (!ids.length) return;
    const request = new AbortController();
    async function load() {
      try {
        const results: Record<string, string>[] = [];
        for (let index = 0; index < ids.length; index += 16) {
          results.push(await api.entityNames(ids.slice(index, index + 16), request.signal));
        }
        if (!request.signal.aborted) setNames(new Map(results.flatMap(result => Object.entries(result))));
      } catch {
        // Preserve names during transient connection failures.
      }
    }
    void load();
    return () => request.abort();
  }, [key, revision]);
  return names;
}

export function EntityTypeField({ value, definition, revision, onChange }: {
  value: string; definition?: EntityCatalogEntry; revision: string; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = useId();
  return <div className="field">
    <label id={label}>实体类型</label>
    <div className="field-control">
      <button type="button" aria-labelledby={label} className="reward-stack-button entity-type-button" onClick={() => setOpen(true)}>
        <EntityThumbnail entry={definition} />
        <span className="reward-label"><strong className="ellipsis">{definition?.name || value || '选择实体'}</strong>
          {value && <small className="ellipsis">{value}</small>}</span>
        <Icon name="chevron" />
      </button>
      {open && <EntityPicker initial={value} definition={definition} revision={revision} close={() => setOpen(false)} choose={id => {
        onChange(id);
        setOpen(false);
      }} />}
    </div>
  </div>;
}

function EntityPicker({ initial, definition, revision, close, choose }: {
  initial: string; definition?: EntityCatalogEntry; revision: string; close: () => void; choose: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const title = useId();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [source, setSource] = useState('');
  const [category, setCategory] = useState('');
  const [loaded, setLoaded] = useState<CatalogQuery & { result: EntityCatalogPage }>();
  const [error, setError] = useState<CatalogQuery & { message: string }>();
  const [retry, setRetry] = useState(0);
  const [picked, setPicked] = useState<EntityCatalogEntry>();
  const [manual, setManual] = useState(false);
  const [manualId, setManualId] = useState(initial);
  const [invalidId, setInvalidId] = useState(false);
  const needle = query.trim();
  const visible = loaded?.query === needle && loaded.source === source && loaded.category === category ? loaded.result : undefined;
  const categories = loaded?.source === source ? loaded.result.categories : [];
  const failure = error?.query === needle && error.source === source && error.category === category
    && error.page === page && error.revision === revision ? error.message : undefined;
  const pending = !manual && !failure && (!visible || loaded?.page !== page || loaded?.revision !== revision);
  const selected = picked
    ? visible?.entries.find(entry => entry.id === picked.id) ?? picked
    : definition;
  const currentPage = visible?.page ?? 0;
  const pages = visible?.pages ?? 1;

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (manual) return;
    const request = new AbortController();
    setError(undefined);
    const timer = window.setTimeout(() => {
      void api.entities(needle, page, source, category, request.signal).then(result => {
        if (!request.signal.aborted) {
          if (category && !result.categories.some(entry => entry.id === category)) {
            setCategory('');
            setPage(0);
          }
          setLoaded({ query: needle, page, source, category, revision, result });
        }
      }).catch((issue: Error) => {
        if (!request.signal.aborted) setError({ query: needle, page, source, category, revision, message: issue.message });
      });
    }, needle && page === 0 ? 150 : 0);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [manual, needle, page, source, category, revision, retry]);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [needle, source, category, currentPage]);

  function nextPage(next: number) {
    if (pending || next < 0 || next >= pages) return;
    if (failure && next === page) setRetry(value => value + 1);
    else setPage(next);
  }

  function confirm() {
    if (!manual) {
      if (selected) choose(selected.id);
      return;
    }
    const id = manualId.trim();
    if (!/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(id) || id.includes('..') || id.length > 256) {
      setInvalidId(true);
      return;
    }
    choose(id.includes(':') ? id : `minecraft:${id}`);
  }

  return <dialog ref={dialog} className="reward-dialog reward-dialog--picker" aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="reward-heading">
      <h2 id={title}>选择生物实体</h2>
      <button type="button" className="icon-button" aria-label="关闭实体选择" onClick={close}><Icon name="close" /></button>
    </div>
    <div className={manual ? 'reward-form-body reward-picker-body reward-picker-body--manual' : 'reward-form-body reward-picker-body'}>
      <div className="reward-tools entity-source-tabs">
        {groups.map(([id, name]) => <button key={id} type="button" className="button small outlined"
          aria-pressed={!manual && source === id} onClick={() => {
            setManual(false);
            if (source !== id) setCategory('');
            setSource(id);
            setPage(0);
          }}>{name}</button>)}
        <button type="button" className="button small quiet" aria-pressed={manual} onClick={() => setManual(true)}>手动输入 ID</button>
      </div>
      {manual ? <>
        <label className="reward-field">实体类型 ID<input value={manualId} onChange={event => {
          setManualId(event.target.value); setInvalidId(false);
        }} placeholder="minecraft:zombie" /></label>
        {invalidId && <p role="alert" className="reward-error">请输入有效的实体 ID。</p>}
      </> : <>
        {categories.length > 0 && <div className="reward-tools entity-source-tabs" aria-label="实体分类">
          <button type="button" className="button small quiet" aria-pressed={!category}
            onClick={() => { setCategory(''); setPage(0); }}>所有类别</button>
          {categories.map(entry => <button key={entry.id} type="button" className="button small quiet"
            aria-pressed={category === entry.id} title={`${entry.count} 项`}
            onClick={() => { setCategory(entry.id); setPage(0); }}>{entry.name}</button>)}
        </div>}
        <label className="reward-field">搜索实体<input value={query} maxLength={120} onChange={event => {
          setQuery(event.target.value); setPage(0);
        }} placeholder="按中文名或实体 ID 搜索" /></label>
        <div className="entity-picker-layout">
          <div className="reward-item-viewport" aria-busy={pending} ref={scroller}>
            {visible?.entries.length ? <div className="entity-picker-grid">
              {visible.entries.map(entry => <button key={entry.id} type="button" className="reward-item-cell entity-picker-card"
                aria-label={`${entry.name} · ${entry.id}`} aria-pressed={selected?.id === entry.id} onClick={() => setPicked(entry)}>
                <EntityThumbnail entry={entry} />
                <span>{entry.name}</span>
              </button>)}
            </div> : failure ? <p role="alert" className="reward-error">实体目录读取失败：{failure}</p>
              : pending ? <p className="hint" role="status">正在读取实体目录…</p>
              : <p className="hint">没有找到符合条件的实体。</p>}
          </div>
          <aside className="entity-picker-preview" aria-label="实体模型预览">
            {selected ? <>
              <EntityThumbnail entry={selected} large />
              <strong>{selected.name}</strong>
              <small>{selected.id}</small>
              <small>{sourceNames[selected.source]}</small>
              {selected.previewSource === 'static' && <small>静态模型预览</small>}
              {selected.anatomyParts && selected.anatomyParts.length > 0 && <>
                <small style={{ color: '#38bdf8', fontWeight: 600 }}>支持多部位破坏（{selected.anatomyParts.length} 个部位）</small>
                <small style={{ opacity: 0.8 }}>{selected.anatomyParts.map(p => p.name).join(' · ')}</small>
              </>}
              {!selected.preview && <small>暂无可用模型预览</small>}
              {selected.source === 'asset' && !selected.category && <small>由刷怪蛋发现，注册信息待确认</small>}
            </> : <p className="hint">点击列表中的实体查看模型。</p>}
          </aside>
        </div>
        <div className="reward-pagination">
          <span className="muted reward-page-summary ellipsis" role="status">
            {failure ? '读取失败，可重试' : visible ? `${visible.total} 项 · ${visible.clientSnapshot ? '已缓存客户端目录' : '离线目录'}` : ''}
          </span>
          {failure && <button type="button" className="button small outlined" onClick={() => setRetry(value => value + 1)}>重试</button>}
          <button type="button" className="button small outlined" disabled={currentPage === 0}
            aria-disabled={pending || undefined} onClick={() => nextPage(currentPage - 1)}>上一页</button>
          <span className="reward-page-number">{currentPage + 1} / {pages}</span>
          <button type="button" className="button small outlined" disabled={currentPage + 1 >= pages}
            aria-disabled={pending || undefined} onClick={() => nextPage(currentPage + 1)}>下一页</button>
        </div>
      </>}
    </div>
    <div className="reward-footer">
      <button type="button" className="button outlined" onClick={close}>取消</button>
      <button type="button" className="button primary" disabled={!manual && !selected} onClick={confirm}>使用此实体</button>
    </div>
  </dialog>;
}

function EntityThumbnail({ entry, large }: { entry?: EntityCatalogEntry; large?: boolean }) {
  const className = large ? 'entity-thumbnail entity-thumbnail--large' : 'entity-thumbnail';
  return entry?.preview
    ? <img alt="" className={className} src={`data:image/png;base64,${entry.preview}`} />
    : <span className={className}><Icon name="entity" /></span>;
}
