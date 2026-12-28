import test from "node:test";
import assert from "node:assert/strict";
import { conversationTime, messageDate, messageTime, previewMessage, sameMessageGroup } from "./chat-calendar.js";
import { conversationPages, applyReadReceipt } from "./conversation-pages.js";

test("chat labels follow local midnight, including New Year", () => {
  const now = new Date(2027, 0, 1, 0, 3);
  const a = new Date(2026, 11, 31, 23, 59).toISOString();
  const b = new Date(2027, 0, 1, 0, 0).toISOString();
  assert.equal(messageDate(a, now), "昨天");
  assert.equal(messageDate(b, now), "今天");
  assert.equal(conversationTime(b, now), "00:00");
  assert.equal(conversationTime(a, new Date(2027, 0, 2)), "2026年12月31日");
  assert.equal(conversationTime(b, new Date(2027, 0, 3)), "1月1日");
  assert.equal(sameMessageGroup({ sender: "a", sentAt: a }, { sender: "a", sentAt: b }), false);
  assert.equal(messageDate("bad-time", now), "");
  assert.equal(messageTime(null), "");
});

test("preview does not put stale local history ahead of the conversation summary", () => {
  const loaded = { sentAt: "2026-12-28T00:00:00Z" };
  assert.equal(previewMessage(loaded,"2026-12-28T00:10:00Z"), null);
  assert.equal(previewMessage(loaded,"2026-12-27T00:00:00Z"), loaded);
  assert.equal(previewMessage(loaded, undefined), loaded);
});

test("read receipts keep the server count and never erase a newer badge", () => {
  const row = { lastMessage: { messageId: "latest" }, unreadCount: 4 };
  assert.equal(applyReadReceipt(row, "latest", { unreadCount: 2, lastReadMessageId: "older" }).unreadCount, 2);
  assert.equal(applyReadReceipt(row, "older", { unreadCount: 0, lastReadMessageId: "older" }), row);
  assert.equal(applyReadReceipt(row, "latest", { unreadCount: 0, lastReadMessageId: "latest" }).unreadCount, 0);
});

test("all conversations remain visible beyond page one, without duplicate rows", async () => {
  const rows = Array.from({length:101}, (_,id) => ({conversationId:String(id)}));
  const result = await conversationPages({conversations: async cursor => cursor
    ? {data:rows.slice(99), page:{hasMore:false}}
    : {data:rows.slice(0,100),page:{nextCursor:"next",hasMore:true}}}, () => true);
  assert.deepEqual(result.rows,rows);
  assert.equal(result.complete,false);
  await assert.rejects(conversationPages({conversations:async () => ({data:[],page:{nextCursor:"loop"}})}, () => true), /分页/);
});
