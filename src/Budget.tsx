// The "Presupuesto" view: what everything costs, and the boards to buy with every piece on them.
import { useMemo } from 'react'
import { FRONT_SWATCHES } from './catalog.ts'
import { Check, Num, Section } from './fields.tsx'
import { euros, type Cabinet } from './model.ts'
import { codes, useStore } from './store.ts'
import { find, WORKTOPS } from './textures.ts'
import { budget, costOf, HARDWARE, nest, topArea, topPrice, type Placed, type Shop, type Stock } from './workshop.ts'

const nf = new Intl.NumberFormat('es', { maximumFractionDigits: 2 })
const INK = '#1c2829'
export const colorOf = (hex: string) => [{ name: 'Blanco', color: '#efeeea' }, ...FRONT_SWATCHES].find((s) => s.color === hex)?.name ?? hex

/** Dark or light text, whichever reads better on a colour. */
const inkOn = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 130 ? INK : '#fff' }

export function Sheet({ placed, stock, shop }: { placed: Placed[]; stock: Stock; shop: Shop }) {
  return (
    <svg viewBox={`-20 -20 ${shop.sheetL + 40} ${shop.sheetW + 40}`} role="img" aria-label={`Tablero con ${placed.length} piezas`}>
      <rect width={shop.sheetL} height={shop.sheetW} fill="#e9ecea" stroke={INK} strokeWidth={8} />
      {placed.map((p, i) => {
        const flat = p.l >= p.w, [a, b] = flat ? [p.l, p.w] : [p.w, p.l], size = Math.min(58, b * 0.42, a / 6), two = b > size * 2.6
        return (
          <g key={i}>
            <title>{`${p.label} ${p.name}: ${nf.format(p.along)} × ${nf.format(p.across)} mm`}</title>
            <rect x={p.x} y={p.y} width={p.l} height={p.w} fill={stock.color} stroke={INK} strokeWidth={5} />
            {size > 14 && (
              <g transform={`translate(${p.x + p.l / 2} ${p.y + p.w / 2})${flat ? '' : ' rotate(-90)'}`} textAnchor="middle" fill={inkOn(stock.color)} fontSize={size}>
                <text y={two ? -size * 0.15 : size * 0.35} fontWeight={600}>{two ? p.label : `${p.label}  ${nf.format(p.along)} × ${nf.format(p.across)}`}</text>
                {two && <text y={size * 0.95}>{nf.format(p.along)} × {nf.format(p.across)}</text>}
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function useStocks(cabinets: Cabinet[], shop: Shop) {
  return useMemo(() => { const code = codes(cabinets); return nest(cabinets.map((cabinet) => ({ code: code.get(cabinet.id)!, cabinet })), shop) }, [cabinets, shop])
}

export function CutPlan({ stocks, shop }: { stocks: Stock[]; shop: Shop }) {
  return stocks.map((s) => (
    <section key={s.material + s.color + s.finish} className="stock">
      <h3><i className="tone" style={{ background: s.color }} />{s.material}, {colorOf(s.color).toLowerCase()}</h3>
      <p className="caption"><b>{s.sheets.length} {s.sheets.length === 1 ? 'tablero' : 'tableros'}</b> de {nf.format(shop.sheetL)} × {nf.format(shop.sheetW)} mm. Se aprovecha el {s.area ? Math.round((100 * s.used) / s.area) : 0} %.{s.grain && ' La veta va a lo largo, así que las piezas no se giran.'}</p>
      {s.tooBig.length > 0 && <p className="warn">No caben en el tablero: {s.tooBig.map((p) => `${p.label} (${nf.format(p.along)} × ${nf.format(p.across)})`).join(', ')}.</p>}
      <div className="boards">{s.sheets.map((placed, i) => <Sheet key={i} placed={placed} stock={s} shop={shop} />)}</div>
    </section>
  ))
}

export function CostTable() {
  const { cabinets, room, top, shop } = useStore()
  const code = codes(cabinets), b = budget(cabinets, room, top, shop), worktop = topPrice(cabinets, room, top, shop)
  return (
    <div className="scroll">
      <table className="costs">
        <thead><tr><th>Mueble</th><th>Tableros</th><th>Cantos</th><th>Herrajes</th><th>Mano de obra</th><th>Calculado</th><th>Precio</th></tr></thead>
        <tbody>
          {cabinets.map((c) => {
            const k = costOf(c, shop)
            return (
              <tr key={c.id}>
                <td><b>{code.get(c.id)}</b> {c.name}</td><td>{euros(k.boards)}</td><td>{euros(k.edges)}</td><td>{euros(k.hardware)}</td><td>{euros(k.labour)}</td><td>{euros(k.price)}</td>
                <td>{c.price != null ? <b>{euros(c.price)}</b> : shop.auto ? euros(k.price) : 'Sin precio'}{c.price != null && <small>a mano</small>}</td>
              </tr>
            )
          })}
          {cabinets.some((c) => c.kind === 'base') && <tr><td>Encimera, {find(WORKTOPS, top.texture).name.toLowerCase()}<small>{nf.format(topArea(cabinets, room, top))} m² con aplacado</small></td><td colSpan={5} /><td>{worktop == null ? 'Sin precio' : euros(worktop)}{top.price != null && <small>a mano</small>}</td></tr>}
          {room.openings.map((o) => o.price != null && <tr key={o.id}><td>{o.type === 'door' ? 'Puerta' : 'Ventana'}</td><td colSpan={5} /><td><b>{euros(o.price)}</b></td></tr>)}
          {b.vat > 0 && <tr><td colSpan={6}>IVA del {nf.format(shop.vat)} %</td><td>{euros(b.vat)}</td></tr>}
          <tr className="sumrow"><td colSpan={6}>Total del proyecto</td><td>{euros(b.total)}</td></tr>
        </tbody>
      </table>
    </div>
  )
}

export function BudgetView({ tab, onTab }: { tab: 'prices' | 'cut'; onTab: (t: 'prices' | 'cut') => void }) {
  const { cabinets, shop } = useStore()
  const stocks = useStocks(cabinets, shop)
  const boards = stocks.reduce((a, s) => a + s.sheets.length, 0)
  return (
    <div className="budget">
      <div className="tabs">
        <button aria-pressed={tab === 'prices'} onClick={() => onTab('prices')}>Precios</button>
        <button aria-pressed={tab === 'cut'} onClick={() => onTab('cut')}>Corte de tableros</button>
      </div>
      {!cabinets.length ? <p className="hint">Añade muebles para ver sus precios y los tableros que necesitan.</p> : tab === 'prices' ? (
        <>
          <p className="hint">«Calculado» sale de tus tarifas e incluye el margen. No cuenta electrodomésticos, fregadero ni placa. {shop.auto ? 'Un precio escrito a mano en el mueble tiene preferencia.' : 'Todavía no se usa en el total: actívalo en el panel.'}</p>
          <CostTable />
        </>
      ) : (
        <>
          <p className="hint">Hacen falta <b>{boards} tableros</b>. Cada pieza lleva el código del mueble y su número en el despiece. Todos los cortes van de lado a lado, para sierra de panel.</p>
          <CutPlan stocks={stocks} shop={shop} />
        </>
      )}
    </div>
  )
}

export function ShopForm() {
  const { shop, setShop } = useStore()
  const rate = (label: string, k: { [K in keyof Shop]: Shop[K] extends number ? K : never }[keyof Shop], unit: string, max = 10000) =>
    <Num key={k} label={label} value={shop[k]} unit={unit} max={max} onChange={(v) => setShop({ [k]: v! })} />
  return (
    <>
      <Section title="Precio automático">
        <Check label="Calcular los precios que falten" value={shop.auto} onChange={(auto) => setShop({ auto })} />
        <div className="grid2">{rate('Margen', 'margin', '%', 500)}{rate('IVA', 'vat', '%', 100)}</div>
        <p className="hint">Las tarifas de partida son orientativas. Cámbialas por las de tu proveedor.</p>
      </Section>
      <Section title="Tablero comercial">
        <div className="grid2">
          <Num label="Largo" value={shop.sheetL} min={500} max={6000} onChange={(v) => setShop({ sheetL: v! })} /><Num label="Ancho" value={shop.sheetW} min={300} max={3000} onChange={(v) => setShop({ sheetW: v! })} />
          {rate('Grueso del corte', 'kerf', 'mm', 20)}{rate('Saneado del borde', 'trim', 'mm', 100)}
        </div>
      </Section>
      <Section title="Tarifas de material" open={false}>
        <div className="grid2">
          {rate('Tablero del cuerpo', 'body', '€/m²')}{rate('Frente mate', 'front', '€/m²')}{rate('Frente brillo', 'frontGloss', '€/m²')}{rate('Frente madera', 'frontWood', '€/m²')}
          {rate('Tablero de cajón', 'drawer', '€/m²')}{rate('Traseras y fondos', 'thin', '€/m²')}{rate('Vidrio', 'glass', '€/m²')}{rate('Zócalo', 'plinth', '€/m²')}
          {rate('Canto', 'edge', '€/m')}{rate('Encimera', 'top', '€/m²')}{rate('Desperdicio', 'waste', '%', 100)}
        </div>
      </Section>
      <Section title="Herrajes" open={false}>
        <div className="grid2">{HARDWARE.map(([id, label]) => <Num key={id} label={label} unit="€" value={shop.hardware[id]} onChange={(v) => setShop({ hardware: { ...shop.hardware, [id]: v! } })} />)}</div>
      </Section>
      <Section title="Mano de obra" open={false}>
        <div className="grid2">{rate('Horas por mueble', 'hours', 'h', 100)}{rate('Horas por frente', 'hoursFront', 'h', 100)}{rate('Precio de la hora', 'hourly', '€/h')}</div>
      </Section>
    </>
  )
}
