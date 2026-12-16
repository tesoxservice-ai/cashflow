// pages/facturas/NuevaFactura.jsx
// Alta y edición de una factura en 3 pasos: 1 · Comprobante, 2 · Imputación (obras), 3 · Pago.
// Desde el 16/12/2026 NO hay aprobación de Santiago: apenas Jonatan la guarda (en cualquier estado menos Desaprobada / Sin obra / Sin cargar) entra sola al Cash Flow
// (incorporarAutomatico). Si no se puede (duplicada probable, importes que no cierran...), queda esperando a Santiago como antes y la pantalla avisa por qué.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Armazon, AvisoError, FORMA_TEXTO, mesDe } from './componentes'
import { CARD, CLS_LABEL, CLS_CAMPO, CLS_BOTON_PRIMARIO, CLS_BOTON_SECUNDARIO, CargandoPremium, fmtARS } from '../directorio/utilsDirectorio'
import { cargarMaestros, guardarFactura, obtenerFactura, proveedoresConocidos, buscarCoincidentes, presupuestoDisponible, pedirCambio, incorporarAutomatico, aplicarCambioAutomatico } from '../../lib/facturasDatos'
import { estadoComoPropuesta, diferencias, resumenParaGuardar, pedidoPendiente } from '../../lib/facturasCambios'
import { validarFactura, FORMAS_PAGO, ESTADOS_JONATAN, aCentavos, deCentavos, repartirCentavos, parsePorcentaje, porcentajeDeImporte, importesPorPorcentajes } from '../../lib/facturasNegocio'
import { clasificarCoincidencias, PLAZOS, APROBADORES, sePuedeEditar } from '../../lib/facturasUI'
import { parseMonto } from '../../lib/facturasTexto'

const vacio = () => ({
  tipo: 'FC', proveedor: '', numero_factura: '', fecha_factura: '', importe_total: '', plazo: '', aprobador_obra: '',
  fecha_comprometida: '', fecha_cashflow: '', estado_jonatan: 'Pendiente', observaciones: '',
})
let _k = 0
const nuevaLineaObra = (extra = {}) => ({ k: ++_k, id: null, obra_id: '', rubro_id: '', periodo: '', importe: '', pct: '', ...extra })
const nuevoPago = (extra = {}) => ({ k: ++_k, id: null, forma: 'transferencia', importe: '', fecha_pago: '', fecha_emision: '', numero_cheque: '', banco: '', ...extra })

const num = v => { const n = parseMonto(String(v ?? '')); return Number.isFinite(n) ? n : null }
const aTexto = n => (n == null ? '' : String(n).replace('.', ','))
const pctTexto = p => (p == null ? '' : aTexto(+p.toFixed(4)))

export default function NuevaFactura() {
  const navigate = useNavigate()
  const { id } = useParams()
  const editando = Boolean(id)

  const [paso, setPaso] = useState(1)
  const [maestros, setMaestros] = useState(null)
  const [proveedores, setProveedores] = useState([])
  const [d, setD] = useState(vacio())
  const [obras, setObras] = useState([nuevaLineaObra()])
  const [pagos, setPagos] = useState([nuevoPago()])
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [coincidencias, setCoincidencias] = useState({ exactas: [], probables: [] })
  const [confirmoDistinta, setConfirmoDistinta] = useState(false)
  const [presupuestos, setPresupuestos] = useState({})
  const [bloqueada, setBloqueada] = useState(false)
  // Factura que ya está en el Cash Flow: no se edita directo, se envía el cambio y se aplica solo (si no se puede, queda como pedido para Santiago).
  const [modoPedido, setModoPedido] = useState(false)
  const [original, setOriginal] = useState(null)        // cómo está hoy (para saber qué cambió)
  const [hayPedidoPrevio, setHayPedidoPrevio] = useState(false)

  const set = (k, v) => setD(x => ({ ...x, [k]: v }))

  // Maestros, proveedores y (si se edita) la factura.
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const [m, prov] = await Promise.all([cargarMaestros(), proveedoresConocidos().catch(() => [])])
        if (!vivo) return
        setMaestros(m); setProveedores(prov)
        if (editando) {
          const r = await obtenerFactura(id)
          if (!vivo) return
          if (!r.factura) { setError('No se encontró la factura.'); return }
          const f = r.factura
          const pedido = f.incorporada && f.decision === 'incorporada'
          if (!sePuedeEditar(f) && !pedido) setBloqueada(true)
          setModoPedido(pedido)
          const hoy = estadoComoPropuesta(f, r.obras, r.pagos)
          setOriginal(hoy)
          // Si ya había un pedido pendiente, se sigue editando ese (no se empieza de cero).
          const previo = pedido ? pedidoPendiente(r.pedidos, 'cambio') : null
          setHayPedidoPrevio(Boolean(previo?.propuesta))
          const fuente = previo?.propuesta ?? hoy
          const fx = fuente.factura
          setD({
            tipo: f.tipo, proveedor: fx.proveedor ?? '', numero_factura: fx.numero_factura ?? '', fecha_factura: fx.fecha_factura ?? '',
            importe_total: aTexto(fx.importe_total), plazo: fx.plazo_texto ?? (fx.plazo_dias != null ? String(fx.plazo_dias) : ''),
            aprobador_obra: fx.aprobador_obra ?? '', fecha_comprometida: fx.fecha_comprometida ?? '', fecha_cashflow: fx.fecha_cashflow ?? '',
            estado_jonatan: f.estado_jonatan, observaciones: f.observaciones ?? '',
          })
          setObras(fuente.obras.length ? fuente.obras.map(o => nuevaLineaObra({ id: o.id, obra_id: o.obra_id, rubro_id: o.rubro_id, periodo: mesDe(o.periodo), importe: aTexto(o.importe) })) : [nuevaLineaObra()])
          setPagos(fuente.pagos.length ? fuente.pagos.map(p => nuevoPago({ id: p.id, forma: p.forma, importe: aTexto(p.importe), fecha_pago: p.fecha_pago ?? '', fecha_emision: p.fecha_emision ?? '', numero_cheque: p.numero_cheque ?? '', banco: p.banco ?? '' })) : [nuevoPago()])
        }
      } catch (e) { if (vivo) setError(e.message) } finally { if (vivo) setCargando(false) }
    })()
    return () => { vivo = false }
  }, [id, editando])

  const total = num(d.importe_total)

  // ── Duplicados (se comprueba al salir de los campos clave) ────────────────────────────────────
  const verificar = useRef(0)
  const comprobarDuplicado = async () => {
    if (!d.numero_factura.trim() && !(total > 0)) return
    const n = ++verificar.current
    try {
      const cand = await buscarCoincidentes(d.numero_factura, total > 0 ? total : null, editando ? id : null)
      if (n !== verificar.current) return
      setCoincidencias(clasificarCoincidencias(cand, { proveedor: d.proveedor, numero: d.numero_factura, monto: total }))
      setConfirmoDistinta(false)
    } catch (e) { setError(e.message) }
  }

  // ── Presupuesto de cada línea (informativo) ──────────────────────────────────────────────────
  useEffect(() => {
    obras.forEach(async l => {
      if (!l.obra_id || !l.rubro_id || !l.periodo) return
      const clave = `${l.obra_id}|${l.rubro_id}|${l.periodo}`
      if (presupuestos[clave] !== undefined) return
      setPresupuestos(p => ({ ...p, [clave]: null }))
      try {
        const r = await presupuestoDisponible(l.obra_id, l.rubro_id, `${l.periodo}-01`)
        setPresupuestos(p => ({ ...p, [clave]: r }))
      } catch { setPresupuestos(p => ({ ...p, [clave]: { error: true } })) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obras])

  // En un pedido de cambio, «ya facturado» ya incluye esta misma factura: se le resta lo que hoy imputa en cada obra / rubro / período.
  const propios = useMemo(() => {
    const m = {}
    if (modoPedido && original) original.obras.forEach(o => { const k = `${o.obra_id}|${o.rubro_id}|${mesDe(o.periodo)}`; m[k] = (m[k] ?? 0) + Number(o.importe) })
    return m
  }, [modoPedido, original])

  // ── Armado de lo que se guarda ───────────────────────────────────────────────────────────────
  const obrasNum = obras.map(l => ({ obra_id: l.obra_id, rubro_id: l.rubro_id, periodo: l.periodo ? `${l.periodo}-01` : '', importe: num(l.importe) ?? 0 }))
  const pagosNum = pagos.map(p => ({ forma: p.forma, importe: num(p.importe) ?? 0, fecha_pago: p.fecha_pago, fecha_emision: p.fecha_emision, numero_cheque: p.numero_cheque, banco: p.banco }))
  const erroresValidacion = validarFactura({ importe_total: total ?? 0 }, obrasNum, pagosNum)

  const errorPaso1 = useMemo(() => {
    if (!d.proveedor.trim()) return 'Falta el proveedor.'
    if (!(total > 0)) return 'Falta el importe de la factura.'
    if (d.tipo === 'FC' && !d.numero_factura.trim()) return 'Falta el número de factura.'
    if (coincidencias.exactas.length) return 'Esta factura ya está cargada.'
    if (coincidencias.probables.length && !confirmoDistinta) return 'Hay facturas parecidas: confirmá que no es la misma o corregí los datos.'
    return ''
  }, [d, total, coincidencias, confirmoDistinta])

  const errorPaso2 = useMemo(() => {
    const e = validarFactura({ importe_total: total ?? 0 }, obrasNum, [{ forma: 'transferencia', importe: total ?? 0, fecha_pago: 'x' }])
    return e.find(x => !/pago/i.test(x)) ?? ''
  }, [obras, total]) // eslint-disable-line react-hooks/exhaustive-deps

  const asignado = obrasNum.reduce((s, o) => s + aCentavos(o.importe), 0)
  const sumaPagos = pagosNum.reduce((s, p) => s + aCentavos(p.importe), 0)

  // ── Ayudas ───────────────────────────────────────────────────────────────────────────────────
  const repartirObras = () => {
    if (!(total > 0) || !obras.length) return
    const partes = repartirCentavos(aCentavos(total), obras.map(() => 1))
    setObras(obras.map((l, i) => ({ ...l, importe: aTexto(deCentavos(partes[i])), pct: pctTexto(porcentajeDeImporte(total, deCentavos(partes[i]))) })))
  }
  // Jonatan escribe el % de una obra y el importe se calcula (si todos los % suman 100, los importes suman exacto el total).
  const cambiarPct = (i, texto) => {
    const pcts = obras.map((l, j) => parsePorcentaje(j === i ? texto : l.pct))
    const imps = importesPorPorcentajes(total, pcts)
    setObras(obras.map((l, j) => ({
      ...l, pct: j === i ? texto : l.pct,
      importe: pcts[j] === null ? (j === i ? '' : l.importe) : (imps[j] == null ? '' : aTexto(imps[j])),
    })))
  }
  // O carga el importe y el % se calcula.
  const cambiarImporte = (i, texto) => {
    setObras(obras.map((l, j) => (j === i ? { ...l, importe: texto, pct: pctTexto(porcentajeDeImporte(total, num(texto))) } : l)))
  }
  const repartirPagos = () => {
    if (!(total > 0) || !pagos.length) return
    const partes = repartirCentavos(aCentavos(total), pagos.map(() => 1))
    setPagos(pagos.map((p, i) => ({ ...p, importe: aTexto(deCentavos(partes[i])) })))
  }
  const irAlPaso2 = () => {
    // Un solo renglón de obra: ya viene con el importe total, así no hay que tipearlo.
    if (obras.length === 1 && !obras[0].importe && total > 0) setObras([{ ...obras[0], importe: aTexto(total), pct: '100', periodo: obras[0].periodo || mesDe(d.fecha_factura) }])
    else {
      const pcts = obras.map(l => parsePorcentaje(l.pct))
      const sumaOk = pcts.every(p => p !== null) && Math.abs(pcts.reduce((s, p) => s + p, 0) - 100) < 0.005
      if (sumaOk) { const imps = importesPorPorcentajes(total, pcts); setObras(obras.map((l, j) => ({ ...l, importe: aTexto(imps[j]) }))) }
      else setObras(obras.map(l => ({ ...l, pct: pctTexto(porcentajeDeImporte(total, num(l.importe))) })))
    }
    setPaso(2)
  }
  const irAlPaso3 = () => {
    if (pagos.length === 1 && !pagos[0].importe && total > 0) setPagos([{ ...pagos[0], importe: aTexto(total), fecha_pago: pagos[0].fecha_pago || d.fecha_cashflow || '' }])
    setPaso(3)
  }

  const guardar = async () => {
    setError('')
    if (erroresValidacion.length) { setError(erroresValidacion.join(' ')); return }
    setGuardando(true)
    try {
      const plazoTxt = d.plazo.trim()
      const plazoNum = /^\d+$/.test(plazoTxt) ? Number(plazoTxt) : null
      if (modoPedido) {
        // Propuesta: cómo quedaría la factura entera. Las líneas que ya existían conservan su id; las nuevas traen uno propio.
        const propuesta = {
          factura: {
            proveedor: d.proveedor.trim(), numero_factura: d.numero_factura.trim(), importe_total: total, periodo: obrasNum[0].periodo, rubro_id: obras[0].rubro_id,
            fecha_factura: d.fecha_factura, plazo_dias: plazoNum, plazo_texto: plazoTxt && plazoNum == null ? plazoTxt : '',
            fecha_comprometida: d.fecha_comprometida, fecha_cashflow: d.fecha_cashflow, aprobador_obra: d.aprobador_obra,
          },
          obras: obras.map((l, i) => ({ id: l.id ?? crypto.randomUUID(), ...obrasNum[i], porcentaje: Math.round((obrasNum[i].importe / total) * 1e8) / 1e6 })),
          pagos: pagos.map((p, i) => ({ id: p.id ?? crypto.randomUUID(), ...pagosNum[i] })),
        }
        const dif = diferencias(original, propuesta)
        if (!dif.hay) { setError('No cambiaste nada respecto de lo que está hoy en el Cash Flow.'); setGuardando(false); return }
        const solicitudId = await pedirCambio(id, propuesta, resumenParaGuardar(dif))
        const res = await aplicarCambioAutomatico(solicitudId, propuesta)
        navigate(`/facturas/${id}`, { state: { aviso: res.aplicado ? 'Listo: el cambio ya está aplicado en el Cash Flow.' : `El cambio no se pudo aplicar solo y quedó como pedido para Santiago: ${res.motivo}` } })
        return
      }
      const factura = {
        id: editando ? id : undefined, tipo: d.tipo, proveedor: d.proveedor, numero_factura: d.numero_factura,
        rubro_id: obras[0].rubro_id, periodo: obrasNum[0].periodo, fecha_factura: d.fecha_factura, importe_total: total,
        plazo_dias: plazoNum, plazo_texto: plazoTxt && plazoNum == null ? plazoTxt : '', fecha_comprometida: d.fecha_comprometida,
        fecha_cashflow: d.fecha_cashflow, aprobador_obra: d.aprobador_obra, estado_jonatan: d.estado_jonatan, observaciones: d.observaciones,
      }
      const lineas = obrasNum.map(o => ({ ...o, porcentaje: Math.round((o.importe / total) * 1e8) / 1e6 }))
      const nuevoId = await guardarFactura(factura, lineas, pagosNum)
      const res = await incorporarAutomatico(nuevoId)
      const aviso = res.aplicado ? 'Listo: la factura ya está en el Cash Flow.' : res.motivo ? `Se guardó, pero no entró sola al Cash Flow y quedó esperando a Santiago: ${res.motivo}` : null
      navigate(`/facturas/${nuevoId}`, { state: { aviso } })
    } catch (e) { setError(e.message); setGuardando(false) }
  }

  if (cargando) return <Armazon titulo={editando ? 'Editar factura' : 'Nueva factura'}><CargandoPremium /></Armazon>
  if (bloqueada) {
    return (
      <Armazon titulo="Editar factura" icono="lista">
        <div className={`${CARD} p-6 text-sm text-slate-600`}>Esta factura ya está en el Cash Flow (o fue anulada o rechazada), así que no se puede editar directo.
          <div className="mt-4"><button className={CLS_BOTON_SECUNDARIO} onClick={() => navigate(`/facturas/${id}`)}>Volver a la factura</button></div></div>
      </Armazon>
    )
  }

  const PASOS = ['Comprobante', 'Imputación', 'Pago']
  return (
    <Armazon titulo={modoPedido ? 'Pedir un cambio' : editando ? 'Editar factura' : 'Nueva factura'}
      descripcion={modoPedido ? 'Esta factura ya está en el Cash Flow: lo que cambies se aplica solo en los movimientos.' : 'Tres pasos: los datos de la factura, a qué obras va y cómo se paga.'} icono="subir">
      {modoPedido && (
        <div className="bg-sky-50 border border-sky-100 text-sky-900 text-sm rounded-xl px-4 py-3">
          {hayPedidoPrevio ? 'Ya tenías un pedido de cambio pendiente: lo estás editando. Al enviarlo reemplaza al anterior.' : 'Cambiá lo que haga falta y al final enviá el pedido.'}
          {' '}Al enviarlo se actualizan solos los movimientos del Cash Flow (si algún pago ya se hizo, no se puede y queda como pedido para Santiago). El estado y las observaciones se cambian aparte, desde la factura.
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        {PASOS.map((t, i) => (
          <div key={t} className="flex items-center gap-2">
            <span className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${paso === i + 1 ? 'bg-teal-700 text-white' : paso > i + 1 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>{i + 1}</span>
            <span className={`text-sm font-semibold ${paso === i + 1 ? 'text-slate-900' : 'text-slate-400'}`}>{t}</span>
            {i < 2 && <span className="w-8 h-px bg-slate-300 mx-1" />}
          </div>
        ))}
      </div>
      <AvisoError>{error}</AvisoError>

      {/* ── Paso 1 ─────────────────────────────────────────────────────────────────────────── */}
      {paso === 1 && (
        <div className={`${CARD} p-5 sm:p-6 space-y-5`}>
          {coincidencias.exactas.length > 0 && <Coincidencias titulo="Esta factura ya está cargada" tono="rojo" lista={coincidencias.exactas} />}
          {coincidencias.probables.length > 0 && (
            <>
              <Coincidencias titulo="Hay facturas parecidas. Revisá que no sea la misma:" tono="ambar" lista={coincidencias.probables} />
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={confirmoDistinta} onChange={e => setConfirmoDistinta(e.target.checked)} />Confirmo que es una factura distinta</label>
            </>
          )}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className={CLS_LABEL}>Tipo</label>
              <select className={CLS_CAMPO} value={d.tipo} disabled={modoPedido} onChange={e => set('tipo', e.target.value)}>
                <option value="FC">Factura</option><option value="OP">Orden de pago directa (sin factura)</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <label className={CLS_LABEL}>Proveedor</label>
              <input className={CLS_CAMPO} list="lista-proveedores" value={d.proveedor} onChange={e => set('proveedor', e.target.value)} onBlur={comprobarDuplicado} placeholder="Escribí y elegí de la lista para no repetirlo distinto" />
              <datalist id="lista-proveedores">{proveedores.map(p => <option key={p} value={p} />)}</datalist>
            </div>
            <div>
              <label className={CLS_LABEL}>N° de factura</label>
              <input className={CLS_CAMPO} value={d.numero_factura} onChange={e => set('numero_factura', e.target.value)} onBlur={comprobarDuplicado} placeholder="0001-00001234" />
            </div>
            <div>
              <label className={CLS_LABEL}>Fecha de la factura (FF)</label>
              <input type="date" className={CLS_CAMPO} value={d.fecha_factura} onChange={e => set('fecha_factura', e.target.value)} />
            </div>
            <div>
              <label className={CLS_LABEL}>Importe total</label>
              <input className={CLS_CAMPO} inputMode="decimal" value={d.importe_total} onChange={e => set('importe_total', e.target.value)} onBlur={comprobarDuplicado} placeholder="1.234.567,89" />
              {total > 0 && <p className="text-xs text-slate-400 mt-1">{fmtARS(total)}</p>}
            </div>
            <div>
              <label className={CLS_LABEL}>Días de compromiso</label>
              <select className={CLS_CAMPO} value={PLAZOS.includes(d.plazo) ? d.plazo : d.plazo ? 'otro' : ''} onChange={e => set('plazo', e.target.value === 'otro' ? ' ' : e.target.value)}>
                <option value="">—</option>
                {PLAZOS.map(p => <option key={p} value={p}>{p === 'pari passu' ? 'Pari passu' : `${p} días`}</option>)}
                <option value="otro">Otro…</option>
              </select>
              {d.plazo && !PLAZOS.includes(d.plazo) && <input className={`${CLS_CAMPO} mt-2`} value={d.plazo.trim()} onChange={e => set('plazo', e.target.value || ' ')} placeholder="Días (ej. 45)" />}
            </div>
            <div>
              <label className={CLS_LABEL}>Aprobador de obra <span className="normal-case font-normal">(dato de ayuda)</span></label>
              <select className={CLS_CAMPO} value={d.aprobador_obra} onChange={e => set('aprobador_obra', e.target.value)}>
                <option value="">—</option>{APROBADORES.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div>
              <label className={CLS_LABEL}>Fecha comprometida</label>
              <input type="date" className={CLS_CAMPO} value={d.fecha_comprometida} onChange={e => set('fecha_comprometida', e.target.value)} />
            </div>
            <div>
              <label className={CLS_LABEL}>Fecha de cash flow</label>
              <input type="date" className={CLS_CAMPO} value={d.fecha_cashflow} onChange={e => set('fecha_cashflow', e.target.value)} />
            </div>
            {!modoPedido && <div>
              <label className={CLS_LABEL}>Estado</label>
              <select className={CLS_CAMPO} value={d.estado_jonatan} onChange={e => set('estado_jonatan', e.target.value)}>
                {ESTADOS_JONATAN.map(e => <option key={e} value={e}>{e}</option>)}
              </select>
              <p className="text-xs text-slate-400 mt-1">Al guardarla entra sola al Cash Flow (salvo Desaprobada, Sin obra o Sin cargar).</p>
            </div>}
            {!modoPedido && <div className="sm:col-span-2 lg:col-span-3">
              <label className={CLS_LABEL}>Observaciones</label>
              <input className={CLS_CAMPO} value={d.observaciones} onChange={e => set('observaciones', e.target.value)} placeholder="Opcional" />
            </div>}
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
            <span className="text-sm text-amber-700">{errorPaso1}</span>
            <button disabled={Boolean(errorPaso1)} onClick={irAlPaso2} className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }}>Siguiente: obras →</button>
          </div>
        </div>
      )}

      {/* ── Paso 2 ─────────────────────────────────────────────────────────────────────────── */}
      {paso === 2 && (
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-slate-900 font-bold text-sm">¿A qué obras va esta factura? <span className="text-slate-400 font-normal">Total {fmtARS(total)}</span></h2>
            <div className="flex gap-2">
              <button className={CLS_BOTON_SECUNDARIO} onClick={repartirObras} disabled={obras.length < 2}>Repartir en partes iguales</button>
              <button className={CLS_BOTON_SECUNDARIO} onClick={() => setObras([...obras, nuevaLineaObra({ rubro_id: obras[obras.length - 1].rubro_id, periodo: obras[obras.length - 1].periodo })])}>+ Dividir en otra obra</button>
            </div>
          </div>
          {obras.map((l, i) => {
            const setL = (k, v) => setObras(obras.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
            const claveP = `${l.obra_id}|${l.rubro_id}|${l.periodo}`
            const pBruto = presupuestos[claveP]
            const p = pBruto && !pBruto.error && propios[claveP] ? { ...pBruto, facturado: pBruto.facturado - propios[claveP] } : pBruto
            const imp = num(l.importe) ?? 0
            return (
              <div key={l.k} className="rounded-xl border border-slate-100 bg-slate-50/50 p-4 space-y-3">
                <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label className={CLS_LABEL}>Obra</label>
                    <select className={CLS_CAMPO} value={l.obra_id} onChange={e => setL('obra_id', e.target.value)}>
                      <option value="">Elegí…</option>{maestros.obras.map(o => <option key={o.id} value={o.id}>{o.codigo}{o.nombre ? ` · ${o.nombre}` : ''}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={CLS_LABEL}>Rubro</label>
                    <select className={CLS_CAMPO} value={l.rubro_id} onChange={e => setL('rubro_id', e.target.value)}>
                      <option value="">Elegí…</option>{maestros.rubros.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={CLS_LABEL}>Período facturado</label>
                    <input type="month" className={CLS_CAMPO} value={l.periodo} onChange={e => setL('periodo', e.target.value)} />
                  </div>
                  <div>
                    <label className={CLS_LABEL}>% de la factura</label>
                    <div className="flex items-center gap-1.5">
                      <input className={CLS_CAMPO} inputMode="decimal" value={l.pct} placeholder="Ej.: 30" onChange={e => cambiarPct(i, e.target.value)} />
                      <span className="text-slate-400 text-sm">%</span>
                    </div>
                  </div>
                  <div>
                    <label className={CLS_LABEL}>Importe <span className="normal-case font-normal">(se calcula)</span></label>
                    <div className="flex gap-2">
                      <input className={CLS_CAMPO} inputMode="decimal" value={l.importe} onChange={e => cambiarImporte(i, e.target.value)} />
                      {obras.length > 1 && <button className="text-slate-400 hover:text-red-600 px-2" title="Quitar" onClick={() => setObras(obras.filter((_, j) => j !== i))}>✕</button>}
                    </div>
                  </div>
                </div>
                {l.obra_id && l.rubro_id && l.periodo && <LineaPresupuesto p={p} importe={imp} />}
              </div>
            )
          })}
          <div className={`text-sm font-semibold ${asignado === aCentavos(total ?? 0) ? 'text-emerald-600' : 'text-amber-700'}`}>
            Asignado {fmtARS(deCentavos(asignado))} de {fmtARS(total)}{obras.some(l => parsePorcentaje(l.pct) !== null) && <> ({aTexto(+obras.reduce((s, l) => s + (parsePorcentaje(l.pct) ?? 0), 0).toFixed(2))} %)</>}
            {asignado !== aCentavos(total ?? 0) && <> — {asignado < aCentavos(total ?? 0) ? 'falta' : 'sobra'} {fmtARS(Math.abs(deCentavos(aCentavos(total ?? 0) - asignado)))}</>}
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
            <button className={CLS_BOTON_SECUNDARIO} onClick={() => setPaso(1)}>← Atrás</button>
            <div className="flex items-center gap-3"><span className="text-sm text-amber-700">{errorPaso2}</span>
              <button disabled={Boolean(errorPaso2)} onClick={irAlPaso3} className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }}>Siguiente: pago →</button></div>
          </div>
        </div>
      )}

      {/* ── Paso 3 ─────────────────────────────────────────────────────────────────────────── */}
      {paso === 3 && (
        <div className={`${CARD} p-5 sm:p-6 space-y-4`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-slate-900 font-bold text-sm">¿Cómo se paga? <span className="text-slate-400 font-normal">Total {fmtARS(total)}</span></h2>
            <div className="flex gap-2">
              <button className={CLS_BOTON_SECUNDARIO} onClick={repartirPagos} disabled={pagos.length < 2}>Repartir en partes iguales</button>
              <button className={CLS_BOTON_SECUNDARIO} onClick={() => setPagos([...pagos, nuevoPago({ forma: pagos[pagos.length - 1].forma })])}>+ Agregar pago</button>
            </div>
          </div>
          {pagos.map((p, i) => {
            const setP = (k, v) => setPagos(pagos.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
            return (
              <div key={p.k} className="rounded-xl border border-slate-100 bg-slate-50/50 p-4 space-y-3">
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className={CLS_LABEL}>Forma de pago</label>
                    <select className={CLS_CAMPO} value={p.forma} onChange={e => setP('forma', e.target.value)}>
                      {FORMAS_PAGO.map(f => <option key={f} value={f}>{FORMA_TEXTO[f]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={CLS_LABEL}>Importe</label>
                    <input className={CLS_CAMPO} inputMode="decimal" value={p.importe} onChange={e => setP('importe', e.target.value)} />
                  </div>
                  <div>
                    <label className={CLS_LABEL}>{p.forma === 'echeq' ? 'Fecha de débito' : 'Fecha de pago'}</label>
                    <input type="date" className={CLS_CAMPO} value={p.fecha_pago} onChange={e => setP('fecha_pago', e.target.value)} />
                  </div>
                  {pagos.length > 1 && <div className="flex items-end"><button className="text-sm text-slate-400 hover:text-red-600" onClick={() => setPagos(pagos.filter((_, j) => j !== i))}>✕ Quitar pago</button></div>}
                </div>
                {p.forma === 'echeq' && (
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div><label className={CLS_LABEL}>Fecha de emisión</label><input type="date" className={CLS_CAMPO} value={p.fecha_emision} onChange={e => setP('fecha_emision', e.target.value)} /></div>
                    <div><label className={CLS_LABEL}>N° de cheque</label><input className={CLS_CAMPO} value={p.numero_cheque} onChange={e => setP('numero_cheque', e.target.value)} /></div>
                    <div><label className={CLS_LABEL}>Banco</label><input className={CLS_CAMPO} value={p.banco} onChange={e => setP('banco', e.target.value)} /></div>
                  </div>
                )}
              </div>
            )
          })}
          <div className={`text-sm font-semibold ${sumaPagos === aCentavos(total ?? 0) ? 'text-emerald-600' : 'text-amber-700'}`}>
            Pagos: {fmtARS(deCentavos(sumaPagos))} de {fmtARS(total)}
            {sumaPagos !== aCentavos(total ?? 0) && <> — {sumaPagos < aCentavos(total ?? 0) ? 'falta' : 'sobra'} {fmtARS(Math.abs(deCentavos(aCentavos(total ?? 0) - sumaPagos)))}</>}
          </div>
          {erroresValidacion.length > 0 && <p className="text-sm text-amber-700">{erroresValidacion[0]}</p>}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
            <button className={CLS_BOTON_SECUNDARIO} onClick={() => setPaso(2)}>← Atrás</button>
            <button disabled={guardando || erroresValidacion.length > 0} onClick={guardar} className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }}>
              {guardando ? 'Enviando…' : modoPedido ? 'Enviar el cambio' : editando ? 'Guardar cambios' : 'Guardar factura'}
            </button>
          </div>
          <p className="text-xs text-slate-400">{modoPedido
            ? 'Al enviarlo se actualizan los movimientos del Cash Flow.'
            : 'Apenas la guardás entra al Cash Flow como proyectada (salvo que el estado sea Desaprobada, Sin obra o Sin cargar).'}</p>
        </div>
      )}
    </Armazon>
  )
}

function Coincidencias({ titulo, tono, lista }) {
  const color = tono === 'rojo' ? 'bg-red-50 border-red-100 text-red-800' : 'bg-amber-50 border-amber-100 text-amber-900'
  return (
    <div className={`${color} border rounded-xl px-4 py-3 text-sm`}>
      <p className="font-semibold">{titulo}</p>
      <ul className="mt-1.5 space-y-0.5 text-[13px]">
        {lista.map((c, i) => (
          <li key={i}>{c.proveedor} · {c.numero_factura ?? 'sin número'} · {fmtARS(c.monto)}
            {c.origen === 'cash_flow' ? ' · ya está en el Cash Flow' : ' · ya cargada en este módulo'}{c.obra ? ` · obra ${c.obra}` : ''}</li>
        ))}
      </ul>
    </div>
  )
}

function LineaPresupuesto({ p, importe }) {
  if (p === undefined || p === null) return <p className="text-xs text-slate-400">Consultando el presupuesto…</p>
  if (p.error) return <p className="text-xs text-slate-400">No se pudo consultar el presupuesto.</p>
  if (p.presupuestado <= 0) return <p className="text-xs text-amber-700">Este período no tiene presupuesto cargado para esa obra y rubro: la factura no descuenta de nada. ¿Es el período correcto?</p>
  const quedan = p.presupuestado - p.facturado - importe
  return (
    <p className={`text-xs ${quedan < 0 ? 'text-amber-700' : 'text-slate-500'}`}>
      Presupuestado {fmtARS(p.presupuestado)} · ya facturado {fmtARS(p.facturado)} · con esta factura {quedan < 0 ? `te pasás ${fmtARS(-quedan)}` : `quedan ${fmtARS(quedan)}`}
    </p>
  )
}
