import { useEffect, useState } from 'react';
import { api, ApiError, type EditorConnection } from '../api';

type Reading = {
  dungeonId: string | null;
  backend: 'online' | 'unreachable' | 'unauthorized' | 'error';
  status?: EditorConnection;
};

function describeGame(reading: Reading | null, id: string | null) {
  if (!id) return { label: '未选择副本', state: 'unknown' };
  if (!reading) return { label: '游戏服检测中', state: 'unknown' };
  if (!reading.status) return { label: '游戏服状态未知', state: 'unknown' };
  const nodes = reading.status.nodes;
  if (!nodes.length) return { label: '未登记游戏服', state: 'unknown' };
  const online = nodes.filter(node => node.state === 'ONLINE').length;
  const uncertain = nodes.some(node => node.state === 'UNKNOWN');
  if (online === nodes.length) return { label: online === 1 ? '游戏服在线' : `游戏服 ${online}/${nodes.length} 在线`, state: 'online' };
  if (online) return { label: `游戏服 ${online}/${nodes.length} 在线`, state: 'partial' };
  return uncertain ? { label: '游戏服状态未知', state: 'unknown' } : { label: '游戏服离线', state: 'offline' };
}

const backendLabels = { online: '服务在线', unreachable: '服务不可达', unauthorized: '未授权', error: '服务状态异常' };
const nodeLabels = { ONLINE: '在线', OFFLINE: '离线', UNKNOWN: '状态未知' };

export function EditorConnectionStatus({ dungeonId }: { dungeonId: string | null }) {
  const [last, setLast] = useState<Reading | null>(null);
  useEffect(() => {
    let disposed = false;
    let inFlight: AbortController | null = null;
    const refresh = async () => {
      if (inFlight || disposed) return;
      const controller = new AbortController();
      inFlight = controller;
      const timeout = window.setTimeout(() => controller.abort(), 4500);
      try {
        const status = await api.connectionStatus(dungeonId, controller.signal);
        if (!disposed) {
          const valid = status?.dungeonId === dungeonId && Array.isArray(status.nodes);
          setLast(valid ? { dungeonId, backend: 'online', status } : { dungeonId, backend: 'error' });
        }
      } catch (failure) {
        if (!disposed) {
          const backend = failure instanceof ApiError ? ([401, 403].includes(failure.status) ? 'unauthorized' : 'error') : 'unreachable';
          setLast({ dungeonId, backend });
        }
      } finally {
        window.clearTimeout(timeout);
        inFlight = null;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') { setLast(null); void refresh(); }
    };
    void refresh();
    const timer = window.setInterval(refresh, 4000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      inFlight?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [dungeonId]);

  const reading = last?.dungeonId === dungeonId ? last : null;
  const game = describeGame(reading, dungeonId);
  const tooltip = reading?.status?.nodes.map(node =>
    `${node.nodeId} · ${nodeLabels[node.state]} · 最近心跳 ${new Date(node.lastSeenEpochMillis).toLocaleString()}`).join('\n');
  return <div className="editor-connection" role="status" aria-label="编辑器连接状态" title={tooltip || game.label}>
    <span className="game-connection" data-state={game.state}><i aria-hidden="true" />{game.label}</span>
    <span className="backend-connection">{reading ? backendLabels[reading.backend] : '服务检测中'}</span>
  </div>;
}
