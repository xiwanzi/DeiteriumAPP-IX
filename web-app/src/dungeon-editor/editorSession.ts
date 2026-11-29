type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

let activeClient: any = null;
let activeFetcher: Fetcher | null = null;
let generation = 0;

export const sessionEnded = 'deuterium-editor-session-ended';

export function bindDungeonEditorClient(client: { dungeonEditorFetch?: Fetcher; request?: (...args: any[]) => Promise<any> } | null) {
  activeClient = client;
  const next = client?.dungeonEditorFetch ? client.dungeonEditorFetch.bind(client) : null;
  if (activeFetcher !== next) {
    activeFetcher = next;
    generation++;
  }
}

export function getDungeonEditorClient() {
  return activeClient;
}

export function sessionScope() {
  return String(generation);
}

export function expireSession() {
  generation++;
  window.dispatchEvent(new Event(sessionEnded));
}

export async function editorFetch(url: string, init: RequestInit = {}) {
  if (activeFetcher) {
    return activeFetcher(url, init);
  }
  return fetch(url, { ...init, credentials: 'same-origin', cache: 'no-store' });
}
