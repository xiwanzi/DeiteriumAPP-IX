import { useEffect, useState } from 'react';
import { api } from '../api';
import type { EntityPreset } from '../types';
import { readBinding, encodeBinding, inheritedValue, type PrefabCatalog } from '../prefabBinding';
import { PropertySection, SelectField, NumberField, TextField, Toggle } from './EditorFields';

const names: Record<string, string> = {
  'level': 'MMO 等级', 'health.initial': '初始生命（-1 为满值）', 'shield.initial': '初始护盾（-1 为满值）',
  'health.max': '最大生命', 'shield.max': '护盾上限', 'shield.regenDelayTicks': '恢复延迟（刻）',
  'shield.brokenDelayTicks': '破盾延迟（刻）', 'shield.regenIntervalTicks': '恢复间隔（刻）',
  'shield.regenFraction': '每次恢复比例', 'movement.speed': '移动速度', 'audio.volume': '音量倍率',
  'ai.reactionTicks': '反应时间（刻）', 'ai.memoryTicks': '目标记忆（刻）',
  'ai.pursueBehindCover': '遮挡后继续追击', 'visual.eyeColor': '眼部光晕', 'visual.shieldColor': '护盾光效',
  head: '头部', chest: '胸部', abdomen: '腹部', backpack: '背包', left_arm: '左臂', right_arm: '右臂',
  left_leg: '左腿', right_leg: '右腿', left_shoulder_armor: '左肩甲', right_shoulder_armor: '右肩甲',
};

export function PrefabParameters({ preset, onChange }: { preset: EntityPreset; onChange: (patch: string) => void }) {
  const binding = readBinding(preset.nbtPatch ?? '');
  const [catalog, setCatalog] = useState<PrefabCatalog>();
  const [failed, setFailed] = useState(false);
  const eligible = preset.entityType?.startsWith('deuterium_mmo_vfx:') || !!binding?.id;
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    setFailed(false);
    api.prefabs(controller.signal).then(result => {
      if (!controller.signal.aborted) setCatalog(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [eligible]);
  if (!eligible) return null;
  const options = Object.values(catalog?.definitions ?? {}).filter(d => d.kind === 'entity' && d.entityType === preset.entityType);
  const current = options.find(d => d.id === binding?.id);
  if (catalog && !options.length && !binding?.id) return null;
  function edit(key: string, value?: number | string | boolean) {
    if (!binding) return;
    const params = { ...binding.params };
    if (value === undefined) delete params[key];
    else params[key] = value;
    onChange(encodeBinding({ id: binding.id, params }));
  }

  return <PropertySection title="引擎预制体">
    {!binding ? <p className="hint">已保留手写 NBT 补丁。清空补丁后可选择预制体。</p> :
      <>
        <SelectField label="预制体" value={binding.id}
          options={[[ '', '沿用原实体预设' ], ...options.map(d => [d.id, catalog?.actors?.[d.id] ? catalog.actors[d.id].name + " · " + d.id : d.id])]}
          onChange={id => {
            if (binding.id === id) return;
            if (Object.keys(binding.params).length && !window.confirm('切换预制体会清除当前的参数覆盖，继续吗？')) return;
            onChange(encodeBinding({ id, params: {} }));
          }} />
        {failed && <p className="hint">无法读取服务器预制体目录，已有配置会保留。</p>}
        {binding.id && catalog && !current && <p className="error">预制体不存在或与当前实体类型不匹配。</p>}
        {current && <details open>
          <summary>实例参数 · 覆盖 {Object.keys(binding.params).length} 项</summary>
          <p className="hint">由 MMO 结算。此处覆盖值优先于 MMO 和原生属性，发布时冻结。重置可恢复继承。</p>
          {Object.entries(current.parameters).sort(([a],[b]) => a.localeCompare(b)).map(([key, field]) => {
            const part = key.split('.')[1];
            const label = names[key] ?? (key.startsWith('parts.') ? (names[part] ?? part) + '耐久' : key);
            const rank = typeof binding.params.level === 'number' ? binding.params.level : undefined;
            const value = binding.params[key] ?? inheritedValue(preset, key, field.defaultValue, catalog?.actors?.[current.id], rank);
            return <div key={key} title={key}>
              {field.type === 'boolean' ? <Toggle label={label} checked={Boolean(value)} onChange={v => edit(key,v)} /> :
                field.type === 'int' || field.type === 'float' ?
                  <NumberField label={label} value={Number(value)} min={field.min} max={field.max}
                    step={field.type === 'int' ? 1 : .01} onChange={v => edit(key,field.type === 'int' ? Math.round(v) : v)} /> :
                  field.type === 'color' ? <label className="toggle-field">{label}
                    <input aria-label={label} type="color" value={String(value)} onChange={e => edit(key,e.target.value)} /></label> :
                  <TextField label={label} value={String(value)} onChange={v => edit(key,v)} />}
              {Object.hasOwn(binding.params,key) && <button className="button small" type="button" onClick={() => edit(key)}>重置{label}</button>}
            </div>;
          })}
        </details>}
      </>}
  </PropertySection>;
}
