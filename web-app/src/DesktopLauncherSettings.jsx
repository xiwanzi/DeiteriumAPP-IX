import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Copy,
  ImagePlus,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Upload,
  Trash2,
  X,
} from "lucide-react";
import { Badge, Button, Field, Modal, PageHead, Tabs } from "./components.jsx";
import { id } from "./format.js";
import { useUnsavedChanges } from "./unsaved-changes.js";
import "./desktop-launcher.css";
import LauncherModPolicy from "./LauncherModPolicy.jsx";
import LauncherApplicationRelease from "./LauncherApplicationRelease.jsx";
import LauncherNewsComposer from "./LauncherNewsComposer.jsx";
import { launcherDate, withLauncherNews } from "./launcher-news.js";

const copy = (value) => JSON.parse(JSON.stringify(value));
const emptyNews = { text: "", title: "", tab: "" };
const formatDate = (value) => (value ? new Date(value).toLocaleString("zh-CN") : "尚未发布");

async function sendMedia(client, file, progress) {
  if (!file) return null;
  if (file.size > 128 * 1024 * 1024) throw new Error("文件不能超过 128 MB。");
  const sha256 = [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
  ]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
  const prepared = (
    await client.request("/api/v1/admin/desktop-launcher/media", {
      method: "POST",
      body: { contentType: file.type, size: file.size, sha256 },
    })
  ).data;
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", prepared.uploadUrl);
    for (const [key, values] of Object.entries(prepared.headers || {})) {
      if (!["host", "content-length"].includes(key.toLowerCase()))
        xhr.setRequestHeader(key, Array.isArray(values) ? values.join(",") : values);
    }
    if (!Object.keys(prepared.headers || {}).some((key) => key.toLowerCase() === "content-type"))
      xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (event) =>
      progress(event.lengthComputable ? Math.round((event.loaded / event.total) * 100) : 0);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`素材上传失败（HTTP ${xhr.status}）。`));
    xhr.onerror = () => reject(new Error("上传连接中断，请重试。"));
    xhr.ontimeout = () => reject(new Error("上传超时，请重试。"));
    xhr.timeout = 15 * 60 * 1000;
    xhr.send(file);
  });
  progress(100);
  return (
    await client.request("/api/v1/admin/desktop-launcher/media/complete", {
      method: "POST",
      body: { key: prepared.key },
    })
  ).data;
}

function MediaButton({ label, accept = "image/png,image/jpeg,image/webp", disabled, onFile }) {
  const input = useRef(null);
  return (
    <>
      <Button secondary disabled={disabled} onClick={() => input.current?.click()}>
        <Upload size={15} />
        {label}
      </Button>
      <input
        ref={input}
        hidden
        type="file"
        accept={accept}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </>
  );
}

export default function DesktopLauncherSettings({ client }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [entryIndex, setEntryIndex] = useState(1);
  const [tab, setTab] = useState("内容与素材");
  const [newsQuery, setNewsQuery] = useState("");
  const [composer, setComposer] = useState(emptyNews);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [upload, setUpload] = useState(null);
  const [access, setAccess] = useState(null);

  const mounted = useRef(false);
  const saveRequest = useRef(null);
  const newsRequest = useRef(null);
  const newsEditor = useRef(null);
  const syncRequest = useRef(null);
  const modDirty = useRef(false);
  const changes = useUnsavedChanges(draft, busy);
  useUnsavedChanges([composer.text, composer.title]);

  async function load(keepDraft = false) {
    try {
      const result = (await client.request("/api/v1/admin/desktop-launcher")).data;
      if (!mounted.current) return;
      // Sync polling must not attach a newer version to a stale document.
      setData((old) => keepDraft && old ? { ...result, settings: old.settings } : result);
      if (!keepDraft) {
        const next = copy(result.settings.draft);
        setDraft(next);
        changes.markSaved(next);
      }
      if (result.sync?.state !== "RUNNING") syncRequest.current = null;
      return result;
    } catch (e) {
      if (mounted.current) setError(e.message);
    }
  }
  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [client]);
  useEffect(() => {
    if (data?.sync?.state !== "RUNNING") return;
    const timer = setInterval(() => load(true), 3000);
    return () => clearInterval(timer);
  }, [data?.sync?.state, client]);

  const mutate = (operation) =>
    setDraft((old) => {
      const next = copy(old);
      operation(next);
      return next;
    });
  const entry = draft?.content?.entries?.[entryIndex];
  const published = data?.settings.published?.content.entries.find((item) => item.key === "deuterium_ix");
  const setEntry = (patch) => mutate((next) => Object.assign(next.content.entries[entryIndex], patch));
  const moveNews = (index, delta) =>
    mutate((next) => {
      const list = next.content.entries[entryIndex].news || [];
      const target = index + delta;
      if (target < 0 || target >= list.length) return;
      [list[index], list[target]] = [list[target], list[index]];
    });
  const previewURL = (path) =>
    !path ? "" : /^(https:|data:)/.test(path) ? path : `${data?.mcpatch?.assetBaseUrl || ""}${path}`;

  function showNewsEditor(article) {
    setNewsQuery("");
    if (article) {
      setDraft(withLauncherNews(draft, { ...article, date: launcherDate(), images: [] }));
      setComposer(emptyNews);
    }
    requestAnimationFrame(() => {
      const first = newsEditor.current?.querySelector("details");
      if (article && first) first.open = true;
      newsEditor.current?.scrollIntoView({ block: "start" });
    });
  }

  async function publishNews(article) {
    if (busy || !published || newsRequest.current?.sending) return;
    const settings = data.settings;
    const input = { ...article, expectedVersion: settings.version };
    const fingerprint = JSON.stringify(input);
    if (newsRequest.current?.fingerprint !== fingerprint)
      newsRequest.current = { fingerprint, body: { ...input, clientRequestId: id() } };
    const request = newsRequest.current;
    request.sending = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data: result } = await client.request("/api/v1/admin/desktop-launcher/news", {
        method: "POST", body: request.body,
      });
      if (!mounted.current) return;
      const item = { ...article, date: result.date, images: [] };
      const next = {
        ...settings, version: result.version, publishedVersion: result.version,
        publishedAt: result.publishedAt, updatedAt: result.publishedAt,
        draft: withLauncherNews(settings.draft, item),
        published: withLauncherNews(settings.published, item),
      };
      setData((old) => ({ ...old, settings: next }));
      // Retain local, unsaved edits separately from the server's draft.
      changes.markSaved(next.draft);
      setDraft((old) => withLauncherNews(old, item));
      setComposer(emptyNews);
      newsRequest.current = null;
      setNewsQuery("");
      setMessage(`${article.tab}《${article.title}》已发布，玩家启动或刷新后可见。`);
    } catch (e) {
      if (mounted.current) setError(e.message);
    } finally {
      request.sending = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function uploadFile(file, apply) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setUpload({ name: file.name, value: 0 });
    try {
      const media = await sendMedia(
        client,
        file,
        (value) => mounted.current && setUpload({ name: file.name, value }),
      );
      if (!mounted.current) return;
      mutate((next) => {
        next.content.mediaAssets ||= {};
        next.content.mediaAssets[media.url] = media;
        apply(next, media.url);
      });
      setMessage("素材已上传并校验。发布内容后，启动器会自动获取。");
    } catch (e) {
      if (mounted.current) setError(e.message);
    } finally {
      if (mounted.current) {
        setBusy(false);
        setUpload(null);
      }
    }
  }

  async function save(publish) {
    if (busy || !draft || !data) return;
    setBusy(true);
    setError("");
    setMessage("");
    const body = { expectedVersion: data.settings.version, document: draft, publish };
    const fingerprint = JSON.stringify(body);
    if (saveRequest.current?.fingerprint !== fingerprint)
      saveRequest.current = { fingerprint, body: { ...body, clientRequestId: id() } };
    try {
      await client.request("/api/v1/admin/desktop-launcher", {
        method: "PUT",
        body: saveRequest.current.body,
      });
      if (!mounted.current) return;
      saveRequest.current = null;
      await load();
      setMessage(
        publish
          ? "启动器内容已发布。玩家会在启动或刷新时获取新内容。"
          : "草稿已保存，玩家看到的内容保持为上次发布版本。",
      );
    } catch (e) {
      if (mounted.current) setError(e.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function synchronize() {
    if (data?.sync?.state === "RUNNING") return;
    setError("");
    syncRequest.current ||= { clientRequestId: id() };
    let nativeToken = "";
    try {
      nativeToken = localStorage.getItem("dlauncher.mcpatch.token") || "";
    } catch {}
    try {
      const result = (
        await client.request("/api/v1/admin/desktop-launcher/sync", {
          method: "POST",
          body: { ...syncRequest.current, ...(nativeToken ? { nativeToken } : {}) },
        })
      ).data;
      if (mounted.current) setData((old) => ({ ...old, sync: result }));
      await load(true);
    } catch (e) {
      if (mounted.current) {
        setError(e.message);
        await load(true);
      }
    }
  }

  async function loginInformation() {
    try {
      const result = await client.request("/api/v1/admin/desktop-launcher/access", {
        method: "POST",
        body: {},
      });
      if (mounted.current) setAccess(result.data);
    } catch (e) {
      if (mounted.current) setError(e.message);
    }
  }

  const sync = data?.sync;
  const syncing = sync?.state === "RUNNING";
  const versions = data?.mcpatch?.versions || [];
  const filteredNews = (entry?.news || [])
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      const q = newsQuery.trim().toLowerCase();
      if (!q) return true;
      return `${item.title} ${item.tab} ${item.body || ""}`.toLowerCase().includes(q);
    });

  return (
    <section className="desktop-launcher-admin">
      <PageHead
        eyebrow="DESKTOP LAUNCHER"
        title="启动器"
        subtitle="管理程序版本、游戏资源同步和启动器宣传内容。"
      >
        <Button secondary disabled={busy} onClick={async () => {
          if (changes.dirty && !window.confirm("刷新会放弃未保存的素材和图文修改。快速发布框中的文字会保留。继续刷新？")) return;
          setBusy(true);
          setError("");
          await load();
          if (mounted.current) setBusy(false);
        }}>
          <RefreshCw size={15} />刷新状态
        </Button>
      </PageHead>

      {error && (
        <div className="dl-message is-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="dl-message is-success" role="status">
          <CheckCircle2 size={18} />
          {message}
        </div>
      )}

      <div className="dl-editor-heading">
        <Tabs
          values={["内容与素材", "整包发布", "启动器版本", "模组规则"]}
          value={tab}
          onChange={(value) => {
            if (!busy && (!modDirty.current || value === tab || window.confirm("放弃未发布的模组规则修改？"))) setTab(value);
          }}
        />
      </div>

      {tab === "模组规则" ? (
        <LauncherModPolicy client={client} onBusyChange={setBusy} dirtyRef={modDirty} />
      ) : tab === "启动器版本" ? (
        <LauncherApplicationRelease client={client} onBusyChange={setBusy} />
      ) : (
        <>
          {tab === "内容与素材" && entry?.key === "deuterium_ix" && (
            <LauncherNewsComposer
              draft={entry} published={published} value={composer} change={setComposer}
              busy={busy} onPublish={publishNews} onEdit={showNewsEditor}
              onHistory={() => showNewsEditor(null)}
            />
          )}
          <div className="adm-sync-strip">
            <div className="adm-sync-meta">
              <Badge
                tone={
                  sync?.state === "FAILED"
                    ? "red"
                    : syncing
                      ? "amber"
                      : data?.mcpatch?.connected
                        ? "sage"
                        : "neutral"
                }
              >
                {syncing
                  ? "OSS 同步中"
                  : sync?.state === "FAILED"
                    ? "同步异常"
                    : data?.mcpatch?.connected
                      ? "McPatch 已连接"
                      : "未连接"}
              </Badge>
              <span>
                最新资源包 <strong>{versions.at(-1)?.label || "尚未打包"}</strong>
              </span>
              {sync?.message && <small role="status">{sync.message}</small>}
              <small>最近同步：{sync ? formatDate(sync.updatedAt) : "尚未同步"}</small>
              {data?.settings?.publishedVersion && (
                <small>· 已发布内容 v{data.settings.publishedVersion}</small>
              )}
            </div>
            <div className="adm-compact-row-actions">
              <a
                className="button secondary"
                href={data?.mcpatch?.url || "/mcpatch/"}
                target="_blank"
                rel="noreferrer"
              >
                McPatch 管理页
                <ArrowUpRight size={14} />
              </a>
              <Button secondary disabled={!data?.mcpatch?.connected} onClick={loginInformation}>
                登录信息
              </Button>
              <Button disabled={syncing || !data?.mcpatch?.connected} onClick={synchronize}>
                {syncing ? (
                  <>
                    <LoaderCircle className="dl-spin" size={15} />同步中…
                  </>
                ) : (
                  <>
                    <RefreshCw size={15} />同步到 OSS
                  </>
                )}
              </Button>
            </div>
            {data?.mcpatch?.error && (
              <p className="auth-error" style={{ width: "100%", margin: "4px 0 0" }}>
                {data.mcpatch.error}
              </p>
            )}
          </div>

          {!draft?.content?.entries ? (
            <p className="dl-loading">{data ? "整包版本尚未配置。" : "正在读取启动器配置…"}</p>
          ) : (
            <>
              <fieldset disabled={busy} className="dl-editor-fieldset">
                {tab === "内容与素材" ? (
                  <>
                    <div className="dl-entry-switch">
                      {draft.content.entries.map(
                        (value, index) =>
                          value.visible !== false && (
                            <button
                              type="button"
                              key={value.key}
                              className={index === entryIndex ? "is-selected" : ""}
                              onClick={() => setEntryIndex(index)}
                            >
                              {value.icon && <img src={previewURL(value.icon)} alt="" />}
                              <span>{value.name}</span>
                            </button>
                          ),
                      )}
                    </div>
                    {entry && (
                      <>
                        <div className="dl-editor-grid">
                          <div className="panel dl-form-card">
                            <h3>页面与背景</h3>
                            <Field
                              label="入口名称"
                              value={entry.name}
                              maxLength={60}
                              onChange={(e) => setEntry({ name: e.target.value })}
                            />
                            <div className="dl-background-preview">
                              {entry.background ? (
                                <img src={previewURL(entry.background)} alt="当前背景" />
                              ) : (
                                <ImagePlus size={30} />
                              )}
                            </div>
                            <div className="button-row">
                              <MediaButton
                                label="更换静态背景"
                                onFile={(file) =>
                                  uploadFile(file, (next, image) => {
                                    next.content.entries[entryIndex].background = image;
                                  })
                                }
                              />
                              <MediaButton
                                label="更换入口图标"
                                onFile={(file) =>
                                  uploadFile(file, (next, image) => {
                                    next.content.entries[entryIndex].icon = image;
                                  })
                                }
                              />
                            </div>
                          </div>
                          <div className="panel dl-form-card">
                            <h3>动态背景</h3>
                            {entry.video ? (
                              <video
                                className="dl-video-preview"
                                src={previewURL(entry.video)}
                                controls
                                muted
                                preload="metadata"
                              />
                            ) : (
                              <div className="dl-media-empty">当前使用静态背景</div>
                            )}
                            <div className="button-row">
                              <MediaButton
                                label={entry.video ? "更换视频" : "上传视频"}
                                accept="video/mp4"
                                onFile={(file) =>
                                  uploadFile(file, (next, video) => {
                                    next.content.entries[entryIndex].video = video;
                                  })
                                }
                              />
                              {entry.video && (
                                <Button secondary onClick={() => setEntry({ video: "" })}>
                                  使用静态背景
                                </Button>
                              )}
                            </div>
                            <p className="dl-note">
                              支持 MP4，建议保持原画面比例。视频下载完成后再切换播放。
                            </p>
                          </div>
                        </div>

                        <div className="panel dl-form-card">
                          <div className="dl-card-heading">
                            <h3>轮播宣传图</h3>
                            <Button
                              secondary
                              disabled={(entry.banners || []).length >= 8}
                              onClick={() =>
                                setEntry({
                                  banners: [
                                    ...(entry.banners || []),
                                    { title: "新宣传图", image: "" },
                                  ],
                                })
                              }
                            >
                              <Plus size={16} />添加
                            </Button>
                          </div>
                          {(entry.banners || []).map((banner, index) => (
                            <div className="dl-banner-row" key={index}>
                              <div className="dl-banner-preview">
                                {banner.image && (
                                  <img src={previewURL(banner.image)} alt={banner.title} />
                                )}
                              </div>
                              <Field
                                label={`宣传图 ${index + 1}`}
                                value={banner.title}
                                maxLength={100}
                                onChange={(e) =>
                                  mutate((next) => {
                                    next.content.entries[entryIndex].banners[index].title =
                                      e.target.value;
                                  })
                                }
                              />
                              <MediaButton
                                label="上传图片"
                                onFile={(file) =>
                                  uploadFile(file, (next, image) => {
                                    next.content.entries[entryIndex].banners[index].image = image;
                                  })
                                }
                              />
                              <Button
                                secondary
                                aria-label={`删除宣传图 ${index + 1}`}
                                onClick={() =>
                                  setEntry({
                                    banners: entry.banners.filter((_, n) => n !== index),
                                  })
                                }
                              >
                                <Trash2 size={16} />
                              </Button>
                            </div>
                          ))}
                        </div>

                        <div ref={newsEditor} className="panel dl-form-card dl-news-history">
                          <div className="dl-card-heading">
                            <h3>公告、新闻与资讯 ({(entry.news || []).length})</h3>
                            <div className="adm-compact-row-actions">
                              <label className="adm-search-box" style={{ minWidth: 190, height: 34 }}>
                                <Search size={14} />
                                <input
                                  aria-label="搜索启动器资讯"
                                  placeholder="筛选标题或正文…"
                                  value={newsQuery}
                                  onChange={(e) => setNewsQuery(e.target.value)}
                                />
                                {newsQuery && (
                                  <button
                                    type="button"
                                    className="adm-search-clear"
                                    aria-label="清空"
                                    onClick={() => setNewsQuery("")}
                                  >
                                    <X size={13} />
                                  </button>
                                )}
                              </label>
                              <Button
                                secondary
                                disabled={(entry.news || []).length >= 60}
                                onClick={() => {
                                  setNewsQuery("");
                                  setEntry({ news: [
                                    { title: "", tab: entry.tabs[0], date: launcherDate(), body: "", images: [] },
                                    ...(entry.news || []),
                                  ] });
                                  requestAnimationFrame(() => {
                                    const first = newsEditor.current?.querySelector("details");
                                    if (first) first.open = true;
                                  });
                                }}
                              >
                                <Plus size={15} />新建内容
                              </Button>
                            </div>
                          </div>
                          {filteredNews.map(({ item: news, idx: index }) => (
                            <details className="dl-news-editor" key={`${entry.key}-${index}`}>
                              <summary>
                                <span className="dl-news-category">{news.tab}</span>
                                <strong>{news.title || "未命名内容"}</strong>
                                <time>{news.date}</time>
                              </summary>
                              <div className="dl-news-fields">
                                <Field
                                  label="标题"
                                  value={news.title}
                                  maxLength={150}
                                  onChange={(e) =>
                                    mutate((next) => {
                                      next.content.entries[entryIndex].news[index].title =
                                        e.target.value;
                                    })
                                  }
                                />
                                <div className="dl-inline-fields">
                                  <Field label="分类">
                                    <select
                                      value={news.tab}
                                      onChange={(e) =>
                                        mutate((next) => {
                                          next.content.entries[entryIndex].news[index].tab =
                                            e.target.value;
                                        })
                                      }
                                    >
                                      {entry.tabs.map((value) => (
                                        <option key={value}>{value}</option>
                                      ))}
                                    </select>
                                  </Field>
                                  <Field
                                    label="日期"
                                    value={news.date}
                                    onChange={(e) =>
                                      mutate((next) => {
                                        next.content.entries[entryIndex].news[index].date =
                                          e.target.value;
                                      })
                                    }
                                  />
                                </div>
                                <Field label="正文">
                                  <textarea
                                    rows={5}
                                    maxLength={20000}
                                    value={news.body || ""}
                                    onChange={(e) =>
                                      mutate((next) => {
                                        next.content.entries[entryIndex].news[index].body =
                                          e.target.value;
                                      })
                                    }
                                  />
                                </Field>
                                <div className="dl-news-images">
                                  {(news.images || []).map((image, n) => (
                                    <figure key={image}>
                                      <img src={previewURL(image)} alt={`正文图片 ${n + 1}`} />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          mutate((next) => {
                                            next.content.entries[entryIndex].news[
                                              index
                                            ].images.splice(n, 1);
                                          })
                                        }
                                      >
                                        移除
                                      </button>
                                    </figure>
                                  ))}
                                </div>
                                <div className="button-row">
                                  <Button
                                    secondary
                                    disabled={index === 0}
                                    onClick={() => moveNews(index, -1)}
                                  >
                                    <ArrowUp size={14} />上移
                                  </Button>
                                  <Button
                                    secondary
                                    disabled={index >= (entry.news || []).length - 1}
                                    onClick={() => moveNews(index, 1)}
                                  >
                                    <ArrowDown size={14} />下移
                                  </Button>
                                  <MediaButton
                                    label="添加正文图片"
                                    onFile={(file) =>
                                      uploadFile(file, (next, image) => {
                                        (next.content.entries[entryIndex].news[index].images ||=
                                          []).push(image);
                                      })
                                    }
                                  />
                                  <Button
                                    secondary
                                    danger
                                    onClick={() =>
                                      setEntry({
                                        news: entry.news.filter((_, n) => n !== index),
                                      })
                                    }
                                  >
                                    删除这条内容
                                  </Button>
                                </div>
                              </div>
                            </details>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div className="panel dl-form-card dl-install-settings">
                    <h3>整包发布</h3>
                    <p className="dl-note">
                      发布包需要包含完整游戏、Java 和资源版本标记。启动器只检查并安装 McPatch
                      后续更新。
                    </p>
                    <Field label="客户端实例" readOnly value={draft.bootstrap.instanceVersion} />
                    <Field label="整包对应的 McPatch 版本">
                      <select
                        value={draft.bootstrap.baselineVersion}
                        onChange={(e) =>
                          mutate((next) => {
                            next.bootstrap.baselineVersion = e.target.value;
                          })
                        }
                      >
                        {[
                          ...new Set([
                            draft.bootstrap.baselineVersion,
                            ...versions.map((v) => v.label),
                          ]),
                        ].map((label) => (
                          <option key={label}>{label}</option>
                        ))}
                      </select>
                    </Field>
                    <div className="dl-install-receipt">
                      <strong>发布步骤</strong>
                      <span>准备完整客户端与 Java</span>
                      <span>使用整包打包脚本写入所选版本标记</span>
                      <span>后续在 McPatch 打包更新，再同步到 OSS</span>
                    </div>
                  </div>
                )}
              </fieldset>
              {upload && (
                <div className="dl-upload-progress" role="status">
                  <span>
                    {upload.name} · {upload.value === 100 ? "正在校验" : `${upload.value}%`}
                  </span>
                  <progress value={upload.value} max={100} />
                </div>
              )}
              <div className="dl-save-bar">
                <span>上次发布：{formatDate(data.settings.publishedAt)}</span>
                <div>
                  <Button secondary disabled={busy} onClick={() => save(false)}>
                    <Save size={16} />保存草稿
                  </Button>
                  <Button disabled={busy} onClick={() => save(true)}>
                    {busy ? "正在处理…" : "发布内容"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {access && (
        <Modal title="McPatch 管理页登录" close={() => setAccess(null)}>
          <p>此账号用于上传客户端文件与打包更新。</p>
          <Field label="用户名" value={access.username} readOnly />
          <Field label="密码" type="password" value={access.password} readOnly />
          <div className="button-row">
            <Button
              secondary
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(access.password);
                  setMessage("McPatch 管理密码已复制。");
                } catch {
                  setError("复制失败，请从密码框选择复制。");
                }
              }}
            >
              <Copy size={15} />复制密码
            </Button>
            <a className="dl-external" href={access.url} target="_blank" rel="noreferrer">
              打开管理页
              <ArrowUpRight size={16} />
            </a>
          </div>
        </Modal>
      )}
    </section>
  );
}
