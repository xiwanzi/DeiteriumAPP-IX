import { mergeMessages } from "./api.js";

export const LIVE_LIMIT = 200;
const confirmed = m => !m.id.startsWith("pending:");
export const channelRows = (rows, channel) => rows.filter(m => m.channel === channel && confirmed(m));

// Protect the reading position, not every message received while the reader
// is away. Only deliberate history requests can extend this snapshot.
export function retainChat(rows, active, pinned, limit = LIVE_LIMIT) {
  let publicLeft = limit, directLeft = limit, previewsLeft = limit;
  const kept = [], previews = new Set(), skipped = new Set();
  const edges = new Map(), closed = new Set();
  for (let i = rows.length - 1; i >= 0; --i) {
    const m = rows[i], channel = m.channel;
    if (!confirmed(m)) { kept.push(m); continue; }
    if (closed.has(channel)) continue;
    let keep;
    if (channel === "public") keep = publicLeft-- > 0;
    else if (channel === active) keep = directLeft-- > 0;
    else if (!previews.has(channel) && previewsLeft > 0) {
      previews.add(channel);
      previewsLeft--;
      keep = true;
    }
    if (!keep && !pinned?.has(m.id)) {
      skipped.add(channel);
      continue;
    }
    // A long pause can separate the frozen reading range from the live tail.
    // Never present those two segments as consecutive messages.
    if (skipped.delete(channel)) {
      const edge = edges.get(channel);
      kept[edge] = { ...kept[edge], gapBefore: true };
    }
    edges.set(channel, kept.length);
    if (m.gapBefore && !pinned) closed.add(channel);
    kept.push(m.gapBefore && !pinned ? { ...m, gapBefore: false } : m);
  }
  return kept.reverse();
}

export function mergeChat(rows, incoming, active, pinned, resetChannel) {
  const base = resetChannel ? rows.filter(m => m.channel !== resetChannel || !confirmed(m) || pinned?.has(m.id)) : rows;
  return retainChat(mergeMessages(base, incoming), active, pinned);
}

// The API issues opaque cursors for page boundaries, not individual events.
// Once the oldest retained ID changes, walk from the current head on demand.
// Stop on the first page extending beyond the anchor (normally <= 5 pages).
export async function readChatPage(fetchPage, earlier, boundary, first, alive) {
  let rebase = earlier && first && boundary?.firstId !== first.id;
  let cursor = earlier && !rebase ? boundary?.next : undefined;
  const seen = new Set();
  for (;;) {
    if (seen.has(cursor) || seen.size >= 10) throw new Error("聊天记录已更新，请回到最新消息后重试。");
    seen.add(cursor);
    const { rows, next } = await fetchPage(cursor);
    if (!alive()) return null;
    if (!Array.isArray(rows)) throw new Error("消息列表格式不正确，请重试。");
    if (!rebase) return { rows, next };
    const index = rows.findIndex(m => m.messageId === first.id);
    if (index >= 0) {
      if (index < rows.length - 1 || !next) return { rows: rows.slice(index + 1), next };
      rebase = false;
    } else {
      // The anchor may have been removed since the realtime event.
      const older = rows.filter(m => Date.parse(m.sentAt) < Date.parse(first.sentAt));
      if (older.length || !next) return { rows: older, next };
    }
    cursor = next;
  }
}
