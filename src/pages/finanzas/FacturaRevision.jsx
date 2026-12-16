// pages/finanzas/FacturaRevision.jsx
// Revisión de una factura antes de aceptarla: datos, qué movimientos se van a crear en el Cash Flow, impacto en el
// presupuesto, duplicados y línea de tiempo. Botones: Aceptar · Devolver (con comentario) · Rechazar.
// Solo Santiago. Aceptar corre sql/facturas_etapa1.sql → aprobar_factura(): todo o nada.

import { useEffect, useMemo, useState, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import SidebarFinanzas, { CLASE_SIDEBAR } from './components/SidebarFinanzas'
import { CARD, TONOS, Icono, ICONOS, CargandoPremium, CLS_LABEL, CLS_CAMPO, CLS_BOTON_PRIMARIO, CLS_BOTON_SECUNDARIO, fmtARS, fmtFecha } from '../directorio/utilsDirectorio'
import {
  obtenerFactura, cargarMaestros, nombresDeUsuarios, cuentaGalicia, datosDeImpacto, buscarCoincidentes, movimientosDeFactura,
  aprobarFactura, resolverFactura, movimientosVivosDeFactura, aceptarCambio, aceptarAnulacion, rechazarCambio, anularFactura,
  aprobarNota, notasDeMovimientos, creditosAFavor,
} from '../../lib/facturasDatos'
import { efectoDeNota, repartirNota, movimientoUnico, creditosDelProveedor, totalCreditos } from '../../lib/facturasNotas'
import { estadoComoPropuesta, diferencias, movimientosDePropuesta, compararMovimientos, paraLaBase, hayPagosEjecutados } from '../../lib/facturasCambios'
import { generarMovimientos, validarFactura } from '../../lib/facturasNegocio'
import { impactoPresupuesto, resumenMovimientos } from '../../lib/facturasRevision'
import { netoConNotas, clasificarCoincidencias, armarLineaDeTiempo } from '../../lib/facturasUI'
import { Chip, ChipDecision, FORMA_TEXTO, fmtMes, ListaCambios } from '../facturas/componentes'

const Dato = ({ label, children }) => (
  <div><p className={CLS_LABEL}>{label}</p><p className="text-sm text-slate-800">{children || '—'}</p></div>
)

export default function FacturaRevision() {
  const { id } = useParams()
  const { user, perfil } = useAuth()
  const navigate = useNavigate()
  const [r, setR] = useState(null)
  const [maestros, setMaestros] = useState({ obras: [], rubros: [] })
  const [nombres, setNombres] = useState({})
  const [cuentaId, setCuentaId] = useState(null)
  const [impacto, setImpacto] = useState(null)
  const [coincidencias, setCoincidencias] = useState({ exactas: [], probables: [] })
  const [creados, setCreados] = useState([])
  const [vivos, setVivos] = useState([])
  const [error, setError] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [confirmoDuplicado, setConfirmoDuplicado] = useState(false)
  const [accion, setAccion] = useState(null)        // 'devuelta' | 'rechazada' mientras se escribe el comentario
  const [comentario, setComentario] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [hecho, setHecho] = useState('')
  const [creditos, setCreditos] = useState([])

  const cargar = useCallback(async () => {
    try {
      const [datos, m, n, cta] = await Promise.all([obtenerFactura(id), cargarMaestros(), nombresDeUsuarios(), cuentaGalicia()])
      setR(datos); setMaestros(m); setNombres(n); setCuentaId(cta)
      if (!datos.factura) return
      const f = datos.factura
      const [imp, coin, movs, vivosAhora] = await Promise.all([
        datosDeImpacto(datos.obras.map(o => o.obra_id)),
        f.incorporada ? { exactas: [], probables: [] } : buscarCoincidentes(f.numero_factura, f.importe_total, f.id)
          .then(c => clasificarCoincidencias(c, { proveedor: f.proveedor, numero: f.numero_factura, monto: Number(f.importe_total) })),
        f.incorporada ? movimientosDeFactura(id) : [],
        f.incorporada ? movimientosVivosDeFactura(id) : [],
      ])
      setImpacto(imp); setCoincidencias(coin); setCreados(movs); setVivos(vivosAhora)
      creditosAFavor().then(setCreditos).catch(() => {})
    } catch (e) { setError(e.message) }
  }, [id])
  useEffect(() => { cargar() }, [cargar])

  const f = r?.factura
  const obra = oid => maestros.obras.find(o => o.id === oid)?.codigo ?? '—'
  const rubro = rid => maestros.rubros.find(x => x.id === rid)?.nombre ?? '—'

  // Lo que se va a crear en el Cash Flow (vista previa; la base lo vuelve a controlar al aceptar).
  const vista = useMemo(() => {
    if (!r?.factura) return { errores: [], movimientos: [] }
    const errores = validarFactura(r.factura, r.obras, r.pagos)
    if (errores.length) return { errores, movimientos: [] }
    try { return { errores: [], movimientos: generarMovimientos(r.factura, r.obras, r.pagos, { cuentaId: cuentaId ?? 'x', userId: user?.id ?? 'x' }) } }
    catch (e) { return { errores: [e.message], movimientos: [] } }
  }, [r, cuentaId, user])
  const resumen = resumenMovimientos(vista.movimientos)
  const filasImpacto = useMemo(() => (r && impacto
    ? impactoPresupuesto(r.obras, impacto.presupuestos, impacto.facturados, r.factura?.id) : []), [r, impacto])
  const duplicadoPendiente = (coincidencias.exactas.length > 0 || coincidencias.probables.length > 0) && !confirmoDuplicado
  const tiempo = r ? armarLineaDeTiempo(r.eventos) : []

  if (error && !r) return <Pagina perfil={perfil}><Aviso>{error}</Aviso></Pagina>
  if (!r || !impacto) return <Pagina perfil={perfil}><CargandoPremium texto="Cargando la factura…" /></Pagina>
  if (!f) return <Pagina perfil={perfil}><Aviso>No se encontró la factura.</Aviso></Pagina>

  if (['NC', 'ND'].includes(f.tipo)) return <Pagina perfil={perfil}><NotaRevision f={f} r={r} nombres={nombres} onRecargar={cargar} /></Pagina>

  const esperando = f.decision === 'pendiente_santiago'
  const creditosProv = creditosDelProveedor(creditos, f.proveedor)
  const neto = netoConNotas(f.importe_total, r.notas)

  const aceptar = async () => {
    setTrabajando(true); setError('')
    try {
      const n = await aprobarFactura(f.id, cuentaId, vista.movimientos)
      setConfirmando(false); setHecho(`Listo: se crearon ${n} movimiento${n === 1 ? '' : 's'} en el Cash Flow.`)
      await cargar()
    } catch (e) { setError(e.message); setConfirmando(false) } finally { setTrabajando(false) }
  }
  const decidir = async () => {
    setTrabajando(true); setError('')
    try {
      await resolverFactura(f.id, accion, comentario.trim())
      setHecho(accion === 'devuelta' ? 'La factura volvió a Jonatan con tu comentario.' : 'La factura quedó rechazada.')
      setAccion(null); setComentario(''); await cargar()
    } catch (e) { setError(e.message) } finally { setTrabajando(false) }
  }

  return (
    <Pagina perfil={perfil}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-4">
          <span className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${TONOS.teal}`}><Icono {...ICONOS.lista} className="w-6 h-6" /></span>
          <div>
            <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">{f.proveedor}</h1>
            <p className="text-slate-400 text-sm mt-0.5">{f.tipo === 'OP' ? 'Orden de pago directa' : 'Factura'} {f.numero_factura ?? 's/n'} · {fmtARS(neto)}{neto !== Number(f.importe_total) && ` (neto de ${fmtARS(f.importe_total)})`}</p>
            <div className="flex items-center gap-2 mt-2"><Chip>{f.estado_jonatan}</Chip><ChipDecision decision={f.decision} /></div>
          </div>
        </div>
        <button className={CLS_BOTON_SECUNDARIO} onClick={() => navigate('/finanzas/facturas')}>← Volver a la bandeja</button>
      </div>

      {hecho && <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm rounded-xl px-4 py-3">{hecho}</div>}
      <Aviso>{error}</Aviso>
      {f.decision === 'devuelta' && f.decision_comentario && <div className="bg-rose-50 border border-rose-100 text-rose-800 text-sm rounded-xl px-4 py-3">Devuelta por vos: «{f.decision_comentario}»</div>}

      {/* Pedidos de Jonatan sobre una factura que ya está en el Cash Flow */}
      {f.incorporada && (r.pedidos ?? []).filter(x => x.estado === 'pendiente').map(pd => (
        <PedidoDeJonatan key={pd.id} pedido={pd} f={f} r={r} vivos={vivos} obra={obra} rubro={rubro} onListo={async msg => { setHecho(msg); setError(''); await cargar() }} onError={setError} />
      ))}

      {/* Crédito a favor del proveedor (NC que llegó después de un pago) */}
      {esperando && creditosProv.length > 0 && (
        <div className="bg-sky-50 border border-sky-100 text-sky-900 text-sm rounded-xl px-4 py-3">
          <p className="font-semibold">Este proveedor tiene {fmtARS(totalCreditos(creditosProv))} de crédito a favor.</p>
          <p className="text-[13px] mt-0.5">{creditosProv.map(c => `NC ${c.numero_nota ?? 's/n'} de la factura ${c.factura_numero ?? 's/n'} (${fmtARS(c.importe)})`).join(' · ')}. Podés descontarlo al pagar esta factura; después lo marcás como aplicado en la bandeja.</p>
        </div>
      )}

      {/* Duplicados */}
      {esperando && (coincidencias.exactas.length > 0 || coincidencias.probables.length > 0) && (
        <div className={`${coincidencias.exactas.length ? 'bg-red-50 border-red-100 text-red-800' : 'bg-amber-50 border-amber-100 text-amber-900'} border rounded-xl px-4 py-3 text-sm space-y-1.5`}>
          <p className="font-semibold">{coincidencias.exactas.length ? 'Ojo: esta factura parece ya estar cargada.' : 'Hay facturas parecidas. Revisá que no sea la misma.'}</p>
          <ul className="text-[13px]">
            {[...coincidencias.exactas, ...coincidencias.probables].map((c, i) => (
              <li key={i}>{c.proveedor} · {c.numero_factura ?? 's/n'} · {fmtARS(c.monto)} · {c.origen === 'cash_flow' ? `ya está en el Cash Flow${c.fecha_pago ? ` (pago ${fmtFecha(c.fecha_pago)})` : ''}` : 'cargada en el módulo de Jonatan'}</li>
            ))}
          </ul>
          <label className="flex items-center gap-2"><input type="checkbox" checked={confirmoDuplicado} onChange={e => setConfirmoDuplicado(e.target.checked)} />Confirmo que no está duplicada</label>
        </div>
      )}

      <div className="grid xl:grid-cols-3 gap-6">
        {/* Datos */}
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <h2 className="text-slate-900 font-bold text-sm">Datos de la factura</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Dato label="Cargó">{nombres[f.ingreso_por]}</Dato>
            <Dato label="Recibida">{f.decision_en && fmtFecha(f.decision_en.slice(0, 10))}</Dato>
            <Dato label="Fecha de la factura">{f.fecha_factura && fmtFecha(f.fecha_factura)}</Dato>
            <Dato label="Plazo">{f.plazo_texto ?? (f.plazo_dias != null ? `${f.plazo_dias} días` : '')}</Dato>
            <Dato label="Aprobador de obra">{f.aprobador_obra}</Dato>
            <Dato label="Período">{fmtMes(f.periodo)}</Dato>
            <Dato label="Fecha comprometida">{f.fecha_comprometida && fmtFecha(f.fecha_comprometida)}</Dato>
            <Dato label="Fecha de cash flow">{f.fecha_cashflow && fmtFecha(f.fecha_cashflow)}</Dato>
          </div>
          {f.observaciones && <Dato label="Observaciones">{f.observaciones}</Dato>}
          {r.notas.length > 0 && (
            <div>
              <p className={CLS_LABEL}>Notas de crédito / débito</p>
              <ul className="text-sm space-y-1">
                {r.notas.map(n => <li key={n.id} className="flex justify-between gap-2"><span>{n.tipo} {n.numero_factura ?? 's/n'}</span><span className="tabular-nums">{n.tipo === 'ND' ? '+' : '−'} {fmtARS(n.importe_total)} <ChipDecision decision={n.decision} /></span></li>)}
              </ul>
              {esperando && <p className="text-xs text-amber-700 mt-1">Las notas todavía no cambian lo que se crea en el Cash Flow: se incorporan en una próxima etapa.</p>}
            </div>
          )}
        </div>

        {/* Qué se crea / qué se creó */}
        <div className={`${CARD} overflow-hidden xl:col-span-2`}>
          <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-1">{f.incorporada ? 'Movimientos creados en el Cash Flow' : 'Se van a crear en el Cash Flow'}</h2>
          {!f.incorporada && (
            <p className="px-5 pb-3 text-xs text-slate-400">
              {vista.errores.length ? '' : `${resumen.cantidad} movimiento${resumen.cantidad === 1 ? '' : 's'} proyectado${resumen.cantidad === 1 ? '' : 's'} por ${fmtARS(resumen.total)}. Salen del banco: ${resumen.porFecha.map(x => `${fmtFecha(x.fecha)} ${fmtARS(x.total)}`).join(' · ')}.`}
            </p>
          )}
          {vista.errores.length > 0 && !f.incorporada && <div className="mx-5 mb-4"><Aviso>La factura está incompleta: {vista.errores.join(' ')} Devolvésela a Jonatan para que la complete.</Aviso></div>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-slate-100 bg-slate-50/60">
                {['Fecha pago', 'Obra', 'Rubro', 'Período', 'Forma', 'Importe'].map(h => <th key={h} className={`px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {(f.incorporada ? creados : vista.movimientos).map((m, i) => (
                  <tr key={m.id ?? i} className="border-b border-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">{fmtFecha(m.fecha_pago)}</td><td className="px-4 py-2.5">{obra(m.obra_id)}</td><td className="px-4 py-2.5 text-slate-600">{rubro(m.rubro_id)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{fmtMes(m.periodo)}</td><td className="px-4 py-2.5 text-slate-600">{FORMA_TEXTO[m.forma_pago]}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(m.monto_bruto)}{m.estado_proyeccion === 'no_cumple' && <span className="ml-2"><Chip tono="rose">anulado</Chip></span>}</td>
                  </tr>
                ))}
                {!(f.incorporada ? creados : vista.movimientos).length && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400 text-sm">Sin movimientos.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Impacto en el presupuesto */}
      <div className={`${CARD} overflow-hidden`}>
        <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-3">Impacto en el presupuesto{f.incorporada && <span className="text-slate-400 font-normal"> (ya incluye esta factura)</span>}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-slate-100 bg-slate-50/60">
              {['Obra', 'Rubro', 'Período', 'Presupuestado', 'Ya facturado', 'Esta factura', 'Quedan'].map(h => <th key={h} className={`px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${['Obra', 'Rubro', 'Período'].includes(h) ? 'text-left' : 'text-right'}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {filasImpacto.map((x, i) => (
                <tr key={i} className="border-b border-slate-50">
                  <td className="px-4 py-2.5">{obra(x.obra_id)}</td><td className="px-4 py-2.5 text-slate-600">{rubro(x.rubro_id)}</td><td className="px-4 py-2.5 text-slate-600">{fmtMes(x.periodo)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{x.estado === 'sin_presupuesto' ? <span className="text-amber-700">sin presupuesto</span> : fmtARS(x.presupuestado)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(x.facturado)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(x.esta)}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums font-semibold ${x.estado === 'se_pasa' ? 'text-rose-600' : x.estado === 'sin_presupuesto' ? 'text-slate-400' : 'text-emerald-600'}`}>
                    {x.estado === 'sin_presupuesto' ? '—' : x.estado === 'se_pasa' ? `se pasa ${fmtARS(-x.quedan)}` : fmtARS(x.quedan)}
                  </td>
                </tr>
              ))}
              {!filasImpacto.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400 text-sm">La factura no tiene obras asignadas.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* Decisión */}
      {esperando && (
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <h2 className="text-slate-900 font-bold text-sm">Tu decisión</h2>
          {!accion && !confirmando && (
            <div className="flex flex-wrap gap-3">
              <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || vista.errores.length > 0 || duplicadoPendiente || !cuentaId}
                onClick={() => setConfirmando(true)}>Aceptar y crear en el Cash Flow</button>
              <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => setAccion('devuelta')}>Devolver a Jonatan</button>
              <button className={`${CLS_BOTON_SECUNDARIO} !text-rose-600`} disabled={trabajando} onClick={() => setAccion('rechazada')}>Rechazar</button>
            </div>
          )}
          {!cuentaId && <p className="text-sm text-amber-700">No se encontró la cuenta Galicia: no se puede aceptar.</p>}
          {duplicadoPendiente && <p className="text-sm text-amber-700">Marcá «Confirmo que no está duplicada» para poder aceptarla.</p>}
          {confirmando && (
            <div className="bg-teal-50 border border-teal-100 rounded-xl px-4 py-4 space-y-3">
              <p className="text-sm text-teal-900">Se van a crear <b>{resumen.cantidad}</b> movimiento{resumen.cantidad === 1 ? '' : 's'} proyectado{resumen.cantidad === 1 ? '' : 's'} por <b>{fmtARS(resumen.total)}</b> en el Cash Flow. ¿Confirmás?</p>
              <div className="flex gap-3">
                <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando} onClick={aceptar}>{trabajando ? 'Creando…' : 'Sí, aceptar'}</button>
                <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => setConfirmando(false)}>Cancelar</button>
              </div>
            </div>
          )}
          {accion && (
            <div className="space-y-3">
              <label className={CLS_LABEL}>{accion === 'devuelta' ? 'Comentario para Jonatan (qué tiene que corregir)' : 'Motivo del rechazo'}</label>
              <input className={CLS_CAMPO} value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Obligatorio" />
              <div className="flex gap-3">
                <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !comentario.trim()} onClick={decidir}>{accion === 'devuelta' ? 'Devolver' : 'Rechazar'}</button>
                <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setAccion(null); setComentario('') }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
      {f.incorporada && <AnularDirecto f={f} esNota={false} onListo={async msg => { setHecho(msg); setError(''); await cargar() }} onError={setError} />}

      {/* Línea de tiempo */}
      <div className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-slate-900 font-bold text-sm mb-4">Historial de la factura</h2>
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
    </Pagina>
  )
}

function Pagina({ perfil, children }) {
  return (
    <div className={`min-h-screen ${CLASE_SIDEBAR}`} style={{ backgroundColor: '#f0f7fa' }}>
      <SidebarFinanzas perfil={perfil} activo="facturasAprobar" />
      <main className="px-5 sm:px-8 py-8 lg:py-10 max-w-[1600px] space-y-6">{children}</main>
    </div>
  )
}
const Aviso = ({ children }) => children ? <div className="bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl px-4 py-3">{children}</div> : null

// ── Pedidos de Jonatan (etapa 4) ────────────────────────────────────────────────────────────────

function PedidoDeJonatan({ pedido, f, r, vivos, obra, rubro, onListo, onError }) {
  const [paso, setPaso] = useState(null)           // 'aceptar' | 'rechazar'
  const [comentario, setComentario] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const esAnulacion = pedido.tipo === 'anulacion'

  const calculo = useMemo(() => {
    if (esAnulacion) return null
    try {
      const dif = diferencias(estadoComoPropuesta(f, r.obras, r.pagos), pedido.propuesta)
      const nuevos = movimientosDePropuesta(pedido.propuesta)
      return { dif, nuevos, comp: compararMovimientos(vivos, nuevos) }
    } catch (e) { return { error: e.message } }
  }, [esAnulacion, f, r, pedido, vivos])

  const yaPagado = hayPagosEjecutados(vivos)
  const sinCambios = calculo?.dif && !calculo.dif.hay
  const textoObra = o => `${obra(o.obra_id)} · ${rubro(o.rubro_id)} · ${fmtMes(o.periodo)} · ${fmtARS(o.importe)}`
  const textoPago = p => `${FORMA_TEXTO[p.forma] ?? p.forma} · ${fmtFecha(p.fecha_pago)} · ${fmtARS(p.importe)}`
  const etiqueta = { nueva: 'Nueva', quitada: 'Se quita', cambiada: 'Cambia' }
  const tono = { nueva: 'emerald', quitada: 'rose', cambiada: 'amber', nuevo: 'emerald', se_quita: 'rose', cambia: 'amber' }

  const correr = async (fn, msg) => {
    setTrabajando(true); onError('')
    try { await fn(); await onListo(msg) } catch (e) { onError(e.message) } finally { setTrabajando(false); setPaso(null); setComentario('') }
  }
  const aceptar = () => esAnulacion
    ? correr(() => aceptarAnulacion(pedido.id, comentario), 'Listo: la factura quedó anulada y sus movimientos salieron del Cash Flow.')
    : correr(() => aceptarCambio(pedido.id, paraLaBase(calculo.nuevos), comentario), 'Listo: se aplicó el cambio y se actualizaron los movimientos del Cash Flow.')
  const rechazar = () => correr(() => rechazarCambio(pedido.id, comentario.trim()), 'El pedido quedó rechazado. Jonatan ve tu motivo.')

  const filasCF = calculo?.comp?.filter(x => x.estado !== 'igual') ?? []
  const iguales = calculo?.comp?.filter(x => x.estado === 'igual').length ?? 0

  return (
    <div className={`${CARD} p-5 sm:p-6 space-y-4 border-sky-200`}>
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="text-slate-900 font-bold text-sm">{esAnulacion ? 'Jonatan pide anular esta factura' : 'Jonatan pide un cambio en esta factura'}</h2>
        <Chip tono="sky">esperando tu decisión</Chip>
        <span className="text-xs text-slate-400">pedido el {fmtFecha((pedido.pedida_en ?? '').slice(0, 10))}</span>
      </div>

      {esAnulacion && <p className="text-sm text-slate-700">Motivo: <b>{pedido.motivo}</b>. Si aceptás, los movimientos pasan a «no se cumple» (no se borran) y la factura sale del presupuesto.</p>}

      {calculo?.error && <div className="bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl px-4 py-3">El pedido no se puede aplicar: {calculo.error}</div>}

      {calculo?.dif && (
        <div className="space-y-4">
          {sinCambios && <p className="text-sm text-amber-700">Este pedido ya coincide con lo que está vigente: no hay nada para aplicar. Podés rechazarlo para cerrarlo.</p>}
          {calculo.dif.campos.length > 0 && (
            <div><p className={CLS_LABEL}>Datos de la factura</p>
              <ListaCambios cambios={calculo.dif.campos.map(c => ({ campo: c.etiqueta, antes: c.antes, despues: c.despues }))} /></div>
          )}
          {(calculo.dif.obras.length > 0 || calculo.dif.pagos.length > 0) && (
            <div className="space-y-1.5"><p className={CLS_LABEL}>Obras y pagos</p>
              {calculo.dif.obras.map(x => (
                <p key={x.id} className="text-sm text-slate-700"><Chip tono={tono[x.tipo]}>{etiqueta[x.tipo]}</Chip>{' '}Obra:{' '}
                  {x.tipo === 'cambiada' ? <><span className="text-slate-400 line-through">{textoObra(x.antes)}</span> → <b>{textoObra(x.despues)}</b></> : <b>{textoObra(x.despues ?? x.antes)}</b>}</p>
              ))}
              {calculo.dif.pagos.map(x => (
                <p key={x.id} className="text-sm text-slate-700"><Chip tono={tono[x.tipo]}>{etiqueta[x.tipo]}</Chip>{' '}Pago:{' '}
                  {x.tipo === 'cambiada' ? <><span className="text-slate-400 line-through">{textoPago(x.antes)}</span> → <b>{textoPago(x.despues)}</b></> : <b>{textoPago(x.despues ?? x.antes)}</b>}</p>
              ))}
            </div>
          )}
          <div>
            <p className={CLS_LABEL}>Qué pasa en el Cash Flow</p>
            {filasCF.length === 0 ? <p className="text-sm text-slate-500">Ningún movimiento cambia.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="border-y border-slate-100 bg-slate-50/60">{['', 'Movimiento', 'Fecha de pago', 'Importe'].map((h, i) => <th key={i} className={`px-3 py-2 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
                <tbody>
                  {filasCF.map((x, i) => {
                    const d = x.despues ?? x.antes
                    return (
                      <tr key={i} className="border-b border-slate-50">
                        <td className="px-3 py-2"><Chip tono={tono[x.estado]}>{x.estado === 'nuevo' ? 'Nuevo' : x.estado === 'se_quita' ? 'Se quita' : 'Cambia'}</Chip></td>
                        <td className="px-3 py-2">{obra(d.obra_id)} · {fmtMes(d.periodo)} · {FORMA_TEXTO[d.forma] ?? d.forma}
                          {x.estado === 'cambia' && x.antes.obra_id !== x.despues.obra_id && <span className="text-slate-400"> (antes obra {obra(x.antes.obra_id)})</span>}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{x.estado === 'cambia' && x.antes.fecha_pago !== x.despues.fecha_pago
                          ? <><span className="text-slate-400 line-through">{fmtFecha(x.antes.fecha_pago)}</span> → <b>{fmtFecha(x.despues.fecha_pago)}</b></> : fmtFecha(d.fecha_pago)}</td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{x.estado === 'cambia' && x.antes.monto !== x.despues.monto
                          ? <><span className="text-slate-400 line-through">{fmtARS(x.antes.monto)}</span> → <b>{fmtARS(x.despues.monto)}</b></> : fmtARS(d.monto)}</td>
                      </tr>
                    )
                  })}
                </tbody></table></div>
            )}
            {iguales > 0 && <p className="text-xs text-slate-400 mt-1">{iguales} movimiento{iguales === 1 ? '' : 's'} más sin cambios.</p>}
            {filasCF.some(x => x.estado === 'cambia' && x.antes.fecha_pago !== x.despues.fecha_pago) && <p className="text-xs text-slate-400 mt-1">Los que cambian de fecha quedan marcados «reprogramado» con la fecha original, igual que cuando los movés a mano.</p>}
          </div>
        </div>
      )}

      {yaPagado && <div className="bg-amber-50 border border-amber-100 text-amber-900 text-sm rounded-xl px-4 py-3">Esta factura ya tiene pagos ejecutados: {esAnulacion ? 'no se puede anular desde acá' : 'el cambio no se puede aplicar desde acá'}. Resolvelo a mano en el Cash Flow y rechazá el pedido.</div>}

      {!paso && (
        <div className="flex flex-wrap gap-3">
          <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || yaPagado || Boolean(calculo?.error) || sinCambios} onClick={() => setPaso('aceptar')}>{esAnulacion ? 'Anular la factura' : 'Aceptar el cambio'}</button>
          <button className={`${CLS_BOTON_SECUNDARIO} !text-rose-600`} disabled={trabajando} onClick={() => setPaso('rechazar')}>Rechazar el pedido</button>
        </div>
      )}
      {paso === 'aceptar' && (
        <div className="bg-teal-50 border border-teal-100 rounded-xl px-4 py-4 space-y-3">
          <p className="text-sm text-teal-900">{esAnulacion
            ? `Se anulan los ${vivos.length} movimientos de esta factura en el Cash Flow. ¿Confirmás?`
            : `Se actualiza la factura y ${filasCF.length} movimiento${filasCF.length === 1 ? '' : 's'} del Cash Flow. ¿Confirmás?`}</p>
          <input className={CLS_CAMPO} value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Comentario para Jonatan (opcional)" />
          <div className="flex gap-3">
            <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando} onClick={aceptar}>{trabajando ? 'Aplicando…' : 'Sí, confirmar'}</button>
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setPaso(null); setComentario('') }}>Cancelar</button>
          </div>
        </div>
      )}
      {paso === 'rechazar' && (
        <div className="space-y-3">
          <label className={CLS_LABEL}>Motivo del rechazo (se lo ve Jonatan)</label>
          <input className={CLS_CAMPO} value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Obligatorio" />
          <div className="flex gap-3">
            <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !comentario.trim()} onClick={rechazar}>Rechazar</button>
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setPaso(null); setComentario('') }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}

// Santiago anula una factura ya incorporada sin esperar un pedido (por ejemplo, si fue cargada por error).
function AnularDirecto({ f, esNota = false, onListo, onError }) {
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const anular = async () => {
    setTrabajando(true); onError('')
    try { await anularFactura(f.id, motivo.trim()); await onListo(esNota ? 'Listo: la nota quedó anulada y el movimiento volvió a su importe anterior.' : 'Listo: la factura quedó anulada y sus movimientos salieron del Cash Flow.') }
    catch (e) { onError(e.message) } finally { setTrabajando(false) }
  }
  return (
    <div className={`${CARD} p-5 sm:p-6 space-y-3`}>
      <h2 className="text-slate-900 font-bold text-sm">{esNota ? 'Nota aplicada al Cash Flow' : 'Factura incorporada al Cash Flow'}</h2>
      {!abierto ? (
        <>
          <p className="text-sm text-slate-600">{esNota ? 'Si la nota no corresponde, podés anularla: el movimiento vuelve a su importe anterior.' : 'Jonatan puede pedirte cambios y anulaciones desde su pantalla: te llegan acá arriba. Si la factura no corresponde, también podés anularla directo.'}</p>
          <button className={`${CLS_BOTON_SECUNDARIO} !text-rose-600`} onClick={() => setAbierto(true)}>{esNota ? 'Anular la nota…' : 'Anular la factura…'}</button>
        </>
      ) : (
        <div className="space-y-3">
          <label className={CLS_LABEL}>Motivo de la anulación (obligatorio)</label>
          <input className={CLS_CAMPO} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej.: factura duplicada" />
          <p className="text-xs text-slate-400">{esNota ? 'La nota sale del movimiento. Si era un crédito a favor ya aplicado, no se puede anular desde acá.' : 'Los movimientos pasan a «no se cumple» (no se borran) y la factura sale del presupuesto. No se puede si algún pago ya se ejecutó.'}</p>
          <div className="flex gap-3">
            <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#be123c' }} disabled={trabajando || !motivo.trim()} onClick={anular}>{trabajando ? 'Anulando…' : esNota ? 'Anular la nota' : 'Anular la factura'}</button>
            <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setAbierto(false); setMotivo('') }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Notas de crédito / débito (etapa 5) ─────────────────────────────────────────────────────────

function NotaRevision({ f, r, nombres, onRecargar }) {
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)           // { orig, vivos, notasMov, obras, rubros }
  const [elegido, setElegido] = useState(null)       // id del movimiento al que se aplica, o 'reparto' (proporcional entre todos)
  const [paso, setPaso] = useState(null)             // 'aceptar' | 'devuelta' | 'rechazada'
  const [comentario, setComentario] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const [orig, m] = await Promise.all([obtenerFactura(f.factura_original_id), cargarMaestros()])
        const vivos = orig.factura?.incorporada ? await movimientosVivosDeFactura(f.factura_original_id) : []
        const notasMov = await notasDeMovimientos(vivos.map(x => x.id))
        if (!vivo) return
        setDatos({ orig, vivos, notasMov, obras: m.obras, rubros: m.rubros })
        // Si la nota ya fue aceptada, el movimiento elegido es el que quedó guardado; si no, el único que hay, o el reparto proporcional si son varios.
        const aplicada = notasMov.find(n => n.factura_nota_id === f.id)
        setElegido(aplicada?.movimiento_id ?? movimientoUnico(vivos).unico?.id ?? (vivos.length > 1 ? 'reparto' : null))
      } catch (e) { if (vivo) setError(e.message) }
    })()
    return () => { vivo = false }
  }, [f.id, f.factura_original_id, f.decision])

  if (error && !datos) return <Aviso>{error}</Aviso>
  if (!datos) return <CargandoPremium texto="Cargando la nota…" />

  const { orig, vivos, notasMov, obras, rubros } = datos
  const original = orig.factura
  const obra = oid => obras.find(o => o.id === oid)?.codigo ?? '—'
  const rubro = rid => rubros.find(x => x.id === rid)?.nombre ?? '—'
  const esNC = f.tipo === 'NC'
  const esperando = f.decision === 'pendiente_santiago'
  const origenListo = Boolean(original?.incorporada)
  const previas = mid => notasMov.filter(n => n.movimiento_id === mid && n.factura_nota_id !== f.id)
  const movElegido = vivos.find(x => x.id === elegido) ?? null
  const repartiendo = elegido === 'reparto' && vivos.length > 1
  const notasPorMov = Object.fromEntries(vivos.map(x => [x.id, previas(x.id)]))
  const efecto = esperando && origenListo
    ? (repartiendo ? repartirNota({ tipo: f.tipo, importe_total: f.importe_total }, vivos, notasPorMov)
                   : efectoDeNota({ tipo: f.tipo, importe_total: f.importe_total }, movElegido, movElegido ? previas(movElegido.id) : []))
    : null
  const aplicadas = notasMov.filter(n => n.factura_nota_id === f.id)   // una fila por movimiento si se repartió
  const aplicadaEn = aplicadas[0]
  const tiempo = armarLineaDeTiempo(r.eventos)

  const correr = async (fn, msg) => {
    setTrabajando(true); setError('')
    try { await fn(); setHecho(msg); setPaso(null); setComentario(''); await onRecargar() }
    catch (e) { setError(e.message) } finally { setTrabajando(false) }
  }
  const aceptar = () => correr(() => aprobarNota(f.id, repartiendo ? null : elegido),
    efecto?.creditoAFavor && !efecto?.afectaCaja ? 'Listo: la nota quedó como crédito a favor del proveedor (la caja no cambia).' : 'Listo: la nota se aplicó a la factura y ya cuenta en el Cash Flow y el presupuesto.')
  const decidir = () => correr(() => resolverFactura(f.id, paso, comentario.trim()),
    paso === 'devuelta' ? 'La nota volvió a Jonatan con tu comentario.' : 'La nota quedó rechazada.')

  return (
    <>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-4">
          <span className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${TONOS.teal}`}><Icono {...ICONOS.lista} className="w-6 h-6" /></span>
          <div>
            <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">{esNC ? 'Nota de crédito' : 'Nota de débito'} {f.numero_factura ?? 's/n'}</h1>
            <p className="text-slate-400 text-sm mt-0.5">{f.proveedor} · {esNC ? '−' : '+'} {fmtARS(f.importe_total)} · cargada por {nombres[f.ingreso_por] ?? 'Jonatan'}</p>
            <div className="flex items-center gap-2 mt-2"><ChipDecision decision={f.decision} />{aplicadaEn && aplicadaEn.afecta_caja === false && <Chip tono="sky">crédito a favor{aplicadaEn.aplicada_en ? ' · aplicado' : ''}</Chip>}</div>
          </div>
        </div>
        <button className={CLS_BOTON_SECUNDARIO} onClick={() => navigate('/finanzas/facturas')}>← Volver a la bandeja</button>
      </div>

      {hecho && <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm rounded-xl px-4 py-3">{hecho}</div>}
      <Aviso>{error}</Aviso>
      {f.decision === 'devuelta' && f.decision_comentario && <div className="bg-rose-50 border border-rose-100 text-rose-800 text-sm rounded-xl px-4 py-3">Devuelta por vos: «{f.decision_comentario}»</div>}

      <div className="grid xl:grid-cols-3 gap-6">
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <h2 className="text-slate-900 font-bold text-sm">Factura original</h2>
          {original ? (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Dato label="Proveedor">{original.proveedor}</Dato>
                <Dato label="Número">{original.numero_factura}</Dato>
                <Dato label="Importe">{fmtARS(original.importe_total)}</Dato>
                <Dato label="En el Cash Flow">{origenListo ? 'Sí' : 'Todavía no'}</Dato>
              </div>
              <button className={CLS_BOTON_SECUNDARIO} onClick={() => navigate(`/finanzas/facturas/${original.id}`)}>Ver la factura →</button>
            </>
          ) : <p className="text-sm text-slate-500">No se encontró la factura original.</p>}
          {f.fecha_factura && <Dato label="Fecha de la nota">{fmtFecha(f.fecha_factura)}</Dato>}
        </div>

        <div className={`${CARD} overflow-hidden xl:col-span-2`}>
          <h2 className="text-slate-900 font-bold text-sm px-5 pt-5 pb-1">{aplicadas.length > 1 ? 'A qué movimientos se aplicó' : aplicadaEn ? 'A qué movimiento se aplicó' : 'A qué movimiento se aplica'}</h2>
          <p className="px-5 pb-3 text-xs text-slate-400">{vivos.length > 1 && !aplicadaEn ? 'Esta factura tiene varios movimientos (obras o pagos): por defecto la nota se reparte proporcional entre todos; si corresponde a uno solo, elegilo.' : 'La nota se aplica al movimiento de la factura.'}</p>
          {!origenListo && <div className="mx-5 mb-4"><Aviso>La factura original todavía no está en el Cash Flow. Primero aceptá la factura; después se acepta la nota.</Aviso></div>}
          {origenListo && esperando && vivos.length > 1 && (
            <label className="mx-5 mb-3 flex items-center gap-2 text-sm text-slate-700 cursor-pointer"><input type="radio" name="mov" checked={repartiendo} onChange={() => setElegido('reparto')} />Repartir proporcional entre todos los movimientos <span className="text-slate-400">(según lo que pesa cada uno)</span></label>
          )}
          {origenListo && (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="border-y border-slate-100 bg-slate-50/60">
                {['', 'Fecha pago', 'Obra', 'Rubro', 'Estado', 'Importe', ...(aplicadas.length > 1 || repartiendo ? ['De la nota'] : [])].map((h, i) => <th key={i} className={`px-4 py-2.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${h === 'Importe' || h === 'De la nota' ? 'text-right' : 'text-left'}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {vivos.map(m => {
                  const parteDeNota = aplicadas.length ? aplicadas.find(x => x.movimiento_id === m.id)?.monto : repartiendo ? efecto?.partes?.find(x => x.movimiento.id === m.id)?.importe : null
                  const sel = aplicadas.length ? aplicadas.some(x => x.movimiento_id === m.id) : (repartiendo || elegido === m.id)
                  return (
                    <tr key={m.id} className={`border-b border-slate-50 ${sel ? 'bg-teal-50/60' : ''}`}>
                      <td className="px-4 py-2.5">{esperando && vivos.length > 1 ? <input type="radio" name="mov" checked={elegido === m.id} onChange={() => setElegido(m.id)} /> : (sel ? '✓' : '')}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{fmtFecha(m.fecha_pago)}</td><td className="px-4 py-2.5">{obra(m.obra_id)}</td><td className="px-4 py-2.5 text-slate-600">{rubro(m.rubro_id)}</td>
                      <td className="px-4 py-2.5">{m.estado === 'ejecutado' ? <Chip tono="emerald">pagado</Chip> : <Chip>por pagar</Chip>}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmtARS(m.monto_bruto)}</td>
                      {(aplicadas.length > 1 || repartiendo) && <td className="px-4 py-2.5 text-right tabular-nums text-teal-800">{parteDeNota != null ? `${esNC ? '−' : '+'} ${fmtARS(parteDeNota)}` : ''}</td>}
                    </tr>
                  )
                })}
                {!vivos.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400 text-sm">La factura no tiene movimientos vigentes.</td></tr>}
              </tbody>
            </table></div>
          )}
        </div>
      </div>

      {esperando && origenListo && (
        <div className={`${CARD} p-5 sm:p-6 space-y-3`}>
          <h2 className="text-slate-900 font-bold text-sm">Qué pasa si la aceptás</h2>
          {!efecto?.ok && <p className="text-sm text-amber-700">{efecto?.error ?? 'Elegí a qué movimiento se aplica.'}</p>}
          {efecto?.ok && (
            <ul className="text-sm text-slate-700 space-y-1.5">
              <li><b>Cash Flow:</b> {efecto.afectaCaja
                ? <>{repartiendo ? 'los pagos pasan' : 'el pago pasa'} de {fmtARS(efecto.cajaAntes)} a <b>{fmtARS(efecto.cajaDespues)}</b>{repartiendo && efecto.creditoAFavor ? ' (lo que ya se pagó no cambia)' : ''}.</>
                : <>no cambia: {repartiendo ? 'esos pagos ya se hicieron' : 'ese pago ya se hizo'} ({fmtARS(efecto.cajaAntes)}).</>}</li>
              <li><b>Presupuesto:</b> lo facturado {repartiendo ? 'de la factura' : 'de ese movimiento'} pasa de {fmtARS(efecto.facturadoAntes)} a <b>{fmtARS(efecto.facturadoDespues)}</b>.</li>
              {efecto.creditoAFavor && <li className="text-sky-800"><b>Crédito a favor:</b> como {repartiendo ? 'una parte del pago ya salió' : 'el pago ya salió'}, queda {fmtARS(efecto.creditoImporte ?? f.importe_total)} a favor con {f.proveedor} para descontar de su próxima factura. Lo ves en la bandeja y lo marcás cuando lo uses.</li>}
            </ul>
          )}
        </div>
      )}

      {esperando && (
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <h2 className="text-slate-900 font-bold text-sm">Tu decisión</h2>
          {!paso && (
            <div className="flex flex-wrap gap-3">
              <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !efecto?.ok} onClick={() => setPaso('aceptar')}>Aceptar la nota</button>
              <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => setPaso('devuelta')}>Devolver a Jonatan</button>
              <button className={`${CLS_BOTON_SECUNDARIO} !text-rose-600`} disabled={trabajando} onClick={() => setPaso('rechazada')}>Rechazar</button>
            </div>
          )}
          {paso === 'aceptar' && efecto?.ok && (
            <div className="bg-teal-50 border border-teal-100 rounded-xl px-4 py-4 space-y-3">
              <p className="text-sm text-teal-900">Se {esNC ? 'descuentan' : 'suman'} <b>{fmtARS(f.importe_total)}</b> {repartiendo ? `repartidos proporcional entre ${efecto.partes.length} movimientos de la factura${efecto.creditoAFavor ? ' (la parte ya pagada queda como crédito a favor y la caja no cambia)' : ''}` : efecto.creditoAFavor ? 'como crédito a favor (la caja no cambia)' : `${esNC ? 'del' : 'al'} movimiento del Cash Flow`}. ¿Confirmás?</p>
              <div className="flex gap-3">
                <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando} onClick={aceptar}>{trabajando ? 'Aplicando…' : 'Sí, aceptar'}</button>
                <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => setPaso(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {(paso === 'devuelta' || paso === 'rechazada') && (
            <div className="space-y-3">
              <label className={CLS_LABEL}>{paso === 'devuelta' ? 'Comentario para Jonatan (qué tiene que corregir)' : 'Motivo del rechazo'}</label>
              <input className={CLS_CAMPO} value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Obligatorio" />
              <div className="flex gap-3">
                <button className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }} disabled={trabajando || !comentario.trim()} onClick={decidir}>{paso === 'devuelta' ? 'Devolver' : 'Rechazar'}</button>
                <button className={CLS_BOTON_SECUNDARIO} disabled={trabajando} onClick={() => { setPaso(null); setComentario('') }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
      {f.incorporada && <AnularDirecto f={f} esNota onListo={async msg => { setHecho(msg); setError(''); await onRecargar() }} onError={setError} />}

      <div className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-slate-900 font-bold text-sm mb-4">Historial de la nota</h2>
        {tiempo.length === 0 ? <p className="text-sm text-slate-400">Sin movimientos todavía.</p> : (
          <ol className="space-y-3">
            {tiempo.map((t, i) => (
              <li key={i} className="border-l-2 border-teal-200 pl-4">
                <p className="text-sm font-semibold text-slate-800">{t.titulo}</p>
                <p className="text-xs text-slate-400">{new Date(t.cuando).toLocaleString('es-AR')}{t.quien ? ` · ${t.quien}` : ''}</p>
                {t.nota && <p className="text-sm text-slate-600 mt-0.5">{t.nota}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  )
}
