import type { EntityBaseAttributes, EntityCatalogEntry } from '../api';

const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 5 });
const rows = [['health', '最大生命'], ['attack', '攻击伤害'], ['armor', '护甲'], ['movementSpeed', '移动速度']] as const;

export function formatEntityAttribute(value: number | null | undefined) {
  return value == null ? '—' : format.format(value);
}

export function EntityAttributePreview({ entity, values, hasNbtPatch }: {
  entity?: EntityCatalogEntry; values: EntityBaseAttributes; hasNbtPatch: boolean;
}) {
  const base = entity?.attributes;
  return <>
    <table className="entity-stat-table" aria-label="应用预设后的实体属性">
      <thead><tr><th>属性</th><th>基础值</th><th>应用预设后</th></tr></thead>
      <tbody>{rows.map(([key, label]) => <tr key={key}>
        <th scope="row">{label}</th>
        <td>{formatEntityAttribute(base?.[key])}</td>
        <td>{formatEntityAttribute(values[key])}</td>
      </tr>)}</tbody>
    </table>
    <p className="hint">{base ? '攻击伤害按基础攻击 × 倍率计算。预览未计入模组运行时修正、技能、装备、难度和减伤。'
      : '暂无该实体的基础属性。已填写的覆盖值仍可预览，攻击伤害需读取基础攻击。'}</p>
    {hasNbtPatch && <p className="hint">高级 NBT 在这些属性之后应用，可能继续覆盖数值。</p>}
  </>;
}
