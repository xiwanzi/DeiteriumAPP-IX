import { test } from "node:test";
import assert from "node:assert/strict";
import { OfficialAccountSession } from "../../official-web/account-session.js";
import { OfficialAccountSession as EnglishSession } from "../../official-web/en/account-session.js";

for (const [locale, Session] of [["zh", OfficialAccountSession], ["en", EnglishSession]]) {
  test(`official ${locale} session survives the maximum browser timer until the actual expiry`, async t => {
    let now = Date.UTC(2026, 11, 1), timer;
    const expires = now + 30 * 86400000;
    t.mock.method(globalThis, "setTimeout", (fn, delay) => (timer = { fn, delay }));
    const session = new Session({
      now: () => now,
      fetchImpl: async () => ({ok:true, json:async () => ({data:{
        user:{userId:"fixture"}, csrfToken:"test", expiresAt:new Date(expires).toISOString()
      }})})
    });
    await session.restore();
    assert.equal(timer.delay, 2147483647);
    now += timer.delay;
    timer.fn();
    assert.equal(session.snapshot().user.userId, "fixture");
    assert.equal(timer.delay, expires - now);
    now += timer.delay;
    timer.fn();
    assert.equal(session.snapshot(), null);
  });
}
