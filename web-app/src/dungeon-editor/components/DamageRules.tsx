import { SelectMenu } from './SelectMenu';
import { useEffect, useId, useRef, useState } from 'react';
import type { WeaponDamageRule } from '../types';
import { Icon } from './Icon';
import { useRewardItemPreviews } from '../useRewardItemPreviews';

const gunCategories: Record<string, string> = {
  pistol: '手枪', rifle: '步枪', rpg: '重型武器', mg: '机枪', sniper: '狙击枪', shotgun: '霰弹枪', smg: '冲锋枪'
};

const gunStack = (id: string) => ({
  itemId: 'tacz:modern_kinetic_gun',
  stackData: `{id:"tacz:modern_kinetic_gun",count:1,components:{"minecraft:custom_data":{GunId:${JSON.stringify(id)}}}}`
});

type Props =
  | { kind: 'element'; options: string[][]; values: Record<string, number>; onChange: (values: Record<string, number>) => void }
  | { kind: 'category' | 'gun'; values: Record<string, WeaponDamageRule>; onChange: (values: Record<string, WeaponDamageRule>) => void };

export function DamageRules(props: Props) {
  const [editing, setEditing] = useState<string>();
  const previewFor = useRewardItemPreviews(props.kind === 'gun' ? Object.keys(props.values).map(gunStack) : []);
  const displayName = (id: string) => {
    if (props.kind === 'element') return props.options.find(([key]) => id === key)?.[1] ?? id;
    if (props.kind === 'category') return Object.hasOwn(gunCategories, id) ? gunCategories[id] : id;
    return previewFor(gunStack(id))?.name ?? id;
  };
  const remove = (key: string) => {
    if (props.kind === 'element') {
      const { [key]: _, ...remaining } = props.values;
      props.onChange(remaining);
    } else {
      const { [key]: _, ...remaining } = props.values;
      props.onChange(remaining);
    }
  };
  return <div className="reward-list">
    {Object.entries(props.values).map(([id, rule]) => <div className="reward-card" key={id}>
      <span className="reward-label" title={id}>
        <strong>{displayName(id)}</strong>
        <small>{typeof rule === 'number' ? `倍率 · ${rule}` : `${rule.mode === 'BASE_OVERRIDE' ? '基础伤害覆盖' : '倍率'} · ${rule.value}`}</small>
      </span>
      <button type="button" className="icon-button" aria-label={`编辑 ${id}`} onClick={() => setEditing(id)}><Icon name="settings" /></button>
      <button type="button" className="icon-button" aria-label={`删除 ${id}`} onClick={() => remove(id)}><Icon name="trash" /></button>
    </div>)}
    {!Object.keys(props.values).length && <p className="hint">未添加额外承伤修正，使用默认规则。</p>}
    <button type="button" className="button small outlined" onClick={() => setEditing('')}><Icon name="plus" />添加规则</button>
    {editing !== undefined && <DamageRuleDialog props={props} original={editing} close={() => setEditing(undefined)} />}
  </div>;
}

function DamageRuleDialog({ props, original, close }: { props: Props; original: string; close: () => void }) {
  const initial = props.values[original];
  const [id, setId] = useState(original);
  const [mode, setMode] = useState<WeaponDamageRule['mode']>(typeof initial === 'object' ? initial.mode : 'MULTIPLIER');
  const [value, setValue] = useState(String((typeof initial === 'object' ? initial.value : initial) ?? 1));
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);
  function commit() {
    const key = id.trim().toLowerCase();
    const number = Number(value);
    if (!key || (props.kind === 'gun' && !/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(key))) { setError('请填写有效的规则目标。'); return; }
    if (!value.trim() || !Number.isFinite(number) || number < 0) { setError('伤害规则值须为有限非负数。'); return; }
    if (key !== original && Object.hasOwn(props.values, key)) { setError('这个目标已有伤害规则。'); return; }
    if (props.kind === 'element') {
      const { [original]: _, ...remaining } = props.values;
      props.onChange({ ...remaining, [key]: number });
    } else {
      const { [original]: _, ...remaining } = props.values;
      props.onChange({ ...remaining, [key]: { mode, value: number } });
    }
    close();
  }
  return <dialog ref={dialog} className="reward-dialog" aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="reward-heading"><h2 id={title}>{original ? '编辑承伤规则' : '添加承伤规则'}</h2>
      <button type="button" className="icon-button" aria-label="关闭" onClick={close}><Icon name="close" /></button></div>
    <div className="reward-form-body">
      {props.kind === 'element' ? <label className="reward-field">元素<SelectMenu value={id} onValueChange={choice => setId(choice)}>
        <option value="">选择元素</option>
        {props.options.filter(([key]) => key === original || !Object.hasOwn(props.values, key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </SelectMenu></label> : <>
        <label className="reward-field">{props.kind === 'category' ? '枪械类别 ID' : '枪械 ID'}<input value={id} onChange={event => setId(event.target.value)} /></label>
        <label className="reward-field">规则方式<SelectMenu value={mode} onValueChange={choice => setMode(choice as typeof mode)}>
          <option value="MULTIPLIER">倍率</option><option value="BASE_OVERRIDE">基础伤害覆盖</option>
        </SelectMenu></label>
      </>}
      <label className="reward-field">{props.kind !== 'element' && mode === 'BASE_OVERRIDE' ? '命中该实体的基础伤害' : '受到对应攻击的伤害倍率'}<input type="number" step="any" min={0} value={value} onChange={event => setValue(event.target.value)} /></label>
      <p className="hint">{props.kind !== 'element' && mode === 'BASE_OVERRIDE' ? '覆盖该枪命中此实体时的基础伤害，之后仍进行防御等结算。' : '1 = 不变，0.5 = 减半，2 = 两倍；只影响这个实体承受的对应伤害。'}</p>
      {error && <p className="reward-error" role="alert">{error}</p>}
    </div>
    <div className="reward-footer"><button type="button" className="button outlined" onClick={close}>取消</button>
      <button type="button" className="button primary" onClick={commit}>保存规则</button></div>
  </dialog>;
}
