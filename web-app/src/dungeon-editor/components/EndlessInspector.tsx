import { useState } from 'react';
import { ENDLESS_KINDS, ENDLESS_METRICS, endlessDefaults, MAX_LAYER } from '../endless';
import { uid } from '../model';
import type { EndlessDefinition, EndlessMetric, EndlessRound, EndlessSpawn, Selection, TemplateContent } from '../types';
import { NumberField, PropertySection as Section, SelectField, TextField, Toggle } from './EditorFields';
import { RewardList } from './RewardEditor';

type EndlessSelection = Extract<Selection, { kind: 'endless' }>;
interface Props {
  content: TemplateContent; selection: EndlessSelection; readOnly: boolean;
  onChange: (edit: (content: TemplateContent) => void) => void;
  onSelect: (selection: Selection) => void;
}

export function EndlessInspector({ content, selection, readOnly, onChange, onSelect }: Props) {
  const [metric, setMetric] = useState<EndlessMetric>('health');
  const d = content.endless;
  const edit = (change: (definition: EndlessDefinition) => void) => onChange(next => change(next.endless ??= endlessDefaults(next)));
  const regions: [string, string][] = Object.values(content.regions).filter(value => value.type !== 'POINT').map(value => [value.id, value.displayName]);
  const points: [string, string][] = Object.values(content.regions).filter(value => value.type === 'POINT').map(value => [value.id, value.displayName]);
  const rule = d?.rules.find(item => item.id === selection.id);
  const headings = { general: '房间与推进', rule: rule?.name || '层规则', growth: '成长曲线', rewards: '阶段奖励', exit: '结束与恢复' };
  return <>
    <div id="inspector-heading"><div className="inspector-identity"><div className="identity-copy"><span className="identity-kind">无尽挑战</span><h2>{headings[selection.section]}</h2><small>{rule && selection.section === 'rule' ? rule.id : '发布后固定于本次挑战'}</small></div></div></div>
    {selection.section === 'growth' && <nav className="inspector-tabs" aria-label="成长属性">
      {(Object.keys(ENDLESS_METRICS) as EndlessMetric[]).map(key => <button role="tab" key={key} aria-selected={metric === key}
        className={metric === key ? 'active' : ''} onClick={() => setMetric(key)}>{ENDLESS_METRICS[key]}</button>)}
    </nav>}
    <div className="inspector-body"><fieldset className="inspector-fields" disabled={readOnly}>
      {!d ? <Section title="无尽配置"><p className="hint">开始配置房间层段和逐层战斗。</p><button className="button outlined" onClick={() => edit(() => {})}>创建无尽配置</button></Section> : <>
        {selection.section === 'general' && <>
          <Section title="推进规则">
            <NumberField label="起始层" value={d.startLayer} min={1} max={MAX_LAYER} onChange={value => edit(next => { next.startLayer = value; })} />
            <NumberField label="层间准备（秒）" value={d.prepareSeconds} max={3600} onChange={value => edit(next => { next.prepareSeconds = value; })} />
            <Toggle label="准备结束自动推进" checked={d.autoAdvance} onChange={value => edit(next => { next.autoAdvance = value; })} />
            <NumberField label="清层恢复最大生命（%）" value={d.healBetweenLayers * 100} max={100} step={.1}
              onChange={value => edit(next => { next.healBetweenLayers = value / 100; })} />
          </Section>
          <Section title="房间层段">
            <p className="hint">按层段复用场景；层段须连续，最后一段的终止层填0。只配一个层段即可持续使用同一竞技场。</p>
            {d.rooms.map((room, index) => <div className="action-card" key={room.id}>
              <div className="action-head"><strong>{room.name}</strong><button className="icon" aria-label={`删除层段 ${room.name}`}
                onClick={() => edit(next => { next.rooms.splice(index, 1); })}>×</button></div>
              <TextField label="房间名称" value={room.name} maxLength={80} onChange={value => edit(next => { next.rooms[index].name = value; })} />
              <NumberField label="起始层" value={room.from} min={1} max={MAX_LAYER} onChange={value => edit(next => { next.rooms[index].from = value; })} />
              <NumberField label="终止层（0持续）" value={room.to} max={MAX_LAYER} onChange={value => edit(next => { next.rooms[index].to = value; })} />
              <SelectField label="竞技场区域" value={room.arenaRef} options={[['', '请选择'], ...regions]} onChange={value => edit(next => { next.rooms[index].arenaRef = value; })} />
              <SelectField label="房间入口点" value={room.pointRef} options={[['', '请选择'], ...points]} onChange={value => edit(next => { next.rooms[index].pointRef = value; })} />
            </div>)}
            <button className="button small outlined" disabled={d.rooms.length >= 128} onClick={() => edit(next => {
              const last = next.rooms[next.rooms.length - 1];
              if (last?.to === 0) last.to = Math.min(MAX_LAYER - 1, last.from + 9);
              next.rooms.push({ id: uid('room'), name: `房间 ${next.rooms.length + 1}`, from: last ? last.to + 1 : next.startLayer,
                to: 0, arenaRef: '', pointRef: '' });
            })}>+ 新增层段</button>
          </Section>
        </>}
        {selection.section === 'rule' && rule && <>
          <Section title="生效规则">
            <TextField label="规则名称" value={rule.name} maxLength={80} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.name = value; })} />
            <SelectField label="层类型" value={rule.kind} options={Object.entries(ENDLESS_KINDS)} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.kind = value as typeof rule.kind; })} />
            <NumberField label="起始层" value={rule.from} min={1} max={MAX_LAYER} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.from = value; })} />
            <NumberField label="终止层（0持续）" value={rule.to} max={MAX_LAYER} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.to = value; })} />
            <NumberField label="每隔层数" value={rule.every} min={1} max={10000} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.every = value; })} />
            <NumberField label="优先级" value={rule.priority} min={-10000} max={10000} onChange={value => edit(next => { next.rules.find(item => item.id === rule.id)!.priority = value; })} />
            <p className="hint">从起始层按周期匹配；同层使用优先级最高的一条。同优先级重叠会阻止发布。</p>
          </Section>
          <BattleRounds content={content} rounds={rule.rounds} onChange={rounds => edit(next => { next.rules.find(item => item.id === rule.id)!.rounds = rounds; })} />
          <Section title="规则操作"><button className="button danger small" onClick={() => {
            if (!window.confirm(`删除层规则「${rule.name}」？`)) return;
            edit(next => { next.rules = next.rules.filter(item => item.id !== rule.id); });
            onSelect({ kind: 'endless', section: 'general' });
          }}>删除此层规则</button></Section>
        </>}
        {selection.section === 'rule' && !rule && <p className="hint">从左侧选择一条层规则。</p>}
        {selection.section === 'growth' && <Section title={ENDLESS_METRICS[metric]}>
          <SelectField label="增长方式" value={d.growth[metric].mode} options={[["LINEAR", "线性增长"], ["COMPOUND", "复合增长"]]}
            onChange={value => edit(next => { next.growth[metric].mode = value as 'LINEAR' | 'COMPOUND'; })} />
          <NumberField label="初始值" value={d.growth[metric].base} min={metric === 'level' ? 1 : .01} max={metric === 'level' ? 1000 : metric === 'count' ? 64 : 100_000_000}
            step={metric === 'level' ? 1 : .01} onChange={value => edit(next => { next.growth[metric].base = value; next.growth[metric].cap = Math.max(value, next.growth[metric].cap); })} />
          <NumberField label={d.growth[metric].mode === 'LINEAR' ? '每次增量' : '每次增长率'} value={d.growth[metric].step} step={.01} max={1_000_000}
            onChange={value => edit(next => { next.growth[metric].step = value; })} />
          <NumberField label="增长间隔（层）" value={d.growth[metric].every} min={1} max={10000} onChange={value => edit(next => { next.growth[metric].every = value; })} />
          <NumberField label="上限" value={d.growth[metric].cap} min={d.growth[metric].base} max={metric === 'level' ? 1000 : metric === 'count' ? 64 : 100_000_000}
            step={metric === 'level' ? 1 : .01} onChange={value => edit(next => { next.growth[metric].cap = value; })} />
          <p className="hint">{d.growth[metric].mode === 'LINEAR' ? '初值 + 增长次数 × 增量。' : '初值 × (1 + 增长率)的增长次数次方；0.08表示8%。'} 最终受上限限制。</p>
          <p className="hint">等级作用于启用MMO战斗的实体；各属性倍率叠加到实体本身的等级成长。每个刷怪条目最多64只，每波最多256只。</p>
        </Section>}
        {selection.section === 'rewards' && <Section title="阶段奖励">
          <p className="hint">清完对应层后登记一次，结束挑战时统一发放。未完成层的物品不会带入下一次继续。</p>
          {d.milestones.map((item, index) => <div className="action-card" key={item.id}>
            <div className="action-head"><strong>{item.name}</strong><button className="icon" aria-label={`删除奖励 ${item.name}`} onClick={() => edit(next => { next.milestones.splice(index, 1); })}>×</button></div>
            <TextField label="奖励名称" value={item.name} maxLength={80} onChange={value => edit(next => { next.milestones[index].name = value; })} />
            <NumberField label="层数／间隔" value={item.every} min={1} max={MAX_LAYER} onChange={value => edit(next => { next.milestones[index].every = value; })} />
            <Toggle label="周期性重复" checked={item.repeat} onChange={value => edit(next => { next.milestones[index].repeat = value; })} />
            <NumberField label="玩家经验" value={item.experience} onChange={value => edit(next => { next.milestones[index].experience = value; })} />
            <RewardList entries={item.rewards} onChange={rewards => edit(next => { next.milestones[index].rewards = rewards; })} />
          </div>)}
          <button className="button small outlined" disabled={d.milestones.length >= 128} onClick={() => edit(next => { next.milestones.push({ id: uid('reward'), name: '阶段奖励', every: 5, repeat: true, experience: 0, rewards: [] }); })}>+ 新增奖励节点</button>
        </Section>}
        {selection.section === 'exit' && <>
          <Section title="主动撤离">
            <Toggle label="允许层间撤离" checked={d.exit.allowRetreat} onChange={value => edit(next => { next.exit.allowRetreat = value; })} />
            <NumberField label="撤离开放间隔（层）" value={d.exit.retreatEvery} min={1} max={10000} onChange={value => edit(next => { next.exit.retreatEvery = value; })} />
            <p className="hint">在已完成层的准备阶段撤离，结算已登记的经验和物品。</p>
          </Section>
          <Section title="失败与恢复">
            <SelectField label="复活次数耗尽后" value={d.exit.death} options={[["FAIL", "按失败规则结算"], ["SETTLE", "结算已登记收益"]]}
              onChange={value => edit(next => { next.exit.death = value as typeof next.exit.death; })} />
            <SelectField label="离场／断线／关服" value={d.exit.disconnect} options={[["SAVE", "保存挑战，下次继续"], ["END", "结束本局，按失败规则结算"]]}
              onChange={value => edit(next => { next.exit.disconnect = value as typeof next.exit.disconnect; })} />
            <Toggle label="失败保留已登记收益" checked={d.exit.keepRewardsOnFailure} onChange={value => edit(next => { next.exit.keepRewardsOnFailure = value; })} />
            <p className="hint">继续时保留原发布版本、剩余总时间和复活次数；未完成层从入口重新挑战，已完成层的奖励不重复领取。</p>
          </Section>
        </>}
      </>}
    </fieldset></div>
  </>;
}

function BattleRounds({ content, rounds, onChange }: { content: TemplateContent; rounds: EndlessRound[]; onChange: (rounds: EndlessRound[]) => void }) {
  const edit = (change: (rounds: EndlessRound[]) => void) => { const next = structuredClone(rounds); change(next); onChange(next); };
  const presets: [string, string][] = Object.values(content.entityPresets).map(preset => [preset.id, preset.displayName]);
  const regions: [string, string][] = Object.values(content.regions).map(region => [region.id, region.displayName]);
  const move = <T,>(items: T[], index: number, delta: number) => { const target = index + delta; if (target >= 0 && target < items.length) [items[index], items[target]] = [items[target], items[index]]; };
  return <Section title="轮次与波次">
    <p className="hint">逐波清除后进入下一波，延迟从上一波结束后计算。区域留空时使用当前层段的竞技场。</p>
    {rounds.map((round, ri) => <details className="endless-round action-card" open key={round.id}>
      <summary>第{ri + 1}轮 · {round.waves.length}波</summary>
      <div className="reward-tools"><button className="button small quiet" disabled={ri === 0} onClick={() => edit(next => move(next, ri, -1))}>轮次上移</button>
        <button className="button small quiet" disabled={ri === rounds.length - 1} onClick={() => edit(next => move(next, ri, 1))}>轮次下移</button>
        <button className="button small danger" onClick={() => edit(next => { next.splice(ri, 1); })}>删除轮次</button></div>
      <NumberField label="轮次延迟（秒）" value={round.delayTicks / 20} max={3600} step={.05} onChange={value => edit(next => { next[ri].delayTicks = Math.round(value * 20); })} />
      {round.waves.map((wave, wi) => <details className="endless-wave" open key={wave.id}>
        <summary>第{wi + 1}波 · {wave.spawns.length}组</summary>
        <div className="reward-tools"><button className="button small quiet" disabled={wi === 0} onClick={() => edit(next => move(next[ri].waves, wi, -1))}>波次上移</button>
          <button className="button small quiet" disabled={wi === round.waves.length - 1} onClick={() => edit(next => move(next[ri].waves, wi, 1))}>波次下移</button>
          <button className="button small danger" onClick={() => edit(next => { next[ri].waves.splice(wi, 1); })}>删除波次</button></div>
        <NumberField label="波次延迟（秒）" value={wave.delayTicks / 20} max={3600} step={.05} onChange={value => edit(next => { next[ri].waves[wi].delayTicks = Math.round(value * 20); })} />
        {wave.spawns.map((spawn, si) => {
          const update = (patch: Partial<EndlessSpawn>) => edit(next => Object.assign(next[ri].waves[wi].spawns[si], patch));
          return <div className="endless-spawn" key={si}>
            <div className="action-head"><strong>刷怪组 {si + 1}</strong><button className="icon" aria-label={`删除刷怪组 ${si + 1}`} onClick={() => edit(next => { next[ri].waves[wi].spawns.splice(si, 1); })}>×</button></div>
            <SelectField label="实体预设" value={spawn.presetRef} options={[["", "请选择"], ...presets]} onChange={presetRef => update({ presetRef })} />
            <SelectField label="刷怪区域" value={spawn.regionRef} options={[["", "当前层段竞技场"], ...regions]} onChange={regionRef => update({ regionRef })} />
            <NumberField label="基础数量" value={spawn.count} min={1} max={64} onChange={count => update({ count })} />
          </div>;
        })}
        <button className="button small outlined" disabled={wave.spawns.length >= 64} onClick={() => edit(next => { next[ri].waves[wi].spawns.push({ presetRef: presets[0]?.[0] || '', regionRef: '', count: 1 }); })}>+ 添加刷怪组</button>
      </details>)}
      <button className="button small outlined" disabled={round.waves.length >= 32} onClick={() => edit(next => { next[ri].waves.push({ id: uid('wave'), delayTicks: 0, spawns: [] }); })}>+ 添加波次</button>
    </details>)}
    <button className="button small outlined" disabled={rounds.length >= 32} onClick={() => edit(next => { next.push({ id: uid('round'), delayTicks: 0, waves: [{ id: uid('wave'), delayTicks: 0, spawns: [] }] }); })}>+ 添加轮次</button>
  </Section>;
}
