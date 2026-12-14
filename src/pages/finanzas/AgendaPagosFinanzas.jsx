// pages/finanzas/AgendaPagosFinanzas.jsx
// Agenda de pagos de Administración: todas las facturas que hay en el Cash Flow, por semana y por día de pago, con el estado que
// les puso Jonatan (Pendiente, Pre Aprobada, Aprobada, OP DIRECTA) y si ya se pagaron.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import SidebarFinanzas, { CLASE_SIDEBAR } from './components/SidebarFinanzas'
import { CARD, TONOS, Icono, ICONOS, CargandoPremium, EstadoVacioPremium, fmtARS, fmtFecha, hoyISO } from '../directorio/utilsDirectorio'
import { listarAgendaCashFlow, cargarMaestros } from '../../lib/facturasDatos'
import { armarAgendaCashFlow, agruparAgenda } from '../../lib/facturasUI'
import { puedeAprobarFacturas } from '../../lib/permisos'
import { Chip, FORMA_TEXTO } from '../facturas/componentes'

const TONO_JONATAN = { 'Pendiente': 'amber', 'Pre Aprobada': 'sky', 'Aprobada': 'emerald', 'OP DIRECTA': 'sky' }
const ESTADOS_JONATAN = ['Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Sin obra']
const PAGO = { pagado: ['Pagada', 'emerald'], vencido: ['Vencida sin pagar', 'rose'], programado: ['Por pagar', 'slate'] }
const MOSTRAR = [['por_pagar', 'Por pagar'], ['pagadas', 'Pagadas'], ['todas', 'Todas']]

export default function AgendaPagosFinanzas() {
  const { user, perfil } = useAuth()
  const puedeVerFactura = puedeAprobarFacturas(user)     // la ficha de la factura la ve solo quien aprueba
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [obras, setObras] = useState([])
  const [error, setError] = useState('')
  const [mostrar, setMostrar] = useState('por_pagar')
  const [estado, setEstado] = useState('todos')        // 'todos' | estado de Jonatan | 'sin_dato'
  const [verPasados, setVerPasados] = useState(false)
  const hoy = hoyISO()

  useEffect(() => {
    Promise.all([listarAgendaCashFlow(), cargarMaestros()])
      .then(([d, m]) => { setDatos(d); setObras(m.obras) })
      .catch(e => setError(e.message))
  }, [])

  const codigoObra = useMemo(() => Object.fromEntries(obras.map(o => [o.id, o.codigo])), [obras])
  const filas = useMemo(() => (datos ? armarAgendaCashFlow(datos.movimientos, datos.facturasPorId, hoy) : []), [datos, hoy])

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
    <div className={`min-h-screen ${CLASE_SIDEBAR}`} style={{ backgroundColor: '#f0f7fa' }}>
      <SidebarFinanzas perfil={perfil} activo="agendaPagos" />
      <main className="px-5 sm:px-8 py-8 lg:py-10 max-w-[1600px] space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4">
            <span className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${TONOS.teal}`}><Icono {...ICONOS.calendario} className="w-6 h-6" /></span>
            <div>
              <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">Agenda de pagos</h1>
              <p className="text-slate-400 text-sm mt-0.5">Las facturas que hay en el Cash Flow, por semana y por día de pago, con el estado que les puso Jonatan.</p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={verPasados} onChange={e => setVerPasados(e.target.checked)} />Incluir fechas pasadas</label>
        </div>

        {error && <div className="bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl px-4 py-3">{error}</div>}
        {!datos && !error && <CargandoPremium texto="Cargando la agenda…" />}

        {datos && (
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
                        const irA = p.factura_id && puedeVerFactura ?() => navigate(`/finanzas/facturas/${p.factura_id}`) : undefined
                        return (
                          <li key={p.id} onClick={irA} className={`py-1.5 flex items-center justify-between gap-3 text-sm rounded px-1 ${irA ? 'cursor-pointer hover:bg-teal-50/40' : ''}`}>
                            <span className="min-w-0 truncate">
                              <b className="font-medium text-slate-800">{p.proveedor}</b>
                              <span className="text-slate-400"> · {p.numero_factura ?? 's/n'}{p.obra_id && codigoObra[p.obra_id] ? ` · obra ${codigoObra[p.obra_id]}` : ''}{p.forma_pago ? ` · ${FORMA_TEXTO[p.forma_pago] ?? p.forma_pago}` : ''}</span>
                            </span>
                            <span className="flex items-center gap-2 shrink-0">
                              {p.estadoJonatan ? <Chip tono={TONO_JONATAN[p.estadoJonatan] ?? 'slate'}>{p.estadoJonatan}</Chip> : <Chip>Sin estado de Jonatan</Chip>}
                              <Chip tono={tonoPago}>{textoPago}</Chip>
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
        )}
      </main>
    </div>
  )
}
