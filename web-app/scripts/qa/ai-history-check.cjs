async page => {
  const origin = new URL(page.url()).origin;
  const user = {userId:"me", playerRef:"player_me", gameId:"FixtureUser", gameVerified:true, permissions:[]};
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  let release, started, old = true;
  const wait = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { started = resolve; });
  await page.routeWebSocket("**/api/v1/chat/ws",()=>{});
  await page.route("**/web-config.json", route=>route.fulfill({json:{mode:"connected",configured:true,version:"test"}}));
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const reply = data => route.fulfill({json:{data,page:{hasMore:false},serverTime:new Date().toISOString()}});
    if (path.endsWith("/web/session")) return reply({user,csrfToken:"test",expiresAt:"2030-01-01T00:00:00Z"});
    if (path.endsWith("/chat/messages")) return reply({messages:[]});
    if (path.endsWith("/chat/stickers")) return reply({stickers:[]});
    if (path.endsWith("/chat/follows")) return reply({players:[]});
    if (path.endsWith("/account/deletions") || path.endsWith("/chat/player-names")) return reply({items:[],cursor:0,hasMore:false});
    if (path.includes("/players/")) return reply(user);
    if (path.endsWith("/store/cart")) return reply({items:[],version:1});
    if (path.endsWith("/ai/messages")) {
      const delayed = old;
      if (delayed) { started(); await wait; }
      return reply({messages:[{messageId:delayed?"old":"new",role:"assistant",content:delayed?"旧会话消息":"新会话消息",createdAt:"2026-12-28T10:00:00Z",status:"completed"}]});
    }
    if (path.endsWith("/ai/conversation/reset")) { old=false; return reply({}); }
    if (path.endsWith("/ai/plans")) return reply({plans:[]});
    if (path.endsWith("/ai/me")) return reply({});
    return reply([]);
  });
  await page.goto(origin+"/information");
  await page.locator(".pc-contact").filter({hasText:"小祥 AI"}).click();
  await held;
  await page.getByRole("button",{name:"AI 选项"}).click();
  await page.getByRole("button",{name:"新对话",exact:true}).click();
  await page.getByText("新会话消息",{exact:true}).first().waitFor();
  const response = page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/ai/messages"));
  release(); await response;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  if (errors.length || await page.getByText("旧会话消息").count() || !await page.getByText("新会话消息").count()) throw Error("stale conversation restored " + errors.join(","));
  return "PASS: delayed AI history ignored after reset";
}
