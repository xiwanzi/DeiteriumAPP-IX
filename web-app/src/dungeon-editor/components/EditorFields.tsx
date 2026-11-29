import { SelectMenu } from './SelectMenu';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Problem } from '../types';
import { Icon } from './Icon';
import { formatEntityAttribute } from './EntityAttributePreview';

export const NumericInputState=createContext<((value:boolean)=>void)|null>(null);
export const VisibleSections = createContext<string[]>([]);
export function PropertySection({ title, children }: { title: string; children: ReactNode }) {
  const visible = useContext(VisibleSections);
  if (visible.length && !visible.includes(title)) return null;
  return <section className="property-section"><div className="section-title"><h3>{title}</h3></div>
    <VisibleSections.Provider value={[]}>{children}</VisibleSections.Provider>
  </section>;
}
export function TextField({ label, value, onChange, multiline = false, maxLength }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; maxLength?: number;
}) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><div className="field-control">
    {multiline ? <textarea id={id} rows={3} value={value} maxLength={maxLength} onChange={event => onChange(event.target.value)} />
      : <input id={id} value={value} maxLength={maxLength} onChange={event => onChange(event.target.value)} />}
  </div></div>;
}
export function TextAreaField(props: Parameters<typeof TextField>[0]) { return <TextField {...props} multiline />; }
export function NumberField({ label, value, result, onChange, onPreview, min, max, step = 1, disabled = false }: {
  label?: string; value: number; result?: number | null; onChange: (value: number) => void;
  onPreview?: (value?: number) => void; min?: number; max?: number; step?: number; disabled?: boolean;
}) {
  const setEditing=useContext(NumericInputState);
  const id = useId(), focused = useRef(false);
  const [text, setText] = useState(String(value ?? 0));
  useEffect(() => { if (!focused.current) setText(String(value ?? 0)); }, [value]);
  return <div className="field">{label && <label htmlFor={id} className={result === undefined ? undefined : 'entity-number-label'}>
    {result === undefined ? label : <><span>{label}</span><small>应用后 {formatEntityAttribute(result)}</small></>}
  </label>}<div className="field-control">
    <input id={id} aria-label={label || '坐标'} type="number" min={min} max={max} step={step} disabled={disabled} value={text}
      onFocus={() => { focused.current = true; }} onChange={event => {
        setText(event.target.value); setEditing?.(true); onPreview?.(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined);
      }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={event => {
        const entered=event.currentTarget.value;
        focused.current = false; setEditing?.(false);
        const parsed = Number(entered), rounded = step === 1 ? Math.round(parsed) : parsed;
        const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, rounded));
        if (entered.trim() && Number.isFinite(next)) { setText(String(next)); if (next !== value) onChange(next); }
        else setText(String(value ?? 0));
        onPreview?.();
      }} />
  </div></div>;
}
export function SelectField({ label, value, options, onChange, disabled }: {
  label: string; value: string; options: readonly (readonly string[] | {value?: string; id?: string; label: string})[];
  onChange: (value: string) => void; disabled?: boolean;
}) {
  const id = useId();
  const items = options.map(option => Array.isArray(option) ? option : [
    (option as {value?:string;id?:string}).value ?? (option as {id?:string}).id ?? '', (option as {label:string}).label]);
  return <div className="field"><label htmlFor={id}>{label}</label><div className="field-control">
    <SelectMenu id={id} value={value} disabled={disabled} onValueChange={choice => onChange(choice)}>
      {!items.some(option => option[0] === value) && value && <option value={value}>保留值 · {value}</option>}
      {items.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </SelectMenu>
  </div></div>;
}
export function Toggle({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return <label className="toggle-field"><span>{label}</span><input type="checkbox" checked={checked} disabled={disabled}
    onChange={event => onChange(event.target.checked)} /><span className="switch-track" /></label>;
}
export function Readout({ label, value }: { label: string; value: string }) {
  return <div className="readout"><span>{label}</span><span>{value}</span></div>;
}
export function Issues({ issues }: { issues: Problem[] }) {
  return !issues.length ? null : <div className="inline-issues">{issues.slice(0, 6).map((issue, index) =>
    <p key={index} className={issue.severity === 'ERROR' ? 'error' : 'warning'}>{issue.message}</p>)}</div>;
}
export function EmptySelection() {
  return <div className="empty"><Icon name="info" /><h3>未选择对象</h3><p>从左侧大纲或画布选择对象。</p></div>;
}
export function InspectorHeader({ title, kind, onDelete }: { title: string; kind: string; onDelete?: () => void }) {
  return <div className="inspector-head"><div><h2>{title}</h2><span>{kind}</span></div>
    {onDelete && <button className="button danger small" onClick={onDelete}>删除</button>}</div>;
}
