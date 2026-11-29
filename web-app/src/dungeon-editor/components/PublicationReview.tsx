import type { GameReview } from '../api';
import type { Problem } from '../types';
import { Icon } from './Icon';

interface Props {
  issues:Problem[]; game:GameReview|null; pending:boolean; error:string; revision?:number; busy:boolean;
  onRun:()=>void; onSelect:(issue:Problem)=>void; onClose:()=>void;
}
export function PublicationReview({issues,game,pending,error,revision,busy,onRun,onSelect,onClose}:Props) {
  const rows = (values:Problem[], prefix:string) => values.map((issue,index) =>
    <button key={prefix+index} className={'problem-row'+(issue.severity === 'WARNING' ? ' warning':'')} onClick={() => onSelect(issue)}>
      <Icon name={issue.severity === 'WARNING' ? 'info':'alert'} /><span>{issue.message}</span><span>{issue.path}</span></button>);
  const errors = issues.filter(issue => issue.severity === 'ERROR').length;
  return <section className="problems-panel" aria-label="发布前审查">
    <div className="problems-heading"><strong>发布前审查{revision != null && ' · 草稿 v'+revision}</strong>
      <button className="button small" disabled={revision == null || busy || pending} onClick={onRun}>{pending ? '等待节点…':'运行游戏预检'}</button>
      <button className="icon-button" aria-label="关闭审查" onClick={onClose}><Icon name="close" /></button></div>
    {revision == null ? <p className="review-note">未载入副本</p> : <>
      <h3 className="review-note">本地检查 · {errors} 错误 / {issues.length-errors} 警告</h3>{rows(issues,'local')}
      <h3 className="review-note">游戏预检{game && ' · 正文 '+game.contentSha256.slice(0,8)+(game.sceneSha256 ? ' · 建筑 '+game.sceneSha256.slice(0,8):'')}</h3>
      {error && <p className="review-note" role="alert">{error}</p>}
      {!game || !game.targets.length ? <p className="review-note">{pending ? '等待游戏节点回应' : game ? '没有在线的预检节点，游戏验证待执行。':'当前工作副本尚未经过游戏检查。'}</p> :
      game.targets.map(node => <div key={node}><p className="review-note">{node} · {game.results[node] ? game.results[node].issues.length+' 项问题':'待回应'}</p>
        {rows(game.results[node]?.issues || [],node)}</div>)}
    </>}
  </section>;
}
