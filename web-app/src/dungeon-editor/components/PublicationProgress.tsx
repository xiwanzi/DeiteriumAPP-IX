import { useEffect, useState } from 'react';
import { api, type DungeonApplication } from '../api';
import { EditorDialog } from './EditorDialog';
import './publicationProgress.css';

type DraftInfo = { name: string; draftRevision: number };
export type PublicationProgress =
  | (DraftInfo & { step: 'checking' | 'sending' })
  | (DraftInfo & { step: 'confirm'; warnings: number; nodes: number; changed: boolean })
  | (DraftInfo & { step: 'blocked' | 'error'; message: string; details?: boolean })
  | { step: 'submitted'; id: string; name: string; revision: number };

export function applicationText(item: DungeonApplication) {
  switch (item.state) {
    case 'APPLIED': return '已应用 · 游戏 v' + item.gameRevision;
    case 'REJECTED': return '发布失败 · ' + item.message;
    case 'PENDING': return item.attempts ? '重试中 · ' + item.message : '等待游戏应用';
  }
}

export function PublicationProgressDialog({ progress, onClose, onConfirm, showProblems }: {
  progress: PublicationProgress; onClose: () => void; onConfirm: () => void; showProblems: () => void;
}) {
  const [receipt, setReceipt] = useState<DungeonApplication | null>(null);
  const [pollError, setPollError] = useState('');
  const id = progress.step === 'submitted' ? progress.id : null;
  const revision = progress.step === 'submitted' ? progress.revision : null;

  useEffect(() => {
    if (!id || revision === null) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setReceipt(null);
    setPollError('');
    const poll = async () => {
      try {
        const [result] = await api.applications(id, revision, abort.signal);
        if (abort.signal.aborted) return;
        setReceipt(result ?? null);
        setPollError('');
        if (result && result.state !== 'PENDING') return;
      } catch (error) {
        if (abort.signal.aborted) return;
        setPollError(error instanceof Error ? error.message : String(error));
      }
      timer = setTimeout(poll, 1800);
    };
    void poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [id, revision]);

  let title: string;
  let message: string;
  let tone = '';
  switch (progress.step) {
    case 'checking':
      title = '发布前检查';
      message = '正在运行本地检查和游戏预检…';
      break;
    case 'confirm':
      title = '确认发布';
      tone = 'success';
      message = `预检通过。${progress.nodes} 个游戏节点已检查，${progress.warnings} 项警告。`;
      break;
    case 'sending':
      title = '提交发布中';
      message = '正在保存工作副本并提交审核通过的版本…';
      break;
    case 'blocked':
    case 'error':
      title = progress.step === 'blocked' ? '发布前检查未通过' : '提交发布失败';
      tone = 'error';
      message = progress.message;
      break;
    case 'submitted':
      if (receipt?.state === 'APPLIED') {
        title = '发布成功';
        tone = 'success';
        message = `${receipt.nodeId} 已应用并落盘为游戏 v${receipt.gameRevision}。`;
      } else if (receipt?.state === 'REJECTED') {
        title = '游戏拒绝发布';
        tone = 'error';
        message = receipt.message || '权威节点拒绝应用该版本。';
      } else if (pollError) {
        title = '发布结果待确认';
        message = '读取游戏回执失败，正在重新查询。' + pollError;
      } else if (receipt?.attempts) {
        title = '发布重试中';
        message = receipt.message;
      } else {
        title = '等待游戏应用';
        message = '发布请求已提交，正在等待权威节点应用并返回回执。';
      }
      break;
  }
  const context = progress.step === 'submitted'
    ? `${progress.name} · 发布 v${progress.revision}`
    : `${progress.name} · 草稿 v${progress.draftRevision}`;
  return <EditorDialog title={title} context={context} onClose={onClose}
    dismissible={progress.step !== 'checking' && progress.step !== 'sending'}
    onApply={progress.step === 'confirm' ? onConfirm : undefined}
    action={progress.step === 'confirm' && progress.changed ? '保存并发布' : '确认发布'}
    footer={progress.step === 'blocked' && progress.details
      ? <button className="button quiet" onClick={showProblems}>查看检查项</button> : null}
    className="publication-dialog">
    <div className="publication-dialog-body" aria-live="polite">
      <p className={'publication-feedback ' + tone}>{message}</p>
      {progress.step === 'confirm' && progress.changed && <p className="hint">确认后会先保存当前编辑，再发布这个版本。</p>}
      {progress.step === 'submitted' && receipt?.state === 'PENDING' && (receipt.retryAfterEpochMillis || 0) > Date.now() &&
        <p className="hint">下次重试 {new Date(receipt.retryAfterEpochMillis!).toLocaleTimeString()}</p>}
      {progress.step === 'submitted' && receipt?.issues?.map((issue, index) =>
        <p className="hint" key={index}>{issue.severity === 'ERROR' ? '错误' : '警告'} · {issue.path} · {issue.message}</p>)}
    </div>
  </EditorDialog>;
}
