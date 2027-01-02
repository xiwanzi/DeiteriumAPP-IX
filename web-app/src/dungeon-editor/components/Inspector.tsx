import { useLayoutEffect, useRef, useState } from 'react';
import { InspectorIdentity, InspectorTabs } from './InspectorNavigation';
import type { Selection, TemplateContent } from '../types';
import { INITIAL_CHECKPOINT } from '../model';
import { VisibleSections, EmptySelection as Empty } from './EditorFields';
import type { InspectorProps as Props } from './inspector/InspectorProps';
import { sceneEntries } from '../sceneOrganization';
import { SceneFolderInspector } from './inspector/SceneFolderInspector';
import { RegionInspector } from './inspector/RegionInspector';
import { EntityPresetInspector } from './inspector/EntityPresetInspector';
import { TemplateCheckpointInspector } from './inspector/CheckpointInspector';
import { SceneDisplayInspector } from './inspector/SceneDisplayInspector';
import { TemplateInspector } from './inspector/TemplateInspector';
import { VisualAssetInspector } from './VisualAssetInspector';

const TAB_SECTIONS: Record<string, string[]> = {
  '基础': ['基本', '视口', '实体', '绑定', '只读', '阶段', '路线', '说明', '模板', '运行规则', '基础', '保存规则', '内容', '完成规则'],
  '变换': ['坐标（模板局部坐标）'], '引用': ['引用'], '内容': ['内容'],
  '指引': ['指引', 'HUD 指引'], '触发': ['触发'], '完成': ['完成'], '前置': ['执行前置'],
  '动作': ['激活动作', '完成动作'], '入口': ['入口展示', '推荐配装'], '版本': ['版本状态'],
  '属性': ['实体属性', '击杀经验'], '承伤规则': ['承伤说明', '固有元素', '元素倍率', '枪械类别', '具体枪械'],
  '掉落': ['掉落方式', '实体掉落'], '高级': ['NBT 补丁', '引用'],
  '奖励': ['首通奖励', '后续通关', '结算']
  , 'MMO': ['MMO战斗参数']
};

export function Inspector(props: Props & { viewCache?: Map<string, { tab: number; scroll: number }> }) {
  const [activeTab, setActiveTab] = useState({ key: '', index: 0 });
  const localViews = useRef(new Map<string, { tab: number; scroll: number }>());
  const views = props.viewCache || localViews.current;
  const bodyRef = useRef<HTMLDivElement>(null);
  const { content, selection, onDelete } = props;
  const meta = inspectorMeta(content, selection);
  const tabs = inspectorTabs(selection);
  const selectionKey = JSON.stringify(selection);
  const viewKey = props.templateId + ':' + selectionKey;
  const tab = Math.min(tabs.length - 1, activeTab.key === viewKey ? activeTab.index : views.get(viewKey)?.tab || 0);
  useLayoutEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = views.get(viewKey)?.scroll || 0; }, [viewKey]);
  const goTab = (index: number) => {
    setActiveTab({ key: viewKey, index });
    views.set(viewKey, { tab: index, scroll: 0 });
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };
  const lastField = useRef(0);
  useLayoutEffect(() => {
    const request = props.fieldRequest;
    if (!request || request.serial === lastField.current) return;
    lastField.current = request.serial;
    const index = tabs.indexOf(request.tab);
    if (index >= 0) goTab(index);
    const frame = requestAnimationFrame(() => {
      const card=request.action && bodyRef.current?.querySelector<HTMLElement>(`[data-action-phase="${request.action.phase}"][data-action-index="${request.action.index}"]`);
      const area=card || bodyRef.current;
      const label = Array.from(area?.querySelectorAll('label') || []).find(node => node.textContent?.trim() === request.field);
      const field = label?.control || area?.querySelector<HTMLElement>('input,select,textarea,button');
      field?.focus(); field?.scrollIntoView({block:'nearest'});
    });
    return () => cancelAnimationFrame(frame);
  },[props.fieldRequest?.serial]);
  if (selection.kind === 'none') return <Empty />;
  return (
    <>
      <InspectorIdentity title={meta.title} kind={meta.kind.split(' · ')[0]} id={meta.kind.split(' · ').slice(1).join(' · ')} icon={meta.icon}
        remove={!props.readOnly && selection.kind!=='template' && !(selection.kind==='region'&&selection.id==='template_bounds') && !(selection.kind==='checkpoint'&&selection.id===INITIAL_CHECKPOINT)?onDelete:undefined}/>
      <InspectorTabs labels={tabs} active={tabs[tab]} select={name=>goTab(tabs.indexOf(name))}/>
      <div className="inspector-body" ref={bodyRef}
        onScroll={event => views.set(viewKey, { tab, scroll: event.currentTarget.scrollTop })}>
        <VisibleSections.Provider value={TAB_SECTIONS[tabs[tab] || tabs[0]] || []}>
          <fieldset className="inspector-fields" disabled={props.readOnly}><InspectorBody key={props.templateId + selectionKey} {...props} /></fieldset>
        </VisibleSections.Provider>
      </div>
    </>
  );
}

function inspectorTabs(selection: Selection): string[] {
  switch (selection.kind) {
    case 'folder': return ['基础'];
    case 'region': return ['基础', '变换', '引用'];
    case 'entityPreset': return ['基础', '属性', 'MMO', '承伤规则', '掉落', '高级'];
    case 'checkpoint': return ['基础'];
    case 'display': return ['基础'];
    case 'visual': return ['资源'];
    default: return ['基础', '入口', '奖励', '版本'];
  }
}

function inspectorMeta(content: TemplateContent, selection: Selection): { icon: string; title: string; kind: string } {
  switch (selection.kind) {
    case 'folder': return {icon:'folder', title:sceneEntries(content).find(entry => entry.key === selection.key)?.name || '文件夹', kind:'文件夹'};
    case 'visual': return { icon: 'image', title: content.visualAssets?.[selection.id]?.displayName || selection.id, kind: `视觉资源 · ${selection.id}` };
    case 'region': {
      const region = content.regions[selection.id];
      if (!region) return { icon: 'region', title: '区域', kind: selection.id };
      return { icon: region.type === 'POINT' ? 'point' : region.type === 'PLANE' ? 'plane' : 'region', title: region.displayName, kind: `${region.type === 'POINT' ? '点' : region.type === 'PLANE' ? '平面区域' : '体积区域'} · ${region.id}` };
    }
    case 'entityPreset': {
      const entity = content.entityPresets[selection.id];
      return { icon: 'entity', title: entity?.displayName || '实体预设', kind: `实体预设 · ${selection.id}` };
    }
    case 'checkpoint': {
      const checkpoint = content.checkpoints[selection.id];
      return { icon: 'flag', title: checkpoint?.displayName || '检查点', kind: `检查点 · ${selection.id}` };
    }
    case 'display': {
      const display = content.sceneDisplays?.[selection.id];
      return { icon: 'display', title: display?.displayName || '展示对象', kind: `展示对象 · ${selection.id}` };
    }
    default:
      return { icon: 'cube', title: '副本属性', kind: (content.orchestrationMode || 'STAGE_ROUTES') + ' · 工作副本' };
  }
}

function InspectorBody(props: Props) {
  const { content, selection } = props;
  switch (selection.kind) {
    case 'folder': return <SceneFolderInspector {...props} selection={selection} />;
    case 'visual': return <VisualAssetInspector content={content} id={selection.id} onChange={props.onChange} onSelect={props.onSelect} onDelete={props.onDelete} />;
    case 'region': return <RegionInspector {...props} selection={selection} />;
    case 'entityPreset': return <EntityPresetInspector {...props} selection={selection} />;
    case 'checkpoint': return <TemplateCheckpointInspector {...props} selection={selection} />;
    case 'display': return <SceneDisplayInspector {...props} selection={selection} />;
    default: return <TemplateInspector {...props} />;
  }
}
