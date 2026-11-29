import { SceneReferences } from '../SceneReferences';
import { PropertySection as Section, TextField as Text, NumberField,
  SelectField as Select, Toggle as Checkbox, Readout, Issues, EmptySelection as Empty, InspectorHeader as Header } from '../EditorFields';
import type { InspectorProps as Props, ObjectInspectorProps } from './InspectorProps';
import { Icon } from '../Icon';

export function RegionInspector(props: ObjectInspectorProps<'region'> & Pick<Props,'previewRegion'|'onFocusRegion'|'onReplaceRegion'|'regionVisible'|'onRegionVisibility'>) {
  const { content, selection, issues, onSelect, onChange, onDelete } = props;
  const pathIssues = (prefix: string) => issues.filter(issue => issue.path.startsWith(prefix));
  const region = props.previewRegion?.id===selection.id ? props.previewRegion : content.regions[selection.id];
  if (!region) return <Empty />;
  const setVec = (key: 'min' | 'max', axis: 'x' | 'y' | 'z', value: number) => onChange((draft) => {
    const target = draft.regions[selection.id];
    if (!target) return;
    target[key][axis] = Math.round(globalThis.Number.isFinite(value) ? value : 0);
    if (target.type === 'POINT') {
      target.max = { ...target.min };
    }
  });
  return (
    <div className="inspector">
      <Header title={region.displayName} kind={`${region.type} · ${region.id}`} onDelete={onDelete} />
      <Section title="基本">
        <Text label="名称" value={region.displayName} onChange={(value) => onChange((draft) => {
          draft.regions[selection.id].displayName = value;
        })} />
        <Select label="类型" disabled={region.id === 'template_bounds'} value={region.type} options={[['POINT', '点'], ['VOLUME', '体积'], ['PLANE', '平面']]}
          onChange={(value) => onChange((draft) => {
            const target = draft.regions[selection.id];
            const axes = ['x','y','z'] as const;
            if (value === 'POINT' && axes.some(axis => target.min[axis] !== target.max[axis])) {
              const dimensions = axes.map(axis => target.max[axis] - target.min[axis] + 1).join(' × ');
              if (!window.confirm(`将“${target.displayName}”从 ${dimensions} 格缩为位于 (${target.min.x}, ${target.min.y}, ${target.min.z}) 的单点？可撤销此转换。`)) return;
            }
            target.type = value as any;
            if (value === 'POINT') target.max = { ...target.min };
          })} />
        <Readout label="状态" value={region.unplaced ? '未放置' : '已放置'} />
      </Section>
      {props.onFocusRegion && <Section title="视口">
        {props.onRegionVisibility && <Checkbox label="显示可视化" checked={props.regionVisible ?? true} onChange={props.onRegionVisibility} />}
        <div className="reward-tools">
          <button type="button" className="button small outlined" disabled={region.unplaced} onClick={props.onFocusRegion}><Icon name="focus" />聚焦</button>
          {props.onReplaceRegion && <button type="button" className="button small quiet" onClick={props.onReplaceRegion}><Icon name="move" />重新放置</button>}
        </div>
      </Section>}
      <Section title="坐标（模板局部坐标）">
        <div className="vec-grid">
          <span />
          <span>X</span><span>Y</span><span>Z</span>
          <span>min</span>
          <NumberField value={region.min.x} onChange={(value) => setVec('min', 'x', value)} />
          <NumberField value={region.min.y} onChange={(value) => setVec('min', 'y', value)} />
          <NumberField value={region.min.z} onChange={(value) => setVec('min', 'z', value)} />
          <span>max</span>
          <NumberField value={region.max.x} disabled={region.type === 'POINT'} onChange={(value) => setVec('max', 'x', value)} />
          <NumberField value={region.max.y} disabled={region.type === 'POINT'} onChange={(value) => setVec('max', 'y', value)} />
          <NumberField value={region.max.z} disabled={region.type === 'POINT'} onChange={(value) => setVec('max', 'z', value)} />
        </div>
        <NumberField label="朝向（°）" value={region.yaw || 0} onChange={(value) => onChange((draft) => {
          draft.regions[selection.id].yaw = value;
        })} />
        <p className="hint">坐标为模板内的方块格，区域需位于模板边界内。</p>
      </Section>
      <Section title="引用">
        <SceneReferences content={content} kind="region" id={region.id} onSelect={onSelect} />
      </Section>
      <Issues issues={pathIssues(`Regions/${region.id}`)} />
    </div>
  );
}
