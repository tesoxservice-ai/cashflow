// pages/facturas/AgendaVista.jsx
// Agenda de pagos: las facturas del Cash Flow por semana y por día de pago, con el estado que les puso Jonatan (Pendiente, Pre Aprobada,
// Aprobada, OP DIRECTA) y si ya se pagaron. La usan Administración y Jonatan, así los dos ven exactamente lo mismo.
//
// filas:   lo que devuelve armarAgendaCashFlow() (+ filas «extra» de Jonatan: facturas del módulo que todavía esperan a Santiago, con `decision`).
// obras:   [{id, codigo}] para mostrar el código de obra.
// abrir:   (factura_id) => void, o null si quien mira no puede abrir la ficha de la factura.
// editar:  async (movimiento_id, { estado, fecha }) => void, o null si quien mira no puede cambiar estados y fechas. Si viene, tocar una fila abre
//          un panel para cambiar el estado y la fecha de pago ahí mismo (con o sin factura del módulo detrás).

import { useMemo, useState } from 'react'
import { CARD, EstadoVacioPremium, fmtARS, fmtFecha, hoyISO } from '../directorio/utilsDirectorio'
import { agruparAgenda, coincideBusqueda } from '../../lib/facturasUI'
import { Chip, ChipDecision, FORMA_TEXTO } from './componentes'

// Las filas «extra» de Jonatan (factura del módulo que todavía no está en el Cash Flow) tienen id 'm-…' y no se editan acá.
const esEditable = p => !p.decision && !String(p.id).startsWith('m-')

const TONO_JONATAN = { 'Pendiente': 'amber', 'Pre Aprobada': 'sky', 'Aprobada': 'emerald', 'OP DIRECTA': 'sky' }
const ESTADOS_JONATAN = ['Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Sin obra']
const PAGO = { pagado: ['Pagada', 'emerald'], vencido: ['Vencida sin pagar', 'rose'], programado: ['Por pagar', 'slate'] }
const MOSTRAR = [['por_pagar', 'Por pagar'], ['pagadas', 'Pagadas'], ['todas', 'Todas']]

// El interruptor «Incluir fechas pasadas» lo pone cada pantalla en su cabecera: se comparte por props.
export default function AgendaVista({ filas, obras, abrir, editar, verPasados }) {
  const [mostrar, setMostrar] = useState('por_pagar')
  const [estado, setEstado] = useState('todos')        // 'todos' | estado de Jonatan | 'sin_dato'
  const [busqueda, setBusqueda] = useState('')
  const [abierta, setAbierta] = useState(null)     // id de la fila con el panel de edición abierto
  const [borrador, setBorrador] = useState({ estado: '', fecha: '' })
  const [guardando, setGuardando] = useState(false)
  const [errorEdicion, setErrorEdicion] = useState('')
  const hoy = hoyISO()
  const abrirPanel = p => { setAbierta(abierta === p.id ? null : p.id); setBorrador({ estado: p.estadoJonatan ?? '', fecha: p.fecha_pago }); setErrorEdicion('') }
  const guardar = async p => {
    const cambios = {}
    if (borrador.estado && borrador.estado !== (p.estadoJonatan ?? '')) cambios.estado = borrador.estado
    if (borrador.fecha && borrador.fecha !== p.fecha_pago) cambios.fecha = borrador.fecha
    if (!cambios.estado && !cambios.fecha) { setAbierta(null); return }
    setGuardando(true); setErrorEdicion('')
    try { await editar(p.id, cambios); setAbierta(null) } catch (e) { setErrorEdicion(e.message) } finally { setGuardando(false) }
  }
  const codigoObra = useMemo(() => Object.fromEntries((obras ?? []).map(o => [o.id, o.codigo])), [obras])

  // Lo que se ve según «Por pagar / Pagadas / Todas» y las fechas pasadas (los contadores de estado respetan eso).
  const visibles = useMemo(() => filas.filter(p =>
    (mostrar === 'todas' || (mostrar === 'pagadas' ? p.estadoPago === 'pagado' : p.estadoPago !== 'pagado'))
    && (verPasados || p.fecha_pago >= hoy)
    && coincideBusqueda(p, busqueda, codigoObra[p.obra_id])), [filas, mostrar, verPasados, hoy, busqueda, codigoObra])
  const claveEstado = p => p.estadoJonatan ?? 'sin_dato'
  const cuenta = k => visibles.filter(p => k === 'todos' || claveEstado(p) === k).length
  const semanas = useMemo(() => agruparAgenda(visibles.filter(p => estado === 'todos' || claveEstado(p) === estado)), [visibles, estado])
  const total = semanas.reduce((s, x) => s + x.total, 0)

  const Boton = ({ activo, onClick, children }) => (
    <button onClick={onClick}
      className={`px-3.5 py-1.5 rounded-[10px] text-xs font-semibold transition-colors ${activo ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{children}</button>
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar proveedor, número, obra o importe…" autoFocus
            className="w-72 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30" />
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
          {MOSTRAR.map(([k, t]) => <Boton key={k} activo={mostrar === k} onClick={() => setMostrar(k)}>{t}</Boton>)}
        </div>
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-0.5">
          {[['todos', 'Todos los estados'], ...ESTADOS_JONATAN.map(e => [e, e]), ['sin_dato', 'Sin estado de Jonatan']].map(([k, t]) => (
            <Boton key={k} activo={estado === k} onClick={() => setEstado(k)}>{t} ({cuenta(k)})</Boton>
          ))}
        </div>
        <span className="ml-auto text-sm text-slate-500">Total en pantalla: <b className="text-slate-800 tabular-nums">{fmtARS(total)}</b></span>
      </div>

      {semanas.length === 0 && <EstadoVacioPremium titulo="No hay pagos para mostrar" descripcion={busqueda ? `No hay nada con «${busqueda}» en esta vista. Probá con «Todas» arriba o marcá «Incluir fechas pasadas».` : 'Probá con otro filtro o marcá «Incluir fechas pasadas».'} icono="calendario" />}
      {semanas.map(s => (
        <div key={s.semana} className={`${CARD} overflow-hidden`}>
          <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">Semana del {fmtFecha(s.semana)}</h2>
            <span className="text-sm font-semibold tabular-nums text-slate-700">{fmtARS(s.total)}</span>
          </div>
          {s.dias.map(d => (
            <div key={d.fecha} className="px-5 py-3 border-b border-slate-50 last:border-0">
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-sm font-semibold text-teal-700">{new Date(`${d.fecha}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                <p className="text-sm font-semibold tabular-nums">{fmtARS(d.total)}</p>
              </div>
              <ul className="divide-y divide-slate-50">
                {d.pagos.map(p => {
                  const [textoPago, tonoPago] = PAGO[p.estadoPago]
                  const puedeEditar = Boolean(editar) && esEditable(p)
                  const irA = puedeEditar ? () => abrirPanel(p) : (p.factura_id && abrir ? () => abrir(p.factura_id) : undefined)
                  return (
                    <li key={p.id} className="py-0.5">
                    <div onClick={irA} className={`py-1 flex items-center justify-between gap-3 text-sm rounded px-1 ${irA ? 'cursor-pointer hover:bg-teal-50/40' : ''} ${abierta === p.id ? 'bg-teal-50/60' : ''}`}>
                      <span className="min-w-0 truncate">
                        <b className="font-medium text-slate-800">{p.proveedor}</b>
                        <span className="text-slate-400"> · {p.numero_factura ?? 's/n'}{p.obra_id && codigoObra[p.obra_id] ? ` · obra ${codigoObra[p.obra_id]}` : ''}{p.forma_pago ? ` · ${FORMA_TEXTO[p.forma_pago] ?? p.forma_pago}` : ''}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {p.estadoJonatan ? <Chip tono={TONO_JONATAN[p.estadoJonatan] ?? 'slate'}>{p.estadoJonatan}</Chip> : <Chip>Sin estado de Jonatan</Chip>}
                        {p.decision ? <ChipDecision decision={p.decision} /> : <Chip tono={tonoPago}>{textoPago}</Chip>}
                        <span className="tabular-nums w-36 text-right">{fmtARS(p.importe)}</span>
                      </span>
                    </div>
                    {abierta === p.id && (
                      <div className="mx-1 mt-1 mb-2 rounded-xl border border-teal-100 bg-white px-4 py-3 flex flex-wrap items-end gap-3">
                        <label className="text-xs text-slate-500">Estado
                          <select value={borrador.estado} onChange={e => setBorrador({ ...borrador, estado: e.target.value })} className="mt-1 block rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800">
                            {!borrador.estado && <option value="">Sin estado</option>}
                            {[...ESTADOS_JONATAN, ...(p.estadoJonatan && !ESTADOS_JONATAN.includes(p.estadoJonatan) ? [p.estadoJonatan] : [])].map(e => <option key={e} value={e}>{e}</option>)}
                          </select>
                        </label>
                        <label className="text-xs text-slate-500">Fecha de pago
                          <input type="date" value={borrador.fecha} disabled={p.estadoPago === 'pagado'} onChange={e => setBorrador({ ...borrador, fecha: e.target.value })} className="mt-1 block rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-400" />
                        </label>
                        <button onClick={() => guardar(p)} disabled={guardando} className="px-4 py-1.5 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-60">{guardando ? 'Guardando…' : 'Guardar'}</button>
                        <button onClick={() => setAbierta(null)} className="px-3 py-1.5 rounded-lg text-sm text-slate-500 hover:text-slate-800">Cancelar</button>
                        {p.factura_id && abrir && <button onClick={() => abrir(p.factura_id)} className="ml-auto text-sm text-teal-700 hover:underline">Ver la ficha de la factura →</button>}
                        {p.estadoPago === 'pagado' && <p className="basis-full text-xs text-slate-400">Ya está pagada: se puede cambiar el estado pero no la fecha.</p>}
                        {errorEdicion && <p className="basis-full text-sm text-rose-700">{errorEdicion}</p>}
                      </div>
                    )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </>
  )
}
