import { PropertySection as Section, TextField as Text, TextAreaField as TextArea, NumberField,
  SelectField as Select, Toggle as Checkbox, Readout, Issues, EmptySelection as Empty, InspectorHeader as Header } from '../EditorFields';
import type { CompletionRewards, EntityDamagePolicy, Problem, Selection, TemplateContent } from '../../types';
import type { InspectorProps as Props, ObjectInspectorProps } from './InspectorProps';

export function SceneDisplayInspector(props: ObjectInspectorProps<'display'>) {
  const { content, selection, issues, onSelect, onChange, onDelete } = props;
  const pathIssues = (prefix: string) => issues.filter(issue => issue.path.startsWith(prefix));
  const display = content.sceneDisplays?.[selection.id];
  if (!display) return <Empty />;
  const update = (field: string, value: string | number | boolean) => onChange(draft => {
    draft.sceneDisplays![selection.id][field] = value;
  });
  return (
    <Section title="基本">
      <Text label="名称" value={display.displayName || display.id} onChange={value => update('displayName', value)} />
      <Select label="视觉资源" value={display.visualRef || ''}
        options={[['', '请选择'], ...Object.entries(content.visualAssets || {}).map(([id, asset]) => [id, asset.displayName || id])]}
        onChange={value => update('visualRef', value)} />
      {(['x', 'y', 'z', 'yaw', 'pitch', 'width', 'height'] as const).map((field, index) =>
        <NumberField key={field} label={['X', 'Y', 'Z', 'Yaw', 'Pitch', '宽度（格）', '高度（格）'][index]}
          value={display[field]} step={0.05} onChange={value => update(field, value)} />)}
      <Select label="朝向" value={display.facingMode || 'FIXED'} options={[['FIXED', '固定'], ['BILLBOARD', '朝向观察者']]}
        onChange={value => update('facingMode', value)} />
      <Checkbox label="已放置" checked={!!display.placed} onChange={value => update('placed', value)} />
      <Checkbox label="全亮" checked={!!display.fullBright} onChange={value => update('fullBright', value)} />
      <Checkbox label="双面" checked={!!display.doubleSided} onChange={value => update('doubleSided', value)} />
      <Issues issues={pathIssues(`SceneDisplays/${display.id}`)} />
    </Section>
  );
}
