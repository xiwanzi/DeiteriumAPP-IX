import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Field, Toggle } from "./components.jsx";
import { useUnsavedChanges } from "./unsaved-changes.js";
import { id } from "./format.js";

const endpoint = "/api/v1/admin/desktop-launcher/mods";
const emptyRule = {
  action: "warn", enabled: true, modId: "", version: "", minVersion: "", maxVersion: "",
  sha256: "", reason: "", advice: "",
};

function RuleEditor({ value, number, change, remove }) {
  const set = (key, next) => change({ ...value, [key]: next });
  const field = (key, label, placeholder = "") => (
    <Field label={label} placeholder={placeholder} value={value[key]}
      onChange={(e) => set(key, e.target.value)} autoComplete="off" />
  );
  return (
    <section className="panel dl-form-card">
      <div className="dl-card-heading">
        <h3>规则 {number} · {value.enabled ? value.action === "block" ? "禁止启动" : "兼容性提醒" : "已停用"}</h3>
        <Button secondary onClick={remove}><Trash2 size={15} />移除</Button>
      </div>
      <div className="dl-inline-fields">
        <Field label="处理方式">
          <select value={value.action} onChange={(e) => set("action", e.target.value)}>
            <option value="warn">提醒后允许继续</option>
            <option value="block">禁止启动</option>
          </select>
        </Field>
        <Toggle label="启用规则" checked={value.enabled} onChange={(v) => set("enabled", v)} />
      </div>
      <div className="dl-inline-fields">
        {field("modId", "Mod ID", "与文件摘要至少填一项")}
        {field("sha256", "文件 SHA-256", "64 位小写十六进制")}
      </div>
      <div className="dl-mod-versions">
        {field("version", "精确版本", "可包含发行后缀")}
        {field("minVersion", "最低版本（含）", "例如 1.2")}
        {field("maxVersion", "截止版本（不含）", "例如 2.0")}
      </div>
      <div className="dl-inline-fields">
        {field("reason", "玩家可见的原因", "说明具体影响")}
        {field("advice", "处理建议", value.action === "warn" ? "提醒时必填" : "可选")}
      </div>
    </section>
  );
}

export default function LauncherModPolicy({ client, onBusyChange, dirtyRef }) {
  const [state, setState] = useState(null);
  const [rules, setRules] = useState([]);
  const [preview, setPreview] = useState(null);
  const [restore, setRestore] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef(null);
  const changes = useUnsavedChanges(rules, busy);
  useEffect(() => {
    dirtyRef.current = changes.dirty;
    onBusyChange(busy);
    return () => { dirtyRef.current = false; onBusyChange(false); };
  }, [busy, changes.dirty, dirtyRef, onBusyChange]);

  function reset(next) {
    setRules(next);
    setPreview(null);
    setRestore(0);
    setNotice("");
    pending.current = null;
  }

  async function run(fn) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function load() {
    const next = (await client.request(endpoint)).data;
    setState(next);
    reset(next.policy.rules);
    changes.markSaved(next.policy.rules);
  }
  useEffect(() => { run(load); }, [client]);

  function inspect(revision = 0) {
    run(async () => {
      const body = { expectedRevision: state.policy.revision, digest: state.policy.digest, rules, restore: revision };
      setPreview(null);
      const result = (await client.request(endpoint, { method: "POST", body })).data;
      reset(result.rules);
      setRestore(revision);
      setPreview(result);
      pending.current = { ...body, rules: result.rules, clientRequestId: id() };
    });
  }

  function publish() {
    if (!pending.current || !preview || preview.blocked) return;
    run(async () => {
      const result = (await client.request(endpoint, { method: "PUT", body: pending.current })).data;
      await load();
      setNotice(`规则 v${result.revision} 已发布，玩家下次启动时检查。`);
    });
  }

  return (
    <div className="dl-mod-policy">
      {error && <div role="alert" className="dl-message is-error">{error}</div>}
      {notice && <div role="status" className="dl-message is-success">{notice}</div>}
      <fieldset className="dl-editor-fieldset" disabled={busy}>
        <div className="dl-card-heading">
          <h3>{state ? `模组规则 v${state.policy.revision} · ${state.version} · ${state.count} 个官方文件` : "模组规则"}</h3>
          <Button secondary onClick={() => {
            if (!changes.dirty || window.confirm("重新读取将放弃未发布的修改，继续吗？")) run(load);
          }}>重新读取</Button>
        </div>
        {state && <>
          <p className="dl-note">每条规则的条件须全部满足。精确版本与数字区间二选一，留空匹配此 ID 的全部版本。禁止项优先。只检查启用的顶层模组，玩家文件清单保留在本机。</p>
          <div className="dl-card-heading">
            <Button secondary onClick={() => reset([...rules, { ...emptyRule }])}><Plus size={15} />添加规则</Button>
            <Field label="回退到历史规则">
              <select value={restore} onChange={(e) => inspect(Number(e.target.value))}>
                <option disabled value={0}>选择版本并预览</option>
                {state.history.slice(1).map((h) =>
                  <option key={h.revision} value={h.revision}>v{h.revision} · {new Date(h.createdAt).toLocaleString()}</option>)}
              </select>
            </Field>
          </div>
          {!rules.length && <p className="dl-install-receipt">当前列表为空，没有兼容性提醒或禁止项。</p>}
          {rules.map((rule, i) =>
            <RuleEditor key={i} value={rule} number={i + 1}
              change={(next) => reset(rules.map((old, j) => j === i ? next : old))}
              remove={() => reset(rules.filter((_, j) => i !== j))} />)}
          {preview && <div role="status" className="dl-install-receipt">
            <strong>{restore ? `将按 v${restore} 的内容生成新版本。 ` : ""}
              {preview.blocked ? "禁止项可能影响官方文件，无法发布。" : "官方文件检查通过。"}
            </strong>
            <span>{rules.filter((r) => r.enabled).length} 条生效规则 · 官方文件匹配记录 {preview.hits.length} 条 · 不统计玩家安装量</span>
            {preview.hits.map((hit, i) => <div key={i}>规则 {hit.rule} · {hit.block ? "禁止" : "提醒"} · {hit.path}</div>)}
          </div>}
          <div className="dl-save-bar">
            <span>独立发布规则，无需打包或同步 OSS。</span>
            <div>
              <Button secondary onClick={() => inspect(restore)}>预览影响</Button>
              <Button disabled={!preview || preview.blocked} onClick={publish}>{restore ? "确认回退" : "发布规则"}</Button>
            </div>
          </div>
        </>}
      </fieldset>
    </div>
  );
}
