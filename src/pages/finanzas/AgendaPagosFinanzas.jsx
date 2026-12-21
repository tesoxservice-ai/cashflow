// pages/finanzas/AgendaPagosFinanzas.jsx
// Agenda de pagos de Administración: todas las facturas que hay en el Cash Flow, por semana y por día de pago, con el estado que
// les puso Jonatan y si ya se pagaron. La vista es la misma que ve Jonatan (pages/facturas/AgendaVista.jsx).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import SidebarFinanzas, { CLASE_SIDEBAR } from './components/SidebarFinanzas'
import { TONOS, Icono, ICONOS, CargandoPremium, hoyISO } from '../directorio/utilsDirectorio'
import { listarAgendaCashFlow, listarAgendaCashFlowJonatan, cargarMaestros, modificarDesdeAgenda } from '../../lib/facturasDatos'
import { armarAgendaCashFlow } from '../../lib/facturasUI'
import { puedeAprobarFacturas } from '../../lib/permisos'
import AgendaVista from '../facturas/AgendaVista'
import useRefrescar from '../../lib/useRefrescar'

export default function AgendaPagosFinanzas() {
  const { user, perfil } = useAuth()
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [obras, setObras] = useState([])
  const [error, setError] = useState('')
  const [verPasados, setVerPasados] = useState(false)
  const hoy = hoyISO()

  // Misma función de la base que usa Jonatan (resuelve el estado adentro): Administración no puede leer la tabla `facturas`,
  // y leyendo `movimientos` directo las facturas del módulo salían «Sin estado de Jonatan». Si todavía no se corrió
  // sql/facturas_agenda_cashflow_administracion.sql, se cae a la lectura de antes.
  const cargar = () => {
    const traer = listarAgendaCashFlowJonatan()
      .then(movimientos => ({ movimientos, facturasPorId: {} }))
      .catch(() => listarAgendaCashFlow())
    Promise.all([traer, cargarMaestros()])
      .then(([d, m]) => { setDatos(d); setObras(m.obras); setError('') })
      .catch(e => setError(e.message))
  }
  useEffect(cargar, [])
  useRefrescar(cargar)      // si Jonatan cambia un estado, se ve solo

  const filas = useMemo(() => (datos ? armarAgendaCashFlow(datos.movimientos, datos.facturasPorId, hoy) : []), [datos, hoy])
  // La ficha de la factura la abre solo quien aprueba.
  const abrir = puedeAprobarFacturas(user) ? id => navigate(`/finanzas/facturas/${id}`) : null
  // Santiago puede cambiar estados y fechas tocando la fila (igual que Jonatan); Administración solo mira.
  const editar = puedeAprobarFacturas(user) ? async (movimientoId, cambios) => { await modificarDesdeAgenda(movimientoId, cambios); cargar() } : null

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
        {datos && <AgendaVista filas={filas} obras={obras} abrir={abrir} editar={editar} verPasados={verPasados} />}
      </main>
    </div>
  )
}
