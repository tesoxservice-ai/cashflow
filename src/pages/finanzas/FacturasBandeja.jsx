// pages/finanzas/FacturasBandeja.jsx
// Bandeja de Santiago: las facturas que Jonatan pasó a Pre Aprobada / Aprobada / OP DIRECTA y esperan su decisión.
// Reemplaza a «Importar facturas». Solo Santiago (lib/permisos.js).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import SidebarFinanzas, { CLASE_SIDEBAR } from './components/SidebarFinanzas'
import { CARD, TONOS, Icono, ICONOS, CargandoPremium, EstadoVacioPremium, CLS_CAMPO, CLS_BOTON_PRIMARIO, CLS_BOTON_SECUNDARIO, fmtARS, fmtFecha } from '../directorio/utilsDirectorio'
import { listarTodo, cargarMaestros, nombresDeUsuarios, creditosAFavor, aplicarCredito } from '../../lib/facturasDatos'
import { netoConNotas } from '../../lib/facturasUI'
import { totalCreditos } from '../../lib/facturasNotas'
import { Chip, ChipDecision } from '../facturas/componentes'

const FILTROS = [
  ['pendiente_santiago', 'Para decidir'], ['pedidos', 'Cambios pedidos'], ['devuelta', 'Devueltas'], ['incorporada', 'Incorporadas'], ['rechazada', 'Rechazadas'], ['anulada', 'Anuladas'], ['todas', 'Todas'],
]

export default function FacturasBandeja() {
  const { perfil } = useAuth()
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [obras, setObras] = useState([])
  const [nombres, setNombres] = useState({})
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('pendiente_santiago')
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
    Promise.all([listarTodo(), cargarMaestros(), nombresDeUsuarios()])
      .then(([d, m, n]) => {
        if (!vivo) return
        setDatos(d); setObras(m.obras); setNombres(n)
        // Si no hay facturas nuevas para decidir pero sí pedidos de cambio, se muestra ese grupo primero.
        const hayNuevas = d.facturas.some(f => f.decision === 'pendiente_santiago')
        if (!hayNuevas && Object.keys(d.pedidosPorFactura ?? {}).length) setFiltro('pedidos')
      })
      .catch(e => vivo && setError(e.message))
    return () => { vivo = false }
  }, [])

  const codigoObra = useMemo(() => Object.fromEntries(obras.map(o => [o.id, o.codigo])), [obras])
  const facturas = useMemo(() => (datos?.facturas ?? []).filter(f => ['FC', 'OP'].includes(f.tipo)), [datos])
  const notas = useMemo(() => (datos?.facturas ?? []).filter(f => ['NC', 'ND'].includes(f.tipo)), [datos])
  const pedidos = f => datos?.pedidosPorFactura?.[f.id] ?? []
  const cuenta = k => facturas.filter(f => k === 'pedidos' ? pedidos(f).length > 0 : (k === 'todas' || f.decision === k)).length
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
            <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">Facturas a aprobar</h1>
            <p className="text-slate-400 text-sm mt-0.5">Las facturas que Jonatan cargó y pasó a Pre Aprobada, Aprobada u OP DIRECTA. Al aceptarlas se crean en el Cash Flow.</p>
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

            {filas.length === 0 ? (
              <EstadoVacioPremium titulo={filtro === 'pendiente_santiago' ? 'No hay facturas esperando tu decisión' : filtro === 'pedidos' ? 'No hay pedidos de cambio' : 'No hay facturas en este grupo'}
                descripcion={filtro === 'pedidos' ? 'Cuando Jonatan pida un cambio o una anulación sobre una factura ya incorporada va a aparecer acá.' : 'Cuando Jonatan pase una factura a Pre Aprobada, Aprobada u OP DIRECTA va a aparecer acá.'} icono="lista" />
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
