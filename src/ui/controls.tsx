import React, { useEffect, useRef, useState } from 'react';

export function Slider({ label, value, min, max, step = 0.01, onChange, format, disabled }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; disabled?: boolean;
}) {
  return (
    <label className={'ctl slider' + (disabled ? ' disabled' : '')}>
      <span className="ctl-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))} />
      <span className="ctl-value">{format ? format(value) : step >= 1 ? Math.round(value) : value.toFixed(2)}</span>
    </label>
  );
}

export const pct = (v: number) => Math.round(v * 100) + '%';

export function ColorInput({ label, value, onChange, swatches }: { label?: string; value: string; onChange: (v: string) => void; swatches?: string[] }) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  return (
    <div className="ctl color">
      {label && <span className="ctl-label">{label}</span>}
      <div className="color-row">
        <input type="color" value={local} onChange={(e) => { setLocal(e.target.value); onChange(e.target.value); }} />
        <input className="hex" value={local} spellCheck={false}
          onChange={(e) => { setLocal(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()); }} />
        {swatches && <div className="swatches">{swatches.map((c) => <button key={c} className="sw" style={{ background: c }} title={c} onClick={() => onChange(c)} />)}</div>}
      </div>
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="ctl select">
      <span className="ctl-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="ctl toggle" title={hint}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" />
      <span className="ctl-label">{label}</span>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; name: string; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.id)}>{o.name}</button>
      ))}
    </div>
  );
}

export function Section({ title, children, right, collapsible = false, startOpen = true }: { title: string; children: React.ReactNode; right?: React.ReactNode; collapsible?: boolean; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section className="section">
      <header onClick={collapsible ? () => setOpen(!open) : undefined} className={collapsible ? 'clickable' : ''}>
        <h3>{collapsible && <span className="caret">{open ? '▾' : '▸'}</span>}{title}</h3>
        {right}
      </header>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function TextInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="ctl text">
      <span className="ctl-label">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Vec3Input({ label, value, onChange, step = 0.05 }: { label: string; value: [number, number, number]; onChange: (v: [number, number, number]) => void; step?: number }) {
  return (
    <div className="ctl vec3">
      <span className="ctl-label">{label}</span>
      <div className="vec3-row">
        {(['X', 'Y', 'Z'] as const).map((ax, i) => (
          <NumberDrag key={ax} prefix={ax} value={value[i]} step={step} onChange={(v) => { const n = [...value] as [number, number, number]; n[i] = v; onChange(n); }} />
        ))}
      </div>
    </div>
  );
}

/** Number field that can be dragged horizontally. */
export function NumberDrag({ value, onChange, step = 0.05, prefix }: { value: number; onChange: (v: number) => void; step?: number; prefix?: string }) {
  const start = useRef<{ x: number; v: number } | null>(null);
  const [text, setText] = useState(value.toFixed(2));
  useEffect(() => setText(value.toFixed(2)), [value]);
  return (
    <div className="numdrag">
      {prefix && <span className="numdrag-prefix"
        onPointerDown={(e) => { start.current = { x: e.clientX, v: value }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (start.current) onChange(+(start.current.v + (e.clientX - start.current.x) * step * 0.2).toFixed(3)); }}
        onPointerUp={() => { start.current = null; }}>{prefix}</span>}
      <input value={text} onChange={(e) => setText(e.target.value)}
        onBlur={() => { const v = parseFloat(text); if (isFinite(v)) onChange(v); else setText(value.toFixed(2)); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </div>
  );
}

export function IconButton({ title, onClick, children, active, disabled, danger }: { title: string; onClick: () => void; children: React.ReactNode; active?: boolean; disabled?: boolean; danger?: boolean }) {
  return <button className={'icon-btn' + (active ? ' active' : '') + (danger ? ' danger' : '')} title={title} onClick={onClick} disabled={disabled}>{children}</button>;
}

export const PALETTE = ['#ffffff', '#d9d9d9', '#8c8c8c', '#3a3a3a', '#111111', '#c8102e', '#ff7518', '#f5c400', '#3cb043', '#1e88e5', '#5b1a7a', '#ff3d8b', '#7b4b2a', '#e3b448'];

/** A path shown as code with a copy button (for pasting into Explorer or a file dialog). */
export function PathBox({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(path).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {});
  };
  return (
    <span className="path-box">
      <code>{path}</code>
      <button className="small-btn" onClick={copy} title="Copy path">{copied ? 'Copied' : 'Copy'}</button>
    </span>
  );
}
