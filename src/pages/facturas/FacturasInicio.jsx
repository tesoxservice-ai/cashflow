// pages/facturas/FacturasInicio.jsx
// «Mis facturas»: tarjetas-contador que también filtran la lista, y la lista de facturas con buscador.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Armazon, ChipDecision, Chip, AvisoError, FORMA_TEXTO } from './componentes'
import { CARD, ico, CardResumen, CargandoPremium, EstadoVacioPremium, fmtARS, fmtFecha, hoyISO, CLS_CAMPO, CLS_BOTON_PRIMARIO } from '../directorio/utilsDirectorio'
import { listarTodo, cargarMaestros, creditosAFavor } from '../../lib/facturasDatos'
import { totalCreditos } from '../../lib/facturasNotas'
import { contarBandeja, netoConNotas } from '../../lib/facturasUI'

const TARJETAS = [
  { clave: 'paraCompletar', texto: 'Para completar',          sub: 'Faltan obras, pagos o no cierran',  icono: 'lista',      tono: 'amber',   color: 'text-amber-600' },
  { clave: 'devueltas',     texto: 'Devueltas por Administración',  sub: 'Hay que corregirlas',               icono: 'bajar',      tono: 'rose',    color: 'text-rose-600' },
  { clave: 'esperando',     texto: 'Esperando a Santiago',    sub: 'Ya las enviaste',                   icono: 'calendario', tono: 'sky',     color: 'text-sky-600' },
  { clave: 'vencenSemana',  texto: 'Vencen esta semana',      sub: 'Próximos 7 días',                   icono: 'calendario', tono: 'violet',  color: 'text-slate-900' },
  { clave: 'vencidas',      texto: 'Vencidas',                sub: 'Pago programado ya pasado',         icono: 'billetera',  tono: 'rose',    color: 'text-rose-600' },
  { clave: 'conNota',       texto: 'Con NC/ND pendiente',     sub: 'Nota esperando a Santiago',         icono: 'subir',      tono: 'emerald', color: 'text-slate-900' },
]

export default function FacturasInicio() {
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [obras, setObras] = useState([])
  const [error, setError] = useState('')
  const [creditos, setCreditos] = useState([])
  const [filtro, setFiltro] = useState(null)
  const [busqueda, setBusqueda] = useState('')

  useEffect(() => {
    creditosAFavor().then(setCreditos).catch(() => {})
    let vivo = true
    Promise.all([listarTodo(), cargarMaestros()])
      .then(([d, m]) => { if (vivo) { setDatos(d); setObras(m.obras) } })
      .catch(e => vivo && setError(e.message))
    return () => { vivo = false }
  }, [])

  const hoy = hoyISO()
  const codigoObra = useMemo(() => Object.fromEntries(obras.map(o => [o.id, o.codigo])), [obras])
  const bandeja = useMemo(() => datos ? contarBandeja(datos.facturas, datos.obrasPorFactura, datos.pagosPorFactura, hoy) : null, [datos, hoy])
  const notasPorFactura = useMemo(() => {
    const m = {}
    datos?.facturas.filter(f => ['NC', 'ND'].includes(f.tipo)).forEach(n => { (m[n.factura_original_id] ??= []).push(n) })
    return m
  }, [datos])

  const filas = useMemo(() => {
    if (!datos) return []
    const q = busqueda.trim().toLowerCase()
    const ids = filtro ? new Set(bandeja[filtro]) : null
    return datos.facturas
      .filter(f => ['FC', 'OP'].includes(f.tipo))
      .filter(f => !ids || ids.has(f.id))
      .filter(f => !q || `${f.proveedor} ${f.numero_factura ?? ''}`.toLowerCase().includes(q))
  }, [datos, filtro, busqueda, bandeja])

  const proximoPago = id => (datos.pagosPorFactura[id] ?? []).filter(p => p.estado === 'programado').map(p => p.fecha_pago).sort()[0] ?? null

  return (
    <Armazon titulo="Mis facturas" descripcion="Las facturas que cargaste, qué falta de cada una y cómo viene el circuito con Administración." icono="lista"
      acciones={<button onClick={() => navigate('/facturas/nueva')} className={CLS_BOTON_PRIMARIO} style={{ backgroundColor: '#0e7490' }}>+ Nueva factura</button>}>
      <AvisoError>{error}</AvisoError>
      {!datos && !error && <CargandoPremium texto="Cargando tus facturas…" />}
      {datos && (
        <>
          {creditos.length > 0 && (
            <div className="bg-sky-50 border border-sky-100 text-sky-900 text-sm rounded-xl px-4 py-3">
              <p className="font-semibold">Hay {fmtARS(totalCreditos(creditos))} de crédito a favor con proveedores.</p>
              <p className="text-[13px] mt-0.5">{creditos.map(c => `${c.proveedor}: ${fmtARS(c.importe)} (NC ${c.numero_nota ?? 's/n'})`).join(' · ')}. Son notas de crédito que llegaron después del pago: se descuentan de la próxima factura del proveedor.</p>
            </div>
          )}
          <div className="grid grid-cols-2 xl:grid-cols-6 gap-4">
            {TARJETAS.map(t => (
              <button key={t.clave} onClick={() => setFiltro(filtro === t.clave ? null : t.clave)} className={`text-left rounded-2xl ${filtro === t.clave ? 'ring-2 ring-teal-500' : ''}`}>
                <CardResumen label={t.texto} valor={String(bandeja[t.clave].length)} icono={ico(t.icono)} tono={t.tono} color={t.color} subLabel={t.sub} />
              </button>
            ))}
          </div>

          <div className={`${CARD} overflow-hidden`}>
            <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-slate-900 font-bold text-sm">
                {filtro ? TARJETAS.find(t => t.clave === filtro).texto : 'Todas las facturas'} <span className="text-slate-400 font-normal">({filas.length})</span>
                {filtro && <button onClick={() => setFiltro(null)} className="ml-3 text-xs text-teal-700 font-semibold">Quitar filtro</button>}
              </h2>
              <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por proveedor o número…" className={`${CLS_CAMPO} !w-72`} />
            </div>
            {filas.length === 0 ? (
              <div className="p-6"><EstadoVacioPremium titulo="No hay facturas para mostrar" descripcion={datos.facturas.length ? 'Probá con otro filtro o búsqueda.' : 'Cargá la primera con "Nueva factura".'} /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50/60">
                      {['Proveedor', 'Nº factura', 'Obras', 'Importe', 'Estado', 'Circuito', 'Próximo pago'].map(h => (
                        <th key={h} className={`px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-wider whitespace-nowrap ${h === 'Importe' ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map(f => {
                      const neto = netoConNotas(f.importe_total, notasPorFactura[f.id])
                      const codigos = [...new Set((datos.obrasPorFactura[f.id] ?? []).map(o => codigoObra[o.obra_id] ?? '?'))]
                      const pagos = datos.pagosPorFactura[f.id] ?? []
                      const pp = proximoPago(f.id)
                      return (
                        <tr key={f.id} onClick={() => navigate(`/facturas/${f.id}`)} className="border-b border-slate-50 hover:bg-teal-50/40 cursor-pointer">
                          <td className="px-4 py-3 font-medium text-slate-800">{f.proveedor}{f.tipo === 'OP' && <span className="ml-2"><Chip tono="sky">OP</Chip></span>}</td>
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{f.numero_factura ?? '—'}</td>
                          <td className="px-4 py-3 text-slate-600">{codigos.length ? codigos.join(', ') : <span className="text-amber-600">sin obra</span>}</td>
                          <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                            {fmtARS(neto)}
                            {neto !== Number(f.importe_total) && <span className="block text-[11px] text-slate-400">de {fmtARS(f.importe_total)} (con notas)</span>}
                          </td>
                          <td className="px-4 py-3"><Chip>{f.estado_jonatan}</Chip></td>
                          <td className="px-4 py-3"><ChipDecision decision={f.decision} />{(datos.pedidosPorFactura?.[f.id] ?? []).length > 0 && <span className="ml-2"><Chip tono="sky">{(datos.pedidosPorFactura[f.id][0].tipo === "anulacion") ? "Anulación pedida" : "Cambio pedido"}</Chip></span>}</td>
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                            {pp ? fmtFecha(pp) : pagos.length ? <span className="text-slate-400">todo pagado</span> : <span className="text-amber-600">sin pagos</span>}
                            {pagos.length > 1 && <span className="text-slate-400 text-xs"> · {pagos.length} pagos</span>}
                            {pagos.length === 1 && <span className="text-slate-400 text-xs"> · {FORMA_TEXTO[pagos[0].forma]}</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </Armazon>
  )
}
