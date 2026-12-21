// pages/facturas/AgendaPagos.jsx
// Agenda de pagos de Jonatan: ve lo mismo que Administración (las facturas del Cash Flow, con su estado y si ya se pagaron)
// y, además, los pagos de las facturas que cargó y todavía esperan a Santiago (todavía no están en el Cash Flow).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Armazon, AvisoError } from './componentes'
import { CargandoPremium, hoyISO } from '../directorio/utilsDirectorio'
import { listarTodo, listarAgendaCashFlowJonatan, cargarMaestros, modificarDesdeAgenda } from '../../lib/facturasDatos'
import { armarAgendaCashFlow } from '../../lib/facturasUI'
import AgendaVista from './AgendaVista'
import useRefrescar from '../../lib/useRefrescar'

export default function AgendaPagos() {
  const navigate = useNavigate()
  const [datos, setDatos] = useState(null)
  const [movimientos, setMovimientos] = useState(null)
  const [obras, setObras] = useState([])
  const [error, setError] = useState('')
  const [verPasados, setVerPasados] = useState(false)
  const hoy = hoyISO()

  const cargar = () => {
    listarTodo().then(setDatos).catch(e => setError(e.message))
    listarAgendaCashFlowJonatan().then(setMovimientos).catch(e => setError(e.message))
    cargarMaestros().then(m => setObras(m.obras)).catch(() => {})
  }
  useEffect(cargar, [])
  useRefrescar(cargar)      // se actualiza sola al volver a la pestaña y cada minuto

  const editar = async (movimientoId, cambios) => { await modificarDesdeAgenda(movimientoId, cambios); cargar() }

  const filas = useMemo(() => {
    if (!datos || !movimientos) return []
    const delCashFlow = armarAgendaCashFlow(movimientos, {}, hoy)
    // Facturas del módulo que todavía no están en el Cash Flow (esperan a Santiago, devueltas, sin enviar): sus pagos programados.
    const pendientes = datos.facturas.filter(f => !f.incorporada && !['anulada', 'rechazada', 'incorporada'].includes(f.decision))
    const delModulo = pendientes.flatMap(f => (datos.pagosPorFactura[f.id] ?? [])
      .filter(p => p.estado === 'programado' && p.fecha_pago)
      .map(p => ({
        id: `m-${p.id}`, fecha_pago: p.fecha_pago, importe: p.importe, proveedor: f.proveedor, numero_factura: f.numero_factura,
        forma_pago: p.forma, obra_id: datos.obrasPorFactura[f.id]?.[0]?.obra_id ?? null, factura_id: f.id,
        estadoJonatan: f.estado_jonatan, estadoPago: p.fecha_pago < hoy ? 'vencido' : 'programado', decision: f.decision,
      })))
    return [...delCashFlow, ...delModulo]
  }, [datos, movimientos, hoy])

  return (
    <Armazon titulo="Agenda de pagos" descripcion="Lo que hay para pagar, por semana y por día. Tocá una fila para cambiar su estado o su fecha de pago." icono="calendario"
      acciones={<label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={verPasados} onChange={e => setVerPasados(e.target.checked)} />Incluir fechas pasadas</label>}>
      <AvisoError>{error}</AvisoError>
      {(!datos || !movimientos) && !error && <CargandoPremium />}
      {datos && movimientos && <AgendaVista filas={filas} obras={obras} abrir={id => navigate(`/facturas/${id}`)} editar={editar} verPasados={verPasados} />}
    </Armazon>
  )
}
