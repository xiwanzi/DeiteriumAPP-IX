import test from "node:test";
import assert from "node:assert/strict";
import { mergeChat, readChatPage, retainChat } from "./chat-window.js";

const msg = (id, channel = "public") => ({ id, channel, sentAt: "2027-01-01T00:00:00Z" });
const ids = rows => rows.map(m => m.id);

test("bound live and inactive messages independently and keep retries until acknowledged", () => {
  const retry = { ...msg("pending:x"), status: "failed", clientMessageId: "x" };
  const rows = [retry, msg("a"), msg("b"), msg("c"), msg("d","dm"), msg("e","dm"), msg("f","bg"), msg("g","bg")];
  const retained = retainChat(rows, "dm", null, 2);
  assert.deepEqual(ids(retained), ["pending:x","b","c","d","e","g"]);
  const ack = { ...msg("sent"), clientMessageId: "x", mine: true };
  assert.deepEqual(ids(mergeChat(retained, [ack,ack], "dm", null)), ["b","c","d","e","g","sent"]);
});

test("a held history range stays fixed and the gap disappears at the live end", () => {
  const pinned = new Set(["a","b"]);
  const kept = retainChat(["a","b","c","d","e"].map(x=>msg(x)), "public", pinned, 2);
  assert.deepEqual(ids(kept), ["a","b","d","e"]);
  assert.equal(kept[2].gapBefore, true);
  const live = retainChat(kept, "public", null, 2);
  assert.deepEqual(ids(live), ["d","e"]);
  assert.ok(!live[0].gapBefore);
});

test("recovery replaces a disconnected range, retaining pending, direct and reading rows", () => {
  const old = [msg("a"),msg("b"),msg("pending:y"),msg("other","dm")];
  const fresh = mergeChat(old,[{...msg("e"),gapBefore:true}],"public",new Set(["a"]),"public");
  assert.deepEqual(ids(fresh),["a","pending:y","other","e"]);
  assert.deepEqual(ids(retainChat(fresh,"public",null)),["pending:y","other","e"]);
});

test("an evicted boundary rebases at the retained ID, then follows opaque cursors", async () => {
  const calls = [];
  const fetch = async cursor => {
    calls.push(cursor);
    const [keys,next] = cursor === "p2" ? [["c","b"],"p3"] : cursor === "p3" ? [["a"],null] : [["e","d"],"p2"];
    return { rows: keys.map(messageId=>({messageId})), next };
  };
  const page = await readChatPage(fetch,true,{firstId:"a",next:"stale"},msg("c"),()=>true);
  assert.deepEqual(page,{rows:[{messageId:"b"}],next:"p3"});
  const last = await readChatPage(fetch,true,{firstId:"b",next:page.next},msg("b"),()=>true);
  assert.equal(last.rows[0].messageId,"a");
  assert.deepEqual(calls,[undefined,"p2","p3"]);
  assert.deepEqual(await readChatPage(fetch,true,{},msg("d"),()=>true),{rows:[{messageId:"c"},{messageId:"b"}],next:"p3"});
});

test("stop stale reads and reject a repeating pagination cursor", async () => {
  const fetch = async () => ({rows:[], next:"repeat"});
  assert.equal(await readChatPage(fetch,true,{},msg("a"),()=>false),null);
  await assert.rejects(readChatPage(fetch,true,{},msg("a"),()=>true),/重试/);
});
