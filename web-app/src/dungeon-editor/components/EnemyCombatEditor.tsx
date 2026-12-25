import { useState } from 'react';
import type { EntityCatalogEntry } from '../api';
import type { EntityPreset, MmoEnemyHitPart, MmoEnemySpec, MmoEnemySurface } from '../types';
import {
  ARMOR_LEVEL_OPTIONS,
  COMMON_NATIVE_DAMAGE_TYPES,
  PART_DISPLAY_NAMES,
  buildPartsFromAnatomy,
  defaultPierceCostHint,
  newEnemyCombat
} from '../entityCombat';
import { NumberField, PropertySection as Section, SelectField, TextField, Toggle } from './EditorFields';

function emptyPart(): MmoEnemyHitPart {
  return {
    surface: { armorLevel: 0, transferRate: 1 },
    partHp: 100,
    fatal: false,
    weakPoint: false
  };
}

export function EnemyCombatEditor({ preset, entityDefinition, onChange }: {
  preset: EntityPreset;
  entityDefinition?: EntityCatalogEntry;
  onChange: (value: MmoEnemySpec | null) => void;
}) {
  const spec = preset.mmoCombat;
  const [newPartId, setNewPartId] = useState('');
  const [newDamageKey, setNewDamageKey] = useState('');
  const edit = (change: (next: MmoEnemySpec) => void) => {
    const next = structuredClone(spec || newEnemyCombat(preset));
    change(next);
    onChange(next);
  };

  const primaryFields: [keyof MmoEnemySpec['definition'], string, number, number, number][] = [
    ['health', '基础生命', .01, 100_000_000, 1],
    ['shield', '基础能量护盾', 0, 100_000_000, 1],
    ['attackMultiplier', 'MMO 攻击倍率', 0, 1000, .01],
    ['movementSpeed', '移速（0 沿用原生）', 0, 2, .01],
    ['followRange', '追踪距离（0 沿用原生）', 0, 128, 1],
    ['weakPointMultiplier', '实体弱点修正', .01, 10, .01],
    ['attackIntervalTicks', '基础攻击间隔（tick）', 1, 1200, 1],
    ['attackRange', '基础攻击距离', .01, 128, .1]
  ];

  const anatomyParts = entityDefinition?.anatomyParts ?? [];
  const anatomyMap = new Map(anatomyParts.map(p => [p.id, p]));
  const parts = spec?.definition.parts ?? {};
  const partEntries = Object.entries(parts);
  const baseDamageByType = spec?.definition.baseDamageByType ?? {};
  const baseDamageEntries = Object.entries(baseDamageByType);
  const quickDamageKeys = entityDefinition?.defaultDamageTypes?.length
    ? entityDefinition.defaultDamageTypes
    : COMMON_NATIVE_DAMAGE_TYPES.map(([key]) => key);

  const updatePart = (partId: string, mutate: (part: MmoEnemyHitPart) => void) => edit(next => {
    const map = next.definition.parts ??= {};
    const target = map[partId] ?? emptyPart();
    mutate(target);
    map[partId] = target;
  });

  const removePart = (partId: string) => edit(next => {
    if (!next.definition.parts) return;
    delete next.definition.parts[partId];
    if (Object.keys(next.definition.parts).length === 0) delete next.definition.parts;
  });

  const addCustomPart = () => {
    const cleaned = newPartId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!cleaned || !/^[a-z][a-z0-9_]{0,47}$/.test(cleaned) || parts[cleaned]) return;
    updatePart(cleaned, () => { /* creates empty part */ });
    setNewPartId('');
  };

  const setDamageTypeValue = (key: string, value: number) => edit(next => {
    const map = next.definition.baseDamageByType ??= {};
    map[key] = Math.max(0, value);
  });

  const removeDamageType = (key: string) => edit(next => {
    if (!next.definition.baseDamageByType) return;
    delete next.definition.baseDamageByType[key];
    if (Object.keys(next.definition.baseDamageByType).length === 0) delete next.definition.baseDamageByType;
  });

  return <>
    <Section title="MMO战斗体系">
      <Toggle label="启用 MMO 战斗体系（护盾、部位护甲与弹道穿透）" checked={!!spec}
        onChange={enabled => onChange(enabled ? newEnemyCombat(preset) : null)} />
      <p className="hint">启用后由 MMO 权威接管生命、能量护盾、多部位护甲与穿透减伤结算，同时保留该实体的原生 AI、骨骼模型与技能。</p>
      {preset.nbtPatch?.includes('deuterium_mmo_enemy') && <p className="hint">高级 NBT 中仍有旧 MMO 战斗标记；停用表单不会删除该标记，可在高级页检查。</p>}
    </Section>
    {spec && <>
      <Section title="等级与角色">
        <TextField label="战斗展示名" value={spec.definition.name} maxLength={80} onChange={name => edit(next => { next.definition.name = name; })} />
        <SelectField label="战斗角色" value={spec.definition.role} options={[['MELEE', '近战'], ['RANGED', '远程'], ['ELITE', '精英'], ['BOSS', '首领']]}
          onChange={role => edit(next => { next.definition.role = role as typeof next.definition.role; })} />
        <NumberField label="实体等级" value={spec.level} min={1} max={1000} onChange={level => edit(next => { next.level = level; })} />
        <p className="hint">无尽运行使用层成长曲线决定等级；这里的等级用于普通阶段副本。基础攻击间隔与距离作用于原生近战和投射物目标。</p>
      </Section>

      <Section title="基础生命、护盾与属性">
        {primaryFields.map(([key, label, min, max, step]) => (
          <NumberField key={key} label={label} value={spec.definition[key] as number} min={min} max={max} step={step}
            onChange={value => edit(next => { (next.definition as any)[key] = value; })} />
        ))}
        <NumberField label="全局减伤（%）" value={spec.definition.reduction * 100} max={100} step={.1}
          onChange={value => edit(next => { next.definition.reduction = value / 100; })} />
        <NumberField label="控制抗性（%）" value={spec.definition.controlResistance * 100} max={100} step={.1}
          onChange={value => edit(next => { next.definition.controlResistance = value / 100; })} />
      </Section>

      <Section title="多部位护甲配置（parts）">
        {anatomyParts.length > 0 && (
          <div className="reward-tools" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="button small outlined" onClick={() => edit(next => {
              next.definition.parts = buildPartsFromAnatomy(anatomyParts);
            })}>
              一键导入实体标准部位（{anatomyParts.length} 个）
            </button>
            {partEntries.length > 0 && (
              <button type="button" className="button small quiet" onClick={() => edit(next => { delete next.definition.parts; })}>
                清空部位
              </button>
            )}
          </div>
        )}
        <p className="hint">
          {anatomyParts.length > 0
            ? `该实体具备解剖骨骼（${anatomyParts.map(p => p.name).join('、')}），支持分部位护甲、断肢与破坏即死。留空时仅按全局默认护甲结算。`
            : '按部位 ID 配置护甲等级（-1 无效 ～ 11 无敌）、部位耐久、伤害传导率与破损后表面覆写。'}
        </p>

        {partEntries.map(([partId, part]) => {
          const meta = anatomyMap.get(partId);
          const displayName = meta?.name || PART_DISPLAY_NAMES[partId] || partId;
          const override = part.postBreakOverride ?? null;
          return (
            <div key={partId} style={{
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
              borderRadius: 6,
              padding: '8px 10px',
              marginBottom: 8,
              background: 'rgba(255,255,255,0.02)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <div>
                  <strong>{displayName}</strong>{' '}
                  <small style={{ opacity: 0.7 }}>{partId}</small>
                  {meta?.meltdownOnBreak && <small style={{ marginLeft: 6, color: '#f59e0b' }}>熔毁引爆</small>}
                  {meta?.detachable && <small style={{ marginLeft: 6, opacity: 0.75 }}>可断肢</small>}
                </div>
                <button type="button" className="button small quiet" onClick={() => removePart(partId)}>移除</button>
              </div>
              <SelectField
                label="护甲等级"
                value={String(part.surface.armorLevel)}
                options={ARMOR_LEVEL_OPTIONS}
                onChange={v => updatePart(partId, p => { p.surface.armorLevel = Number(v); })}
              />
              <NumberField
                label="部位耐久（partHp）"
                value={part.partHp}
                min={0}
                max={100_000_000}
                step={1}
                onChange={v => updatePart(partId, p => { p.partHp = v; })}
              />
              <NumberField
                label="伤害传导率（transferRate）"
                value={part.surface.transferRate}
                min={0}
                max={10}
                step={.05}
                onChange={v => updatePart(partId, p => { p.surface.transferRate = v; })}
              />
              <div className="field">
                <label>单次传导上限（留空不限）</label>
                <div className="field-control">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    placeholder="不限制"
                    value={part.maxTransferDamage ?? ''}
                    onChange={e => {
                      const raw = e.target.value.trim();
                      updatePart(partId, p => {
                        if (!raw) delete p.maxTransferDamage;
                        else if (Number.isFinite(Number(raw)) && Number(raw) >= 0) p.maxTransferDamage = Number(raw);
                      });
                    }}
                  />
                </div>
              </div>
              <div className="field">
                <label>穿透力消耗（{defaultPierceCostHint(part.surface.armorLevel)}）</label>
                <div className="field-control">
                  <input
                    type="number"
                    min={0}
                    step={.5}
                    placeholder={defaultPierceCostHint(part.surface.armorLevel)}
                    value={part.surface.pierceCost ?? ''}
                    onChange={e => {
                      const raw = e.target.value.trim();
                      updatePart(partId, p => {
                        if (!raw) delete p.surface.pierceCost;
                        else if (Number.isFinite(Number(raw)) && Number(raw) >= 0) p.surface.pierceCost = Number(raw);
                      });
                    }}
                  />
                </div>
              </div>
              <Toggle label="破坏即死（fatal）" checked={!!part.fatal}
                onChange={v => updatePart(partId, p => { p.fatal = v; })} />
              <Toggle label="弱点部位（weakPoint）" checked={!!part.weakPoint}
                onChange={v => updatePart(partId, p => { p.weakPoint = v; })} />

              <details style={{ marginTop: 4 }}>
                <summary style={{ cursor: 'pointer', fontSize: 12, opacity: 0.85 }}>
                  破损后护甲覆写（postBreakOverride）{override ? ` · AP ${override.armorLevel}` : ' · 未启用'}
                </summary>
                <div style={{ paddingTop: 6 }}>
                  <Toggle label="启用破损后护甲覆写" checked={!!override} onChange={enabled => updatePart(partId, p => {
                    if (enabled) p.postBreakOverride = { armorLevel: 0, transferRate: 1 } as MmoEnemySurface;
                    else delete p.postBreakOverride;
                  })} />
                  {override && <>
                    <SelectField
                      label="破损后护甲等级"
                      value={String(override.armorLevel)}
                      options={ARMOR_LEVEL_OPTIONS}
                      onChange={v => updatePart(partId, p => { if (p.postBreakOverride) p.postBreakOverride.armorLevel = Number(v); })}
                    />
                    <NumberField
                      label="破损后传导率"
                      value={override.transferRate}
                      min={0}
                      max={10}
                      step={.05}
                      onChange={v => updatePart(partId, p => { if (p.postBreakOverride) p.postBreakOverride.transferRate = v; })}
                    />
                  </>}
                </div>
              </details>
            </div>
          );
        })}

        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input
            value={newPartId}
            placeholder="自定义部位 ID，如 turret / backpack"
            onChange={e => setNewPartId(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustomPart(); } }}
            style={{ flex: 1 }}
          />
          <button type="button" className="button small outlined" onClick={addCustomPart}>+ 添加部位</button>
        </div>
      </Section>

      <Section title="原生出伤覆写（baseDamageByType）">
        <p className="hint">按原版/模组伤害源 ID 覆写该实体的基础输出伤害（再乘以 MMO 攻击倍率与等级成长），留空则沿用实体原生伤害。</p>
        <div className="reward-tools" style={{ flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
          {quickDamageKeys.filter(k => baseDamageByType[k] == null).map(key => {
            const found = COMMON_NATIVE_DAMAGE_TYPES.find(([k]) => k === key);
            return (
              <button key={key} type="button" className="button small quiet"
                onClick={() => setDamageTypeValue(key, 8)}>
                + {found ? `${found[1]} (${key})` : key}
              </button>
            );
          })}
        </div>
        {baseDamageEntries.map(([key, value]) => (
          <div key={key} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
            <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }} title={key}>{key}</span>
            <input
              type="number"
              min={0}
              step={.5}
              value={value}
              style={{ width: 84 }}
              onChange={e => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0) setDamageTypeValue(key, n);
              }}
            />
            <button type="button" className="button small quiet" onClick={() => removeDamageType(key)}>移除</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input
            value={newDamageKey}
            placeholder="伤害类型 ID，如 minecraft:mob_attack"
            onChange={e => setNewDamageKey(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const k = newDamageKey.trim();
                if (k) { setDamageTypeValue(k, 8); setNewDamageKey(''); }
              }
            }}
            style={{ flex: 1 }}
          />
          <button type="button" className="button small outlined" onClick={() => {
            const k = newDamageKey.trim();
            if (k) { setDamageTypeValue(k, 8); setNewDamageKey(''); }
          }}>+ 添加</button>
        </div>
      </Section>

      <Section title="每级成长">
        {([['health', '生命'], ['shield', '能量护盾'], ['attack', '攻击']] as const).map(([key, name]) => (
          <NumberField key={key} label={`${name}每级增长（%）`} value={spec.definition.growth[key] * 100} max={100} step={.1}
            onChange={value => edit(next => { next.definition.growth[key] = value / 100; })} />
        ))}
        <p className="hint">基础值 ×（1 + 每级增长率 ×（等级 − 1））。</p>
      </Section>

      <Section title="护盾恢复">
        <NumberField label="受伤后等待（秒）" value={spec.definition.recovery.delayTicks / 20} max={3600} step={.05}
          onChange={value => edit(next => {
            next.definition.recovery.delayTicks = Math.round(value * 20);
            next.definition.recovery.brokenDelayTicks = Math.max(next.definition.recovery.brokenDelayTicks, next.definition.recovery.delayTicks);
          })} />
        <NumberField label="破盾后等待（秒）" value={spec.definition.recovery.brokenDelayTicks / 20} min={spec.definition.recovery.delayTicks / 20} max={3600} step={.05}
          onChange={value => edit(next => { next.definition.recovery.brokenDelayTicks = Math.round(value * 20); })} />
        <NumberField label="恢复间隔（秒）" value={spec.definition.recovery.intervalTicks / 20} min={.05} max={3600} step={.05}
          onChange={value => edit(next => { next.definition.recovery.intervalTicks = Math.round(value * 20); })} />
        <NumberField label="每次恢复最大护盾（%）" value={spec.definition.recovery.shieldFraction * 100} max={100} step={.1}
          onChange={value => edit(next => { next.definition.recovery.shieldFraction = value / 100; })} />
      </Section>

      <Section title="旧版兼容参数">
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12, opacity: 0.8 }}>展开旧版装甲池 / 防御力字段（D9 默认为 0 / 0 / 100）</summary>
          <div style={{ paddingTop: 8 }}>
            <NumberField label="防御尺度（旧）" value={spec.defenseScale} min={.01} step={.1}
              onChange={value => edit(next => { next.defenseScale = value; })} />
            <NumberField label="基础装甲池（旧）" value={spec.definition.armor} min={0} max={100_000_000} step={1}
              onChange={value => edit(next => { next.definition.armor = value; })} />
            <NumberField label="基础防御力（旧）" value={spec.definition.defense} min={0} max={1_000_000} step={.1}
              onChange={value => edit(next => { next.definition.defense = value; })} />
            <NumberField label="装甲每级增长（旧，%）" value={spec.definition.growth.armor * 100} max={100} step={.1}
              onChange={value => edit(next => { next.definition.growth.armor = value / 100; })} />
            <NumberField label="防御力每级增长（旧，%）" value={spec.definition.growth.defense * 100} max={100} step={.1}
              onChange={value => edit(next => { next.definition.growth.defense = value / 100; })} />
          </div>
        </details>
      </Section>
    </>}
  </>;
}
