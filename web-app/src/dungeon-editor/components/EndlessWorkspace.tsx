import { useState } from 'react';
import { ENDLESS_KINDS, endlessLayer, MAX_LAYER } from '../endless';
import type { Selection, TemplateContent } from '../types';
import { Icon } from './Icon';

export function EndlessWorkspace({ content, selection, onSelect }: {
  content: TemplateContent; selection: Selection; onSelect: (selection: Selection) => void;
}) {
  const [from, setFrom] = useState(content.endless?.startLayer || 1);
  const [count, setCount] = useState(20);
  const d = content.endless;
  if (!d) return <div className="empty"><Icon name="info" /><h3>开始配置无尽挑战</h3><p>在右侧创建无尽配置，再绑定房间和敌人。</p></div>;
  const rows = Array.from({ length: Math.min(count, MAX_LAYER - from + 1) }, (_, index) => endlessLayer(d, from + index));
  const metrics = ['health', 'damage', 'count'] as const;
  const max = Math.max(2, ...rows.flatMap(row => metrics.map(key => row.growth[key])));
  const x = (index: number) => 40 + index * 600 / Math.max(1, rows.length - 1);
  const y = (value: number) => 170 - Math.min(max, value) / max * 140;
  return <div className="endless-workspace">
    <header className="endless-header"><div><span className="badge">ENDLESS CHALLENGE</span><h1>无尽演进</h1><p>{d.rooms.length}个房间层段 · 起始第{d.startLayer}层 · {d.autoAdvance ? '准备结束自动推进' : '层间手动继续'}</p></div><Icon name="flow" /></header>
    <div className="rule-strip">{d.rules.map(rule => <button key={rule.id} className={`rule-card${selection.kind === 'endless' && selection.id === rule.id ? ' selected' : ''}`}
      onClick={() => onSelect({ kind: 'endless', section: 'rule', id: rule.id })}>
      <span className="priority">P{rule.priority}</span><strong>{rule.name}</strong><span>{ENDLESS_KINDS[rule.kind]} · 第{rule.from}层起，每{rule.every}层</span><small>{rule.to ? `至第${rule.to}层` : '持续生效'} · {rule.rounds.length}轮战斗</small>
    </button>)}</div>
    <div className="preview-heading"><h2>成长走势</h2><button className="button small quiet" onClick={() => onSelect({ kind: 'endless', section: 'growth' })}>编辑曲线</button></div>
    <svg className="growth-chart" viewBox="0 0 680 200" role="img" aria-label="所选层数的生命、攻击和数量成长">
      {[0, .25, .5, .75, 1].map(ratio => <g key={ratio}><line className="grid-line" x1="40" x2="640" y1={y(max * ratio)} y2={y(max * ratio)} /><text x="32" y={y(max * ratio) + 4} textAnchor="end">{(max * ratio).toFixed(1)}</text></g>)}
      {metrics.map((key, index) => <polyline key={key} points={rows.map((row, i) => `${x(i)},${y(row.growth[key])}`).join(' ')} fill="none" stroke={['#dedede', '#9c9c9c', '#626262'][index]} strokeWidth="2.5" strokeDasharray={index === 2 ? '5 4' : undefined} />)}
      <text x="40" y="192">L{from}</text><text x="640" y="192" textAnchor="end">L{rows[rows.length - 1]?.layer}</text>
    </svg>
    <div className="growth-legend"><span>生命倍率</span><span>攻击倍率</span><span>数量倍率</span></div>
    <div className="preview-heading"><h2>层配置推演</h2><div className="preview-controls">
      <label>起始层<input aria-label="推演起始层" type="number" value={from} min={d.startLayer} max={MAX_LAYER} onChange={event => setFrom(Math.min(MAX_LAYER, Math.max(d.startLayer, Math.floor(Number(event.target.value) || d.startLayer))))} /></label>
      <label>层数<input aria-label="推演层数" type="number" value={count} min="1" max="100" onChange={event => setCount(Math.min(100, Math.max(1, Math.floor(Number(event.target.value) || 1))))} /></label>
    </div></div>
    <div className="endless-table-wrap"><table className="data-table"><thead><tr><th>层</th><th>房间</th><th>规则</th><th>等级</th><th>生命</th><th>攻击</th><th>敌人数</th><th>阶段奖励</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.layer} tabIndex={0} onClick={() => row.rule && onSelect({ kind: 'endless', section: 'rule', id: row.rule.id })}
        onKeyDown={event => { if (event.key === 'Enter' && row.rule) onSelect({ kind: 'endless', section: 'rule', id: row.rule.id }); }}>
        <td><span className="layer-number">{row.layer}</span></td><td>{row.room?.name || '未匹配'}</td><td>{row.rule?.name || '未匹配'}{row.conflict ? ' · 冲突' : ''}</td>
        <td>{row.growth.level}</td><td>×{row.growth.health.toFixed(2)}</td><td>×{row.growth.damage.toFixed(2)}</td><td>{row.count} / {row.waveCount}波</td><td>{row.rewards.map(item => item.name).join('、') || '—'}</td>
      </tr>)}
    </tbody></table></div>
    <p className="field-note">推演使用与游戏一致的规则周期和成长公式。显示的层数只是查看范围，实际挑战持续推进。</p>
  </div>;
}
