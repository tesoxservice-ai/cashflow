// pages/facturas/AgendaPagos.jsx
// Pagos programados agrupados por semana y por día (según la fecha de pago / cash flow que cargó Jonatan).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Armazon, ChipDecision, AvisoError, FORMA_TEXTO } from './componentes'
import { CARD, CargandoPremium, EstadoVacioPremium, fmtARS, fmtFecha, hoyISO } from '../directorio/utilsDirectorio'
import { listarTodo } from '../../lib/facturasDatos'
import { agruparAgenda } from '../../lib/facturasUI'

export default function AgendaPagos() {
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [verPasados, setVerPasados] = useState(false)

  useEffect(() => { listarTodo().then(setDatos).catch(e => setError(e.message)) }, [])
  const hoy = hoyISO()

  const semanas = useMemo(() => {
    if (!datos) return []
    const porId = Object.fromEntries(datos.facturas.map(f => [f.id, f]))
    const pagos = Object.values(datos.pagosPorFactura).flat()
      .filter(p => p.estado === 'programado' && p.fecha_pago && (verPasados || p.fecha_pago >= hoy))
      .map(p => ({ ...p, factura: porId[p.factura_id] }))
      .filter(p => p.factura && !['anulada', 'rechazada'].includes(p.factura.decision))
    return agruparAgenda(pagos)
  }, [datos, verPasados, hoy])

  return (
    <Armazon titulo="Agenda de pagos" descripcion="Lo que tenés programado para pagar, por semana y por día." icono="calendario"
      acciones={<label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={verPasados} onChange={e => setVerPasados(e.target.checked)} />Incluir fechas pasadas</label>}>
      <AvisoError>{error}</AvisoError>
      {!datos && !error && <CargandoPremium />}
      {datos && semanas.length === 0 && <EstadoVacioPremium titulo="No hay pagos programados" descripcion="Cuando cargues facturas con sus pagos, van a aparecer acá." icono="calendario" />}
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
                {d.pagos.map(p => (
                  <li key={p.id} onClick={() => navigate(`/facturas/${p.factura.id}`)} className="py-1.5 flex items-center justify-between gap-3 text-sm cursor-pointer hover:bg-teal-50/40 rounded px-1">
                    <span className="min-w-0 truncate"><b className="font-medium text-slate-800">{p.factura.proveedor}</b> <span className="text-slate-400">· {p.factura.numero_factura ?? 's/n'} · {FORMA_TEXTO[p.forma]}{p.numero_cheque ? ` ${p.numero_cheque}` : ''}</span></span>
                    <span className="flex items-center gap-3 shrink-0"><ChipDecision decision={p.factura.decision} /><span className="tabular-nums w-36 text-right">{fmtARS(p.importe)}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </Armazon>
  )
}
