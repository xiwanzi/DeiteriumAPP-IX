import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, type DungeonApplication } from './api';
import { bindDungeonEditorClient } from './editorSession';
import { selectionExists } from './editorSelection';
import { sceneReferences } from './sceneReferences';
import { dissolveSceneFolder, sceneEntries } from './sceneOrganization';
import type {
  DungeonAssets,
  DungeonDraft,
  DungeonRevision,
  DungeonRevisionInfo,
  DungeonScene,
  DungeonSummary,
  Problem,
  Region,
  Selection,
  TemplateContent,
  Vec3
} from './types';
import {
  clone,
  INITIAL_CHECKPOINT,
  normalizeContent,
  newCheckpoint,
  newEntityPreset,
  newPointAt,
  newVolume,
  removeEntityPreset,
  removeRegion,
  removeTemplateCheckpoint,
  uid
} from './model';
import { problemLocation } from './problemLocation';
import { useDungeonReview } from './useDungeonReview';
import { validateContent } from './validation';
import { edgeId, removeTask } from './taskGraph';
import { SceneView, type SceneTool } from './components/SceneView';
import { V2Shell } from './components/V2Shell';
import { PublicationProgressDialog, type PublicationProgress } from './components/PublicationProgress';
import { useDocumentHistory } from './useDocumentHistory';
import { removeVisualAsset } from './visualAssets';
import { useUnsavedChanges } from '../unsaved-changes.js';
import './dungeon-editor-studio.css';

export interface DungeonEditorAppProps {
  client?: any;
  initialDungeonId?: string | null;
  onSelectDungeon?: (id: string) => void;
  onBackToList?: () => void;
}

export default function App({ client, initialDungeonId = null, onSelectDungeon, onBackToList }: DungeonEditorAppProps = {}) {
  bindDungeonEditorClient(client || null);
  const onSelectDungeonRef = useRef(onSelectDungeon);
  onSelectDungeonRef.current = onSelectDungeon;
  const [dungeons, setDungeons] = useState<DungeonSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DungeonDraft | null>(null);
  const draftRef = useRef<DungeonDraft | null>(null);
  draftRef.current = draft;
  const [receiptSnapshot, setReceiptSnapshot] = useState<{id:string; revision:number; rows:DungeonApplication[]} | null>(null);
  const { content:working, history, mutate: updateDocument, reset, undo, redo, canUndo, canRedo } = useDocumentHistory<{definition:TemplateContent;name:string}>();
  const content=working?.definition ?? null, displayName=working?.name || '';
  const setDisplayName=(name:string)=>{ if(!loadingRef.current && !writingRef.current)updateDocument(value=>{value.name=name;}); };
  const mutate = (mutator: (value: TemplateContent) => void) => updateDocument(doc => {
    const value=doc.definition;
    if (loadingRef.current || writingRef.current) return;
    mutator(value);
    if (value.sceneOrganization) value.sceneOrganization = { entries: sceneEntries(value) };
  });
  const [requestedSelection, setSelection] = useState<Selection>({ kind: 'template' });
  const selection: Selection = content && !selectionExists(content, requestedSelection) ? {kind:'none'} : requestedSelection;
  const [workspace, setWorkspace] = useState<'scene' | 'flow'>('scene');
  const workspaceSelections = useRef<{ scene: Selection; flow: Selection | null }>({ scene: selection, flow: null });
  workspaceSelections.current[workspace] = selection;
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [search, setSearch] = useState('');
  const [buildHint, setBuildHint] = useState(false);
  const [scene, setScene] = useState<DungeonScene | null>(null);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [assets, setAssets] = useState<DungeonAssets | null>(null);
  const [atlasUrl, setAtlasUrl] = useState<string | null>(null);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict,setConflict]=useState<DungeonDraft|null>(null);
  const [message, setMessage] = useState('就绪');
  const [fieldRequest,setFieldRequest] = useState<{tab:string;field:string;serial:number} | null>(null);
  const [numberEditing,setNumberEditing] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [revisions, setRevisions] = useState<DungeonRevisionInfo[]>([]);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [publication, setPublication] = useState<PublicationProgress | null>(null);
  const confirmPublication = useRef<((accepted: boolean) => void) | null>(null);
  const answerPublication = (accepted: boolean) => {
    const answer = confirmPublication.current;
    confirmPublication.current = null;
    answer?.(accepted);
  };
  useEffect(() => () => { answerPublication(false); }, []);
  const [revisionPreview, setRevisionPreview] = useState<DungeonRevision | null>(null);
  const [tool, setTool] = useState<SceneTool>('select');
  const [regionStart, setRegionStart] = useState<{ block: Vec3; quick: boolean } | null>(null);
  const [placementDraft, setPlacementDraft] = useState<Region | null>(null);
  const [replaceRegionId, setReplaceRegionId] = useState<string | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [cameraCommand, setCameraCommand] = useState({ id: 0, type: 'fit' as 'fit' | 'top' | 'iso' | 'focus' });
  const [graphFitRequest, setGraphFitRequest] = useState(0);
  const contentRef = useRef<TemplateContent | null>(null);
  contentRef.current = content;
  const atlasUrlRef = useRef<string | null>(null);
  const lastUpdatedRef = useRef(0);
  const loadedSceneHash = useRef<string | null>(null);
  const sceneRequestRef = useRef(0);
  const loadingRef = useRef(false);
  const loadSequence = useRef(0);
  const selectedIdRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const writingRef = useRef(false);

  const replaceAtlasUrl = (url: string | null) => {
    if (atlasUrlRef.current) URL.revokeObjectURL(atlasUrlRef.current);
    atlasUrlRef.current = url;
    setAtlasUrl(url);
  };

  const dirty = useMemo(() => {
    if (!draft || !content) return false;
    return draft.displayName !== displayName || JSON.stringify(draft.content) !== JSON.stringify(content);
  }, [draft, content, displayName]);
  dirtyRef.current = dirty;
  useUnsavedChanges(dirty ? { dirty: true } : { dirty: false }, busy);

  const readOnly = busy || Boolean(content && !['STAGE_ROUTES', 'OPEN_ZONE', 'WAVE_ARENA'].includes(content.orchestrationMode || draft?.orchestrationMode || 'STAGE_ROUTES'));
  const issues = useMemo<Problem[]>(() => content ? validateContent(content) : [], [content]);
  const review = useDungeonReview(draft,content);
  const errors = issues.filter((issue) => issue.severity === 'ERROR');

  const switchWorkspace = (next: 'scene' | 'flow') => {
    if (next === workspace) return;
    const fallback: Selection = next === 'scene' || content?.orchestrationMode === 'OPEN_ZONE' ? { kind: 'template' }
      : content?.orchestrationMode === 'ENDLESS' ? { kind: 'endless', section: 'general' }
        : {kind:'missionTask',id:'$start'};
    const saved = workspaceSelections.current[next];
    const remembered = saved && content && selectionExists(content, saved) ? saved : fallback;
    setWorkspace(next); setSelection(remembered);
  };

  const notify = (text: string) => setMessage(text);

  const refreshList = useCallback(async () => {
    const list = await api.listDungeons();
    setDungeons(list);
    return list;
  }, []);

  const loadScene = useCallback(async (id: string, fitCamera: boolean): Promise<boolean> => {
    if (selectedIdRef.current !== id) return false;
    const request = ++sceneRequestRef.current;
    const isCurrent = () => selectedIdRef.current === id && request === sceneRequestRef.current;
    try {
      const loadedScene = await api.scene(id);
      if (!isCurrent()) return false;
      let loadedAssets: DungeonAssets | null = null;
      let atlasBlob: Blob | null = null;
      let assetMessage: string | null = null;
      try {
        [loadedAssets, atlasBlob] = await Promise.all([
          api.assets(id, loadedScene.sha256), api.atlas(id, loadedScene.sha256)
        ]);
      } catch (error) {
        if (!isCurrent()) return false;
        if (error instanceof ApiError && (error.status === 409 || error.status === 404)) return false;
        assetMessage = errorMessage(error);
      }
      if (!isCurrent()) return false;
      loadedSceneHash.current = loadedScene.sha256;
      setScene(loadedScene);
      setSceneError(null);
      setAssets(loadedAssets);
      replaceAtlasUrl(atlasBlob ? URL.createObjectURL(atlasBlob) : null);
      setAssetsError(assetMessage);
      if (fitCamera) setCameraCommand(value => ({ id: value.id + 1, type: 'fit' }));
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      const missing = error instanceof ApiError && error.status === 404;
      setSceneError(missing ? '未上传场景' : errorMessage(error));
      return missing;
    }
  }, []);

  const loadDungeon = useCallback(async (id: string) => {
    if (loadingRef.current || writingRef.current) return;
    if (dirtyRef.current && !window.confirm('当前副本有未保存修改，放弃修改并载入所选副本？')) return;
    loadingRef.current = true;
    const sequence = ++loadSequence.current;
    setBusy(true);
    setMessage(`载入 ${id} ...`);
    try {
      const loaded = await api.getDraft(id);
      if (sequence !== loadSequence.current) return;
      const normalized = normalizeContent({ ...loaded.content, orchestrationMode: loaded.orchestrationMode });
      selectedIdRef.current = id;
      setSelectedId(id);
      onSelectDungeonRef.current?.(id);
      setDraft({ ...loaded, content: normalized });
      setReceiptSnapshot(null);
      setConflict(null);
      reset({definition:normalized,name:loaded.displayName});
      const firstRegion = Object.values(normalized.regions).find((region) => region.id !== 'template_bounds' && region.type === 'VOLUME')
        || Object.values(normalized.regions).find((region) => region.id !== 'template_bounds');
      const initialSelection: Selection = firstRegion ? { kind: 'region', id: firstRegion.id } : { kind: 'template' };
      workspaceSelections.current = { scene: initialSelection, flow: null };
      setSelection(initialSelection);

      setWorkspace('scene');
      setConnectMode(false);
      setTool('select');
      setRegionStart(null);
      setPlacementDraft(null);
      setReplaceRegionId(null);
      setRevisionPreview(null);
      setAssets(null);
      replaceAtlasUrl(null);
      setAssetsError(null);
      setScene(null);
      loadedSceneHash.current = null;
      setSceneError(null);
      lastUpdatedRef.current = 0;
      const readReceipts = api.applications(id, loaded.publishedRevision).then(rows => {
        if (selectedIdRef.current === id && sequence === loadSequence.current)
          setReceiptSnapshot({id, revision:loaded.publishedRevision, rows});
      }).catch(() => { /* Keep the current revision unconfirmed until the next poll succeeds. */ });
      const [sceneReady, versions] = await Promise.all([loadScene(id, true), api.revisions(id), readReceipts]);
      if (selectedIdRef.current !== id || sequence !== loadSequence.current) return;
      if (sceneReady) lastUpdatedRef.current = loaded.updatedAtEpochMillis;
      setRevisions(versions);
      setMessage('已载入：draft ' + loaded.draftRevision + (loaded.publishedRevision
        ? ` / published ${loaded.publishedRevision}` : ' / 未发布'));
    } catch (error) {
      notify('载入失败：' + errorMessage(error));
    } finally {
      loadingRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => () => {
    if (atlasUrlRef.current) URL.revokeObjectURL(atlasUrlRef.current);
  }, []);

  useEffect(() => {
    refreshList().then((list) => {
      const target = initialDungeonId && list.some((item) => item.id === initialDungeonId)
        ? initialDungeonId
        : initialDungeonId || list[0]?.id || null;
      if (target) void loadDungeon(target);
      else setMessage('当前还没有可编辑的副本。游戏权威节点连接并同步模板后会自动出现，或返回列表导入副本定义。');
    }).catch((error) => notify('读取副本列表失败：' + errorMessage(error)));
  }, [refreshList, loadDungeon, initialDungeonId]);

  useEffect(() => {
    let stopped = false;
    let polling = false;
    const timer = window.setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const list = await api.listDungeons();
        if (stopped) return;
        setDungeons(list);
        if (!selectedId) {
          if (list.length > 0) await loadDungeon(list[0].id);
          return;
        }
        const current = list.find((item) => item.id === selectedId);
        if (current && !loadingRef.current && !writingRef.current) {
          const receipts = await api.applications(selectedId, current.publishedRevision);
          if (stopped) return;
          setReceiptSnapshot({id:selectedId, revision:current.publishedRevision, rows:receipts});
          const base = draftRef.current;
          if (base?.id === selectedId && current.draftRevision === base.draftRevision && current.publishedRevision !== base.publishedRevision) {
            setDraft(previous => previous?.id === selectedId && previous.draftRevision === current.draftRevision
              ? { ...previous, publishedRevision: current.publishedRevision } : previous);
          }
          if (base?.id === selectedId && current.draftRevision > base.draftRevision) {
            const latest = await api.getDraft(selectedId);
            if (stopped || loadingRef.current || writingRef.current) return;
            const normalized = normalizeContent({ ...latest.content, orchestrationMode: latest.orchestrationMode });
            const sameBase = JSON.stringify(base.content) === JSON.stringify(normalized) && base.displayName === latest.displayName;
            if (sameBase || !dirtyRef.current) {
              setDraft({ ...latest, content: normalized });
              if (!dirtyRef.current) { reset({definition:normalized,name:latest.displayName}); setConflict(null); }
            } else { setConflict(latest); setMessage('服务器草稿已更新，本地未保存修改已保留。'); }
          }
        }
        if (current && !loadingRef.current && (current.sceneSha256 !== undefined ? current.sceneSha256 !== loadedSceneHash.current : current.updatedAtEpochMillis > lastUpdatedRef.current)
          && await loadScene(selectedId, lastUpdatedRef.current === 0) && !stopped) {
          lastUpdatedRef.current = current.updatedAtEpochMillis;
        }
      } catch {
        // Keep the working copy; the next poll or explicit reload will retry.
      } finally {
        polling = false;
      }
    }, 4000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [selectedId, loadScene, loadDungeon]);

  useEffect(() => {
    if (!revisionsOpen || !draft) return;
    let current = true;
    api.revisions(draft.id).then(rows => { if (current) setRevisions(rows); }).catch(error => { if (current) setMessage('读取版本历史失败：'+errorMessage(error)); });
    return () => { current = false; };
  },[revisionsOpen,draft?.id,draft?.publishedRevision]);

  const persistDraft = async (current: DungeonDraft, snapshot: TemplateContent, name: string) => {
    const summary = await api.saveDraft(current.id, {
      expectedRevision: current.draftRevision, displayName: name, content: snapshot, note: 'web editor'
    });
    const next = { ...current, ...summary, content: snapshot };
    setDraft(next);
    setConflict(null);
    void refreshList().catch(() => {});
    return next;
  };

  const writeDraft = async (publishRequested: boolean) => {
    (document.activeElement as HTMLElement | null)?.blur();
    const snapshot = history.current?.definition;
    if (!draft || !snapshot || readOnly || writingRef.current || loadingRef.current) return;
    const name = (history.current?.name || '').trim();
    const feedback = {name: name || draft.displayName, draftRevision: draft.draftRevision};
    if (!name || name.length > 128) {
      const message = '副本名称必须为 1 至 128 个字符';
      setMessage(message);
      if (publishRequested) setPublication({...feedback, step:'blocked', message});
      return;
    }

    const local = publishRequested ? validateContent(snapshot) : [];
    const blocking = local.filter(issue => issue.severity === 'ERROR');
    if (blocking.length) {
      const message = '本地检查发现 ' + blocking.length + ' 个错误。请修正后再发布。';
      setMessage(message);
      setPublication({...feedback, step:'blocked', details:true, message});
      return;
    }

    writingRef.current = true;
    setBusy(true);
    let step: 'checking' | 'sending' = 'checking';
    setMessage(publishRequested ? '正在检查准备发布的草稿…' : '保存中…');
    if (publishRequested) setPublication({...feedback, step});
    try {
      const changed = JSON.stringify(draft.content) !== JSON.stringify(snapshot) || draft.displayName !== name;
      if (!publishRequested) {
        const current = await persistDraft(draft, snapshot, name);
        setMessage('草稿已保存：revision ' + current.draftRevision);
        return;
      }

      const checked = await review.run(draft, snapshot, !changed);
      const issues = Object.values(checked.results).flatMap(result => result.issues);
      if (!checked.targets.length || checked.targets.some(node => !checked.results[node])) {
        const message = checked.targets.length ? '游戏预检还在等待回执，请稍后重新检查。' : '当前没有在线的游戏预检节点。';
        setPublication({...feedback, step:'blocked', message});
        setMessage(message);
        return;
      }
      const errors = issues.filter(issue => issue.severity === 'ERROR');
      if (errors.length) {
        const message = '游戏预检发现 ' + errors.length + ' 个错误。请修正后再发布。';
        setPublication({...feedback, step:'blocked', details:true, message});
        setMessage(message);
        return;
      }
      const warnings = [...local, ...issues].filter(issue => issue.severity === 'WARNING').length;
      const accepted = await new Promise<boolean>(resolve => {
        confirmPublication.current = resolve;
        setPublication({...feedback, step:'confirm', changed, warnings, nodes:checked.targets.length});
      });
      if (!accepted) {
        setPublication(null);
        setMessage('已取消发布。');
        return;
      }
      step = 'sending';
      setPublication({...feedback, step});
      setMessage('正在提交发布…');
      const current = changed ? await persistDraft(draft, snapshot, name) : draft;
      const revision = await api.publish(current.id, current.draftRevision, 'web editor', checked.id);
      setProblemsOpen(false);
      setDraft({ ...current, publishedRevision: revision.revision });
      setRevisions(previous => [revision, ...previous.filter(item => item.revision !== revision.revision)]);
      setReceiptSnapshot({id:current.id, revision:revision.revision, rows:[]});
      setPublication({step:'submitted', id:current.id, name:current.displayName, revision:revision.revision});
      setMessage('已提交发布 v' + revision.revision + '，等待游戏应用。');
      void refreshList().catch(() => {});
    } catch (error) {
      const action = publishRequested ? '发布' : '保存';
      const collided = error instanceof ApiError && error.status === 409;
      if (collided) {
        const latest = await api.getDraft(draft.id).catch(() => null);
        if (latest && latest.draftRevision !== draft.draftRevision) setConflict(latest);
      }
      const message = errorMessage(error) + (collided ? '。可在冲突栏查看差异、导出工作副本。' : '');
      if (publishRequested) setPublication({...feedback, step:step === 'checking' ? 'blocked' : 'error', message});
      setMessage(action + '失败：' + message);
    } finally {
      writingRef.current = false;
      setBusy(false);
    }
  };

  const save = () => writeDraft(false);
  const publish = () => writeDraft(true);

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  useEffect(() => { setConnectMode(false); }, [workspace, selectedId]);
  useEffect(() => {
    if (replaceRegionId && (workspace !== 'scene' || selection.kind !== 'region' || selection.id !== replaceRegionId)) {
      setReplaceRegionId(null);
      setTool('select');
    }
  }, [replaceRegionId, selection, workspace]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        void save();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [save]);

  const deleteSelection = () => {
    if (!content || readOnly || busy) return;
    if (selection.kind === 'missionTask') {
      if(content.taskGraph?.edges.some(e=>edgeId(e)===selection.id)){
        if(!window.confirm('删除所选任务连线？'))return;
        mutate(next=>{if(next.taskGraph)next.taskGraph.edges=next.taskGraph.edges.filter(e=>edgeId(e)!==selection.id);});
        setSelection({kind:'none'});return;
      }
      if(!content.taskGraph?.tasks.some(t=>t.id===selection.id)||!window.confirm('删除任务及其连线？'))return;
      mutate(next=>{if(next.taskGraph)removeTask(next.taskGraph,selection.id);});setSelection({kind:'none'});return;
    }
    if (selection.kind === 'folder') {
      const folder = sceneEntries(content).find(entry => entry.key === selection.key && !entry.objectId);
      if (folder && window.confirm(`解散文件夹“${folder.name}”？组内对象将移至上一级。`)) {
        mutate(value => dissolveSceneFolder(value, folder.key)); setSelection({kind:'none'});
      }
      return;
    }
    if (selection.kind === 'visual') {
      if (!window.confirm('删除视觉资源引用并清空封面、展示对象中的对应引用？历史发布版本保留原图。')) return;
      mutate(next => removeVisualAsset(next, selection.id)); setSelection({ kind: 'template' }); return;
    }
    if (selection.kind === 'endless') {
      if (selection.section !== 'rule' || !selection.id || !window.confirm('删除该无尽层规则？')) return;
      mutate(next => { if (next.endless) next.endless.rules = next.endless.rules.filter(rule => rule.id !== selection.id); });
      setSelection({ kind: 'endless', section: 'general' });
      return;
    }
    if (selection.kind === 'region') {
      if (selection.id === 'template_bounds') return;
      const region = content.regions[selection.id];
      const refs = sceneReferences(content, 'region', selection.id);
      if (!window.confirm(`删除“${region.displayName}”？${refs.length ? '将清理引用：' + refs.map(ref => ref.label).join('、') : '此对象没有引用。'}`)) return;
      mutate((draftContent) => removeRegion(draftContent, selection.id));
      setSelection({ kind: 'template' });
    } else if (selection.kind === 'entityPreset') {
      if (!window.confirm('删除该实体预设并清理引用？')) return;
      mutate((draftContent) => removeEntityPreset(draftContent, selection.id));
      setSelection({ kind: 'template' });
    } else if (selection.kind === 'checkpoint') {
      if (selection.id === INITIAL_CHECKPOINT) return;
      if (!window.confirm('删除该检查点？')) return;
      mutate((draftContent) => removeTemplateCheckpoint(draftContent, selection.id));
      setSelection({ kind: 'template' });
    } else if (selection.kind === 'display') {
      if (!window.confirm('删除该展示对象引用？')) return;
      mutate((draftContent) => {
        if (draftContent.sceneDisplays) delete draftContent.sceneDisplays[selection.id];
      });
      setSelection({ kind: 'template' });
    }
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog.mission-modal[open]')) return;
      const target = event.target as HTMLElement;
      const editing = target.matches('input,textarea,select,[role="combobox"],[role="option"]') || target.isContentEditable;
      if (event.key === 'Escape') {
        setConnectMode(false); setTool('select'); setRegionStart(null); setReplaceRegionId(null);
        setPlacementDraft(null);
        setRevisionsOpen(false); setRevisionPreview(null);
        return;
      }
      if (editing || document.querySelector('.modal-mask')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault(); if (!readOnly && !busy) { if (key === 'y' || event.shiftKey) redo(); else undo(); } return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (key === 'delete' || key === 'backspace') { event.preventDefault(); deleteSelection(); }
      if (key === 'f' && workspace === 'scene') setCameraCommand(value => ({ id: value.id + 1, type: 'focus' }));
      if (key === 'f' && workspace === 'flow') setGraphFitRequest(value => value + 1);
      if (key === '/') { event.preventDefault(); setLeftCollapsed(false); requestAnimationFrame(() => document.getElementById('object-search')?.focus()); }
      if (key === 'tab' && (target === document.body || target.closest('.graph-stage,.scene-canvas'))) { event.preventDefault(); setFocusMode(value => !value); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  const navigateSelection = (next: Selection) => {
    setSelection(next);
    setRightCollapsed(false);
    if (next.kind === 'endless' || next.kind === 'missionTask') setWorkspace('flow');
    else if (next.kind !== 'template') {
      setWorkspace('scene');
    }
  };
  const navigateProblem = (problem: Problem) => {
    const location = problemLocation(problem);
    const [group, id, child, childId] = location.path.split('/');
    setFieldRequest(previous => {
      const serial=(previous?.serial||0)+1, action=/\/(actions|completionActions)\/(\d+)/.exec(location.path);
      return {...location,serial,action:action ? {phase:action[1],index:Number(action[2]),serial}:undefined};
    });
    if (content?.orchestrationMode === 'OPEN_ZONE' && (group === 'OpenZone' || group === 'Tasks')) {
      setSelection({kind:'template'}); setWorkspace('flow');
    } else if (group === 'Tasks') { setWorkspace('flow'); if(id)navigateSelection({kind:'missionTask',id}); }
    else if (group === 'Regions' && content?.regions[id]) navigateSelection({ kind: 'region', id });
    else if (group === 'EntityPresets' && content?.entityPresets[id]) navigateSelection({ kind: 'entityPreset', id });
    else if (group === 'SceneDisplays' && content?.sceneDisplays?.[id]) navigateSelection({ kind: 'display', id });
    else if (group === 'VisualAssets' && content?.visualAssets?.[id]) navigateSelection({ kind: 'visual', id });
    else if (group === 'Checkpoints' && content?.checkpoints[id]) navigateSelection({ kind: 'checkpoint', id });
    else if (group === 'Endless') navigateSelection({ kind: 'endless',
      section: (['general', 'rule', 'growth', 'rewards', 'exit'].includes(id) ? id : 'general') as Extract<Selection, {kind: 'endless'}>['section'], id: child });
    else { setSelection({kind:'template'}); setWorkspace('scene'); }
    setProblemsOpen(false);
  };

  const onPickBlock = (block: Vec3) => {
    if (!content || readOnly) return;
    if (replaceRegionId) {
      const region = content.regions[replaceRegionId];
      const bounds = content.regions.template_bounds;
      if (!region || selection.kind !== 'region' || selection.id !== replaceRegionId) {
        setReplaceRegionId(null); setTool('select'); return;
      }
      const max = {
        x: block.x + region.max.x - region.min.x,
        y: block.y + region.max.y - region.min.y,
        z: block.z + region.max.z - region.min.z
      };
      if (bounds && (['x', 'y', 'z'] as const).some(axis => block[axis] < bounds.min[axis] || max[axis] > bounds.max[axis])) {
        setMessage('新位置会超出模板边界，请选择其他方块');
        return;
      }
      mutate(doc => Object.assign(doc.regions[region.id], { min: block, max, unplaced: false }));
      setReplaceRegionId(null);
      setTool('select');
      setMessage('已重新放置，保留原对象与引用，记得保存草稿');
      return;
    }
    if (!canPlaceAt(block)) return;
    if (tool === 'point') {
      const region = newPointAt(clone(content), block);
      commitRegion(region);
      return;
    }
    if (tool === 'region') {
      if (!regionStart) {
        setRegionStart({ block, quick: false });
        setMessage('第一角已记录，再点一次完成区域');
      } else {
        const region = newVolume(clone(content), regionStart.block, block);
        if (regionStart.quick) setPlacementDraft(region);
        else commitRegion(region);
      }
    }
  };

  const canPlaceAt = (block: Vec3) => {
    const bounds = content?.regions.template_bounds;
    const inside = !bounds || (['x', 'y', 'z'] as const).every(axis =>
      block[axis] >= bounds.min[axis] && block[axis] <= bounds.max[axis]);
    if (!inside) setMessage('这个方块面外侧超出模板边界，请选另一面');
    return inside;
  };

  const onQuickPlace = (kind: 'point' | 'region', block: Vec3) => {
    if (!content || readOnly || writingRef.current || loadingRef.current || tool !== 'select' || !canPlaceAt(block)) return;
    if (kind === 'point') {
      setPlacementDraft(newPointAt(clone(content), block));
    } else {
      setRegionStart({ block, quick: true });
      setTool('region');
      setMessage('第一角已记录，左键选择第二角');
    }
  };

  const commitRegion = (region: Region) => {
    if (readOnly || writingRef.current || loadingRef.current) return;
    mutate(draftContent => { draftContent.regions[region.id] = region; });
    setSelection({ kind: 'region', id: region.id });
    setTool('select');
    setRegionStart(null);
    setPlacementDraft(null);
    setMessage(region.type === 'POINT' ? '已创建点，记得保存' : '已创建区域，记得保存');
  };

  const onResizeRegion = (before: Region, after: Region) => {
    if (readOnly || writingRef.current || loadingRef.current
      || history.current?.definition.regions[before.id] !== before) return;
    mutate(draftContent => {
      const region = draftContent.regions[before.id];
      region.min = after.min;
      region.max = after.max;
    });
    const translated = (['x', 'y', 'z'] as const).every(axis => after.min[axis] - before.min[axis] === after.max[axis] - before.max[axis]);
    setMessage(before.type === 'POINT' ? '已移动点，保存草稿后生效'
      : translated ? '已整体移动区域，尺寸保持不变；记得保存草稿' : '已调整区域边界，记得保存草稿');
  };

  const addEntityPreset = () => {
    if (!content) return;
    const created = newEntityPreset(clone(content));
    mutate((draftContent) => { draftContent.entityPresets[created.id] = created; });
    setSelection({ kind: 'entityPreset', id: created.id });
  };

  return (
    <div className="dungeon-editor-studio"><V2Shell
      onBackToList={onBackToList}
      undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo}
      graphFitRequest={graphFitRequest} setGraphFitRequest={setGraphFitRequest}
      navigateProblem={navigateProblem} navigateSelection={navigateSelection}
      dungeons={dungeons}
      selectedId={selectedId}
      draft={draft}
      content={content}
      working={working} onMergeConflict={(value:{definition:TemplateContent;name:string})=>{if(!conflict || !draft || conflict.id!==draft.id)return;const remote=normalizeContent({...conflict.content,orchestrationMode:conflict.orchestrationMode});setDraft({...conflict,content:remote});reset({definition:remote,name:conflict.displayName});updateDocument(doc=>Object.assign(doc,value));setConflict(null);setMessage('已合并到工作副本，请保存。');}}
      conflict={conflict} onReloadConflict={()=>draft && loadDungeon(draft.id)}
      exportWorkingCopy={()=>{if(!working || !draft)return;const blob=new Blob([JSON.stringify({id:draft.id,baseRevision:draft.draftRevision,displayName:working.name,content:working.definition},null,2)],{type:'application/json'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=draft.id+'-草稿.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}}
      fieldRequest={fieldRequest} numberEditing={numberEditing} setNumberEditing={setNumberEditing} review={review} onReview={() => { if (draft && history.current) void review.run(draft,history.current.definition).catch(error => notify(errorMessage(error))); }}
      applications={draft && receiptSnapshot?.id === draft.id && receiptSnapshot.revision === draft.publishedRevision ? receiptSnapshot.rows : null}
      selection={selection}
      workspace={workspace}
      switchWorkspace={switchWorkspace}
      sceneSelection={workspace === 'scene' ? selection : workspaceSelections.current.scene}
      leftCollapsed={leftCollapsed}
      rightCollapsed={rightCollapsed}
      focusMode={focusMode}
      search={search}
      busy={busy}
      readOnly={readOnly}
      displayName={displayName}
      setDisplayName={setDisplayName}
      dirty={dirty}
      message={message}
      issues={issues}
      errors={errors}
      scene={scene}
      assets={assets}
      atlasUrl={atlasUrl}
      assetsError={assetsError}
      connectMode={connectMode}
      tool={tool}
      regionStart={regionStart?.block ?? null}
      cameraCommand={cameraCommand}
      problemsOpen={problemsOpen}
      revisions={revisions}
      revisionsOpen={revisionsOpen}
      revisionPreview={revisionPreview}
      sceneError={sceneError}
      setWorkspace={setWorkspace}
      setLeftCollapsed={setLeftCollapsed}
      setRightCollapsed={setRightCollapsed}
      setFocusMode={setFocusMode}
      setSearch={setSearch}
      setSelection={setSelection}
      loadDungeon={loadDungeon}
      save={save}
      publish={publish}
      showPublication={() => {
        if (draft?.publishedRevision) setPublication({step:'submitted', id:draft.id, name:draft.displayName, revision:draft.publishedRevision});
      }}
      deleteSelection={deleteSelection}
      addEntityPreset={addEntityPreset}
      setConnectMode={setConnectMode}
      setProblemsOpen={setProblemsOpen}
      setRevisionsOpen={setRevisionsOpen}
      setRevisionPreview={setRevisionPreview}
      setMessage={setMessage}
      setCameraCommand={setCameraCommand}
      setTool={(tool: SceneTool) => { setReplaceRegionId(null); setTool(tool); }}
      replacingRegion={replaceRegionId != null}
      onReplaceRegion={(id: string) => {
        if (id === 'template_bounds' || readOnly || busy) return;
        setRegionStart(null);
        setReplaceRegionId(id);
        setTool('point');
      }}
      setRegionStart={setRegionStart}
      onChange={mutate}
      onPickBlock={onPickBlock}
      canPlaceAt={canPlaceAt}
      onQuickPlace={onQuickPlace}
      placementDraft={placementDraft}
      onConfirmPlacement={(name: string) => {
        if (placementDraft) commitRegion({ ...placementDraft, displayName: name });
      }}
      onCancelPlacement={() => {
        setPlacementDraft(null);
        setRegionStart(null);
        setTool('select');
      }}
      onResizeRegion={onResizeRegion}
    />{publication && <PublicationProgressDialog progress={publication}
      onClose={() => {answerPublication(false);setPublication(null);}}
      onConfirm={() => answerPublication(true)}
      showProblems={() => {setPublication(null);setProblemsOpen(true);}}
    />}</div>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}
