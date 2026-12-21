// pages/finanzas/FacturasBandeja.jsx
// Centro de novedades de Santiago (desde el 16/12/2026 lo que carga Jonatan entra solo al Cash Flow, sin aprobación): muestra QUÉ FUE LLEGANDO
// (facturas, notas, cambios, anulaciones), con lo nuevo desde la última visita marcado. Lo que no pudo entrar solo y espera su decisión
// se avisa arriba y se resuelve desde los otros grupos. Solo Santiago (lib/permisos.js).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import SidebarFinanzas, { CLASE_SIDEBAR } from './components/SidebarFinanzas'
import { CARD, TONOS, Icono, ICONOS, CargandoPremium, EstadoVacioPremium, CLS_CAMPO, CLS_BOTON_PRIMARIO, CLS_BOTON_SECUNDARIO, fmtARS, fmtFecha } from '../directorio/utilsDirectorio'
import { listarTodo, cargarMaestros, nombresDeUsuarios, creditosAFavor, aplicarCredito, listarSolicitudesDesde } from '../../lib/facturasDatos'
import { netoConNotas, armarNovedades } from '../../lib/facturasUI'
import { totalCreditos } from '../../lib/facturasNotas'
import { Chip, ChipDecision } from '../facturas/componentes'

const CLAVE_VISTO = 'facturas_novedades_visto'     // cuándo entró Santiago por última vez (en este navegador)
const DIAS_NOVEDADES = 30
const CLASE_TEXTO = { factura: ['Factura nueva', 'teal'], nota: ['Nota', 'emerald'], cambio: ['Cambio', 'amber'], anulacion: ['Anulación', 'rose'] }
const ESTADO_TEXTO = {
  en_cashflow: ['Entró al Cash Flow', 'emerald'], aplicado: ['Aplicado en el Cash Flow', 'emerald'], esperando: ['Espera tu decisión', 'amber'],
  devuelta: ['Devuelta a Jonatan', 'slate'], rechazada: ['Rechazada', 'rose'], rechazado: ['Rechazado', 'rose'], anulada: ['Anulada', 'rose'], borrador: ['Sin enviar', 'slate'],
}

const FILTROS = [
  ['novedades', 'Novedades'], ['pendiente_santiago', 'Para decidir'], ['pedidos', 'Cambios pedidos'], ['devuelta', 'Devueltas'], ['incorporada', 'Incorporadas'], ['rechazada', 'Rechazadas'], ['anulada', 'Anuladas'], ['todas', 'Todas'],
]

export default function FacturasBandeja() {
  const { perfil } = useAuth()
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [obras, setObras] = useState([])
  const [nombres, setNombres] = useState({})
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('novedades')
  const [solicitudes, setSolicitudes] = useState([])
  const [visto] = useState(() => localStorage.getItem(CLAVE_VISTO) ?? new Date(Date.now() - 7 * 864e5).toISOString())   // lo posterior a esto es «nuevo»
  const [creditos, setCreditos] = useState([])
  const [aplicando, setAplicando] = useState(null)      // id del crédito que se está por marcar como aplicado
  const [comentarioCredito, setComentarioCredito] = useState('')
  const [trabajando, setTrabajando] = useState(false)

  const marcarAplicado = async () => {
    setTrabajando(true); setError('')
    try { await aplicarCredito(aplicando, comentarioCredito.trim()); setAplicando(null); setComentarioCredito(''); setCreditos(await creditosAFavor()) }
    catch (e) { setError(e.message) } finally { setTrabajando(false) }
  }

  useEffect(() => {
    creditosAFavor().then(setCreditos).catch(() => {})
    let vivo = true
    const desde = new Date(Date.now() - DIAS_NOVEDADES * 864e5).toISOString()
    Promise.all([listarTodo(), cargarMaestros(), nombresDeUsuarios(), listarSolicitudesDesde(desde)])
      .then(([d, m, n, sol]) => {
        if (!vivo) return
        setDatos(d); setObras(m.obras); setNombres(n); setSolicitudes(sol)
        localStorage.setItem(CLAVE_VISTO, new Date().toISOString())      // la próxima vez, solo se marca lo posterior a esta visita
      })
      .catch(e => vivo && setError(e.message))
    return () => { vivo = false }
  }, [])

  const codigoObra = useMemo(() => Object.fromEntries(obras.map(o => [o.id, o.codigo])), [obras])
  const facturas = useMemo(() => (datos?.facturas ?? []).filter(f => ['FC', 'OP'].includes(f.tipo)), [datos])
  const notas = useMemo(() => (datos?.facturas ?? []).filter(f => ['NC', 'ND'].includes(f.tipo)), [datos])
  const pedidos = f => datos?.pedidosPorFactura?.[f.id] ?? []
  const novedades = useMemo(() => armarNovedades(datos?.facturas ?? [], solicitudes, new Date(Date.now() - DIAS_NOVEDADES * 864e5).toISOString()), [datos, solicitudes])
  const esperandoTotal = (datos?.facturas ?? []).filter(f => f.decision === 'pendiente_santiago').length + facturas.filter(f => pedidos(f).length > 0).length
  const cuenta = k => k === 'novedades' ? novedades.length : facturas.filter(f => k === 'pedidos' ? pedidos(f).length > 0 : (k === 'todas' || f.decision === k)).length
  const filas = facturas.filter(f => filtro === 'pedidos' ? pedidos(f).length > 0 : (filtro === 'todas' || f.decision === filtro))
    .sort((a, b) => (a.decision_en ?? a.created_at).localeCompare(b.decision_en ?? b.created_at) * (['pendiente_santiago', 'pedidos'].includes(filtro) ? 1 : -1))
  const notasPendientes = notas.filter(n => n.decision === 'pendiente_santiago')

  return (
    <div className={`min-h-screen ${CLASE_SIDEBAR}`} style={{ backgroundColor: '#f0f7fa' }}>
      <SidebarFinanzas perfil={perfil} activo="facturasAprobar" />
      <main className="px-5 sm:px-8 py-8 lg:py-10 max-w-[1600px] space-y-6">
        <div className="flex items-start gap-4">
          <span className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${TONOS.teal}`}><Icono {...ICONOS.lista} className="w-6 h-6" /></span>
          <div>
            <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">Novedades de facturas</h1>
            <p className="text-slate-400 text-sm mt-0.5">Lo que fue cargando Jonatan (últimos {DIAS_NOVEDADES} días). Entra solo al Cash Flow: acá lo ves llegar. Lo que no pudo entrar solo te espera en «Para decidir».</p>
          </div>
        </div>

        {error && <div className="bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl px-4 py-3">{error}</div>}
        {!datos && !error && <CargandoPremium texto="Cargando facturas…" />}

        {datos && (
          <>
            <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-0.5">
              {FILTROS.map(([k, t]) => (
                <button key={k} onClick={() => setFiltro(k)}
                  className={`px-3.5 py-1.5 rounded-[10px] text-xs font-semibold transition-colors ${filtro === k ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {t} ({cuenta(k)})
                </button>
              ))}
            </div>

            {esperandoTotal + notasPendientes.length > 0 && filtro === 'novedades' && (
              <div className="bg-amber-50 border border-amber-100 text-amber-900 text-sm rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                <span><b>{esperandoTotal + notasPendientes.length}</b> {esperandoTotal + notasPendientes.length === 1 ? 'espera' : 'esperan'} tu decisión: no {esperandoTotal + notasPendientes.length === 1 ? 'pudo' : 'pudieron'} entrar solas al Cash Flow.</span>
                <button className={CLS_BOTON_SECUNDARIO} onClick={() => setFiltro(facturas.some(f => f.decision === 'pendiente_santiago') ? 'pendiente_santiago' : 'pedidos')}>Verlas →</button>
              </div>
            )}

            {notasPendientes.length > 0 && (
              <div className={`${CARD} overflow-hidden`}>
                <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-3">Notas de crédito y débito para decidir <span className="text-slate-400 font-normal">({notasPendientes.length})</span></h2>
                <table className="w-full text-sm"><tbody>
                  {notasPendientes.map(n => (
                    <tr key={n.id} onClick={() => navigate(`/finanzas/facturas/${n.id}`)} className="border-t border-slate-50 hover:bg-teal-50/40 cursor-pointer">
                      <td className="px-5 py-3"><Chip tono={n.tipo === 'NC' ? 'emerald' : 'amber'}>{n.tipo === 'NC' ? 'Nota de crédito' : 'Nota de débito'}</Chip></td>
                      <td className="px-4 py-3 font-medium text-slate-800">{n.proveedor}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{n.numero_factura ?? 's/n'}</td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{n.tipo === 'NC' ? '−' : '+'} {fmtARS(n.importe_total)}</td>
                      <td className="px-4 py-3 text-right"><span className="text-teal-700 font-semibold text-xs">Revisar →</span></td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            )}

            {creditos.length > 0 && (
              <div className={`${CARD} overflow-hidden`}>
                <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-1">Créditos a favor con proveedores <span className="text-slate-400 font-normal">({fmtARS(totalCreditos(creditos))})</span></h2>
                <p className="px-5 pb-3 text-xs text-slate-400">Notas de crédito que llegaron después de pagar la factura. Descontalas de la próxima factura del proveedor y marcalas como aplicadas.</p>
                <table className="w-full text-sm"><tbody>
                  {creditos.map(c => (
                    <tr key={c.nota_id} className="border-t border-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-800">{c.proveedor}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">NC {c.numero_nota ?? 's/n'} · factura {c.factura_numero ?? 's/n'}</td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{fmtARS(c.importe)}</td>
                      <td className="px-4 py-3 text-right">
                        {aplicando === c.nota_id ? (
                          <span className="inline-flex items-center gap-2">
                            <input className={CLS_CAMPO + ' !w-56'} value={comentarioCredito} onChange={e => setComentarioCredito(e.target.value)} placeholder="Comentario (opcional)" />
                            <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando} onClick={marcarAplicado}>Confirmar</button>
                            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setAplicando(null); setComentarioCredito('') }}>Cancelar</button>
                          </span>
                        ) : <button className={CLS_BOTON_SECUNDARIO} onClick={() => setAplicando(c.nota_id)}>Marcar aplicado</button>}
                      </td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            )}

            {filtro === 'novedades' ? (
              novedades.length === 0 ? (
                <EstadoVacioPremium titulo="Todavía no llegó nada" descripcion={`Cuando Jonatan cargue una factura, una nota o pida un cambio lo vas a ver acá (últimos ${DIAS_NOVEDADES} días).`} icono="lista" />
              ) : (
                <div className={`${CARD} overflow-hidden`}>
                  {novedades.map((e, i) => {
                    const f = e.factura, esNueva = e.fecha > visto
                    const dia = e.fecha.slice(0, 10), nuevoDia = i === 0 || novedades[i - 1].fecha.slice(0, 10) !== dia
                    const [txtClase, tonoClase] = CLASE_TEXTO[e.clase], [txtEstado, tonoEstado] = ESTADO_TEXTO[e.estado] ?? ESTADO_TEXTO.borrador
                    const codigos = [...new Set((datos.obrasPorFactura[e.clase === 'nota' ? f.factura_original_id : f.id] ?? []).map(o => codigoObra[o.obra_id] ?? '?'))]
                    const signo = e.clase === 'nota' ? (f.tipo === 'NC' ? '− ' : '+ ') : ''
                    return (
                      <div key={e.id}>
                        {nuevoDia && <p className="px-5 py-2 bg-slate-50/70 border-b border-slate-100 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">{new Date(`${dia}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
                        <div onClick={() => navigate(`/finanzas/facturas/${f.id}`)} className={`px-5 py-3 border-b border-slate-50 flex items-center gap-3 flex-wrap cursor-pointer hover:bg-teal-50/40 ${esNueva ? 'bg-teal-50/30' : ''}`}>
                          <span className="text-xs text-slate-400 w-12 tabular-nums">{new Date(e.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
                          <span className="w-36"><Chip tono={tonoClase}>{e.clase === 'nota' ? (f.tipo === 'NC' ? 'Nota de crédito' : 'Nota de débito') : txtClase}</Chip></span>
                          <span className="min-w-0 flex-1 text-sm"><b className="font-medium text-slate-800">{f.proveedor}</b><span className="text-slate-400"> · {f.numero_factura ?? 's/n'}{codigos.length ? ` · obra ${codigos.join(', ')}` : ''}{nombres[f.ingreso_por] ? ` · ${nombres[f.ingreso_por]}` : ''}</span></span>
                          {esNueva && <Chip tono="teal">nuevo</Chip>}
                          <Chip tono={tonoEstado}>{txtEstado}</Chip>
                          <span className="tabular-nums w-36 text-right text-sm">{e.clase === 'cambio' || e.clase === 'anulacion' ? <span className="text-slate-400">{fmtARS(f.importe_total)}</span> : `${signo}${fmtARS(f.importe_total)}`}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            ) : filas.length === 0 ? (
              <EstadoVacioPremium titulo={filtro === 'pendiente_santiago' ? 'No hay facturas esperando tu decisión' : filtro === 'pedidos' ? 'No hay pedidos de cambio' : 'No hay facturas en este grupo'}
                descripcion={filtro === 'pedidos' ? 'Cuando Jonatan pida un cambio o una anulación sobre una factura ya incorporada va a aparecer acá.' : 'Cuando Jonatan cargue una factura va a aparecer acá.'} icono="lista" />
            ) : (
              <div className={`${CARD} overflow-hidden`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/60">
                        {['Recibida', 'Proveedor', 'Nº factura', 'Obras', 'Importe', 'Pagos', 'Estado', 'Cargó', 'Circuito', ''].map((h, i) => (
                          <th key={i} className={`px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-wider whitespace-nowrap ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filas.map(f => {
                        const codigos = [...new Set((datos.obrasPorFactura[f.id] ?? []).map(o => codigoObra[o.obra_id] ?? '?'))]
                        const pagos = datos.pagosPorFactura[f.id] ?? []
                        const sus = notas.filter(n => n.factura_original_id === f.id)
                        const neto = netoConNotas(f.importe_total, sus)
                        return (
                          <tr key={f.id} onClick={() => navigate(`/finanzas/facturas/${f.id}`)} className="border-b border-slate-50 hover:bg-teal-50/40 cursor-pointer">
                            <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtFecha((f.decision_en ?? f.created_at).slice(0, 10))}</td>
                            <td className="px-4 py-3 font-medium text-slate-800">{f.proveedor}{f.tipo === 'OP' && <span className="ml-2"><Chip tono="sky">OP</Chip></span>}</td>
                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{f.numero_factura ?? '—'}</td>
                            <td className="px-4 py-3 text-slate-600">{codigos.join(', ') || <span className="text-amber-600">sin obra</span>}</td>
                            <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{fmtARS(neto)}{sus.length > 0 && <span className="block text-[11px] text-slate-400">con {sus.length} nota{sus.length === 1 ? '' : 's'}</span>}</td>
                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{pagos.length ? `${pagos.length} · desde ${fmtFecha(pagos[0].fecha_pago)}` : <span className="text-amber-600">sin pagos</span>}</td>
                            <td className="px-4 py-3"><Chip>{f.estado_jonatan}</Chip></td>
                            <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{nombres[f.ingreso_por] ?? '—'}</td>
                            <td className="px-4 py-3"><ChipDecision decision={f.decision} />{pedidos(f).length > 0 && <span className="ml-2"><Chip tono="sky">{pedidos(f)[0].tipo === 'anulacion' ? 'Anulación pedida' : 'Cambio pedido'}</Chip></span>}</td>
                            <td className="px-4 py-3 text-right"><span className="text-teal-700 font-semibold text-xs">{f.decision === 'pendiente_santiago' || pedidos(f).length > 0 ? 'Revisar →' : 'Ver →'}</span></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
