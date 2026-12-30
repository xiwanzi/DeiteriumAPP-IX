import test from "node:test";
import assert from "node:assert/strict";
import { newsFromText, withLauncherNews, launcherDate } from "./launcher-news.js";

test("QQ 原文首行做标题，保留分段、单行短讯与自定义标题下的完整内容", () => {
  const text = "\r\n周五维护\r\n20:00 开始\r\n\r\n请提前下线。 ";
  assert.deepEqual(newsFromText(text, "", "公告"), {
    title: "周五维护", tab: "公告", body: "20:00 开始\n\n请提前下线。",
  });
  assert.equal(newsFromText(text, "最新消息", "新闻").body, "周五维护\n20:00 开始\n\n请提前下线。");
  assert.equal(newsFromText("今晚见！", "", "资讯").body, "今晚见！");
  assert.equal(newsFromText("\n  ", "标题", "公告").body, "");
  assert.match(launcherDate(), /^\d{2}\/\d{2}$/);
});

test("只缩短自动标题，保留表情和正文", () => {
  const line = "🚀".repeat(26);
  const article = newsFromText(line + "\n第二行", "", "公告");
  assert.equal(article.title, "🚀".repeat(23) + "…");
  assert.equal(article.body, line + "\n第二行");
});

test("快捷发布不会覆盖其他入口或草稿中的素材", () => {
  const original = { bootstrap: { baselineVersion: "next" }, content: {
    entries: [{ key: "unrelated" }, { key: "deuterium_ix", background: "draft", news: [{ title: "旧文" }] }],
  } };
  const updated = withLauncherNews(original, { title: "新文" });
  assert.equal(updated.bootstrap, original.bootstrap);
  assert.equal(updated.content.entries[0], original.content.entries[0]);
  assert.equal(updated.content.entries[1].background, "draft");
  assert.deepEqual(updated.content.entries[1].news.map((item) => item.title), ["新文", "旧文"]);
  assert.equal(original.content.entries[1].news.length, 1);
});
