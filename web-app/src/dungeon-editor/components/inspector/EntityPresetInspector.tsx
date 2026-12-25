import { PropertySection as Section, TextField as Text, TextAreaField as TextArea, NumberField,
  SelectField as Select, Toggle as Checkbox, Readout, Issues, EmptySelection as Empty, InspectorHeader as Header } from '../EditorFields';
import type { CompletionRewards, EntityDamagePolicy, Problem, Selection, TemplateContent } from '../../types';
import type { InspectorProps as Props, ObjectInspectorProps } from './InspectorProps';
import { useState } from 'react';
import { EntityTypeField, useEntityDefinition } from '../EntityPicker';
import { EntityAttributePreview } from '../EntityAttributePreview';
import { entityAttributePreview, type EntityAttributeOverrides } from '../../entityAttributes';
import { RewardList } from '../RewardEditor';
import { DamageRules } from '../DamageRules';
import { PrefabParameters } from '../PrefabParameters';
import { EnemyCombatEditor } from '../EnemyCombatEditor';
import { SceneReferences } from '../SceneReferences';

const ELEMENTS = [
  ['tacz_element:frost', '苍霜'], ['tacz_element:thermal', '热熔'],
  ['tacz_element:conductive', '导电'], ['tacz_element:pneumatic', '气动'],
  ['tacz_element:diffraction', '衍射'], ['tacz_element:annihilation', '湮灭']
];

export function EntityPresetInspector(props: ObjectInspectorProps<'entityPreset'> & Pick<Props,'entityCatalogRevision'>) {
  const { content, selection, issues, onSelect, onChange, onDelete } = props;
  const pathIssues = (prefix: string) => issues.filter(issue => issue.path.startsWith(prefix));
  const { entityCatalogRevision } = props;
  const entityDefinition = useEntityDefinition(content.entityPresets[selection.id]?.entityType, entityCatalogRevision);
  const [attributeDraft, setAttributeDraft] = useState<Partial<EntityAttributeOverrides>>({});
  const preset = content.entityPresets[selection.id];
  if (!preset) return <Empty />;
  const drops = preset.dropPolicy ?? { mode: 'VANILLA', entries: [] };
  const damage = { intrinsicElement: '', elementMultipliers: {}, gunCategoryRules: {}, gunIdRules: {}, ...preset.damagePolicy };
  const updateDamage = (patch: Partial<EntityDamagePolicy>) => onChange(draft => {
    const target = draft.entityPresets[selection.id];
    target.damagePolicy = { ...damage, ...target.damagePolicy, ...patch };
  });
  const updateDrops = (patch: Partial<NonNullable<typeof preset.dropPolicy>>) => onChange(draft => {
    const target = draft.entityPresets[selection.id];
    target.dropPolicy = { ...drops, ...target.dropPolicy, ...patch };
  });
  const previewStat = (key: keyof EntityAttributeOverrides, value?: number) => setAttributeDraft(previous => {
    const next = { ...previous };
    if (value === undefined) delete next[key];
    else if (value === 0 && (key === 'health' || key === 'movementSpeed')) next[key] = null;
    else next[key] = value;
    return next;
  });
  const pendingAttributes = { ...preset, ...attributeDraft };
  const appliedAttributes = entityAttributePreview(entityDefinition?.attributes, pendingAttributes);
  return (
    <div className="inspector">
      <Header title={preset.displayName} kind={`实体预设 · ${preset.id}`} onDelete={onDelete} />
      <Section title="实体">
        <Text label="名称" value={preset.displayName} onChange={(value) => onChange((draft) => {
          draft.entityPresets[selection.id].displayName = value;
        })} />
        <EntityTypeField value={preset.entityType} definition={entityDefinition} revision={entityCatalogRevision} onChange={(value) => onChange((draft) => {
          draft.entityPresets[selection.id].entityType = value;
          if (draft.entityPresets[selection.id].mmoCombat) draft.entityPresets[selection.id].mmoCombat!.definition.entityType = value;
        })} />
        <Checkbox label="允许破坏方块" checked={!!preset.allowBlockBreaking} onChange={(value) => onChange((draft) => {
          draft.entityPresets[selection.id].allowBlockBreaking = value;
        })} />
        <Text label="玩家可见名称" value={preset.playerDisplayName ?? preset.displayName}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].playerDisplayName = value; })} />
        <Text label="展示类别" value={preset.displayCategory || ''}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].displayCategory = value; })} />
        <TextArea label="展示介绍" value={preset.displayDescription || ''}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].displayDescription = value; })} />
      </Section>
      <PrefabParameters key={selection.id} preset={preset}
        onChange={patch => onChange(draft => { draft.entityPresets[selection.id].nbtPatch = patch; })} />
      <Section title="实体属性">
        {preset.mmoCombat && <p className="hint">已启用MMO战斗，生命、攻击、护甲和移速以“MMO”页参数为准。下方保留停用MMO后的原生预设。</p>}
        <EntityAttributePreview entity={entityDefinition} values={appliedAttributes} hasNbtPatch={Boolean(preset.nbtPatch?.trim())} />
        <div className="entity-attribute-fields">
          <NumberField label="最大生命" value={preset.health ?? 0} result={appliedAttributes.health}
            onPreview={value => previewStat('health', value)} onChange={value => onChange(draft => {
              draft.entityPresets[selection.id].health = value === 0 ? null : value;
            })} />
          <NumberField label="攻击倍率" value={Number(preset.attackDamageMultiplier ?? 1)} step={0.1} result={appliedAttributes.attack}
            onPreview={value => previewStat('attackDamageMultiplier', value)} onChange={value => onChange(draft => {
              draft.entityPresets[selection.id].attackDamageMultiplier = value;
            })} />
          <NumberField label="护甲" value={preset.armor ?? entityDefinition?.attributes?.armor ?? 0} step={0.1} result={appliedAttributes.armor}
            disabled={preset.armor == null} onPreview={value => previewStat('armor', value)}
            onChange={value => onChange(draft => { draft.entityPresets[selection.id].armor = value; })} />
          <NumberField label="移动速度" value={preset.movementSpeed ?? 0} step={0.01} result={appliedAttributes.movementSpeed}
            onPreview={value => previewStat('movementSpeed', value)}
            onChange={value => onChange(draft => { draft.entityPresets[selection.id].movementSpeed = value === 0 ? null : value; })} />
        </div>
        <p className="hint">生命和移速填 0 时使用实体默认值。</p>
        <Checkbox label="覆盖护甲" checked={preset.armor != null} onChange={value => onChange(draft => {
          draft.entityPresets[selection.id].armor = value ? entityDefinition?.attributes?.armor ?? 0 : null;
        })} />
      </Section>
      <Section title="击杀经验">
        <NumberField label="武器经验" value={preset.weaponExperience ?? 0}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].weaponExperience = Math.round(value); })} />
        <NumberField label="玩家经验" value={preset.playerExperience ?? 0}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].playerExperience = Math.round(value); })} />
      </Section>
      <Section title="MMO战斗参数">
        <EnemyCombatEditor preset={preset} entityDefinition={entityDefinition}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].mmoCombat = value; })} />
      </Section>
      <Section title="承伤说明">
        <p className="hint">这里配置其他攻击打到这个实体时的伤害，不是实体的攻击力。实体自身攻击在“属性”的攻击倍率或“MMO”战斗参数中设置。</p>
        <p className="hint">{preset.mmoCombat
          ? '已启用 D9 MMO 战斗：由护盾、多部位护甲等级与穿透减伤规则权威结算，本页普通 PVE 规则不参与结算。'
          : '此页用于未启用 MMO 的普通 PVE 实体。具体枪械规则优先于枪械类别规则。'}</p>
      </Section>
      {!preset.mmoCombat && <>
        <Section title="枪械类别"><DamageRules kind="category" values={damage.gunCategoryRules}
          onChange={gunCategoryRules => updateDamage({ gunCategoryRules })} /></Section>
        <Section title="具体枪械"><DamageRules kind="gun" values={damage.gunIdRules}
          onChange={gunIdRules => updateDamage({ gunIdRules })} /></Section>
        {(damage.intrinsicElement || Object.keys(damage.elementMultipliers).length > 0) && (
          <>
            <Section title="固有元素">
              <p className="hint">历史旧元素字段（已退役，仅保留兼容只读编辑）。</p>
              <Select label="元素" value={damage.intrinsicElement} options={[['', '无'], ...ELEMENTS]} onChange={intrinsicElement => updateDamage({ intrinsicElement })} />
            </Section>
            <Section title="元素倍率"><DamageRules kind="element" options={ELEMENTS} values={damage.elementMultipliers}
              onChange={elementMultipliers => updateDamage({ elementMultipliers })} /></Section>
          </>
        )}
      </>}
      <Section title="掉落方式">
        <Select label="模式" value={drops.mode} options={[['VANILLA', '保留原版掉落'], ['REPLACE', '替换原版掉落'], ['APPEND', '追加到原版掉落']]}
          onChange={value => updateDrops({ mode: value as typeof drops.mode })} />
      </Section>
      <Section title="实体掉落">
        {drops.mode === 'VANILLA' && <p className="hint">原版模式下不会发放下面的自定义掉落。</p>}
        <RewardList entries={drops.entries} onChange={entries => updateDrops({ entries })} />
        <Issues issues={pathIssues(`EntityPresets/${selection.id}/dropPolicy`)} />
      </Section>
      <Section title="NBT 补丁">
        <TextArea label="NBT 补丁（SNBT）" value={preset.nbtPatch || ''}
          onChange={value => onChange(draft => { draft.entityPresets[selection.id].nbtPatch = value; })} />
      </Section>
        <Section title="引用"><SceneReferences content={content} kind="entity" id={preset.id} onSelect={onSelect} /></Section>
    </div>
  );
}
