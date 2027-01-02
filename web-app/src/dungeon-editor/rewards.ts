import type { RewardEntry, RewardStack, TemplateContent } from './types';

export const MAX_REWARD_ENTRIES = 54;
export const MAX_STACK_DATA = 65_536;
export const MAX_MAIL_EXPIRY = 316_224_000;
export const percent = (units: number) => (units / 100).toFixed(2);
export const equalWeight = (count: number, index: number) => Math.floor(10_000 / count) + (index < 10_000 % count ? 1 : 0);
export const rewardMode = (entry: RewardEntry) => entry.mode ?? (entry.chance < 1 ? 'PROBABILITY' : entry.minCount !== entry.maxCount ? 'RANGE' : 'FIXED');
export const followup = (content: TemplateContent) => {
  const value = content.completionRewards;
  return value?.followup ?? {
    clearLimit: value?.recurring?.everySubsequentClears ?? 0,
    rewards: value?.recurring?.rewards ?? []
  };
};

export function stackError(stack: RewardStack): string | undefined {
  if (!/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(stack.itemId) || ['minecraft:air', 'air'].includes(stack.itemId)) return '请填写有效的物品 ID（命名空间:物品）';
  if ((stack.stackData ?? '').length > MAX_STACK_DATA) return '完整物品数据超过游戏长度限制';
}

function boundedInt(value: number, min: number, max: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

export function rewardError(entry: RewardEntry): string | undefined {
  if (entry.mode === 'POOL') {
    const prizes = entry.pool?.prizes ?? [];
    if ((entry.pool?.name?.length ?? 0) > 80) return '掉落池名称不能超过 80 字';
    if (!prizes.length || prizes.length > MAX_REWARD_ENTRIES) return '掉落池需要 1 到 54 个奖项';
    for (const prize of prizes) {
      const issue = stackError(prize);
      if (issue) return issue;
      if (!boundedInt(prize.count, 1, 4096)) return '奖项数量须为 1–4096 的整数';
      if (!boundedInt(prize.weight, 0, 10_000)) return '奖项概率须为 0–100%，最多两位小数';
    }
    if (prizes.reduce((sum, prize) => sum + prize.weight, 0) !== 10_000) return '掉落池概率合计必须为 100%';
    return;
  }
  const issue = stackError(entry);
  if (issue) return issue;
  if (!boundedInt(entry.minCount, 1, 4096) || !boundedInt(entry.maxCount, entry.minCount, 4096)) return '数量须为 1–4096 的整数，最大数量不得小于最小数量';
  if (!Number.isFinite(entry.chance) || entry.chance < 0 || entry.chance > 1) return '概率须为 0–100%';
}

export function validateRewards(content: TemplateContent, error: (path: string, message: string) => void) {
  function list(path: string, entries: RewardEntry[]) {
    if (entries.length > MAX_REWARD_ENTRIES) error(path, '奖励最多配置 54 项');
    entries.forEach((entry, index) => {
      const issue = rewardError(entry);
      if (issue) error(path + '/' + (index + 1), issue);
    });
  }
  Object.entries(content.entityPresets).forEach(([id, preset]) => list(`EntityPresets/${id}/dropPolicy`, preset.dropPolicy?.entries ?? []));
  content.openZone?.outposts.forEach((post, i) => {
    list('OpenZone/outposts/' + i + '/securedRewards', post.securedRewards);
    list('OpenZone/outposts/' + i + '/bonusRewards', post.bonusRewards);
  });
  content.openZone?.boxes.forEach((box, i) => list('OpenZone/boxes/' + i + '/rewards', box.rewards));
  for (const milestone of content.endless?.milestones || []) list(`Endless/rewards/${milestone.id}`, milestone.rewards);
  const policy = content.completionRewards;
  if (!policy) return;
  list('CompletionRewards/firstClearRewards', policy.firstClearRewards ?? []);
  const next = followup(content);
  if (!boundedInt(next.clearLimit, next.rewards.length ? 1 : 0, 2_147_483_647)) error('CompletionRewards/followup', '已有后续奖励时，发放次数必须大于 0');
  list('CompletionRewards/followup', next.rewards);
  const delivery = policy.delivery;
  if (delivery && (!boundedInt(delivery.expireSeconds ?? 0, 0, MAX_MAIL_EXPIRY)
    || (delivery.mailTitle?.length ?? 0) > 256 || (delivery.mailSender?.length ?? 0) > 128 || (delivery.mailBody?.length ?? 0) > 16_384)) {
    error('CompletionRewards/delivery', '邮件信息超过游戏限制');
  }
  if (policy.experience && [policy.experience.firstClear, policy.experience.repeatClear].some(value => !boundedInt(value, 0, Number.MAX_SAFE_INTEGER))) {
    error('CompletionRewards/experience', '玩家经验须为非负整数');
  }
}
