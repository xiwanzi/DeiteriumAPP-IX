export async function conversationPages(client, active) {
  const rows = new Map(), seen = new Set();
  let cursor;
  for (;;) {
    const { data, page } = await client.conversations(cursor);
    if (!active()) return null;
    if (!Array.isArray(data)) throw new Error("会话列表格式不正确，请重试。");
    for (const row of data) {
      if (!rows.has(row.conversationId)) rows.set(row.conversationId, row);
    }
    cursor = page?.nextCursor;
    if ((page?.hasMore && !cursor) || (cursor && seen.has(cursor))) throw new Error("会话分页异常，请重试。");
    // Only a single complete response can prove that a conversation vanished.
    // Between pages, new messages can move a thread ahead of the cursor.
    if (!cursor) return { rows: [...rows.values()], complete: !seen.size && page?.hasMore === false };
    seen.add(cursor);
  }
}

// A message delivered after the read request may already have updated the badge.
export function applyReadReceipt(row, lastAtRequest, receipt) {
  const count = receipt?.unreadCount;
  if (!Number.isSafeInteger(count) || count < 0) return row;
  const last = row.lastMessage?.messageId;
  if (last !== lastAtRequest && last !== receipt.lastReadMessageId) return row;
  return { ...row, unreadCount: count };
}
