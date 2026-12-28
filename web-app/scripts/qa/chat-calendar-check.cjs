// Run in a browser context with timezoneId "Asia/Shanghai".
async page => {
  const origin = new URL(page.url()).origin;
  const checks = [], errors = [];
  const check = (val, label) => { if (!val) throw Error(label); checks.push(label); };
  page.on("pageerror", e => errors.push(e.message));
  const user = {userId:"me", playerRef:"player_me", gameId:"FixtureUser", gameVerified:true, permissions:[]};
  const otherPlayer = {playerRef:"player_peer", gameId:"ChatPeer", displayName:"小雨"};
  const conversationId = "conv_1";
  const dates = ["2025-11-02T10:00", "2026-12-24T11:00", "2026-12-27T23:59", "2026-12-28T00:00", "2026-12-28T00:01"];
  const messages = dates.map((sentAt,i) => ({conversationId, messageId:"message_"+i, sender:otherPlayer, content:"消息"+i, sentAt:sentAt+":00+08:00"}));
  const row = {conversationId, otherPlayer, lastMessage:messages.at(-1), updatedAt:messages.at(-1).sentAt, unreadCount:0};
  await page.clock.install({time:new Date("2026-12-28T23:59:10+08:00")});
  await page.routeWebSocket("**/api/v1/chat/ws",()=>{});
  await page.route("**/web-config.json", route=>route.fulfill({json:{mode:"connected",configured:true,version:"test"}}));
  await page.route("**/api/v1/**", route => {
    const url = new URL(route.request().url()), path=url.pathname;
    const reply = (data,nextCursor=null) => route.fulfill({json:{data,page:{hasMore:!!nextCursor,nextCursor},serverTime:new Date().toISOString()}});
    if (path.endsWith("/web/session")) return reply({user,csrfToken:"test",expiresAt:"2030-01-01T00:00:00Z"});
    if (path.endsWith("/chat/conversations")) return url.searchParams.has("cursor") ? reply([row]) : reply([{...row,conversationId:"conv_2",otherPlayer:{playerRef:"player_2",gameId:"Other"},lastMessage:null}],"second");
    if (path.endsWith("/conv_1/read")) return reply({unreadCount:0,lastReadMessageId:messages.at(-1).messageId});
    if (path.endsWith("/conv_1/messages")) return reply([...messages].reverse());
    if (path.endsWith("/chat/messages")) return reply({messages:[]});
    if (path.endsWith("/chat/stickers")) return reply({stickers:[]});
    if (path.endsWith("/chat/follows")) return reply({players:[]});
    if (path.endsWith("/account/deletions") || path.endsWith("/chat/player-names")) return reply({items:[],cursor:0,hasMore:false});
    if (path.includes("/players/")) return reply(path.endsWith("player_peer") ? otherPlayer : user);
    if (path.endsWith("/store/cart")) return reply({items:[],version:1});
    return reply([]);
  });
  await page.goto(origin+"/information");
  const peer = page.locator(".pc-contact").filter({hasText:"小雨"});
  await peer.click();
  await page.locator(".pc-date-divider").first().waitFor();
  const labels = () => page.locator(".pc-date-divider span").allTextContents();
  check((await labels()).join("|")==="2025年11月2日|12月24日|昨天|今天","dates grouped by local day");
  check(await peer.locator("time").innerText()==="00:01","second-page conversation time");
  await page.clock.fastForward(60000);
  await page.waitForFunction(()=>[...document.querySelectorAll(".pc-date-divider")].at(-1)?.textContent==="昨天");
  check((await labels()).join("|")==="2025年11月2日|12月24日|12月27日|昨天","midnight rolls over without new messages");
  check(await peer.locator("time").innerText()==="昨天","contact also rolls over");
  check(!errors.length,errors.join(",") || "no errors");
  return checks;
}
