// App.jsx
// Árbol de rutas completo con Ventas Proyectadas para ambos roles.

import { Routes, Route, Navigate } from 'react-router-dom'

import Login                        from './pages/Login'
import DashboardOperaciones         from './pages/operaciones/DashboardOperaciones'
import Presupuestos                 from './pages/operaciones/Presupuestos'
import PresupuestoVsRealOperaciones from './pages/operaciones/PresupuestoVsReal'
import VentasProyectadasOp          from './pages/operaciones/VentasProyectadas'
import DashboardFinanzas            from './pages/finanzas/DashboardFinanzas'
import Obras                        from './pages/finanzas/Obras'
import CashFlow                     from './pages/finanzas/CashFlow'
import PresupuestoVsReal            from './pages/finanzas/PresupuestoVsReal'
import VentasProyectadasFin         from './pages/finanzas/VentasProyectadas'
import Fima                         from './pages/finanzas/Fima'
import Historial                    from './pages/finanzas/Historial'
import ImportarFacturas             from './pages/finanzas/ImportarFacturas'
import FacturasBandeja              from './pages/finanzas/FacturasBandeja'
import FacturaRevision              from './pages/finanzas/FacturaRevision'
import HistorialProyeccionesPagina  from './pages/finanzas/HistorialProyeccionesPagina'
import RetencionesPagina            from './pages/finanzas/RetencionesPagina'
import MargenPorObra                from './pages/MargenPorObra'
import FacturasInicio               from './pages/facturas/FacturasInicio'
import NuevaFactura                 from './pages/facturas/NuevaFactura'
import DetalleFactura               from './pages/facturas/DetalleFactura'
import AgendaPagos                  from './pages/facturas/AgendaPagos'
import DashboardDirectorio          from './pages/directorio/Dashboard'
import ProtectedRoute               from './components/ProtectedRoute'
import { useAuth }                  from './context/AuthContext'
import { puedeEditarPresupuestosEnFinanzas, puedeImportarFacturas, puedeGuardarSnapshots, puedeCargarFacturas, puedeAprobarFacturas } from './lib/permisos'

// Importar facturas: solo Santiago.
function SoloImportadorFacturas({ children }) {
  const { user } = useAuth()
  return puedeImportarFacturas(user) ? children : <Navigate to="/finanzas" replace />
}

// Bandeja y revisión de facturas de Jonatan: solo Santiago.
function SoloAprobadorFacturas({ children }) {
  const { user } = useAuth()
  return puedeAprobarFacturas(user) ? children : <Navigate to="/finanzas" replace />
}

// Módulo «Facturas a Pagar»: Jonatan (rol facturas) y Santiago. Cualquier otro vuelve a su pantalla de inicio.
function SoloFacturas({ children }) {
  const { user, perfil } = useAuth()
  return puedeCargarFacturas(user, perfil) ? children : <Navigate to="/login" replace />
}

// Historial de proyecciones dentro de Finanzas: solo Santiago (el Directorio lo ve en su panel).
function SoloFotosProyeccion({ children }) {
  const { user, perfil } = useAuth()
  return puedeGuardarSnapshots(user, perfil) ? children : <Navigate to="/finanzas" replace />
}

// Presupuestos dentro de Finanzas: solo quien tiene el permiso puntual (Santiago). El resto vuelve al inicio.
function SoloEditorPresupuestos({ children }) {
  const { user } = useAuth()
  return puedeEditarPresupuestosEnFinanzas(user) ? children : <Navigate to="/finanzas" replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<Login />} />

      {/* ── Operaciones ───────────────────────────────────────── */}
      <Route path="/operaciones" element={
        <ProtectedRoute rolRequerido="operaciones"><DashboardOperaciones /></ProtectedRoute>
      } />
      <Route path="/operaciones/presupuestos" element={
        <ProtectedRoute rolRequerido="operaciones"><Presupuestos /></ProtectedRoute>
      } />
      <Route path="/operaciones/obras" element={
        <ProtectedRoute rolRequerido="operaciones"><Obras /></ProtectedRoute>
      } />
      <Route path="/operaciones/presupuesto" element={
        <ProtectedRoute rolRequerido="operaciones"><PresupuestoVsRealOperaciones /></ProtectedRoute>
      } />
      <Route path="/operaciones/ventas" element={
        <ProtectedRoute rolRequerido="operaciones"><VentasProyectadasOp /></ProtectedRoute>
      } />
      <Route path="/operaciones/margen" element={
        <ProtectedRoute rolRequerido="operaciones"><MargenPorObra /></ProtectedRoute>
      } />

      {/* ── Finanzas ──────────────────────────────────────────── */}
      <Route path="/finanzas" element={
        <ProtectedRoute rolRequerido="finanzas"><DashboardFinanzas /></ProtectedRoute>
      } />
      <Route path="/finanzas/obras" element={
        <ProtectedRoute rolRequerido="finanzas"><Obras /></ProtectedRoute>
      } />
      <Route path="/finanzas/cashflow" element={
        <ProtectedRoute rolRequerido="finanzas"><CashFlow /></ProtectedRoute>
      } />
      <Route path="/finanzas/presupuesto" element={
        <ProtectedRoute rolRequerido="finanzas"><PresupuestoVsReal /></ProtectedRoute>
      } />
      <Route path="/finanzas/presupuestos" element={
        <ProtectedRoute rolRequerido="finanzas"><SoloEditorPresupuestos><Presupuestos /></SoloEditorPresupuestos></ProtectedRoute>
      } />
      <Route path="/finanzas/importar-facturas" element={
        <ProtectedRoute rolRequerido="finanzas"><SoloImportadorFacturas><ImportarFacturas /></SoloImportadorFacturas></ProtectedRoute>
      } />
      <Route path="/finanzas/facturas" element={
        <ProtectedRoute rolRequerido="finanzas"><SoloAprobadorFacturas><FacturasBandeja /></SoloAprobadorFacturas></ProtectedRoute>
      } />
      <Route path="/finanzas/facturas/:id" element={
        <ProtectedRoute rolRequerido="finanzas"><SoloAprobadorFacturas><FacturaRevision /></SoloAprobadorFacturas></ProtectedRoute>
      } />
      <Route path="/finanzas/historial-proyecciones" element={
        <ProtectedRoute rolRequerido="finanzas"><SoloFotosProyeccion><HistorialProyeccionesPagina /></SoloFotosProyeccion></ProtectedRoute>
      } />
      <Route path="/finanzas/retenciones" element={
        <ProtectedRoute rolRequerido="finanzas"><RetencionesPagina /></ProtectedRoute>
      } />
      <Route path="/finanzas/ventas" element={
        <ProtectedRoute rolRequerido="finanzas"><VentasProyectadasFin /></ProtectedRoute>
      } />
      <Route path="/finanzas/fima" element={
        <ProtectedRoute rolRequerido="finanzas"><Fima /></ProtectedRoute>
      } />
      <Route path="/finanzas/historial" element={
        <ProtectedRoute rolRequerido="finanzas"><Historial /></ProtectedRoute>
      } />
      <Route path="/finanzas/margen" element={
        <ProtectedRoute rolRequerido="finanzas"><MargenPorObra /></ProtectedRoute>
      } />

      {/* ── Facturas a Pagar (Jonatan y Santiago) ─────────────── */}
      <Route path="/facturas" element={<ProtectedRoute><SoloFacturas><FacturasInicio /></SoloFacturas></ProtectedRoute>} />
      <Route path="/facturas/nueva" element={<ProtectedRoute><SoloFacturas><NuevaFactura /></SoloFacturas></ProtectedRoute>} />
      <Route path="/facturas/agenda" element={<ProtectedRoute><SoloFacturas><AgendaPagos /></SoloFacturas></ProtectedRoute>} />
      <Route path="/facturas/:id" element={<ProtectedRoute><SoloFacturas><DetalleFactura /></SoloFacturas></ProtectedRoute>} />
      <Route path="/facturas/:id/editar" element={<ProtectedRoute><SoloFacturas><NuevaFactura /></SoloFacturas></ProtectedRoute>} />

      {/* ── Directorio (solo lectura) ─────────────────────────── */}
      <Route path="/directorio" element={
        <ProtectedRoute rolRequerido="directorio"><DashboardDirectorio /></ProtectedRoute>
      } />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}