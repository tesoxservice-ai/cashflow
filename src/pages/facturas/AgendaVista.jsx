// pages/facturas/AgendaVista.jsx
// Agenda de pagos: las facturas del Cash Flow por semana y por día de pago, con el estado que les puso Jonatan (Pendiente, Pre Aprobada,
// Aprobada, OP DIRECTA) y si ya se pagaron. La usan Administración y Jonatan, así los dos ven exactamente lo mismo.
//
// filas:   lo que devuelve armarAgendaCashFlow() (+ filas «extra» de Jonatan: facturas del módulo que todavía esperan a Santiago, con `decision`).
// obras:   [{id, codigo}] para mostrar el código de obra.
// abrir:   (factura_id) => void, o null si quien mira no puede abrir la ficha de la factura.

import { useMemo, useState } from 'react'
import { CARD, EstadoVacioPremium, fmtARS, fmtFecha, hoyISO } from '../directorio/utilsDirectorio'
import { agruparAgenda } from '../../lib/facturasUI'
import { Chip, ChipDecision, FORMA_TEXTO } from './componentes'

const TONO_JONATAN = { 'Pendiente': 'amber', 'Pre Aprobada': 'sky', 'Aprobada': 'emerald', 'OP DIRECTA': 'sky' }
const ESTADOS_JONATAN = ['Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Sin obra']
const PAGO = { pagado: ['Pagada', 'emerald'], vencido: ['Vencida sin pagar', 'rose'], programado: ['Por pagar', 'slate'] }
const MOSTRAR = [['por_pagar', 'Por pagar'], ['pagadas', 'Pagadas'], ['todas', 'Todas']]

// El interruptor «Incluir fechas pasadas» lo pone cada pantalla en su cabecera: se comparte por props.
export default function AgendaVista({ filas, obras, abrir, verPasados }) {
  const [mostrar, setMostrar] = useState('por_pagar')
  const [estado, setEstado] = useState('todos')        // 'todos' | estado de Jonatan | 'sin_dato'
  const hoy = hoyISO()
  const codigoObra = useMemo(() => Object.fromEntries((obras ?? []).map(o => [o.id, o.codigo])), [obras])

  // Lo que se ve según «Por pagar / Pagadas / Todas» y las fechas pasadas (los contadores de estado respetan eso).
  const visibles = useMemo(() => filas.filter(p =>
    (mostrar === 'todas' || (mostrar === 'pagadas' ? p.estadoPago === 'pagado' : p.estadoPago !== 'pagado'))
    && (verPasados || p.fecha_pago >= hoy)), [filas, mostrar, verPasados, hoy])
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

      {semanas.length === 0 && <EstadoVacioPremium titulo="No hay pagos para mostrar" descripcion="Probá con otro filtro o marcá «Incluir fechas pasadas»." icono="calendario" />}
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
                  const irA = p.factura_id && abrir ? () => abrir(p.factura_id) : undefined
                  return (
                    <li key={p.id} onClick={irA} className={`py-1.5 flex items-center justify-between gap-3 text-sm rounded px-1 ${irA ? 'cursor-pointer hover:bg-teal-50/40' : ''}`}>
                      <span className="min-w-0 truncate">
                        <b className="font-medium text-slate-800">{p.proveedor}</b>
                        <span className="text-slate-400"> · {p.numero_factura ?? 's/n'}{p.obra_id && codigoObra[p.obra_id] ? ` · obra ${codigoObra[p.obra_id]}` : ''}{p.forma_pago ? ` · ${FORMA_TEXTO[p.forma_pago] ?? p.forma_pago}` : ''}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {p.estadoJonatan ? <Chip tono={TONO_JONATAN[p.estadoJonatan] ?? 'slate'}>{p.estadoJonatan}</Chip> : <Chip>Sin estado de Jonatan</Chip>}
                        {p.decision ? <ChipDecision decision={p.decision} /> : <Chip tono={tonoPago}>{textoPago}</Chip>}
                        <span className="tabular-nums w-36 text-right">{fmtARS(p.importe)}</span>
                      </span>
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
