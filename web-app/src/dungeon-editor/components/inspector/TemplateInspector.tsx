import { PropertySection as Section, TextField as Text, TextAreaField as TextArea, NumberField,
  SelectField as Select, Toggle as Checkbox, Readout, Issues, EmptySelection as Empty, InspectorHeader as Header } from '../EditorFields';
import type { CompletionRewards, EntityDamagePolicy, Problem, Selection, TemplateContent } from '../../types';
import type { InspectorProps as Props, ObjectInspectorProps } from './InspectorProps';
import { RewardList } from '../RewardEditor';
import { followup, MAX_MAIL_EXPIRY } from '../../rewards';
const ELEMENTS = [
  ['tacz_element:frost', '苍霜'], ['tacz_element:thermal', '热熔'],
  ['tacz_element:conductive', '导电'], ['tacz_element:pneumatic', '气动'],
  ['tacz_element:diffraction', '衍射'], ['tacz_element:annihilation', '湮灭']
];
const MMO_ELEMENTS = [['deuterium:physical', '物理'], ['deuterium:thermal', '热熔'],
  ['deuterium:conductive', '导电'], ['deuterium:annihilation', '湮灭']];

export function TemplateInspector(props: Props) {
  const { content, selection, issues, onSelect, onChange, onDelete } = props;
  const pathIssues = (prefix: string) => issues.filter(issue => issue.path.startsWith(prefix));
  const bounds = content.regions.template_bounds;
  const presentation = content.presentation || {};
  const recommendedElements: string[] = presentation.recommendedElements || [];
  return (
    <div className="inspector">
      <Header title="副本属性" kind={`${content.taskGraph?.tasks.length ?? 0} 任务 · ${Object.keys(content.regions).length} 场景对象`} />
      <Section title="模板">
        <Text label="网页列表显示名称" value={props.displayName} onChange={props.onRename} />
        <Readout label="副本 ID" value={props.templateId} />
        <Readout label="行动人数上限" value={String(content.runPolicy?.maxPlayers ?? 1)} />
      </Section>
      <Section title="运行规则">
        <NumberField label="挑战时限（秒）" value={content.timeLimitSeconds || 600}
          onChange={value => onChange(draft => { draft.timeLimitSeconds = Math.round(value); })} />
        <NumberField label="清理时限（秒）" value={content.cleanupSeconds || 120}
          onChange={value => onChange(draft => { draft.cleanupSeconds = Math.round(value); })} />
        <NumberField label="复活次数" value={content.runPolicy?.reviveLimit ?? 0}
          onChange={value => onChange(draft => { draft.runPolicy = { maxPlayers: 1, ...draft.runPolicy, reviveLimit: Math.round(value) }; })} />
        <Readout label="编排模式" value={content.orchestrationMode || 'STAGE_ROUTES'} />
        <Readout label="Template Bounds" value={bounds ? `${bounds.min.x},${bounds.min.y},${bounds.min.z} → ${bounds.max.x},${bounds.max.y},${bounds.max.z}` : '缺失'} />
        <Readout label="可选任务" value={String(content.taskGraph?.tasks.filter(task => task.optional).length ?? 0)} />
      </Section>
      <Section title="入口展示">
        <Text label="封面材质 ID" value={presentation.coverTexture || ''}
          onChange={value => onChange(draft => { draft.presentation = { ...draft.presentation, coverTexture: value }; })} />
        <Select label="封面视觉资源" value={presentation.coverVisualRef || ''}
          options={[['', '不指定'], ...Object.entries(content.visualAssets || {}).map(([id, asset]) => [id, asset.displayName || id])]}
          onChange={value => onChange(draft => { draft.presentation = { ...draft.presentation, coverVisualRef: value }; })} />
        <Text label="地点" value={presentation.location || ''} onChange={(value) => onChange((draft) => {
          draft.presentation = { ...(draft.presentation || {}), location: value };
        })} />
        <Text label="难度" value={presentation.difficulty || ''} onChange={(value) => onChange((draft) => {
          draft.presentation = { ...(draft.presentation || {}), difficulty: value };
        })} />
        <TextArea label="简介" value={presentation.description || ''} onChange={(value) => onChange((draft) => {
          draft.presentation = { ...(draft.presentation || {}), description: value };
        })} />
        <NumberField label="推荐战力" value={Number(presentation.recommendedPower || 0)} onChange={(value) => onChange((draft) => {
          draft.presentation = { ...(draft.presentation || {}), recommendedPower: Math.max(0, Math.round(value)) };
        })} />
        <TextArea label="补充规则（每行一条）" value={(presentation.rules || []).join('\n')} onChange={value => onChange(draft => {
          draft.presentation = { ...draft.presentation, rules: value.split('\n') };
        })} />
        <Text label="奖励轨道ID（留空沿用副本）" value={presentation.rewardTrackId || ''} onChange={value => onChange(draft => {
          draft.presentation = { ...draft.presentation, rewardTrackId: value };
        })} />
        <p className="hint">更换奖励轨道会独立计算首通／后续奖励进度；无尽成绩使用该轨道下的独立挑战记录。</p>
      </Section>
      <Section title="推荐元素">
        <div className="reward-tools">
          {[...MMO_ELEMENTS, ...ELEMENTS.filter(([id]) => recommendedElements.includes(id))].map(([id, label]) => {
            const selected = recommendedElements.includes(id);
            return <button type="button" key={id} aria-pressed={selected} className={selected ? 'button small outlined active' : 'button small quiet'}
              onClick={() => onChange(draft => {
                draft.presentation = { ...draft.presentation, recommendedElements: selected
                  ? recommendedElements.filter(value => value !== id) : [...recommendedElements, id] };
              })}>{selected ? '✓ ' : ''}{label}</button>;
          })}
        </div>
      </Section>
      <CompletionRewardSections content={content} issues={pathIssues('CompletionRewards/')} onChange={onChange} />
      <Section title="版本状态">
        <Readout label="游戏应用" value={props.applicationStatus || '尚未收到游戏回执'} />
        <Readout label="工作副本" value={props.dirty ? '有未保存修改' : '与草稿一致'} />
        <Readout label="草稿修订" value={`v${props.draftRevision}`} />
        <Readout label="已发布" value={props.publishedRevision ? `v${props.publishedRevision}` : '尚未发布'} />
        <button type="button" className="button small outlined" onClick={props.onOpenRevisions}>查看版本历史</button>
        <p className="hint">保存只更新网页草稿；发布生成不可变 revision，在线游戏自动应用，仍按现有 Runtime 运行。</p>
      </Section>
    </div>
  );
}

function CompletionRewardSections({ content, issues, onChange }: Pick<Props, 'content' | 'issues' | 'onChange'>) {
  const policy = content.completionRewards;
  const next = followup(content);
  const experience = policy?.experience ?? { firstClear: 0, repeatClear: 0, settleOnFailure: false };
  const delivery = policy?.delivery ?? { method: 'INVENTORY' };
  const change = (patch: Partial<CompletionRewards>) => onChange(draft => {
    const rewards = draft.completionRewards ??= {};
    Object.assign(rewards, patch);
    if (patch.followup) delete rewards.recurring;
  });
  const editExperience = (patch: Partial<typeof experience>) => change({ experience: { ...experience, ...patch } });
  const editDelivery = (patch: Partial<typeof delivery>) => change({ delivery: { ...delivery, ...patch } });
  return <>
    {content.orchestrationMode === 'ENDLESS' && <Section title="首通奖励"><p className="hint">无尽按已完成层和里程碑结算。请在“编排 → 阶段奖励”调整经验与物品；普通通关奖励保留但不参与无尽结算。</p></Section>}
    {content.orchestrationMode !== 'ENDLESS' && <><Section title="首通奖励">
      <NumberField label="首通玩家经验" value={experience.firstClear} min={0} max={Number.MAX_SAFE_INTEGER} onChange={value => editExperience({ firstClear: value })} />
      <RewardList entries={policy?.firstClearRewards ?? []} onChange={firstClearRewards => change({ firstClearRewards })} />
    </Section>
    <Section title="后续通关">
      <NumberField label="物品奖励发放次数" value={next.clearLimit} min={next.rewards.length ? 1 : 0} max={2_147_483_647}
        onChange={value => change({ followup: { ...next, clearLimit: value } })} />
      <p className="hint">首通后连续 N 次可获得物品奖励。移除所有条目后可设为 0。经验每次通关均可获得。</p>
      <NumberField label="每次通关玩家经验" value={experience.repeatClear} min={0} max={Number.MAX_SAFE_INTEGER} onChange={value => editExperience({ repeatClear: value })} />
      <RewardList entries={next.rewards} onChange={rewards => change({ followup: {
        clearLimit: rewards.length ? Math.max(1, next.clearLimit) : next.clearLimit, rewards
      } })} />
    </Section>
    </>}
    <Section title="结算">
      {content.orchestrationMode !== 'ENDLESS' && <Checkbox label="失败保留杀敌累计经验" checked={experience.settleOnFailure}
        onChange={settleOnFailure => editExperience({ settleOnFailure })} />}
      <Select label="物品发放方式" value={delivery.method} options={[['INVENTORY', '直接放入背包'], ['MAIL', '邮件发送']]}
        onChange={method => editDelivery({ method: method as typeof delivery.method })} />
      {delivery.method === 'MAIL' && <>
        <Text label="邮件标题" value={delivery.mailTitle ?? '副本通关奖励'} onChange={mailTitle => editDelivery({ mailTitle })} />
        <Text label="发件人" value={delivery.mailSender ?? '副本管理处'} onChange={mailSender => editDelivery({ mailSender })} />
        <NumberField label="有效期（秒，0 永久）" value={delivery.expireSeconds ?? 0} min={0} max={MAX_MAIL_EXPIRY}
          onChange={value => editDelivery({ expireSeconds: value })} />
        <TextArea label="邮件正文" value={delivery.mailBody ?? '恭喜完成副本，请查收本次通关奖励。'} onChange={mailBody => editDelivery({ mailBody })} />
      </>}
      <Issues issues={issues} />
    </Section>
  </>;
}
