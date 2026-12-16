// pages/facturas/DetalleFactura.jsx
// Una factura: datos, reparto entre obras, pagos, notas de crédito/débito (con el neto), estado y línea de tiempo.

import { useEffect, useState, useCallback } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { Armazon, ChipDecision, Chip, AvisoError, FORMA_TEXTO, fmtMes, ListaCambios } from './componentes'
import { CARD, CLS_LABEL, CLS_CAMPO, CLS_BOTON_PRIMARIO, CLS_BOTON_SECUNDARIO, CargandoPremium, fmtARS, fmtFecha } from '../directorio/utilsDirectorio'
import { obtenerFactura, cambiarEstadoJonatan, agregarNota, cargarMaestros, actualizarObservaciones, pedirAnulacion, retirarPedido, incorporarAutomatico, aplicarAnulacionAutomatica } from '../../lib/facturasDatos'
import { pedidoPendiente } from '../../lib/facturasCambios'
import { accionPorCambioDeEstado, ESTADOS_JONATAN } from '../../lib/facturasNegocio'
import { netoConNotas, sePuedeEditar, armarLineaDeTiempo } from '../../lib/facturasUI'
import { parseMonto } from '../../lib/facturasTexto'

const AVISO_ESTADO = {
  crear_solicitud: 'Al cambiarlo, la factura entra sola al Cash Flow (si no se puede, queda esperando a Santiago).',
  misma_solicitud: 'Ya está esperando a Santiago: es la misma solicitud, no se crea otra.',
  solo_registrar: 'Ya está en el Cash Flow: el cambio de estado solo queda anotado, no vuelve a la bandeja de Santiago.',
  confirmar_anulada: 'Esta factura estaba anulada. Hablalo con Santiago antes de volver a enviarla.',
  avisar_anular: 'Ya está en el Cash Flow: el Cash Flow no se toca; le llega un aviso a Santiago por si quiere anularla.',
  retirar_solicitud: 'Sale de la bandeja de Santiago (todavía no la había aceptado).',
  nada: '',
}

const Dato = ({ label, children }) => (
  <div><p className={CLS_LABEL}>{label}</p><p className="text-sm text-slate-800">{children || '—'}</p></div>
)

export default function DetalleFactura() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [aviso, setAviso] = useState(state?.aviso ?? '')   // resultado de lo que se aplicó solo al guardar
  const [r, setR] = useState(null)
  const [maestros, setMaestros] = useState({ obras: [], rubros: [] })
  const [error, setError] = useState('')
  const [estadoElegido, setEstadoElegido] = useState('')
  const [nota, setNota] = useState({ tipo: 'NC', numero: '', importe: '', fecha: '' })
  const [trabajando, setTrabajando] = useState(false)
  const [obs, setObs] = useState(null)
  const [anulando, setAnulando] = useState(false)
  const [motivoAnulacion, setMotivoAnulacion] = useState('')

  const cargar = useCallback(async () => {
    try {
      const [datos, m] = await Promise.all([obtenerFactura(id), cargarMaestros()])
      setR(datos); setMaestros(m); setEstadoElegido(datos.factura?.estado_jonatan ?? '')
      setObs(datos.factura?.observaciones ?? '')
    } catch (e) { setError(e.message) }
  }, [id])
  useEffect(() => { cargar() }, [cargar])

  if (error) return <Armazon titulo="Factura"><AvisoError>{error}</AvisoError></Armazon>
  if (!r) return <Armazon titulo="Factura"><CargandoPremium /></Armazon>
  if (!r.factura) return <Armazon titulo="Factura"><AvisoError>No se encontró la factura.</AvisoError></Armazon>

  const f = r.factura
  const obra = oid => maestros.obras.find(o => o.id === oid)?.codigo ?? '—'
  const rubro = rid => maestros.rubros.find(x => x.id === rid)?.nombre ?? '—'
  const neto = netoConNotas(f.importe_total, r.notas)
  const accion = accionPorCambioDeEstado({ estadoNuevo: estadoElegido, decision: f.decision, incorporada: f.incorporada })
  const cambiaEstado = estadoElegido !== f.estado_jonatan
  const tiempo = armarLineaDeTiempo(r.eventos)
  const enElCashFlow = f.incorporada && f.decision === 'incorporada'
  const pedidoCambio = pedidoPendiente(r.pedidos, 'cambio')
  const pedidoAnulacion = pedidoPendiente(r.pedidos, 'anulacion')
  const ultimoResuelto = (r.pedidos ?? []).find(x => ['aceptada', 'rechazada'].includes(x.estado))

  const accionar = async fn => {
    setTrabajando(true); setError('')
    try { await fn(); await cargar() } catch (e) { setError(e.message) } finally { setTrabajando(false) }
  }
  const aplicarEstado = () => accionar(async () => {
    await cambiarEstadoJonatan(f.id, estadoElegido)
    const res = await incorporarAutomatico(f.id)
    setAviso(res.aplicado ? 'Listo: la factura ya está en el Cash Flow.' : res.motivo ? `No entró sola al Cash Flow y quedó esperando a Santiago: ${res.motivo}` : '')
  })
  const importeNota = parseMonto(nota.importe)
  const guardarNota = () => accionar(async () => {
    const notaId = await agregarNota(f, { tipo: nota.tipo, numero: nota.numero.trim(), importe: importeNota, fecha: nota.fecha })
    setNota({ tipo: 'NC', numero: '', importe: '', fecha: '' })
    const res = f.incorporada ? await incorporarAutomatico(notaId) : { aplicado: false, motivo: null }
    setAviso(res.aplicado ? 'Listo: la nota ya está aplicada en el Cash Flow.' : res.motivo ? `La nota quedó esperando a Santiago: ${res.motivo}` : 'La nota se guardó: se va a aplicar cuando la factura entre al Cash Flow.')
  })

  return (
    <Armazon titulo={f.proveedor} descripcion={`${f.tipo === 'OP' ? 'Orden de pago directa' : 'Factura'} ${f.numero_factura ?? 's/n'} · ${fmtARS(f.importe_total)}`} icono="lista"
      acciones={<div className="flex gap-2">
        <button className={CLS_BOTON_SECUNDARIO} onClick={() => navigate('/facturas')}>← Volver</button>
        {sePuedeEditar(f) && <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} onClick={() => navigate(`/facturas/${f.id}/editar`)}>Editar</button>}
        {enElCashFlow && <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} onClick={() => navigate(`/facturas/${f.id}/editar`)}>{pedidoCambio ? 'Editar mi pedido' : 'Pedir un cambio'}</button>}
      </div>}>
      <AvisoError>{error}</AvisoError>
      {aviso && <div className={`text-sm rounded-xl px-4 py-3 border ${aviso.startsWith('Listo') ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : 'bg-amber-50 border-amber-100 text-amber-800'}`}>{aviso}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <Chip>{f.estado_jonatan}</Chip><ChipDecision decision={f.decision} />
        {f.decision === 'devuelta' && f.decision_comentario && <span className="text-sm text-rose-700">Santiago dice: «{f.decision_comentario}»</span>}
      </div>

      {enElCashFlow && <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm rounded-xl px-4 py-3">
        Esta factura ya está en el Cash Flow. Los datos de plata (importe, fechas, obras, pagos) no se cambian directo:
        con «Pedir un cambio» se actualizan solos los movimientos del Cash Flow.</div>}

      {pedidoCambio && (
        <div className={`${CARD} p-5 sm:p-6 space-y-3 border-sky-200`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-slate-900 font-bold text-sm">Pedido de cambio pendiente <Chip tono="sky">esperando a Santiago</Chip></h2>
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => accionar(() => retirarPedido(pedidoCambio.id))}>Retirar el pedido</button>
          </div>
          <ListaCambios cambios={pedidoCambio.cambios} />
          <p className="text-xs text-slate-400">Mientras tanto la factura y el Cash Flow siguen como están. Podés editar el pedido y volver a enviarlo: reemplaza a este.</p>
        </div>
      )}
      {pedidoAnulacion && (
        <div className={`${CARD} p-5 sm:p-6 space-y-2 border-sky-200`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-slate-900 font-bold text-sm">Pedido de anulación pendiente <Chip tono="sky">esperando a Santiago</Chip></h2>
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => accionar(() => retirarPedido(pedidoAnulacion.id))}>Retirar el pedido</button>
          </div>
          <p className="text-sm text-slate-700">Motivo: {pedidoAnulacion.motivo}</p>
        </div>
      )}
      {ultimoResuelto && !pedidoCambio && !pedidoAnulacion && (
        <div className={`text-sm rounded-xl px-4 py-3 border ${ultimoResuelto.estado === 'aceptada' ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : 'bg-rose-50 border-rose-100 text-rose-800'}`}>
          Santiago {ultimoResuelto.estado === 'aceptada' ? 'aceptó' : 'rechazó'} tu último pedido ({ultimoResuelto.tipo === 'anulacion' ? 'anulación' : 'cambio'}) el {fmtFecha((ultimoResuelto.resuelta_en ?? '').slice(0, 10))}
          {ultimoResuelto.comentario ? `: «${ultimoResuelto.comentario}»` : '.'}
        </div>
      )}

      <div className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-slate-900 font-bold text-sm mb-4">Datos</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          <Dato label="Fecha de la factura">{f.fecha_factura && fmtFecha(f.fecha_factura)}</Dato>
          <Dato label="Plazo">{f.plazo_texto ?? (f.plazo_dias != null ? `${f.plazo_dias} días` : '')}</Dato>
          <Dato label="Aprobador de obra">{f.aprobador_obra}</Dato>
          <Dato label="Período">{fmtMes(f.periodo)}</Dato>
          <Dato label="Fecha comprometida">{f.fecha_comprometida && fmtFecha(f.fecha_comprometida)}</Dato>
          <Dato label="Fecha de cash flow">{f.fecha_cashflow && fmtFecha(f.fecha_cashflow)}</Dato>
          <Dato label="Estado de pago">{{ programada: 'Programada', parcial: 'Parcialmente pagada', pagada: 'Pagada' }[f.estado_pago]}</Dato>
        </div>
        <div className="mt-4">
          <label className={CLS_LABEL}>Observaciones</label>
          <div className="flex gap-2">
            <input className={CLS_CAMPO} value={obs ?? ''} onChange={e => setObs(e.target.value)} placeholder="Opcional" />
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando || obs === (f.observaciones ?? '')} onClick={() => accionar(() => actualizarObservaciones(f.id, obs))}>Guardar</button>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className={`${CARD} overflow-hidden`}>
          <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-3">Reparto entre obras</h2>
          <table className="w-full text-sm">
            <thead><tr className="border-y border-slate-100 bg-slate-50/60">{['Obra', 'Rubro', 'Período', 'Importe'].map(h => <th key={h} className={`px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {r.obras.map(o => <tr key={o.id} className="border-b border-slate-50"><td className="px-4 py-2.5">{obra(o.obra_id)}</td><td className="px-4 py-2.5 text-slate-600">{rubro(o.rubro_id)}</td><td className="px-4 py-2.5 text-slate-600">{fmtMes(o.periodo)}</td><td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(o.importe)}</td></tr>)}
              {!r.obras.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-amber-600 text-sm">Todavía no tiene obras asignadas.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className={`${CARD} overflow-hidden`}>
          <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-3">Pagos</h2>
          <table className="w-full text-sm">
            <thead><tr className="border-y border-slate-100 bg-slate-50/60">{['Forma', 'Fecha', 'Detalle', 'Importe'].map(h => <th key={h} className={`px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>
              {r.pagos.map(p => <tr key={p.id} className="border-b border-slate-50"><td className="px-4 py-2.5">{FORMA_TEXTO[p.forma]}</td><td className="px-4 py-2.5 text-slate-600">{fmtFecha(p.fecha_pago)}{p.estado === 'pagado' && <span className="ml-2"><Chip tono="emerald">pagado</Chip></span>}</td>
                <td className="px-4 py-2.5 text-slate-500 text-xs">{[p.numero_cheque && `cheque ${p.numero_cheque}`, p.banco, p.fecha_emision && `emitido ${fmtFecha(p.fecha_emision)}`].filter(Boolean).join(' · ')}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(p.importe)}</td></tr>)}
              {!r.pagos.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-amber-600 text-sm">Todavía no tiene pagos cargados.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* Notas de crédito / débito */}
      <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-slate-900 font-bold text-sm">Notas de crédito y débito</h2>
          <p className="text-sm font-semibold text-slate-800">
            {fmtARS(f.importe_total)}{r.notas.filter(n => !['rechazada', 'anulada', 'devuelta'].includes(n.decision)).map(n => ` ${n.tipo === 'ND' ? '+' : '−'} ${n.tipo} ${fmtARS(n.importe_total)}`).join('')}
            {r.notas.length > 0 && <> = <span className="text-teal-700">{fmtARS(neto)}</span> <span className="text-slate-400 font-normal">neto</span></>}
          </p>
        </div>
        {r.notas.length > 0 && (
          <ul className="text-sm divide-y divide-slate-100">
            {r.notas.map(n => (
              <li key={n.id} className="py-2 flex items-center justify-between gap-3 flex-wrap">
                <span>{n.tipo === 'NC' ? 'Nota de crédito' : 'Nota de débito'} {n.numero_factura ?? 's/n'}{n.fecha_factura && ` · ${fmtFecha(n.fecha_factura)}`}</span>
                <span className="flex items-center gap-3"><span className="tabular-nums">{n.tipo === 'ND' ? '+' : '−'} {fmtARS(n.importe_total)}</span><ChipDecision decision={n.decision} /></span>
                {['devuelta', 'rechazada', 'anulada'].includes(n.decision) && n.decision_comentario && <span className="basis-full text-xs text-rose-700">Santiago: «{n.decision_comentario}»</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="grid sm:grid-cols-5 gap-3 items-end">
          <div><label className={CLS_LABEL}>Tipo</label>
            <select className={CLS_CAMPO} value={nota.tipo} onChange={e => setNota({ ...nota, tipo: e.target.value })}><option value="NC">Nota de crédito</option><option value="ND">Nota de débito</option></select></div>
          <div><label className={CLS_LABEL}>Número</label><input className={CLS_CAMPO} value={nota.numero} onChange={e => setNota({ ...nota, numero: e.target.value })} /></div>
          <div><label className={CLS_LABEL}>Importe</label><input className={CLS_CAMPO} inputMode="decimal" value={nota.importe} onChange={e => setNota({ ...nota, importe: e.target.value })} /></div>
          <div><label className={CLS_LABEL}>Fecha (opcional)</label><input type="date" className={CLS_CAMPO} value={nota.fecha} onChange={e => setNota({ ...nota, fecha: e.target.value })} /></div>
          <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !nota.numero.trim() || !(importeNota > 0)} onClick={guardarNota}>Agregar nota</button>
        </div>
        <p className="text-xs text-slate-400">La nota se aplica sola al Cash Flow (la factura tiene que estar ya en el Cash Flow); si la factura está repartida entre obras, se reparte proporcional. Si la nota llega después de que la factura se pagó, queda como crédito a favor con el proveedor.</p>
      </div>

      {/* Estado */}
      <div className={`${CARD} p-5 sm:p-6 space-y-3`}>
        <h2 className="text-slate-900 font-bold text-sm">Estado de la factura</h2>
        <div className="flex items-end gap-3 flex-wrap">
          <div className="w-64"><label className={CLS_LABEL}>Estado</label>
            <select className={CLS_CAMPO} value={estadoElegido} onChange={e => setEstadoElegido(e.target.value)}>{ESTADOS_JONATAN.map(e => <option key={e} value={e}>{e}</option>)}</select></div>
          <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={!cambiaEstado || trabajando} onClick={aplicarEstado}>Cambiar estado</button>
        </div>
        {cambiaEstado && AVISO_ESTADO[accion] && <p className="text-sm text-slate-600">{AVISO_ESTADO[accion]}</p>}
      </div>

      {enElCashFlow && !pedidoAnulacion && (
        <div className={`${CARD} p-5 sm:p-6 space-y-3`}>
          <h2 className="text-slate-900 font-bold text-sm">Anular la factura</h2>
          {!anulando ? (
            <>
              <p className="text-sm text-slate-600">Si la factura no corresponde (duplicada, cargada por error), podés anularla: sale del Cash Flow y del presupuesto.</p>
              <button className={CLS_BOTON_SECUNDARIO} onClick={() => setAnulando(true)}>Anular la factura</button>
            </>
          ) : (
            <div className="space-y-3">
              <label className={CLS_LABEL}>Motivo (obligatorio)</label>
              <input className={CLS_CAMPO} value={motivoAnulacion} onChange={e => setMotivoAnulacion(e.target.value)} placeholder="Ej.: factura duplicada" />
              <div className="flex gap-3">
                <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !motivoAnulacion.trim()}
                  onClick={() => accionar(async () => { const sol = await pedirAnulacion(f.id, motivoAnulacion.trim()); setAnulando(false); setMotivoAnulacion(''); const res = await aplicarAnulacionAutomatica(sol); setAviso(res.aplicado ? 'Listo: la factura quedó anulada y salió del Cash Flow.' : `No se pudo anular sola y quedó como pedido para Santiago: ${res.motivo}`) })}>Anular la factura</button>
                <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setAnulando(false); setMotivoAnulacion('') }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Línea de tiempo */}
      <div className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-slate-900 font-bold text-sm mb-4">Línea de tiempo</h2>
        {tiempo.length === 0 ? <p className="text-sm text-slate-400">Sin movimientos todavía.</p> : (
          <ol className="space-y-3">
            {tiempo.map((t, i) => (
              <li key={i} className="border-l-2 border-teal-200 pl-4">
                <p className="text-sm font-semibold text-slate-800">{t.titulo}</p>
                <p className="text-xs text-slate-400">{new Date(t.cuando).toLocaleString('es-AR')}{t.quien ? ` · ${t.quien}` : ''}</p>
                {t.nota && <p className="text-sm text-slate-600 mt-0.5">{t.nota}</p>}
                {t.detalle.map((c, j) => <p key={j} className="text-xs text-slate-500 mt-0.5">{c.campo}: <span className="line-through">{String(c.antes ?? '—')}</span> → <b>{String(c.despues ?? '—')}</b></p>)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </Armazon>
  )
}
