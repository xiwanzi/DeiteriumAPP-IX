import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { uid } from '../model';
import { createSceneDisplay } from '../visualAssets';
import type { Selection, TemplateContent } from '../types';
import { PropertySection as Section, TextField } from './EditorFields';

export function VisualAssetInspector({ content, id, onChange, onSelect, onDelete }: {
  content: TemplateContent; id: string; onChange: (change: (content: TemplateContent) => void) => void;
  onSelect: (selection: Selection) => void; onDelete: () => void;
}) {
  const asset = content.visualAssets?.[id];
  const [url, setUrl] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController(); let preview = '';
    setUrl(''); setMessage('');
    if (asset?.contentHash) api.image(asset.contentHash, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      preview = URL.createObjectURL(blob); setUrl(preview);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); if (preview) URL.revokeObjectURL(preview); };
  }, [asset?.contentHash]);
  if (!asset) return <p className="hint">视觉资源不存在。</p>;
  return <>
    <Section title="视觉资源">
      <TextField label="资源名称" value={asset.displayName || id} maxLength={128} onChange={value => onChange(next => { next.visualAssets![id].displayName = value; })} />
      {url && <img className="visual-preview" src={url} alt={asset.displayName || id} />}
      <div className="readout"><span>尺寸</span><span>{asset.width} × {asset.height}</span></div>
      <div className="readout"><span>文件大小</span><span>{(asset.byteSize / 1024).toFixed(1)} KiB</span></div>
      <p className="hint">PNG最大2MiB，宽高不超过4096，总像素不超过8388608。替换后，既有发布版本仍保留原图。</p>
      <input ref={upload} type="file" accept="image/png,.png" hidden onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file) return;
        setBusy(true); setMessage('正在上传…');
        try {
          const image = await uploadPng(file);
          if (!alive.current) return;
          onChange(next => { if (next.visualAssets?.[id]) next.visualAssets[id] = { ...next.visualAssets[id], ...image }; });
          setMessage('图片已上传，保存草稿后生效。');
        } catch (error) { if (alive.current) setMessage(error instanceof Error ? error.message : String(error)); }
        finally { if (alive.current) setBusy(false); }
      }} />
      <div className="reward-tools"><button className="button small outlined" disabled={busy} onClick={() => upload.current?.click()}>替换PNG</button>
        <button className="button small danger" disabled={busy} onClick={onDelete}>删除引用</button></div>
      {message && <p role="status" className="hint">{message}</p>}
    </Section>
    <Section title="使用此资源"><div className="reward-tools">
      <button className="button small outlined" onClick={() => onChange(next => { next.presentation = { ...next.presentation, coverVisualRef: id }; })}>设为副本封面</button>
      <button className="button small outlined" onClick={() => {
        const displayId = uid('display'); onChange(next => createSceneDisplay(next, displayId, id)); onSelect({ kind: 'display', id: displayId });
      }}>创建场景展示</button>
    </div></Section>
  </>;
}

export async function uploadPng(file: File) {
  if (file.size === 0 || file.size > 2 * 1024 * 1024) throw new Error('PNG须在2MiB以内');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader(); reader.onerror = () => reject(new Error('文件读取失败'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file);
  });
  return api.uploadImage(data);
}
