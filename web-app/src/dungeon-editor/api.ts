import { editorFetch } from './editorSession';
import type {
  DungeonDraft,
  DungeonRevision,
  DungeonRevisionInfo,
  DungeonAssets,
  DungeonScene,
  DungeonSummary,
  RewardStack
} from './types';

const API_ROOT = '/api/v1/admin/dungeon-editor';

export interface ItemPreview {
  name: string;
  variant: string | null;
  icon: string | null;
  lines: string[];
  problem: string | null;
  tooltip?: {
    titleColor: string | null;
    hidden: boolean;
    sections: { label: string; value: string; tone: string; icon?: string | null }[][];
  };
}

export interface CompatibleGuns {
  guns: { name: string; icon: string | null }[];
  total: number;
}

export interface CatalogItem extends RewardStack {
  name: string;
  count: number;
  preview: ItemPreview;
}

export interface ItemCatalogPage {
  items: CatalogItem[];
  total: number;
  page: number;
  pages: number;
  categories: { id: string; name: string; group: 'vanilla' | 'tacz' | 'mods' }[];
}

export interface EntityBaseAttributes {
  health: number | null;
  attack: number | null;
  armor: number | null;
  movementSpeed: number | null;
}

export interface EntityAnatomyPart {
  id: string;
  name: string;
  surface: string;
  detachable: boolean;
  meltdownOnBreak: boolean;
  vital: boolean;
  defaultArmorLevel: number;
  defaultTransferRate: number;
  defaultPartHp: number;
  defaultFatal: boolean;
  defaultWeakPoint: boolean;
}

export interface EntityCatalogEntry {
  id: string;
  name: string;
  category: string;
  source: 'vanilla' | 'asset' | 'client';
  attributes: EntityBaseAttributes | null;
  preview: string | null;
  previewSource: 'static' | 'client' | null;
  anatomyParts?: EntityAnatomyPart[];
  defaultDamageTypes?: string[];
}

export interface EntityCatalogPage {
  entries: EntityCatalogEntry[];
  total: number;
  page: number;
  pages: number;
  clientSnapshot: boolean;
  categories: { id: string; name: string; count: number }[];
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await editorFetch(path, {
    method,
    headers,
    signal,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const code = payload?.code || payload?.error?.code || 'HTTP_' + response.status;
    const message = payload?.message || payload?.error?.message ||
      (text && !/^\s*</.test(text) ? text.slice(0, 240) : response.statusText || '请求失败');
    throw new ApiError(response.status, code, message);
  }
  if (text && payload === null && text.trim() !== 'null') throw new ApiError(response.status, 'INVALID_RESPONSE', '服务未返回有效的编辑器数据');
  return payload as T;
}

export interface SaveDraftPayload {
  expectedRevision: number;
  displayName: string;
  content: unknown;
  note?: string;
  sourceNode?: string;
}

export interface ImportDungeonPayload {
  id: string;
  displayName: string;
  provider?: string;
  orchestrationMode?: string;
  content: unknown;
  scene?: unknown;
}

export interface DungeonApplication {
  issues?: import('./types').Problem[];
  dungeonId: string;
  revision: number;
  nodeId: string;
  state: 'PENDING' | 'APPLIED' | 'REJECTED';
  gameRevision: number;
  message: string;
  updatedAtEpochMillis: number;
  attempts?: number;
  retryAfterEpochMillis?: number;
}

export interface DungeonImage { contentHash: string; width: number; height: number; byteSize: number }

export interface GameReview {
  id: string;
  draftRevision: number;
  contentSha256: string;
  sceneSha256: string | null;
  targets: string[];
  results: Record<string, { issues: import('./types').Problem[] }>;
}

export interface EditorConnection {
  dungeonId: string | null;
  heartbeatTtlMillis: number;
  nodes: { nodeId: string; state: 'ONLINE' | 'OFFLINE' | 'UNKNOWN'; lastSeenEpochMillis: number; reviewSupported: boolean }[];
}

export const api = {
  dungeonEncounters(id:string, edit?:import('./encounters').EncounterEdit, signal?:AbortSignal) {
    return request<import('./encounters').EncounterView>(edit?'PUT':'GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/encounters`, edit, signal);
  },
  saveLootBase(id:string, version:string, base:import('./loot').LootView['base']) {
    return request<import('./loot').LootView>('PUT', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/loot/base`, {template:id,version,base});
  },
  dungeonLoot(id:string, edit?:import('./loot').LootEdit, signal?:AbortSignal) {
    return request<import('./loot').LootView>(edit?'PUT':'GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/loot`, edit, signal);
  },
  dialogueLibrary(id: string, signal?: AbortSignal): Promise<import('./missionDialogue').DialogueLibrary> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/dialogue-library`, undefined, signal);
  },
  connectionStatus(dungeonId: string | null, signal: AbortSignal): Promise<EditorConnection> {
    const query = dungeonId ? '?dungeonId=' + encodeURIComponent(dungeonId) : '';
    return request('GET', `${API_ROOT}/connection${query}`, undefined, signal);
  },
  review(id: string, expectedRevision: number, content: import('./types').TemplateContent | null): Promise<GameReview> {
    return request('POST', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/reviews`, { expectedRevision, content });
  },
  reviewStatus(id: string, token: string): Promise<GameReview> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/reviews/${encodeURIComponent(token)}`);
  },
  applications(id: string, revision?: number, signal?: AbortSignal): Promise<DungeonApplication[]> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/applications${revision == null ? '' : '?revision=' + revision}`, undefined, signal);
  },
  uploadImage(data: string): Promise<DungeonImage> {
    return request('POST', `${API_ROOT}/images`, { data });
  },
  async image(hash: string, signal?: AbortSignal): Promise<Blob> {
    const response = await editorFetch(`${API_ROOT}/images/${encodeURIComponent(hash)}`, { signal });
    if (!response.ok) throw new ApiError(response.status, 'IMAGE', '图片尚未同步或不存在');
    return response.blob();
  },
  prefabs(signal: AbortSignal): Promise<import('./prefabBinding').PrefabCatalog> {
    return request('GET', API_ROOT + '/prefabs', undefined, signal);
  },
  entities(query: string, page: number, source: string, category: string, signal: AbortSignal): Promise<EntityCatalogPage> {
    const params = new URLSearchParams({ query, page: String(page), source, category });
    return request('GET', `${API_ROOT}/entities?${params}`, undefined, signal);
  },
  entityCatalogStatus(signal: AbortSignal): Promise<{ revision: string }> {
    return request('GET', `${API_ROOT}/entities/status`, undefined, signal);
  },
  entity(id: string, signal: AbortSignal): Promise<EntityCatalogEntry> {
    const params = new URLSearchParams({ id });
    return request('GET', `${API_ROOT}/entities/lookup?${params}`, undefined, signal);
  },
  entityNames(ids: string[], signal: AbortSignal): Promise<Record<string, string>> {
    const params = new URLSearchParams(ids.map(id => ['id', id]));
    return request('GET', `${API_ROOT}/entities/names?${params}`, undefined, signal);
  },
  compatibleGuns(attachment: string, signal: AbortSignal): Promise<CompatibleGuns> {
    const params = new URLSearchParams({ attachment });
    return request('GET', `${API_ROOT}/item-compatible-guns?${params}`, undefined, signal);
  },
  itemCatalog(query: string, page: number, category: string, signal: AbortSignal): Promise<ItemCatalogPage> {
    const params = new URLSearchParams({ query, page: String(page), category });
    return request('GET', `${API_ROOT}/item-catalog?${params}`, undefined, signal);
  },
  itemPreviews(stacks: RewardStack[]): Promise<ItemPreview[]> {
    return request('POST', `${API_ROOT}/item-previews`, stacks);
  },
  async listDungeons(signal?: AbortSignal): Promise<DungeonSummary[]> {
    const result = await request<{ dungeons: DungeonSummary[] }>('GET', `${API_ROOT}/dungeons`, undefined, signal);
    return result.dungeons;
  },
  importDungeon(payload: ImportDungeonPayload): Promise<DungeonSummary> {
    return request('POST', `${API_ROOT}/dungeons/import`, payload);
  },
  getDraft(id: string): Promise<DungeonDraft> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}`);
  },
  saveDraft(id: string, payload: SaveDraftPayload): Promise<DungeonSummary> {
    return request('PUT', `${API_ROOT}/dungeons/${encodeURIComponent(id)}`, payload);
  },
  publish(id: string, expectedDraftRevision: number, note?: string, reviewId?: string): Promise<DungeonRevisionInfo> {
    return request('POST', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/publish`, {
      expectedDraftRevision,
      reviewId,
      note: note || ''
    });
  },
  async revisions(id: string): Promise<DungeonRevisionInfo[]> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/revisions`);
  },
  revision(id: string, revision: number): Promise<DungeonRevision> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/revisions/${revision}`);
  },
  scene(id: string): Promise<DungeonScene> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/scene`);
  },
  assets(id: string, sceneSha256: string): Promise<DungeonAssets> {
    return request('GET', `${API_ROOT}/dungeons/${encodeURIComponent(id)}/assets?sceneSha256=${encodeURIComponent(sceneSha256)}`);
  },
  async atlas(id: string, sceneSha256: string): Promise<Blob> {
    const response = await editorFetch(`${API_ROOT}/dungeons/${encodeURIComponent(id)}/assets/atlas?sceneSha256=${encodeURIComponent(sceneSha256)}`);
    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try {
        const parsed = JSON.parse(text);
        message = parsed.message || parsed.error?.message || text;
      } catch {
        // keep text
      }
      throw new ApiError(response.status, 'HTTP_' + response.status, message || response.statusText);
    }
    return response.blob();
  }
};
