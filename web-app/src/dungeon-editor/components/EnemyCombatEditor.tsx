import type { EntityPreset, MmoEnemySpec } from '../types';
import { newEnemyCombat } from '../entityCombat';
import { NumberField, PropertySection as Section, SelectField, TextField, Toggle } from './EditorFields';

export function EnemyCombatEditor({ preset, onChange }: { preset: EntityPreset; onChange: (value: MmoEnemySpec | null) => void }) {
  const spec = preset.mmoCombat;
  const edit = (change: (next: MmoEnemySpec) => void) => { const next = structuredClone(spec || newEnemyCombat(preset)); change(next); onChange(next); };
  const fields: [keyof MmoEnemySpec['definition'], string, number, number, number][] = [
    ['health', '基础生命', .01, 100_000_000, 1], ['shield', '基础护盾', 0, 100_000_000, 1], ['armor', '基础装甲池', 0, 100_000_000, 1],
    ['defense', '基础防御力', 0, 1_000_000, .1], ['attackMultiplier', 'MMO攻击倍率', 0, 1000, .01],
    ['movementSpeed', '移速（0沿用原生）', 0, 2, .01], ['followRange', '追踪距离（0沿用原生）', 0, 128, 1],
    ['weakPointMultiplier', '实体弱点修正', .01, 10, .01], ['attackIntervalTicks', '基础攻击间隔（tick）', 1, 1200, 1],
    ['attackRange', '基础攻击距离', .01, 128, .1]
  ];
  return <>
    <Section title="MMO战斗体系"><Toggle label="启用MMO三层生命池" checked={!!spec} onChange={enabled => onChange(enabled ? newEnemyCombat(preset) : null)} />
      <p className="hint">启用后使用MMO四属性、防御力与减伤规则，保留该实体的原生AI、模型和技能。普通PVE伤害规则继续独立。</p>
      {preset.nbtPatch?.includes('deuterium_mmo_enemy') && <p className="hint">高级NBT中仍有旧MMO战斗标记；停用表单不会删除该标记，可在高级页检查。</p>}
    </Section>
    {spec && <>
      <Section title="等级与角色">
        <TextField label="战斗展示名" value={spec.definition.name} maxLength={80} onChange={name => edit(next => { next.definition.name = name; })} />
        <SelectField label="战斗角色" value={spec.definition.role} options={[["MELEE", "近战"], ["RANGED", "远程"], ["ELITE", "精英"], ["BOSS", "首领"]]}
          onChange={role => edit(next => { next.definition.role = role as typeof next.definition.role; })} />
        <NumberField label="实体等级" value={spec.level} min={1} max={1000} onChange={level => edit(next => { next.level = level; })} />
        <NumberField label="防御尺度" value={spec.defenseScale} min={.01} step={.1} onChange={value => edit(next => { next.defenseScale = value; })} />
        <p className="hint">无尽运行使用层成长曲线决定等级；这里的等级用于普通阶段副本。基础攻击间隔与距离作用于原生近战目标和弓箭目标；首领专属技能仍由实体模组控制。</p>
      </Section>
      <Section title="生命池与战斗属性">
        {fields.map(([key, label, min, max, step]) => <NumberField key={key} label={label} value={spec.definition[key] as number} min={min} max={max} step={step}
          onChange={value => edit(next => { (next.definition as any)[key] = value; })} />)}
        <NumberField label="减伤（%）" value={spec.definition.reduction * 100} max={100} step={.1} onChange={value => edit(next => { next.definition.reduction = value / 100; })} />
        <NumberField label="控制抗性（%）" value={spec.definition.controlResistance * 100} max={100} step={.1} onChange={value => edit(next => { next.definition.controlResistance = value / 100; })} />
      </Section>
      <Section title="每级成长">
        {([['health', '生命'], ['shield', '护盾'], ['armor', '装甲'], ['defense', '防御力'], ['attack', '攻击']] as const).map(([key, name]) =>
          <NumberField key={key} label={`${name}每级增长（%）`} value={spec.definition.growth[key] * 100} max={100} step={.1}
            onChange={value => edit(next => { next.definition.growth[key] = value / 100; })} />)}
        <p className="hint">基础值 ×（1 + 每级增长率 ×（等级 − 1））。</p>
      </Section>
      <Section title="护盾恢复">
        <NumberField label="受伤后等待（秒）" value={spec.definition.recovery.delayTicks / 20} max={3600} step={.05}
          onChange={value => edit(next => { next.definition.recovery.delayTicks = Math.round(value * 20); next.definition.recovery.brokenDelayTicks = Math.max(next.definition.recovery.brokenDelayTicks, next.definition.recovery.delayTicks); })} />
        <NumberField label="破盾后等待（秒）" value={spec.definition.recovery.brokenDelayTicks / 20} min={spec.definition.recovery.delayTicks / 20} max={3600} step={.05}
          onChange={value => edit(next => { next.definition.recovery.brokenDelayTicks = Math.round(value * 20); })} />
        <NumberField label="恢复间隔（秒）" value={spec.definition.recovery.intervalTicks / 20} min={.05} max={3600} step={.05}
          onChange={value => edit(next => { next.definition.recovery.intervalTicks = Math.round(value * 20); })} />
        <NumberField label="每次恢复最大护盾（%）" value={spec.definition.recovery.shieldFraction * 100} max={100} step={.1}
          onChange={value => edit(next => { next.definition.recovery.shieldFraction = value / 100; })} />
      </Section>
    </>}
  </>;
}
