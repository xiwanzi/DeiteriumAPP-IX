import { PropertySection as Section, TextField as Text, TextAreaField as TextArea, NumberField,
  SelectField as Select, Toggle as Checkbox, Readout, Issues, EmptySelection as Empty, InspectorHeader as Header } from '../EditorFields';
import type { CompletionRewards, EntityDamagePolicy, Problem, Selection, TemplateContent } from '../../types';
import type { InspectorProps as Props, ObjectInspectorProps } from './InspectorProps';
import { bindTemplateCheckpoint, INITIAL_CHECKPOINT, pointOptions, displayName } from '../../model';

export function TemplateCheckpointInspector(props: ObjectInspectorProps<'checkpoint'>) {
  const { content, selection, issues, onSelect, onChange, onDelete } = props;
  const pathIssues = (prefix: string) => issues.filter(issue => issue.path.startsWith(prefix));
  const checkpoint = content.checkpoints[selection.id];
  if (!checkpoint) return <Empty />;
  return (
    <div className="inspector">
      <Header title={checkpoint.displayName} kind={`模板检查点 · ${checkpoint.id}`} onDelete={onDelete} />
      <Section title="绑定">
        {checkpoint.id === INITIAL_CHECKPOINT
          ? <Readout label="身份" value={checkpoint.displayName} />
          : <Text label="名称" value={checkpoint.displayName} onChange={value => onChange(draft => {
            draft.checkpoints[selection.id].displayName = value;
          })} />}
        <Select label="点" value={checkpoint.pointRef} options={[{ value: '', label: '未绑定' }, ...pointOptions(content)]}
          onChange={(value) => onChange((draft) => {
            bindTemplateCheckpoint(draft, selection.id, value);
          })} />
      </Section>
    </div>
  );
}
