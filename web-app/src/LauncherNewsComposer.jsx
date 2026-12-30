import React from "react";
import { ImagePlus, Send } from "lucide-react";
import { Button, Field, Tabs } from "./components.jsx";
import { launcherDate, newsFromText } from "./launcher-news.js";

export default function LauncherNewsComposer({ draft, published, value, change, busy, onPublish, onEdit, onHistory }) {
  const tabs = draft.tabs.filter((name) => !published || published.tabs.includes(name));
  const tab = tabs.includes(value.tab) ? value.tab : tabs.includes("公告") ? "公告" : tabs[0];
  const article = newsFromText(value.text, value.title, tab);
  const length = Array.from(article.body).length;
  const history = (published?.news || []).filter((item) => item.tab === tab);
  const draftFull = (draft.news?.length || 0) >= 60;
  const limit = draftFull || (published?.news?.length || 0) >= 60;
  const valid = !!tab && length > 0 && length <= 20000;
  const note = limit ? "已达到 60 条上限，请先整理历史内容。"
    : !published ? "首次发布请先在下方完成启动器内容配置。"
    : !tab ? "草稿与已发布的栏目不一致，请检查内容配置。"
    : length > 20000 ? "正文超过 20,000 字，请缩短后再发布。"
    : "只发布这一条，其他草稿保持不变。";
  return (
    <fieldset className="dl-editor-fieldset" disabled={busy}>
      <section className="panel dl-form-card dl-compose" aria-label="启动器快速发布">
        <div className="dl-compose-head">
          <h3>快速发布</h3>
          <Tabs values={tabs} label="发布栏目" value={tab} onChange={(tab) => change({ ...value, tab })} />
          <button type="button" className="text-button" onClick={onHistory}>管理历史内容</button>
        </div>
        <div className="dl-compose-grid">
          <div className="dl-compose-inputs">
            <Field label={`${tab || "内容"}原文`}>
              <textarea rows={5} placeholder="直接粘贴 QQ 群公告，首行自动生成标题。"
                value={value.text} onChange={(e) => change({ ...value, text: e.target.value })} />
            </Field>
            <Field label="标题（选填）" value={value.title} maxLength={150}
              placeholder={newsFromText(value.text, "", tab).title || "默认使用首行"}
              onChange={(e) => change({ ...value, title: e.target.value })} />
          </div>
          <div className="dl-compose-view">
            <span>启动器列表预览</span>
            <div className="dl-compose-preview">
              <div>{tabs.map((name) => <span className={name === tab ? "selected" : ""} key={name}>{name}</span>)}</div>
              <div className="dl-compose-item">
                <strong>{article.title || "新标题会出现在这里"}</strong>
                <time>{launcherDate()}</time>
              </div>
              {history.slice(0, 2).map((news, index) => (
                <div className="dl-compose-item" key={index}><span>{news.title}</span><time>{news.date}</time></div>
              ))}
            </div>
            <small className={limit || length > 20000 ? "auth-error" : ""}>{note}</small>
          </div>
        </div>
        <div className="dl-compose-actions">
          <small>{length.toLocaleString("zh-CN")} / 20,000 字</small>
          <Button secondary disabled={!valid || draftFull} onClick={() => onEdit(article)}>
            <ImagePlus size={16} />转到图文编辑
          </Button>
          <Button disabled={!published || limit || !valid} onClick={() => onPublish(article)}>
            <Send size={15} />发布{tab || "内容"}
          </Button>
        </div>
      </section>
    </fieldset>
  );
}
