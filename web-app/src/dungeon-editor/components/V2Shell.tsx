import { LootEditor } from './LootEditor';
import { EncounterEditor } from './EncounterEditor';
import { ZoneOutline, ZoneWorkspace, type ZoneTarget } from './ZoneWorkspace';
import { SelectMenu } from './SelectMenu';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorConnectionStatus } from './EditorConnectionStatus';
import { PanelResizer } from './PanelResizer';
import { api, type DungeonApplication } from '../api';
import { applicationText } from './PublicationProgress';
import type { PatrolRoute } from '../openZone';
import type { EntityPreset, Region, Selection, TemplateContent, Vec3 } from '../types';
import { Icon } from './Icon';
import { type GraphViewport } from './GraphView';
import { Inspector } from './Inspector';
import { SceneView } from './SceneView';
import { folderContents,sceneEntries } from '../sceneOrganization';
import { DraftConflictPanel } from './DraftConflictPanel';
import { NumericInputState } from './EditorFields';
import { PublicationReview } from './PublicationReview';
import { SceneOutline } from './SceneOutline';
import { useEntityCatalogRevision, useEntityNames } from './EntityPicker';
import { INITIAL_CHECKPOINT } from '../model';
import { uid } from '../model';
import { ENDLESS_KINDS, endlessDefaults } from '../endless';
import { EndlessInspector } from './EndlessInspector';
import { EndlessWorkspace } from './EndlessWorkspace';
import './endless.css';
import { uploadPng } from './VisualAssetInspector';
import { MissionGraphView, MissionOutline, MissionStartInspector, type EditTasks } from './MissionTasks';
import { MissionTaskInspector } from './MissionTaskInspector';
import {useMissionDialogueLibrary} from '../useMissionDialogueLibrary';
import { MissionLinkInspector } from './MissionRuleFields';
import { edgeId, emptyTasks, insertTaskAt, makeTask, taskDescriptions, taskNames, type TaskKind } from '../taskGraph';
import { EditorDialog } from './EditorDialog';
import { newPointAt,newVolume } from '../model';
import { createSceneDisplay } from '../visualAssets';

const NO_HIDDEN_REGIONS = new Set<string>();

/**
 * V2 prototype shell. The DOM structure and CSS class names intentionally mirror
 * design/current/v2-editor/index.html so the visual language stays the same while the
 * data and operations come from the real middleware/game pipeline.
 */
export function V2Shell(props: any) {
  const {
    dungeons = [], selectedId, draft, content, selection, workspace, displayName, setDisplayName,
    leftCollapsed, rightCollapsed, focusMode, search, busy, dirty, message,
    issues = [], errors = [], scene, assets, atlasUrl, assetsError,
    connectMode, tool, regionStart, cameraCommand, problemsOpen,
    revisions = [], revisionsOpen, revisionPreview, sceneError,
    setWorkspace, setLeftCollapsed, setRightCollapsed, setFocusMode,
    setSearch, setSelection, loadDungeon, save, publish, deleteSelection,
    addEntityPreset, setConnectMode,
    setProblemsOpen, setRevisionsOpen, setRevisionPreview,
    setMessage, setCameraCommand, setTool, setRegionStart,
  } = props;

  const graphViewports = useRef(new Map<string, GraphViewport>());
  const inspectorViews = useRef(new Map<string, { tab: number; scroll: number }>());
  const rememberGraphViewport = (key: string, viewport: GraphViewport) => {
    graphViewports.current.delete(key); graphViewports.current.set(key, viewport);
    if (graphViewports.current.size > 64) graphViewports.current.delete(graphViewports.current.keys().next().value!);
  };
  const outlineScroll = useRef<HTMLDivElement>(null);
  const outlinePositions = useRef(new Map<string, number>());
  const outlineKey = `${selectedId}:${workspace}`;
  useLayoutEffect(() => { if (outlineScroll.current) outlineScroll.current.scrollTop = outlinePositions.current.get(outlineKey) || 0; }, [outlineKey]);
  const [hiddenByTemplate, setHiddenByTemplate] = useState<Record<string, Set<string>>>({});
  const [soloFolder,setSoloFolder]=useState<string|null>(null);
  const hiddenRegions = useMemo(() => {
    const hidden = hiddenByTemplate[selectedId] ?? NO_HIDDEN_REGIONS;
    if (!soloFolder || !content) return hidden;
    const entries=sceneEntries(content);
    if(!entries.some(e=>e.key===soloFolder)) return hidden;
    const kept=new Set(folderContents(entries,soloFolder).map(e=>e.objectId));
    return new Set([...hidden,...Object.keys(content.regions).filter(id=>!kept.has(id))]);
  },[soloFolder,selectedId,content,hiddenByTemplate]);
  useEffect(()=>{setSoloFolder(null);setPreviewRegion(null);setTopView(false);},[selectedId]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [topView,setTopView]=useState(false);
  const [previewRegion,setPreviewRegion]=useState<Region|null>(null);
  const [librarySearch,setLibrarySearch]=useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const visualUpload = useRef<HTMLInputElement>(null);
  const currentTemplate = useRef(selectedId);
  currentTemplate.current = selectedId;
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setHelpOpen(false); setCreateOpen(false); setLibraryOpen(false); } }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, []);

  const presets = Object.values(content?.entityPresets ?? {}) as EntityPreset[];
  const isEndless = content?.orchestrationMode === 'ENDLESS';
  const { readOnly } = props;
  const isZone = content?.orchestrationMode === 'OPEN_ZONE';
  const [lootOpen,setLootOpen]=useState(false);
  const [encounterOpen,setEncounterOpen]=useState<'groups'|'rewards'|null>(null);
  const [zoneTarget, selectZone] = useState<ZoneTarget>({kind:'base', id:''});
  useEffect(() => { selectZone({kind:'base', id:''}); }, [selectedId]);
  const [placingRoute, setPlacingRoute] = useState<string | null>(null);
  const selectedRoute = isZone && zoneTarget.kind === 'route'
    ? (content.openZone?.patrolRoutes as PatrolRoute[] | undefined)?.find(r => r.id === zoneTarget.id) : undefined;
  const drawing = workspace === 'scene' && !readOnly && tool === 'point' && placingRoute === selectedRoute?.id
    ? selectedRoute : undefined;
  useEffect(() => {
    if (workspace !== 'scene' || tool !== 'point' || !isZone) setPlacingRoute(null);
  }, [workspace, tool, selectedId, isZone]);
  const finishDrawing = () => {
    setPlacingRoute(null); setTool('select'); setRegionStart(null); setWorkspace('flow');
  };
  const appendWaypoint = (block:Vec3, existing?:string) => {
    if (!drawing || busy || !props.canPlaceAt(block)) return;
    if (drawing.pointRefs.length >= 64) { setMessage('路线最多设置 64 个路径点'); return; }
    const matches = (r?:Region) => r && r.type === 'POINT' && !r.unplaced && r.min
      && r.min.x===block.x && r.min.y===block.y && r.min.z===block.z;
    if (drawing.pointRefs.some(id=>matches(content.regions[id]))) {
      setMessage('该坐标已在路线中。环线会自动连接首尾。'); return;
    }
    const reuse = existing || (Object.values(content.regions) as Region[]).find(matches)?.id;
    props.onChange((next:TemplateContent)=>{
      const line = next.openZone?.patrolRoutes?.find(r=>r.id===drawing.id);
      if (!line || line.pointRefs.length >= 64) return;
      const point = reuse ? next.regions[reuse] : newPointAt(next,block);
      if (!point || point.type !== 'POINT' || point.unplaced || line.pointRefs.includes(point.id)) return;
      if (!reuse) point.displayName = (line.name || '巡逻').slice(0,35)+' · 路径点 '+(line.pointRefs.length+1);
      line.pointRefs.push(point.id);
    });
    setMessage(reuse ? '已加入现有定位点' : '已添加路径点，可继续放置');
  };
  const addZoneObject = (kind: 'post' | 'box' | 'route' | 'road') => {
    if (!isZone || props.readOnly) return;
    const id = uid(kind);
    props.onChange((draft: TemplateContent) => {
      const zone = draft.openZone!;
      if (kind === 'post') zone.outposts.push({id, name:'据点 ' + (zone.outposts.length + 1),
        regionRef:'', objectiveRef:'', guards:[], reinforcementChance:0, reinforcementDelaySeconds:15,
        reinforcements:[], securedRewards:[], bonusRewards:[]});
      else if (kind === 'route') (zone.patrolRoutes ??= []).push({id, name:'巡逻路线 '+(zone.patrolRoutes.length+1),
        pointRefs:[], loop:false, waitSeconds:1});
      else if (kind === 'road') (zone.roadPatrols ??= []).push({id, name:'道路巡逻队 '+(zone.roadPatrols.length+1),regionRef:'',members:[]});
      else zone.boxes.push({id, kind:'EXPLORE', outpostId:'', pointRefs:[], drawCount:1, rewards:[]});
    });
    selectZone({kind, id});
  };
  const addLayerRule = () => {
    const id = uid('rule');
    props.onChange((next: TemplateContent) => {
      const definition = next.endless ??= endlessDefaults(next);
      definition.rules.push({ id, name: '新层规则', kind: 'ELITE', from: 5, to: 0, every: 5,
        priority: Math.min(10000, Math.max(0, ...definition.rules.map(rule => rule.priority)) + 10),
        rounds: [{ id: uid('round'), delayTicks: 0, waves: [{ id: uid('wave'), delayTicks: 0, spawns: [] }] }] });
    });
    setSelection({ kind: 'endless', section: 'rule', id });
    setWorkspace('flow');
  };
  const mission = isZone ? undefined : (content as TemplateContent|null)?.taskGraph;
  const storyLibrary=useMissionDialogueLibrary(selectedId,Boolean(mission)&&workspace==='flow');
  const [taskKind,setTaskKind]=useState<TaskKind>('ARRIVE');
  const [taskPicker,setTaskPicker]=useState<{optional:boolean;connectToSelected:boolean}|null>(null);
  const [placingTask,setPlacingTask]=useState<{kind:TaskKind;optional:boolean;connectToSelected:boolean}|null>(null);
  const [dotted,setDotted]=useState(false);
  const [pickTask,setPickTask]=useState<{template:string;id:string;field:'region'|'target'}|null>(null);
  const picking=pickTask?.template===selectedId && workspace==='scene' && !readOnly ? pickTask:null;
  const pickingTask=picking?mission?.tasks.find(t=>t.id===picking.id):undefined;
  const pickingNpc=picking?.field==='region' && pickingTask?.guide==='NPC';
  const taskSelection=selection.kind==='missionTask'?selection.id:'';
  const link=mission?.edges.find(e=>edgeId(e)===taskSelection);
  const task=mission?.tasks.find(t=>t.id===taskSelection);
  const editTasks:EditTasks=change=>{ if(!readOnly)props.onChange((next:TemplateContent)=>change(next.taskGraph??=emptyTasks())); };
  const [taskFocus,setTaskFocus]=useState<{id:string;serial:number}|null>(null);
  useEffect(()=>{setTaskFocus(null);setTaskPicker(null);setPlacingTask(null);},[selectedId]);
  const selectTask=(id:string)=>{setSelection({kind:'missionTask',id});setRightCollapsed(false);};
  const openTaskPicker=(optional=false)=>{
    if(readOnly)return;
    setConnectMode(false);
    setPlacingTask(null);
    setTaskPicker({optional, connectToSelected: Boolean(task || taskSelection==='$start')});
  };
  const confirmTaskType=(kind:TaskKind, optional:boolean, connectToSelected:boolean)=>{
    setTaskKind(kind);
    setTaskPicker(null);
    setConnectMode(false);
    setPlacingTask({kind, optional, connectToSelected});
    setMessage(`点击编排画布放置「${taskNames[kind]}」节点（Esc 取消）`);
  };
  const placeNewTaskAt=(x:number,y:number)=>{
    if(!placingTask)return;
    const next=makeTask(uid('task'),placingTask.kind);
    editTasks(g=>insertTaskAt(g,next,{x,y},taskSelection,placingTask.optional,placingTask.connectToSelected));
    setPlacingTask(null);
    selectTask(next.id);
    setMessage(`已放置「${taskNames[placingTask.kind]}」任务节点`);
  };
  const finishPick=(id:string)=>{
    if(!picking)return;
    const region=content?.regions[id];
    if(!region||region.unplaced){setMessage('请选一个已经放置的点或区域');return;}
    const requesting=mission?.tasks.find(t=>t.id===picking.id);
    if((picking.id==='$start'||requesting?.kind==='CHECKPOINT')&&region.type!=='POINT'){
      setMessage('出生点和检查点只能绑定定位点');return;
    }
    if(picking.id==='$start') editTasks(g=>{g.start={spawnPointRef:id};});
    else editTasks(g=>{const t=g.tasks.find(n=>n.id===picking.id);if(t)t[picking.field]=id;});
    setTool('select');setRegionStart(null);setPickTask(null);setWorkspace('flow');selectTask(picking.id);
  };
  const sceneSelect=(next:Selection)=>{
    if (drawing && next.kind==='region') {
      const p=content.regions[next.id];
      if (p && p.type==='POINT' && !p.unplaced) appendWaypoint(p.min,next.id);
      else setMessage('请选已放置的定位点');
    } else if (picking && next.kind==='region') finishPick(next.id);
    else if (!picking) setSelection(next);
  };
  const addFlowObject = () => isZone ? addZoneObject('post') : isEndless ? addLayerRule() : openTaskPicker(false);
  const entityCatalogRevision = useEntityCatalogRevision(presets.length > 0);
  const entityNames = useEntityNames(presets.map(entity => entity.entityType), entityCatalogRevision);
  const entityLabel = (entity: EntityPreset) => {
    const name = entity.displayName?.trim();
    return name && name !== entity.entityType ? name : entityNames.get(entity.entityType) || '实体预设';
  };

  const selectionLabel = (() => {
    if (!content) return '未加载副本';
    switch (selection.kind) {
      case 'none': return '未选择对象';
      case 'folder': return sceneEntries(content).find(entry => entry.key === selection.key)?.name || '文件夹';
      case 'template': return '副本属性';
      case 'transition': return '阶段转移';
      case 'region': return content.regions[selection.id]?.displayName || '区域';
      case 'entityPreset': return content.entityPresets[selection.id] ? entityLabel(content.entityPresets[selection.id]) : '实体预设';
      case 'checkpoint': return content.checkpoints[selection.id]?.displayName || '检查点';
      case 'display': return content.sceneDisplays?.[selection.id]?.displayName || '展示对象';
      case 'visual': return content.visualAssets?.[selection.id]?.displayName || '视觉资源';
      case 'endless': return selection.section === 'rule' ? content.endless?.rules.find((rule: any) => rule.id === selection.id)?.name || '层规则'
        : ({ general: '房间与推进', growth: '成长曲线', rewards: '阶段奖励', exit: '结束与恢复' } as any)[selection.section];
      default: return '已选择对象';
    }
  })();

  const searchText = (search || '').trim().toLowerCase();
  const match = (name: string, id: string) => !searchText
    || name.toLowerCase().includes(searchText) || id.toLowerCase().includes(searchText);
  const libraryText=librarySearch.trim().toLowerCase();
  const libraryMatch=(...values:string[])=>values.some(value=>value?.toLowerCase().includes(libraryText));
  const entityRows=presets.map(entity=>({entity,name:entityLabel(entity),typeName:entityNames.get(entity.entityType)}))
    .filter(({entity,name,typeName})=>libraryMatch(name,entity.id,entity.entityType,typeName || ''));
  const visualRows=Object.values(content?.visualAssets || {}).filter((item:any)=>libraryMatch(item.displayName,item.id));
  const [archiveReceipts,setArchiveReceipts]=useState<Awaited<ReturnType<typeof api.applications>>>([]);
  const archiveRead=useRef(0);
  const receiptsKnown = Array.isArray(props.applications);
  const currentApplications: DungeonApplication[] = (props.applications || []).filter((item: DungeonApplication) => item.revision === draft?.publishedRevision);
  const rejected = currentApplications.filter(item => item.state === 'REJECTED').length;
  const applied = currentApplications.filter(item => item.state === 'APPLIED').length;
  const queued = currentApplications.find(item => item.state === 'PENDING');
  const applicationStatus = currentApplications.map(item => item.nodeId + ' · ' + applicationText(item)).join('\n')
    || (receiptsKnown ? '等待节点回执' : '正在核对该发布版本的回执');
  const placementDraft: Region | null = props.placementDraft;
  const placementTitle = placementDraft?.type === 'POINT' ? '创建点' : '创建区域';
  const protectedSelection = selection.kind === 'region' && selection.id === 'template_bounds'
    || selection.kind === 'checkpoint' && selection.id === INITIAL_CHECKPOINT;
  const errorsCount = errors.length;
  const warningsCount = issues.length - errorsCount;
  const modeName = isZone ? '单人开放战区' : content?.orchestrationMode === 'WAVE_ARENA' ? '波次挑战'
    : content?.orchestrationMode === 'TOWER_ROGUELIKE' ? '爬塔肉鸽'
    : content?.orchestrationMode === 'ENDLESS' ? '无尽模式'
    : content && !['STAGE_ROUTES','ENDLESS'].includes(content.orchestrationMode) ? content.orchestrationMode : '阶段副本';

  return (
    <div className={`editor${leftCollapsed ? ' left-collapsed' : ''}${rightCollapsed ? ' right-collapsed' : ''}${focusMode ? ' focus-mode' : ''}${tool !== 'select' ? ' placing' : ''}`}>
      <input ref={visualUpload} type="file" accept="image/png,.png" hidden aria-label="导入PNG文件" onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file || !content || readOnly) return;
        const target = selectedId;
        setMessage('正在上传图片…');
        try {
          const image = await uploadPng(file);
          if (currentTemplate.current !== target) return;
          const id = uid('visual');
          props.onChange((next: TemplateContent) => { (next.visualAssets ??= {})[id] = { id, displayName: file.name.replace(/\.png$/i, ''),
            mediaType: 'IMAGE', mimeType: 'image/png', ...image }; });
          setSelection({ kind: 'visual', id }); setWorkspace('scene'); setCreateOpen(false); setLibraryOpen(false);
          setMessage('图片已导入工作副本，请保存草稿。');
        } catch (error) { if (currentTemplate.current === target) setMessage(error instanceof Error ? error.message : String(error)); }
      }} />
      <header className="appbar">
        {props.onBackToList ? (
          <button type="button" className="studio-back-btn" onClick={props.onBackToList} aria-label="返回副本列表" title="返回副本列表">
            <Icon name="arrow" className="back-arrow" />
            <span>返回列表</span>
          </button>
        ) : (
          <span className="studio-brand">副本编辑器</span>
        )}
        <div className="primary-tabs" role="tablist" aria-label="工作区">
          <button className={workspace === 'scene' ? 'active' : ''} role="tab"
            aria-selected={workspace === 'scene'} onClick={() => props.switchWorkspace('scene')}>
            <Icon name="scene" />场景
          </button>
          <button className={workspace === 'flow' ? 'active' : ''} role="tab"
            aria-selected={workspace === 'flow'} disabled={readOnly} onClick={() => props.switchWorkspace('flow')}>
            <Icon name="flow" />编排
          </button>
        </div>
        <div className="mode-switch">
          <span className="mode-caption">副本</span>
          <SelectMenu aria-label="选择副本" disabled={busy} value={selectedId || ''} onValueChange={choice => {
            if (choice) void loadDungeon(choice);
          }}>
            {dungeons.length === 0 && <option value="">（无副本）</option>}
            {dungeons.map((item: any) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
          </SelectMenu>
        </div>
        <div className="appbar-end">
          <EditorConnectionStatus dungeonId={selectedId} />
          <button className="icon-button" title="版本历史" aria-label="版本历史"
            onClick={() => setRevisionsOpen(true)}><Icon name="more" /></button>
          <button className="icon-button" title="快捷键与功能清单" aria-label="快捷键与功能清单"
            onClick={() => setHelpOpen(true)}><Icon name="help" /></button>
        </div>
      </header>

      <div className="commandbar">
        <button className="project-title" onClick={() => setRevisionsOpen(true)} title="查看发布版本">
          <span className="project-symbol"><Icon name="cube" /></span>
          <span id="project-name">{displayName || '未加载副本'}</span>
          <span className="project-context">工作副本</span>
        </button>
        <div className="document-state">
          <span className="dot" style={{ background: dirty ? '#d8bc8b' : '#8a8a8a' }} />
          <span>{draft ? `草稿 v${draft.draftRevision} · ${props.numberEditing ? '输入中' : dirty ? '有未保存修改':'已保存'}` : '未载入'}</span>
        </div>
        <div className="history-actions">
          <button className="icon-button" title="撤销 Ctrl+Z" aria-label="撤销" disabled={!props.canUndo || busy} onClick={props.undo}><Icon name="undo" /></button>
          <button className="icon-button" title="重做 Ctrl+Shift+Z" aria-label="重做" disabled={!props.canRedo || busy} onClick={props.redo}><Icon name="redo" /></button>
        </div>
        <div className="command-actions">
          {(isZone || content?.orchestrationMode==='WAVE_ARENA') && <button className="button quiet" disabled={!draft?.publishedRevision || busy || readOnly}
            title="单独保存已发布副本的编组、战斗参数与首领配置" onClick={()=>setEncounterOpen('groups')}>战斗配置</button>}
          {(isZone || content?.orchestrationMode==='WAVE_ARENA') && <button className="button quiet" disabled={!draft?.publishedRevision || busy || readOnly}
            title="单独保存已发布副本的掉落，下一局生效" onClick={()=>setLootOpen(true)}>掉落配置</button>}
          {lootOpen && <LootEditor key={selectedId} template={selectedId} name={displayName} target={zoneTarget}
            baseRewards={()=>{setLootOpen(false);setEncounterOpen('rewards');}} close={()=>setLootOpen(false)}/>}
          {encounterOpen && <EncounterEditor key={selectedId} template={selectedId} name={displayName} target={zoneTarget}
            initial={encounterOpen} loot={()=>{setEncounterOpen(null);setLootOpen(true);}} close={()=>setEncounterOpen(null)}/>}
          <button className={'application-status'+(rejected ? ' error':'')} title={applicationStatus} disabled={!draft?.publishedRevision} onClick={props.showPublication}>
            {draft?.publishedRevision ? `发布 v${draft.publishedRevision} · ${rejected ? applied+' 已应用 / '+rejected+' 拒绝' : applied ? applied+' 节点已应用' : queued?.attempts ? '重试中' : receiptsKnown ? '等待游戏' : '回执待查'}` : '尚未发布'}
          </button>
          <button className="button quiet" disabled={!draft || busy || readOnly} onClick={() => void save()}>
            <Icon name="save" />保存草稿
          </button>
          <button className="button quiet" disabled={!draft || busy} onClick={() => { setHelpOpen(true); }}><Icon name="play" />游戏内测试说明</button>
          <button className="button primary" disabled={!draft || busy || readOnly} onClick={() => void publish()}>
            <Icon name="publish" />发布
          </button>
        </div>
      </div>

      <div className="workspace">
        <aside id="outline-panel" className="outline-panel" aria-label="对象列表">
          <div className="panel-heading">
            <span>{workspace === 'scene' ? '场景大纲' : isZone ? '战区大纲' : isEndless ? '层规则' : '任务大纲'}</span>
            <div>
              <button className="icon-button" title="发布前审查" aria-label="校验问题"
                onClick={() => setProblemsOpen(!problemsOpen)}><Icon name="alert" /></button>
              <button className="icon-button" title="收起大纲" aria-label="收起大纲"
                onClick={() => setLeftCollapsed(true)}><Icon name="list" /></button>
            </div>
          </div>
          <div className="outline-search">
            <Icon name="search" />
            <input id="object-search" placeholder="搜索名称或 ID" aria-label="搜索名称或 ID"
              value={search} onChange={(event) => setSearch(event.target.value)} />
            <kbd>/</kbd>
          </div>
          <div className="outline-toolbar">
            <span className="badge">{workspace === 'scene' ? 'SHARED SCENE' : isZone ? '战区' : isEndless ? '无尽' : '任务'}</span>
            <button className="button small quiet" disabled={readOnly || !content} onClick={() => {
              if (workspace === 'flow') addFlowObject();
              else setCreateOpen(true);
            }}><Icon name="plus" />{workspace === 'flow' ? isZone ? '添加据点' : isEndless ? '新建层规则' : '添加任务' : '新建对象'}</button>
          </div>
          <div className="outline-scroll" ref={outlineScroll}
            onScroll={event => outlinePositions.current.set(outlineKey, event.currentTarget.scrollTop)}>
            {readOnly && !busy && <p className="field-note">「{modeName}」已暂时废弃，等待重新设计。当前仅供查看原有配置与历史版本。</p>}
              <div hidden={workspace !== 'scene'} className="outline-workspace">
                <div className="tree-root">
                  <div className={`tree-row${props.sceneSelection.kind === 'template' ? ' active' : ''}`}
                    onClick={() => setSelection({ kind: 'template' })}>
                    <span className="row-icon"><Icon name="scene" /></span>
                    <span className="tree-name">{draft?.displayName || '副本'}</span>
                    <span className="row-meta">SCENE</span>
                  </div>
                </div>
                {content && <SceneOutline key={selectedId} content={content} selection={props.sceneSelection} search={search || ''}
                  readOnly={readOnly} entityNames={entityNames} onSelect={sceneSelect} onChange={props.onChange} />}
              </div>
            {workspace === 'flow' && (isZone ? <ZoneOutline zone={content.openZone} search={search || ''} target={zoneTarget} select={selectZone}/> : mission ? <MissionOutline graph={mission} selected={taskSelection} select={id=>{selectTask(id);setTaskFocus(last=>({id,serial:(last?.serial??0)+1}));}} search={search||''} edit={editTasks} locked={readOnly}/> : isEndless ? (
              <>
                <div className={`tree-row${selection.kind === 'endless' && selection.section === 'general' ? ' active' : ''}`} onClick={() => setSelection({ kind: 'endless', section: 'general' })}><Icon name="scene" /><span className="tree-name">房间与推进</span></div>
                <div className="tree-group-title">层规则<span className="count">{content?.endless?.rules.length || 0}</span></div>
                {(content?.endless?.rules || []).filter((rule: any) => match(rule.name, rule.id)).map((rule: any) => <div key={rule.id}
                  className={`tree-row${selection.kind === 'endless' && selection.id === rule.id ? ' active' : ''}`}
                  onClick={() => setSelection({ kind: 'endless', section: 'rule', id: rule.id })}><Icon name="target" /><span className="tree-name">{rule.name}</span><span className="row-meta">{ENDLESS_KINDS[rule.kind as keyof typeof ENDLESS_KINDS]} /{rule.every}</span></div>)}
                <div className="outline-divider" />
                {([['growth', '成长曲线'], ['rewards', '阶段奖励'], ['exit', '结束与恢复']] as const).map(([section, label]) => <div key={section}
                  className={`tree-row${selection.kind === 'endless' && selection.section === section ? ' active' : ''}`} onClick={() => setSelection({ kind: 'endless', section })}><Icon name="settings" /><span className="tree-name">{label}</span></div>)}
                <div className="outline-note">按层段复用房间，持续逐层推进。玩法参数在发布后固定于该次挑战。</div>
              </>
            ) : null
            )}
          </div>
          <div className="outline-footer">
            <button className="button quiet" onClick={() => {setLibrarySearch('');setLibraryOpen(true);}}>
              <Icon name="folder" />资源浏览器
            </button>
            <button className="icon-button" title="新建对象" aria-label="新建对象" disabled={readOnly || !content} onClick={() => {
              if (workspace === 'flow') addFlowObject();
              else setCreateOpen(true);
            }}><Icon name="plus" /></button>
          </div>
        </aside>

        <PanelResizer side="left" />

        <main className="workarea">
          <div className="viewport-toolbar">
            <button className="icon-button" title="展开或收起大纲" aria-label="展开或收起大纲"
              onClick={() => setLeftCollapsed(!leftCollapsed)}><Icon name="list" /></button>
            <button className="icon-button" title="展开或收起属性" aria-label="展开或收起属性"
              onClick={() => setRightCollapsed(!rightCollapsed)}><Icon name="settings" /></button>
<button className={`icon-button${focusMode ? ' active' : ''}`} title="专注视口 Tab" aria-label="专注视口" onClick={() => setFocusMode(!focusMode)}><Icon name="focus" /></button>
            <span className="toolbar-divider" />
            {workspace === 'scene' ? (
              <>
                <div className="breadcrumb"><Icon name="scene" /><span>场景视口</span><span className="muted">{topView?'正交俯视':'透视'}</span></div>
                <span className="spacer" />
                <button className={`button small quiet${tool === 'select' ? ' active' : ''}`}
                  onClick={() => { setTool('select'); setRegionStart(null); }}><Icon name="point" />选择</button>
                <button className={`button small quiet${tool === 'point' ? ' active' : ''}`}
                  disabled={readOnly || !scene} onClick={() => { setTool('point'); setRegionStart(null); }}><Icon name="point" />放置点</button>
                <button className={`button small quiet${tool === 'region' ? ' active' : ''}`}
                  disabled={readOnly || !scene} onClick={() => { setTool('region'); setRegionStart(null); }}><Icon name="region" />框选区域</button>
                <span className="toolbar-divider" />
                <button className="button small quiet" onClick={() => setHelpOpen(true)}>
                  <Icon name="cube" />游戏建造
                </button>
                <button className="icon-button" title="聚焦视口" aria-label="聚焦视口"
                  disabled={!scene?.scene} onClick={() => setCameraCommand((value: any) => ({ id: value.id + 1, type: 'fit' }))}><Icon name="focus" /></button>
              </>
            ) : isZone ? (
              <><div className="breadcrumb"><Icon name="flow"/><span>单人开放战区</span></div><span className="spacer"/>
                <button className="button small quiet" disabled={readOnly} onClick={() => addZoneObject('post')}>＋ 据点</button>
                <button className="button small quiet" disabled={readOnly} onClick={() => addZoneObject('route')}>＋ 巡逻路线</button>
                <button className="button small quiet" disabled={readOnly} onClick={() => addZoneObject('road')}>＋ 道路巡逻队</button>
                <button className="button small primary" disabled={readOnly} onClick={() => addZoneObject('box')}>＋ 箱池</button></>
            ) : mission ? (
              <div className="mission-toolbar">
                <button className="button small primary" disabled={readOnly} onClick={()=>openTaskPicker(false)}><Icon name="plus"/>添加任务</button>
                <button className="button small quiet" disabled={readOnly||!mission.tasks.length} onClick={()=>openTaskPicker(true)}>添加可选任务</button>
                <span className="toolbar-divider"/>
                <SelectMenu aria-label="连线类型" value={dotted?'optional':'required'} onValueChange={choice => {setDotted(choice==='optional');setPlacingTask(null);setConnectMode(true);}}>
                  <option value="required">实线 · 必需前置</option><option value="optional">虚线 · 可选关联</option></SelectMenu>
                <button className={'button small'+(connectMode?' active':' quiet')} disabled={readOnly} onClick={()=>{setPlacingTask(null);setConnectMode(!connectMode);}}>连线</button>
              </div>
            ) : isEndless ? (
              <><div className="breadcrumb"><Icon name="flow" /><span>无尽演进</span></div><span className="spacer" />
                <button className="button small quiet" onClick={addLayerRule}><Icon name="plus" />新增层规则</button></>
            ) : null
            }
          </div>

          <div className="canvas-host">
              <div className="scene-workspace-layer" hidden={workspace !== 'scene'}>
                <SceneView
                  hasTemplate={Boolean(content)} onProjectionChange={setTopView} key={selectedId || 'empty'} active={workspace === 'scene'}
                  scene={scene?.scene || null}
                  content={content || emptyContent()}
                  selection={props.sceneSelection}
                  tool={tool}
                  regionStart={regionStart}
                  cameraCommand={cameraCommand}
                  assets={assets}
                  atlasUrl={atlasUrl}
                  assetsError={assetsError}
                  patrolRoute={selectedRoute} choosingTaskRegion={Boolean(picking)} onSelect={sceneSelect}
                  onPickBlock={(block,hit)=>{
                    if (drawing) {
                      if (!hit || hit.normal.y < .5) { setMessage('请点击可站立地面的上表面');return; }
                      appendWaypoint(block);
                      return;
                    }
                    if(!picking){props.onPickBlock(block);return;}
                    if(picking.id==='$start'){
                      if(!hit||hit.normal.y<0.5){setMessage('请选择能站立的地面上表面');return;}
                      if(!props.canPlaceAt(block))return;
                      props.onChange((next:TemplateContent)=>{
                        const point=newPointAt(next,block);
                        point.displayName='初始出生点';
                        (next.taskGraph??=emptyTasks()).start={spawnPointRef:point.id};
                      });
                      setTool('select');setRegionStart(null);setPickTask(null);setWorkspace('flow');selectTask('$start');
                      return;
                    }
                    if(pickingNpc&&(!hit||hit.normal.y<0.5)){setMessage('请选择 NPC 能站立的地面上表面');return;}
                    // The mesh hit supplies both the solid voxel and the adjacent placement cell.
                    const position=!pickingNpc&&pickingTask?.kind==='INTERACT'&&hit?hit.voxel:block;
                    if(!props.canPlaceAt(position))return;
                    if(tool==='region'&&!regionStart){setRegionStart({block:position,quick:false});return;}
                    props.onChange((next:TemplateContent)=>{
                      const t=next.taskGraph?.tasks.find(n=>n.id===picking.id);if(!t)return;
                      const selected=tool==='region'?newVolume(next,regionStart,position):newPointAt(next,position);
                      if(pickingNpc)selected.displayName=(next.entityPresets[t.entity]?.displayName||'NPC')+(tool==='region'?'刷新区域':'站位');
                      t[picking.field]=selected.id;
                    });
                    setTool('select');setRegionStart(null);setPickTask(null);setWorkspace('flow');selectTask(picking.id);
                  }}
                  canQuickPlace={Boolean(!picking && !drawing && scene?.scene && content && !readOnly && !busy && !placementDraft)}
                  onQuickPlace={props.onQuickPlace}
                  canResizeRegions={!drawing && !picking && !readOnly && !busy}
                  onResizeRegion={props.onResizeRegion}
                  onPreviewRegion={setPreviewRegion} hiddenRegions={hiddenRegions}
                />
                {picking&&<div className="placement-banner"><span>{picking.id==='$start'?'选择定位点，或点击地面创建出生点':tool==='region'?(regionStart?'选择区域第二角，完成绑定':'选择区域第一角'):pickingNpc?'选点或区域，或点击地面设置 NPC 站位':'选点或区域，或点击物品方块'}</span>
                  <button className="button small quiet" onClick={()=>{setTool('select');setRegionStart(null);setPickTask(null);setWorkspace('flow');selectTask(picking.id);}}>取消选取</button></div>}
                <div className="world-labels">
                  <strong>{draft?.displayName || '副本'} / 导演视图</strong>
                  <span>WORLD · LOCAL PREVIEW{assets ? ' · CLIENT RESOURCES' : assetsError ? ' · COLOR FALLBACK' : ''}</span>
                </div>
                <div className="viewport-corner">{soloFolder && <button className="button small" onClick={()=>setSoloFolder(null)}>显示全部对象</button>}
                  <button className="button small" disabled={!scene?.scene} onClick={() => setCameraCommand((value: any) => ({ id: value.id + 1, type: 'fit' }))}>
                    <Icon name="cube" />全景
                  </button>
                  <button className="button small" disabled={!scene?.scene} onClick={() => setCameraCommand((value: any) => ({ id: value.id + 1, type: 'focus' }))}>
                    <Icon name="focus" />聚焦 F
                  </button>
                </div>
                {drawing && <div className="placement-banner route-placement">
                  <span>{drawing.name} · {drawing.pointRefs.length} / 64　点击地面或大纲定位点</span>
                  <button type="button" className="button small" disabled={!drawing.pointRefs.length} onClick={()=>
                    props.onChange((next:TemplateContent)=>next.openZone?.patrolRoutes?.find(r=>r.id===drawing.id)?.pointRefs.pop())}>移除末点</button>
                  <button type="button" className="button small primary" onClick={finishDrawing}>完成路线</button>
                </div>}
                {!drawing && !picking && (tool !== 'select' || regionStart) && (
                  <div className="placement-banner">
                    <Icon name={tool === 'point' ? 'point' : 'region'} />
                    <span>{props.replacingRegion ? '点击方块表面确定新位置（保留原尺寸和朝向）' : tool === 'point' ? '点击方块表面放置一个点' : regionStart ? '左键点击方块面选择第二角' : '点击方块设置区域第一角'}</span>
                    <button className="button small quiet" onClick={() => { setTool('select'); setRegionStart(null); }}>Esc 取消</button>
                  </div>
                )}
                <div className="axis-gizmo"><span className="x">X</span><span className="y">Y</span><span className="z">Z</span></div>
              </div>
            {workspace === 'flow' && content && (
              isZone ? <NumericInputState.Provider value={props.setNumberEditing}>
                <ZoneWorkspace key={selectedId + zoneTarget.kind + zoneTarget.id} content={content}
                  target={zoneTarget} change={props.onChange} readOnly={readOnly} select={selectZone}
                  haveScene={!!scene?.scene}
                  draw={id=>{setPickTask(null);setRegionStart(null);setWorkspace('scene');setTool('point');setPlacingRoute(id)}}/>
              </NumericInputState.Provider> : mission ? <MissionGraphView key={selectedId} sources={storyLibrary.library.scripts} focus={taskFocus} regions={content.regions} graph={mission} selected={taskSelection} select={selectTask} edit={editTasks}
                initialViewport={graphViewports.current.get(selectedId)} onViewportChange={value=>rememberGraphViewport(selectedId,value)} locked={readOnly} optional={dotted} connectMode={connectMode} cancel={()=>setConnectMode(false)} fit={props.graphFitRequest}
                placingNode={placingTask ? { title: taskNames[placingTask.kind], badge: placingTask.optional ? '可选' : '主线', eyebrow: '点击画布放置任务' } : null}
                onPlaceNode={placeNewTaskAt}
                onCancelPlace={() => { setPlacingTask(null); setMessage('已取消放置任务'); }}/>
              : isEndless ? <EndlessWorkspace content={content} selection={selection} onSelect={props.navigateSelection} /> : null
            )}
            {!content && <div className="empty"><Icon name="info" /><h3>未载入副本</h3><p>请确认游戏权威节点已连接，或返回副本列表导入副本定义。</p></div>}
          </div>
        </main>

        <PanelResizer side="right" />

        <aside id="inspector-panel" className="inspector-panel" aria-label="属性面板">
          <div className="panel-heading">
            <span>属性</span>
            <div>
              <button className="icon-button" title="删除所选对象" aria-label="删除对象"
                disabled={!content || readOnly || protectedSelection || selection.kind === 'template' || selection.kind === 'none'} onClick={deleteSelection}><Icon name="more" /></button>
              <button className="icon-button" title="收起属性" aria-label="收起属性"
                onClick={() => setRightCollapsed(true)}><Icon name="list" /></button>
            </div>
          </div>
          <NumericInputState.Provider value={props.setNumberEditing}>{content && (
            workspace==='flow' && mission ? link ? <MissionLinkInspector key={edgeId(link)} graph={mission} edge={link} edit={editTasks} locked={readOnly} select={selectTask}/> : task ? <MissionTaskInspector key={selectedId+'/'+task.id} {...storyLibrary} templateId={selectedId} viewCache={inspectorViews.current} remove={deleteSelection} fieldRequest={props.fieldRequest} navigate={props.navigateSelection} content={content} task={task} edit={editTasks} locked={readOnly}
              pick={field=>{setPickTask({template:selectedId,id:task.id,field});setTool('select');setRegionStart(null);setWorkspace('scene');}}/> :
              taskSelection==='$start' ? <MissionStartInspector content={content} edit={editTasks} locked={readOnly}
                pick={()=>{setPickTask({template:selectedId,id:'$start',field:'region'});setTool('select');setRegionStart(null);setWorkspace('scene');}}/> :
              <div className="outline-note">选择任务节点可修改目标、HUD 和场景指引。</div> :
            selection.kind === 'endless' ? <EndlessInspector content={content} selection={selection} readOnly={readOnly}
              onChange={props.onChange} onSelect={props.navigateSelection} /> : <Inspector fieldRequest={props.fieldRequest} viewCache={inspectorViews.current}
              content={content}
              templateId={selectedId}
              displayName={displayName}
              draftRevision={draft?.draftRevision ?? 0}
              publishedRevision={draft?.publishedRevision ?? 0}
              dirty={dirty}
              applicationStatus={applicationStatus}
              entityCatalogRevision={entityCatalogRevision}
              onOpenRevisions={() => { setRevisionPreview(null); setRevisionsOpen(true); }}
              onFocusRegion={workspace === 'scene' && scene?.scene
                ? () => setCameraCommand((value: any) => ({ id: value.id + 1, type: 'focus' })) : undefined}
              onReplaceRegion={workspace === 'scene' && scene?.scene && selection.kind === 'region' && selection.id !== 'template_bounds'
                ? () => props.onReplaceRegion(selection.id) : undefined}
              previewRegion={previewRegion} onSoloFolder={key=>setSoloFolder(key===soloFolder?null:key)} soloFolder={soloFolder}
              regionVisible={selection.kind !== 'region' || !hiddenRegions.has(selection.id)}
              onRegionVisibility={selection.kind === 'region' && selection.id !== 'template_bounds' ? visible => {
                const next = new Set(hiddenRegions);
                if (visible) next.delete(selection.id); else next.add(selection.id);
                setHiddenByTemplate(previous => ({ ...previous, [selectedId]: next }));
              } : undefined}
              onRename={setDisplayName}
              readOnly={readOnly}
              selection={selection}
              issues={issues}
              onSelect={props.navigateSelection}
              onChange={props.onChange}
              onDelete={deleteSelection}
            />
          )}
          </NumericInputState.Provider><div className="inspector-footnote">编辑工作副本<span>Ctrl+Z 撤销 · Ctrl+S 保存</span></div>
        </aside>
      </div>

      {props.conflict && draft && props.working && <DraftConflictPanel key={props.conflict.draftRevision} base={draft} working={props.working} remote={props.conflict} onExport={props.exportWorkingCopy} onReload={props.onReloadConflict} onMerge={props.onMergeConflict}/>}
      {problemsOpen && <PublicationReview issues={issues} game={props.review.result} pending={props.review.pending} error={props.review.error}
        revision={draft?.draftRevision} busy={busy} onRun={props.onReview} onSelect={props.navigateProblem} onClose={() => setProblemsOpen(false)} />}

      <footer className="statusbar">
        <button className={errorsCount ? 'danger' : warningsCount ? 'warning' : ''} onClick={() => setProblemsOpen(!problemsOpen)}>
          <Icon name={errorsCount ? 'alert' : 'check'} />
          <span>{!content ? '未载入' : props.numberEditing ? '编辑中' : errorsCount ? `问题 ${errorsCount} 错误` : warningsCount ? `问题 ${warningsCount} 警告` : '本地检查通过'}</span>
        </button>
        <span className="status-divider" />
        <span id="selection-status">{selectionLabel}</span>
        <span className="status-spacer" />
        <span id="operation-status" role="status">{dirty && message.startsWith('草稿已保存') ? '上次操作 · ' : ''}{message}</span>
        <span className="status-divider" />
        <span id="mode-status">{modeName} / {workspace === 'scene' ? '场景' : '编排'}</span>
      </footer>

      {(helpOpen || createOpen || libraryOpen) && (
        <div className="modal-mask" onClick={() => { setHelpOpen(false); setCreateOpen(false); setLibraryOpen(false); }}>
          <div className="modal small-modal" role="dialog" aria-modal="true" aria-label={createOpen ? '新建场景对象' : libraryOpen ? '资源浏览器' : '操作帮助'} onClick={(event) => event.stopPropagation()}>
            <div className="panel-heading"><span>{createOpen ? '新建场景对象' : libraryOpen ? '资源浏览器' : '操作帮助'}</span>
              <button className="icon-button" aria-label="关闭弹窗" onClick={() => { setHelpOpen(false); setCreateOpen(false); setLibraryOpen(false); }}><Icon name="close" /></button></div>
            <div className="form-body">
              {createOpen ? <>
                <button className="entry-row" disabled={!content} onClick={() => { setTool('point'); setRegionStart(null); setWorkspace('scene'); setCreateOpen(false); }}><Icon name="point" />放置点<span className="muted">点击方块表面</span></button>
                <button className="entry-row" disabled={!content} onClick={() => { setTool('region'); setRegionStart(null); setWorkspace('scene'); setCreateOpen(false); }}><Icon name="region" />体积区域<span className="muted">依次选择两个角</span></button>
                <button className="entry-row" disabled={!content} onClick={() => { addEntityPreset(); setCreateOpen(false); }}><Icon name="entity" />实体预设</button>
                <button className="entry-row" disabled={!content} onClick={() => visualUpload.current?.click()}><Icon name="image" />导入PNG视觉资源</button>
                <button className="entry-row" disabled={!content} onClick={() => {
                  const id = uid('display'); props.onChange((next: TemplateContent) => createSceneDisplay(next, id, Object.keys(next.visualAssets || {})[0] || ''));
                  setSelection({ kind: 'display', id }); setCreateOpen(false);
                }}><Icon name="display" />场景展示对象</button>
              </> : libraryOpen ? <>
                <input className="library-search" aria-label="搜索资源" placeholder="搜索资源名称或 ID" value={librarySearch} onChange={e=>setLibrarySearch(e.target.value)}/>
                <button className="button small outlined" disabled={readOnly || !content} onClick={() => visualUpload.current?.click()}>导入PNG</button>
                <p className="hint">选择图片可预览、替换、设为封面或创建场景展示。</p>
                {visualRows.map((asset: any) => <button className="entry-row" key={asset.id} onClick={() => { setSelection({ kind: 'visual', id: asset.id }); setLibraryOpen(false); }}><Icon name="image" /><span className="entry-copy">{asset.displayName || asset.id}<small>{asset.id}</small></span></button>)}
                {entityRows.map(({ entity, name, typeName }) => (
                  <button className="entry-row" key={entity.id} title={entity.entityType} onClick={() => { props.navigateSelection({ kind: 'entityPreset', id: entity.id }); setLibraryOpen(false); }}>
                    <Icon name="entity" /><span className="entry-copy">{name}{typeName && <small>{typeName}</small>}</span><Icon name="chevron" />
                  </button>
                ))}
                {!visualRows.length && !entityRows.length && <p className="hint">{librarySearch ? '没有匹配的资源':'当前模板没有资源引用。'}</p>}
              </> : <>
                <div className="readout"><span>保存草稿</span><kbd>Ctrl+S</kbd></div>
                <div className="readout"><span>撤销 / 重做</span><kbd>Ctrl+Z / Ctrl+Shift+Z</kbd></div>
                <div className="readout"><span>聚焦对象 / 适应编排</span><kbd>F</kbd></div>
                <div className="readout"><span>搜索 / 专注视口</span><kbd>/ · Tab</kbd></div>
                <div className="readout"><span>取消放置 / 连线</span><kbd>Esc</kbd></div>
                <div className="readout"><span>绕当前焦点旋转</span><kbd>Alt＋左键</kbd></div>
                <div className="readout"><span>原地转向 / 飞行移动</span><kbd>右键拖动 / 右键＋WASD</kbd></div>
                <div className="readout"><span>飞行上移 / 下移</span><kbd>空格或E / Ctrl或Q</kbd></div>
                <div className="readout"><span>平移 / 缩放</span><kbd>中键 / 滚轮或Alt＋右键</kbd></div>
                <p className="hint">飞行时Shift加速，滚轮调整飞行速度；松开右键或Esc停止。拖动节点标题移动位置；输出端口接输入端口会修改真实执行前置。双击阶段进入事件编排。</p>
                <div className="section-title"><h3>游戏建造与测试</h3></div>
                <p className="hint">新建单人战区请使用 <code>/pve admin create_zone &lt;ID&gt; &lt;名称&gt;</code>。在游戏内执行 <code>/pve admin edit {selectedId || '&lt;模板ID&gt;'}</code> 进入建造。发布后的配置由在线游戏导入，再按游戏测试流程验证；网页不会启动游戏或运行副本。</p>
              </>}
            </div>
          </div>
        </div>
      )}

      {taskPicker && mission && (
        <EditorDialog
          title="选择任务类型"
          context="第一步：选择任务类型，确认后点击画布任意位置放置"
          className="task-picker-modal"
          onClose={() => setTaskPicker(null)}
          onApply={() => confirmTaskType(taskKind, taskPicker.optional, taskPicker.connectToSelected)}
          action="进入画布放置"
        >
          <div className="task-picker-body">
            <div className="task-picker-mode-bar">
              <div className="task-picker-segmented" role="group" aria-label="任务性质">
                <button type="button" className={!taskPicker.optional ? 'active' : ''}
                  onClick={() => setTaskPicker({ ...taskPicker, optional: false })}>主线任务</button>
                <button type="button" className={taskPicker.optional ? 'active' : ''}
                  disabled={!mission.tasks.length}
                  onClick={() => setTaskPicker({ ...taskPicker, optional: true })}>可选任务</button>
              </div>
              <label className="task-picker-connect-check">
                <input type="checkbox" checked={taskPicker.connectToSelected}
                  onChange={e => setTaskPicker({ ...taskPicker, connectToSelected: e.target.checked })} />
                <span>放置后自动连接到{task ? `「${task.name || taskNames[task.kind]}」之后` : taskSelection === '$start' ? '「进入副本」之后' : '末尾主线之后'}</span>
              </label>
            </div>
            <div className="task-picker-grid" role="radiogroup" aria-label="任务类型">
              {(Object.entries(taskNames) as [TaskKind, string][]).map(([kind, label]) => {
                const iconName = kind === 'CHECKPOINT' ? 'flag' : kind === 'JUNCTION' ? 'branch' : kind === 'KILL' ? 'entity' : kind === 'DIALOGUE' || kind === 'LISTEN' ? 'chat' : 'target';
                return (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={taskKind === kind}
                    className={`task-picker-card${taskKind === kind ? ' selected' : ''}`}
                    onClick={() => setTaskKind(kind)}
                    onDoubleClick={() => confirmTaskType(kind, taskPicker.optional, taskPicker.connectToSelected)}
                  >
                    <span className="task-picker-card-icon"><Icon name={iconName} /></span>
                    <span className="task-picker-card-copy">
                      <strong>{label}</strong>
                      <small>{taskDescriptions[kind]}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </EditorDialog>
      )}

      {placementDraft && (
        <div className="modal-mask" onClick={props.onCancelPlacement}>
          <form className="modal small-modal" role="dialog" aria-modal="true" aria-label={placementTitle}
            onClick={event => event.stopPropagation()} onSubmit={event => {
              event.preventDefault();
              const input = event.currentTarget.elements.namedItem('name') as HTMLInputElement;
              const name = input.value.trim();
              if (name) props.onConfirmPlacement(name);
              else { input.value = ''; input.reportValidity(); }
            }}>
            <div className="panel-heading"><span>{placementTitle}</span>
              <button type="button" className="icon-button" aria-label="关闭弹窗" onClick={props.onCancelPlacement}><Icon name="close" /></button>
            </div>
            <div className="form-body">
              <label className="field"><span>名称</span>
                <input autoFocus required name="name" defaultValue={placementDraft.displayName} />
              </label>
              <div className="scene-placement-actions">
                <button type="button" className="button" onClick={props.onCancelPlacement}>取消</button>
                <button type="submit" className="button primary" disabled={busy}>确认创建</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {revisionsOpen && draft && (
        <div className="modal-mask" onClick={() => { setRevisionsOpen(false); setRevisionPreview(null); }}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="panel-heading"><span>发布版本 · {draft.id}</span>
              <button className="icon-button" onClick={() => { setRevisionsOpen(false); setRevisionPreview(null); }}><Icon name="close" /></button>
            </div>
            {currentApplications.length > 0 && <div className="review-note"><strong>发布 v{draft.publishedRevision} · 节点回执</strong>{currentApplications.map((item:any) => <p key={item.nodeId}>{item.nodeId} · {applicationText(item)}{item.issues?.map((issue:any,i:number)=><small className="receipt-issue" key={i}>{issue.severity==='ERROR'?'错误':'警告'} · {issue.path} · {issue.message}</small>)}</p>)}</div>}
            <div className="revision-list">
              {revisions.length === 0 && <p className="hint">还没有发布版本</p>}
              {revisions.map((revision: any) => (
                <button key={revision.revision} className="revision-item"
                  onClick={() => {const read=++archiveRead.current;setRevisionPreview(null);setArchiveReceipts([]);
                    void Promise.all([api.revision(draft.id,revision.revision), api.applications(draft.id,revision.revision)]).then(([document,receipts])=>{if(read===archiveRead.current && draft.id===currentTemplate.current){setRevisionPreview(document);setArchiveReceipts(receipts);}}).catch(error=>{if(read===archiveRead.current)setMessage('读取版本失败：'+String(error));});}}>
                  <strong>revision {revision.revision}</strong>
                  <span>{new Date(revision.createdAtEpochMillis).toLocaleString()} · {revision.publishedBy || 'unknown'}</span>
                  <em>{revision.sha256.slice(0, 12)}… · {revision.sizeBytes} B</em>
                </button>
              ))}
            </div>
            {revisionPreview && (
              <div className="revision-preview">
                <div className="panel-heading"><span>revision {revisionPreview.revision} 内容（只读）</span>
                  <button className="button small quiet" onClick={() => setRevisionPreview(null)}>返回</button></div>
                <p className="review-note">{archiveReceipts.length ? archiveReceipts.map(item=>item.nodeId+' · '+applicationText(item)).join(' ｜ ') : '此版本暂无节点回执'}</p>
                <pre>{JSON.stringify(revisionPreview.content, null, 2).slice(0, 20000)}</pre>
              </div>
            )}
          </div>
        </div>
      )}

      {sceneError && !scene && (
        <div className="scene-error-banner">
          场景尚未同步：{sceneError}。在游戏内打开对应建造会话，执行 <code>/pve admin publish</code> 保存场景并通知编辑器。
        </div>
      )}
    </div>
  );
}

function emptyContent(): TemplateContent {
  return {
    orchestrationMode: 'STAGE_ROUTES',
    regions: {},
    entityPresets: {},
    checkpoints: {},
    stages: []
  };
}
