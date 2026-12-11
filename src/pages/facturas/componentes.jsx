// pages/facturas/componentes.jsx
// Piezas compartidas por las pantallas de «Facturas a Pagar»: armazón con la barra superior y las solapas,
// etiquetas de colores y formatos.

import { NavLink } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import TopNav from '../../components/TopNav'
import { TONOS, Icono, ICONOS, fmtARS, fmtFecha } from '../directorio/utilsDirectorio'
import { DECISION_VISTA } from '../../lib/facturasUI'

const SOLAPAS = [
  { ruta: '/facturas', texto: 'Mis facturas', fin: true },
  { ruta: '/facturas/nueva', texto: 'Nueva factura' },
  { ruta: '/facturas/agenda', texto: 'Agenda de pagos' },
]

export function Armazon({ titulo, descripcion, icono = 'lista', acciones, children }) {
  const { perfil } = useAuth()
  return (
    <div className="min-h-screen" style={{ backgroundColor: '#f0f7fa' }}>
      <TopNav perfil={perfil} />
      <main className="px-5 sm:px-8 py-6 max-w-[1400px] mx-auto space-y-6">
        <nav className="flex gap-1 border-b border-slate-200">
          {SOLAPAS.map(s => (
            <NavLink key={s.ruta} to={s.ruta} end={s.fin}
              className={({ isActive }) => `px-4 py-2.5 text-sm font-semibold -mb-px border-b-2 transition-colors ${isActive ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {s.texto}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4">
            <span className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${TONOS.teal}`}><Icono {...ICONOS[icono]} className="w-6 h-6" /></span>
            <div>
              <h1 className="text-slate-900 text-2xl font-extrabold tracking-tight">{titulo}</h1>
              {descripcion && <p className="text-slate-400 text-sm mt-0.5">{descripcion}</p>}
            </div>
          </div>
          {acciones}
        </div>
        {children}
      </main>
    </div>
  )
}

const TONO_CHIP = {
  slate: 'bg-slate-100 text-slate-600', amber: 'bg-amber-100 text-amber-800', emerald: 'bg-emerald-100 text-emerald-700',
  rose: 'bg-rose-100 text-rose-700', sky: 'bg-sky-100 text-sky-700',
}
export const Chip = ({ tono = 'slate', children }) => (
  <span className={`inline-block text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${TONO_CHIP[tono]}`}>{children}</span>
)
export function ChipDecision({ decision }) {
  const v = DECISION_VISTA[decision] ?? DECISION_VISTA.sin_solicitud
  return <Chip tono={v.tono}>{v.texto}</Chip>
}

export const AvisoError = ({ children }) => children
  ? <div className="bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl px-4 py-3">{children}</div> : null

export const mesDe = iso => (iso ? iso.slice(0, 7) : '')                    // '2026-12-01' → '2026-12'
export const fmtMes = iso => {
  if (!iso) return '—'
  const [a, m] = iso.slice(0, 7).split('-')
  return `${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(m) - 1]} ${a}`
}
export const FORMA_TEXTO = { transferencia: 'Transferencia', echeq: 'eCheq', debito_automatico: 'Débito automático' }

// Un valor de «Qué cambia» legible: importes en pesos, fechas en d/m/aaaa.
export const fmtValor = (campo, v) => {
  if (v == null || v === '') return '—'
  if (campo === 'Importe' && !Number.isNaN(Number(v))) return fmtARS(v)
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtFecha(v)
  return String(v)
}

// Lista de cambios [{campo, antes, despues}] (lo que se guarda con cada pedido).
export function ListaCambios({ cambios }) {
  if (!cambios?.length) return null
  return (
    <ul className="text-sm space-y-1">
      {cambios.map((x, i) => (
        <li key={i} className="text-slate-700">
          <span className="font-semibold">{x.campo}:</span>{' '}
          {x.antes != null && x.antes !== '' && <><span className="text-slate-400 line-through">{fmtValor(x.campo, x.antes)}</span> → </>}
          <b>{fmtValor(x.campo, x.despues)}</b>
        </li>
      ))}
    </ul>
  )
}
