// components/CardsRetenciones.jsx
// Una fila de 4 cards del Directorio con las retenciones a favor: hoy, a 30, a 60 y a 90 días.
// Tocando cualquiera se despliega, debajo, el detalle por impuesto (IVA, Ganancias, Ingresos Brutos con cada provincia).
// Está pensada para que el Directorio lo vea de un vistazo sin entrar a otra pantalla; la pantalla completa sigue en la pestaña "Retenciones".
//
// - Hoy = lo que ya tenemos a favor (lo carga Finanzas desde las declaraciones juradas, tabla retenciones_saldos).
// - A 30/60/90 días = ese saldo + lo que van a retener los cobros proyectados hasta esa fecha − lo que se gasta en los vencimientos
//   de IVA e IIBB (estimado, ver lib/retencionesResumen.js). Ganancias queda en cero al cierre del ejercicio (31/12).
// - SUSS no se calcula.

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabaseClient'
import { ordenarSaldos, retencionesPorHorizonte, saldosVigentes } from '../lib/retencionesResumen'
import { CARD, TONOS, ico, fmtARS, fmtFecha, hoyISO } from '../pages/directorio/utilsDirectorio'

const CARDS = [
  { dias: 0,  label: 'Retenciones a favor hoy', icono: 'billetera' },
  { dias: 30, label: 'Retenciones a 30 días',   icono: 'tendencia' },
  { dias: 60, label: 'Retenciones a 60 días',   icono: 'calendario' },
  { dias: 90, label: 'Retenciones a 90 días',   icono: 'calendario' },
]
const TITULOS_COLUMNA = ['Hoy', '30 días', '60 días', '90 días']

const Chevron = ({ abierto, className = '' }) => (
  <svg className={`w-4 h-4 transition-transform duration-200 ${abierto ? 'rotate-180' : ''} ${className}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
  </svg>
)

export default function CardsRetenciones({ combinados }) {
  const [filas, setFilas] = useState(null)   // lo cargado en retenciones_saldos (null = cargando)
  const [abierto, setAbierto] = useState(false)
  const [col, setCol] = useState(0)          // columna resaltada: la de la card que se tocó
  const [iibbAbierto, setIibbAbierto] = useState(false)
  const hoy = hoyISO()

  useEffect(() => {
    let vivo = true
    // Si la tabla todavía no existe o no se puede leer, igual se muestra lo que se va a retener con los cobros proyectados.
    supabase.from('retenciones_saldos').select('*').then(({ data }) => { if (vivo) setFilas(data ?? []) })
    return () => { vivo = false }
  }, [])

  const { saldos, fechaDato } = useMemo(() => ordenarSaldos(saldosVigentes(filas, hoy).filter(f => String(f.clave).startsWith('saldo:'))), [filas, hoy])
  const horizontes = useMemo(() => retencionesPorHorizonte(combinados, saldos, hoy, undefined, undefined, { desde: fechaDato }), [combinados, saldos, hoy, fechaDato])
  const hayDatoSaldos = Object.keys(saldos).length > 0

  if (filas === null) return null

  const tocar = i => {
    if (abierto && col === i) setAbierto(false)
    else { setAbierto(true); setCol(i) }
  }

  const subDe = (h, i) => {
    if (i === 0) return hayDatoSaldos ? `Según declaraciones juradas${fechaDato ? ` al ${fmtFecha(fechaDato)}` : ''}` : 'Todavía no cargadas'
    const partes = [h.seSuma > 0 && `+ ${fmtARS(h.seSuma)} que te retienen`, h.seUsa > 0 && `− ${fmtARS(h.seUsa)} que usás`].filter(Boolean)
    return `${partes.length ? `${partes.join(' · ')} · ` : ''}al ${fmtFecha(h.fecha)}`
  }

  // Filas del detalle: IVA, Ganancias, Ingresos Brutos (con cada provincia al desplegar) y otras si hay.
  const valor = (clave, h) => h.tipos.find(t => t.clave === clave)?.total ?? 0
  const grupo = (g, h) => h.porGrupo[g] ?? 0
  const provincias = horizontes[0].tipos.filter(t => t.grupo === 'iibb')
    .filter(t => horizontes.some(h => valor(t.clave, h) !== 0))
  const hayOtras = horizontes.some(h => grupo('otras', h) !== 0)

  const celda = (n, i, fuerte = false) => (
    <td key={i} className={`px-4 py-2.5 text-right tabular-nums text-sm ${fuerte ? 'font-bold text-slate-900' : 'text-slate-700'} ${abierto && col === i ? 'bg-emerald-50/60' : ''}`}>
      {n !== 0 ? fmtARS(n) : <span className="text-slate-300">—</span>}
    </td>
  )

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {CARDS.map((c, i) => {
          const h = horizontes[i]
          const activa = abierto && col === i
          const sinDato = i === 0 && !hayDatoSaldos
          return (
            <button key={c.dias} type="button" onClick={() => tocar(i)} aria-expanded={activa}
              className={`${CARD} p-4 sm:p-5 flex items-center gap-3.5 min-w-0 text-left transition-shadow hover:shadow-md ${activa ? 'ring-2 ring-emerald-200' : ''}`}>
              <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${TONOS.emerald}`}>{ico(c.icono)}</div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-slate-500 leading-snug">{c.label}</p>
                <p className={`text-xl font-bold tabular-nums tracking-tight whitespace-nowrap mt-0.5 ${sinDato ? 'text-slate-300' : 'text-emerald-600'}`}>
                  {sinDato ? '—' : fmtARS(h.total)}
                </p>
                <p className="text-xs text-slate-400 mt-0.5 leading-snug">{subDe(h, i)}</p>
              </div>
              <Chevron abierto={activa} className="text-slate-300 shrink-0" />
            </button>
          )
        })}
      </div>

      {abierto && (
        <div className={`${CARD} overflow-hidden`}>
          <div className="px-5 pt-4 pb-2 flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Retenciones a favor, por impuesto</p>
              <p className="text-xs text-slate-400 mt-0.5">Lo que ya tenemos a favor, más lo que van a retener los clientes, menos lo que se usa cada mes para pagar IVA e Ingresos Brutos. Es un estimado.</p>
            </div>
            <button type="button" onClick={() => setAbierto(false)} className="text-xs font-semibold text-slate-400 hover:text-slate-600 shrink-0">Cerrar</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70">
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Impuesto</th>
                  {TITULOS_COLUMNA.map((t, i) => (
                    <th key={t} className={`px-4 py-2.5 text-right text-[11px] font-semibold text-slate-400 uppercase tracking-wider ${col === i ? 'bg-emerald-50/60' : ''}`}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-100/80">
                  <td className="px-4 py-2.5 text-sm text-slate-700">IVA</td>
                  {horizontes.map((h, i) => celda(grupo('iva', h), i))}
                </tr>
                <tr className="border-b border-slate-100/80">
                  <td className="px-4 py-2.5 text-sm text-slate-700">Ganancias</td>
                  {horizontes.map((h, i) => celda(grupo('ganancias', h), i))}
                </tr>
                <tr className={`${provincias.length > 0 ? 'cursor-pointer hover:bg-slate-50/60' : ''} border-b border-slate-100/80`}
                  onClick={provincias.length > 0 ? () => setIibbAbierto(v => !v) : undefined}>
                  <td className="px-4 py-2.5 text-sm text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      Ingresos Brutos (IIBB)
                      {provincias.length > 0 && <Chevron abierto={iibbAbierto} className="text-slate-400 w-3.5 h-3.5" />}
                    </span>
                  </td>
                  {horizontes.map((h, i) => celda(grupo('iibb', h), i))}
                </tr>
                {iibbAbierto && provincias.map(p => (
                  <tr key={p.clave} className="border-b border-slate-100/80 bg-slate-50/40">
                    <td className="pl-9 pr-4 py-2 text-xs text-slate-500">{p.etiqueta}</td>
                    {horizontes.map((h, i) => (
                      <td key={i} className={`px-4 py-2 text-right tabular-nums text-xs text-slate-500 ${col === i ? 'bg-emerald-50/60' : ''}`}>
                        {valor(p.clave, h) !== 0 ? fmtARS(valor(p.clave, h)) : <span className="text-slate-300">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                {hayOtras && (
                  <tr className="border-b border-slate-100/80">
                    <td className="px-4 py-2.5 text-sm text-slate-700">Otras retenciones</td>
                    {horizontes.map((h, i) => celda(grupo('otras', h), i))}
                  </tr>
                )}
                <tr className="border-t border-slate-200 bg-slate-50/50">
                  <td className="px-4 py-2.5 text-sm font-bold text-slate-900">Total</td>
                  {horizontes.map((h, i) => celda(h.total, i, true))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
