import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { api, type CompatibleGuns, type ItemPreview } from '../api';

export interface TooltipRun {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}

export interface TooltipAnchor {
  x: number;
  y: number;
  shift: boolean;
}

const color = /^#[a-f\d]{6}$/i;
const png = (base64: string) => 'data:image/png;base64,' + base64;

export function ItemTooltip({ name, itemId, anchor, preview, native }: {
  name: string; itemId: string; anchor: TooltipAnchor; preview?: ItemPreview; native?: TooltipRun[][];
}) {
  const tooltip = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [shift, setShift] = useState(anchor.shift);
  const [compatibility, setCompatibility] = useState<CompatibleGuns>();
  const [compatibilityFailed, setCompatibilityFailed] = useState(false);
  const attachment = itemId === 'tacz:attachment' ? preview?.variant : undefined;
  const showNative = !!native?.length && (native.length > 1 || !preview?.tooltip?.sections.length);

  useLayoutEffect(() => {
    const element = tooltip.current;
    if (!element) return;
    const update = () => {
      const { width, height } = element.getBoundingClientRect();
      const x = anchor.x + 12 + width <= window.innerWidth - 6 ? anchor.x + 12 : anchor.x - width - 12;
      const y = anchor.y + 10 + height <= window.innerHeight - 6 ? anchor.y + 10 : anchor.y - height - 10;
      setPosition({
        left: Math.max(6, Math.min(x, window.innerWidth - width - 6)),
        top: Math.max(6, Math.min(y, window.innerHeight - height - 6))
      });
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(element);
    window.addEventListener('resize', update);
    return () => { resize.disconnect(); window.removeEventListener('resize', update); };
  }, [anchor]);

  useEffect(() => {
    if (!attachment) return;
    const change = (event: KeyboardEvent) => setShift(event.shiftKey);
    const clear = () => setShift(false);
    window.addEventListener('keydown', change, true);
    window.addEventListener('keyup', change, true);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', change, true);
      window.removeEventListener('keyup', change, true);
      window.removeEventListener('blur', clear);
    };
  }, [attachment]);

  useEffect(() => {
    if (!attachment || !shift || compatibility) return;
    const abort = new AbortController();
    setCompatibilityFailed(false);
    void api.compatibleGuns(attachment, abort.signal).then(result => {
      if (!abort.signal.aborted) setCompatibility(result);
    }).catch(() => {
      if (!abort.signal.aborted) setCompatibilityFailed(true);
    });
    return () => abort.abort();
  }, [attachment, shift, compatibility]);

  if (preview?.tooltip?.hidden) return null;
  const titleColor = preview?.tooltip?.titleColor;
  return <div ref={tooltip} className="reward-tooltip" role="tooltip"
    style={position ?? { left: 6, top: 6, visibility: 'hidden' }}>
    {showNative
      ? native.map((line, index) => <div className={index === 0 ? 'mc-tooltip-title' : undefined} key={index}>
        {line.length ? line.map((run, runIndex) => <span key={runIndex} style={runStyle(run)}>{run.text}</span>) : '\u00a0'}
      </div>)
      : <>
        <div className="mc-tooltip-title" style={{ color: titleColor && color.test(titleColor) ? titleColor : undefined }}>{preview?.name || name}</div>
        {preview?.tooltip?.sections.map((section, index) => (
          <div key={index} className="mc-tooltip-section" data-icon={section.some(line => line.icon) || undefined}>
            {section.map((line, i) => <div key={i} className="mc-tooltip-line" data-tone={line.tone}>
              {line.icon && <img src={png(line.icon)} alt="" />}
              {line.label && <span className="mc-tooltip-label">{line.label}： </span>}{line.value}
            </div>)}
          </div>
        ))}
      </>}
    {attachment && (shift
      ? <div className="mc-tooltip-section">
        <div className="mc-tooltip-compat-heading">支持枪械{compatibility ? ` · ${compatibility.total}` : ''}</div>
        {compatibility
          ? <><div className="mc-tooltip-compat-icons">{compatibility.guns.map((gun, i) => gun.icon
              ? <img key={i} src={png(gun.icon)} alt={gun.name} />
              : <span key={i} className="mc-tooltip-compat-missing" aria-label={gun.name}>•</span>)}</div>
            {compatibility.total > compatibility.guns.length && <div>还有 {compatibility.total - compatibility.guns.length} 种</div>}</>
          : <div>{compatibilityFailed ? '无法读取枪包兼容列表' : '读取支持枪械…'}</div>}
      </div>
      : <div className="mc-tooltip-section mc-tooltip-keyhint">按下 [Shift] 键查看支持枪械</div>)}
  </div>;
}

function runStyle(run: TooltipRun): CSSProperties {
  return {
    color: typeof run.color === 'string' && color.test(run.color) ? run.color : undefined,
    fontWeight: run.bold === true ? 'bold' : undefined,
    fontStyle: run.italic === true ? 'italic' : undefined,
    textDecoration: [run.underline === true ? 'underline' : '', run.strikethrough === true ? 'line-through' : '']
      .join(' ').trim() || undefined
  };
}
