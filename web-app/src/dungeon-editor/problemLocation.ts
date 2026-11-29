import type {Problem} from './types';

export function problemLocation(issue: Problem) {
  const path = issue.path.replace(/(^|\/)\d+:/g, '$1');
  const detail = path + ' ' + issue.message;
  let tab = '基础', field = '';
  if (issue.code === 'NBT_PATCH_INVALID' || /nbtPatch|SNBT/i.test(detail)) {
    tab = '高级';
    field = 'NBT 补丁（SNBT）';
  } else if (/生成数量|动作|actions/i.test(detail)) {
    tab = '动作';
  } else if (/完成区域/.test(detail)) {
    tab = '完成';
    field = '离开区域';
  } else if (/等待完成|timeoutTicks/i.test(detail)) {
    tab = '完成';
    field = '等待 tick';
  } else if (/完成条件|completion|生成实体全部死亡/i.test(detail)) {
    tab = '完成';
    field = '完成方式';
  } else if (/触发区域/.test(detail)) {
    tab = '触发';
    field = '区域';
  } else if (/触发实体/.test(detail)) {
    tab = '触发';
    field = '实体预设';
  } else if (/触发条件|trigger/i.test(detail)) {
    tab = '触发';
    field = '触发条件';
  } else if (/前置|inputs/.test(detail)) {
    tab = '前置';
    field = '添加前置';
  } else if (/^Regions\//.test(path) && /坐标|边界|厚度/.test(detail))
    tab = '变换';
  else if (/dropPolicy/.test(path))
    tab = '掉落';
  else if (/mmoCombat/.test(path))
    tab = 'MMO';
  else if (/时限/.test(detail))
    field = '挑战时限（秒）';
  return {path, tab: issue.tab || tab, field: issue.field || field};
}
