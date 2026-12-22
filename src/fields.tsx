import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Finish } from './model.ts'
import { thumbOf } from './skins.ts'
import { find, type Material } from './textures.ts'

export const Price = ({ value, auto, onChange }: { value?: number | null; auto?: number | null; onChange: (price: number | null) => void }) =>
  <Num label="Precio" optional value={value ?? null} max={1000000} unit="€" placeholder={auto == null ? 'Sin precio' : `Calculado: ${new Intl.NumberFormat('es', { minimumFractionDigits: 2 }).format(auto)}`} onChange={onChange} />

/** Commits while typing if the value is in range; clamps on blur. */
export function Num({ label, value, onChange, min = 0, max = 10000, unit = 'mm', placeholder, optional }: {
  label: string; value: number | null; onChange: (v: number | null) => void
  min?: number; max?: number; unit?: string; placeholder?: string; optional?: boolean
}) {
  const id = useId()
  const k = unit[0] === '€' || unit === 'h' ? 100 : 10
  const shown = value == null ? '' : String(Math.round(value * k) / k)
  const [text, setText] = useState(shown)
  const [focus, setFocus] = useState(false)
  useEffect(() => { if (!focus) setText(shown) }, [shown, focus])
  const n = text.trim() === '' ? NaN : Number(text)
  const bad = focus && !(optional && text === '') && !(n >= min && n <= max)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className={`num${bad ? ' bad' : ''}`}>
        <input
          id={id} type="number" step="any" inputMode="decimal" value={text} min={min} max={max} placeholder={placeholder} aria-invalid={bad}
          onFocus={() => setFocus(true)}
          onChange={(e) => {
            setText(e.target.value)
            const v = Number(e.target.value)
            if (e.target.value === '') { if (optional) onChange(null) } else if (v >= min && v <= max) onChange(v)
          }}
          onBlur={() => {
            setFocus(false)
            if (Number.isNaN(n)) { if (optional) onChange(null) } else if (n < min || n > max) onChange(Math.min(max, Math.max(min, n)))
          }}
        />
        <i>{unit}</i>
      </span>
      {bad && <small className="error">Entre {min} y {max} {unit}</small>}
    </div>
  )
}

export function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )
}

export function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />{label}</label>
}

/** Swatches plus a free colour input. */
export function Swatches<F extends string = Finish>({ label, color, finish, options, onChange }: {
  label: string; color: string; finish?: F; options: { name: string; color: string; finish?: F }[]; onChange: (color: string, finish?: F) => void
}) {
  const hit = options.find((o) => o.color === color && (!o.finish || !finish || o.finish === finish))
  return (
    <fieldset className="swatches">
      <legend>{label} <b>{hit?.name ?? color}</b></legend>
      {options.map((o) => (
        <button key={o.name} type="button" title={o.name} aria-label={o.name} aria-pressed={o === hit} className={o.finish === 'wood' ? 'wood' : ''} style={{ backgroundColor: o.color }} onClick={() => onChange(o.color, o.finish)} />
      ))}
      <label className="custom" title="Otro color"><input type="color" aria-label={`${label}: otro color`} value={color} onChange={(e) => onChange(e.target.value)} /></label>
    </fieldset>
  )
}

/** Catalogue of textures, and the base colour they are tinted with. */
export function Materials({ label, list, value, color, tints = [], onChange }: {
  label: string; list: Material[]; value: string; color: string; tints?: { name: string; color: string }[]; onChange: (id: string, color: string) => void
}) {
  const on = find(list, value)
  return (
    <>
      <fieldset className="materials">
        <legend>{label} <b>{on.name}</b></legend>
        {list.map((m) => (
          <button key={m.id} type="button" aria-pressed={m === on} onClick={() => onChange(m.id, m.color)}>
            <i style={{ backgroundImage: `url(${thumbOf(m)})` }} />{m.name}
          </button>
        ))}
      </fieldset>
      <Swatches label="Color" color={color} options={[{ name: 'Original', color: on.color }, ...tints.filter((t) => t.color !== on.color)]} onChange={(c) => onChange(on.id, c)} />
    </>
  )
}

export function Section({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  const [shown, setShown] = useState(open) // a closed section costs nothing until it is opened
  return <details className="section" open={open} onToggle={(e) => { if (e.currentTarget.open) setShown(true) }}><summary>{title}</summary><div className="body">{shown && children}</div></details>
}
