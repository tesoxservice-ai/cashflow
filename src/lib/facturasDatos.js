// src/lib/facturasDatos.js
//
// Acceso a la base del módulo «Facturas a Pagar». Todo pasa por las tablas y funciones de
// sql/facturas_etapa1.sql y sql/facturas_etapa2.sql; las pantallas no hablan con Supabase directamente.

import { supabase } from '../supabaseClient'
import { traerTodo } from './traerTodo'
import { conNotasAplicadas } from './importeEfectivo'
import { generarMovimientos } from './facturasNegocio'
import { clasificarCoincidencias } from './facturasUI'
import { movimientosDePropuesta, paraLaBase } from './facturasCambios'

const falla = (error, mensaje) => { if (error) throw new Error(`${mensaje} (${error.message})`) }

export async function cargarMaestros() {
  const [o, r] = await Promise.all([
    traerTodo(() => supabase.from('obras').select('id, codigo, nombre, activa').order('id')),
    traerTodo(() => supabase.from('rubros').select('id, nombre, tipo, activo').order('id')),
  ])
  falla(o.error, 'No se pudieron cargar las obras')
  falla(r.error, 'No se pudieron cargar los rubros')
  const obras = (o.data ?? []).filter(x => x.activa !== false).sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es', { numeric: true }))
  // Solo rubros de gasto de obra: sin «Ventas» ni los rubros generales (sueldos, bancarios...), que no son facturas de proveedores de obra.
  const rubros = (r.data ?? []).filter(x => x.activo !== false && x.tipo === 'obra' && x.nombre !== 'Ventas').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  return { obras, rubros }
}

// Todas las facturas con sus obras y pagos, para la bandeja, la lista y la agenda.
export async function listarTodo() {
  const [f, o, p, sol] = await Promise.all([
    traerTodo(() => supabase.from('facturas').select('*').order('created_at', { ascending: false }).order('id')),
    traerTodo(() => supabase.from('factura_obras').select('*').order('id')),
    traerTodo(() => supabase.from('factura_pagos').select('*').order('fecha_pago').order('id')),
    traerTodo(() => supabase.from('solicitudes_cambio').select('id, factura_id, tipo, estado, cambios, motivo, pedida_en').eq('estado', 'pendiente').order('id')),
  ])
  // Los pedidos de cambio son un agregado: si la base todavía no tiene las columnas de la etapa 4, la lista igual se muestra.
  falla(f.error, 'No se pudieron cargar las facturas')
  falla(o.error, 'No se pudieron cargar las obras de las facturas')
  falla(p.error, 'No se pudieron cargar los pagos')
  const obrasPorFactura = {}, pagosPorFactura = {}
  ;(o.data ?? []).forEach(x => { (obrasPorFactura[x.factura_id] ??= []).push(x) })
  ;(p.data ?? []).forEach(x => { (pagosPorFactura[x.factura_id] ??= []).push(x) })
  const pedidosPorFactura = {}
  ;((sol.error ? [] : sol.data) ?? []).forEach(x => { (pedidosPorFactura[x.factura_id] ??= []).push(x) })
  return { facturas: f.data ?? [], obrasPorFactura, pagosPorFactura, pedidosPorFactura }
}

// Agenda de Administración: todas las facturas que están en el Cash Flow (egresos categoría «factura») y, para las que vienen
// del módulo, el estado que les puso Jonatan.
export async function listarAgendaCashFlow() {
  const columnas = 'id, tipo, categoria, estado, estado_proyeccion, fecha_pago, monto_bruto, proveedor_cliente, numero_factura, forma_pago, obra_id, factura_id'
  const traerMovs = cols => traerTodo(() => supabase.from('movimientos').select(cols)
    .eq('categoria', 'factura').eq('tipo', 'egreso').not('fecha_pago', 'is', null).order('id'))
  const [conEstado, f] = await Promise.all([
    traerMovs(`${columnas}, estado_jonatan`),
    traerTodo(() => supabase.from('facturas').select('id, estado_jonatan, decision').order('id')),
  ])
  // `estado_jonatan` en movimientos lo agrega sql/movimientos_estado_jonatan.sql: si todavía no se corrió, la agenda se ve igual sin ese dato.
  const m = conEstado.error ? await traerMovs(columnas) : conEstado
  falla(m.error, 'No se pudieron cargar los movimientos')
  falla(f.error, 'No se pudieron cargar las facturas')
  return { movimientos: m.data ?? [], facturasPorId: Object.fromEntries((f.data ?? []).map(x => [x.id, x])) }
}

// Lo mismo que ve Administración, para la agenda de Jonatan: todas las facturas del Cash Flow, con su estado ya resuelto.
// Va por una función de la base porque Jonatan no puede leer `movimientos` (sql/facturas_agenda_cashflow_jonatan.sql).
export async function listarAgendaCashFlowJonatan() {
  const { data, error } = await supabase.rpc('agenda_cashflow_facturas')
  falla(error, 'No se pudo cargar la agenda (falta correr el SQL de la agenda en Supabase)')
  return data ?? []
}

export async function obtenerFactura(id) {
  const [f, o, p, n, e, sol] = await Promise.all([
    supabase.from('facturas').select('*').eq('id', id).maybeSingle(),
    supabase.from('factura_obras').select('*').eq('factura_id', id).order('id'),
    supabase.from('factura_pagos').select('*').eq('factura_id', id).order('fecha_pago').order('id'),
    supabase.from('facturas').select('*').eq('factura_original_id', id).order('created_at'),
    supabase.from('factura_eventos').select('*').eq('factura_id', id).order('creado_en', { ascending: false }).limit(200),
    supabase.from('solicitudes_cambio').select('*').eq('factura_id', id).order('pedida_en', { ascending: false }),
  ])
  falla(f.error, 'No se pudo cargar la factura')
  falla(o.error, 'No se pudieron cargar las obras')
  falla(p.error, 'No se pudieron cargar los pagos')
  falla(n.error, 'No se pudieron cargar las notas')
  return { factura: f.data, obras: o.data ?? [], pagos: p.data ?? [], notas: n.data ?? [], eventos: e.data ?? [], pedidos: (sol.error ? [] : sol.data) ?? [] }
}

// Alta o edición, todo en una sola operación (todo o nada). Devuelve el id.
export async function guardarFactura(factura, obras, pagos) {
  const { data, error } = await supabase.rpc('guardar_factura', { p_factura: factura, p_obras: obras, p_pagos: pagos })
  falla(error, 'No se pudo guardar la factura')
  return data
}

export async function cambiarEstadoJonatan(id, estado) {
  const { error } = await supabase.from('facturas').update({ estado_jonatan: estado }).eq('id', id)
  falla(error, 'No se pudo cambiar el estado')
}

// Agenda de pagos: cambia el estado y/o la fecha de pago de una fila tocándola (sql/facturas_agenda_editar.sql).
// Sirve para filas del módulo y para las cargas viejas de la planilla. Devuelve cuántos movimientos cambiaron de fecha.
export async function modificarDesdeAgenda(movimientoId, { estado = null, fecha = null } = {}) {
  const { data, error } = await supabase.rpc('agenda_modificar', { p_movimiento_id: movimientoId, p_estado: estado, p_fecha: fecha })
  falla(error, 'No se pudo guardar el cambio (si dice que no existe la función, falta correr el SQL de la agenda en Supabase)')
  return data ?? 0
}

export async function actualizarObservaciones(id, observaciones) {
  const { error } = await supabase.from('facturas').update({ observaciones: observaciones || null }).eq('id', id)
  falla(error, 'No se pudieron guardar las observaciones')
}

// «Agregar nota» (NC o ND) sobre una factura: se carga como una fila más, atada a la original. Devuelve el id de la nota.
// Queda en «Aprobada»; después la pantalla la aplica sola con incorporarAutomatico() (si no se puede, queda esperando a Santiago).
export async function agregarNota(factura, { tipo, numero, importe, fecha }) {
  const { data, error } = await supabase.from('facturas').insert({
    tipo, proveedor: factura.proveedor, numero_factura: numero, importe_total: importe, fecha_factura: fecha || null,
    factura_original_id: factura.id, estado_jonatan: 'Aprobada', rubro_id: factura.rubro_id, periodo: factura.periodo,
  }).select('id').single()
  falla(error, 'No se pudo agregar la nota')
  return data.id
}

export async function proveedoresConocidos() {
  const { data, error } = await supabase.rpc('proveedores_conocidos')
  falla(error, 'No se pudieron cargar los proveedores')
  return (data ?? []).map(r => r.proveedor)
}

export async function buscarCoincidentes(numero, monto, excluirId = null) {
  const { data, error } = await supabase.rpc('facturas_coincidentes', { p_numero: numero || '', p_monto: monto ?? null, p_excluir: excluirId })
  falla(error, 'No se pudo comprobar si la factura ya está cargada')
  return (data ?? []).map(r => ({ ...r, monto: Number(r.monto) }))
}

export async function presupuestoDisponible(obraId, rubroId, periodo) {
  const { data, error } = await supabase.rpc('presupuesto_disponible', { p_obra: obraId, p_rubro: rubroId, p_periodo: periodo })
  falla(error, 'No se pudo consultar el presupuesto')
  const r = (data ?? [])[0]
  return { presupuestado: Number(r?.presupuestado ?? 0), facturado: Number(r?.facturado ?? 0) }
}

// ── Lado de Santiago (etapa 3): bandeja, revisión y decisión ────────────────────────────────────

// Cambios y anulaciones pedidos (de cualquier estado) desde una fecha, para el centro de novedades.
export async function listarSolicitudesDesde(desdeISO) {
  const { data, error } = await supabase.from('solicitudes_cambio').select('id, factura_id, tipo, estado, pedida_en, resuelta_en, motivo').gte('pedida_en', desdeISO).order('pedida_en', { ascending: false })
  if (error) return []      // si la base todavía no tiene las columnas de la etapa 4, las novedades se ven igual sin los cambios
  return data ?? []
}

// Para el globito del menú: lo que espera la decisión de Santiago + lo que llegó desde su última visita a «Novedades de facturas»
// (desdeISO; sin fecha, solo lo que espera decisión). Cada cosa se cuenta una sola vez.
export async function contarPendientes(desdeISO = null) {
  const [a, b] = await Promise.all([
    supabase.from('facturas').select('id', { count: 'exact', head: true }).in('tipo', ['FC', 'OP', 'NC', 'ND'])
      .or(desdeISO ? `decision.eq.pendiente_santiago,created_at.gt.${desdeISO}` : 'decision.eq.pendiente_santiago'),
    supabase.from('solicitudes_cambio').select('id', { count: 'exact', head: true })
      .or(desdeISO ? `estado.eq.pendiente,pedida_en.gt.${desdeISO}` : 'estado.eq.pendiente'),
  ])
  falla(a.error, 'No se pudieron contar las facturas pendientes')
  return (a.count ?? 0) + (b.error ? 0 : (b.count ?? 0))
}

export async function cuentaGalicia() {
  const { data, error } = await supabase.from('cuentas').select('id, nombre').order('nombre')
  falla(error, 'No se pudo cargar la cuenta del banco')
  return (data.find(c => c.nombre === 'Galicia') ?? (data.length === 1 ? data[0] : null))?.id ?? null
}

// Presupuesto y facturado de las obras que toca una factura, para mostrar el impacto.
export async function datosDeImpacto(obraIds) {
  const ids = [...new Set(obraIds)]
  if (!ids.length) return { presupuestos: [], facturados: [] }
  const [p, m] = await Promise.all([
    traerTodo(() => supabase.from('presupuestos').select('id, obra_id, rubro_id, periodo, monto').in('obra_id', ids).order('id')),
    traerTodo(() => supabase.from('movimientos').select('id, obra_id, rubro_id, periodo, monto_bruto, factura_id, estado_proyeccion')
      .eq('categoria', 'factura').eq('tipo', 'egreso').in('obra_id', ids).order('id')),
  ])
  falla(p.error, 'No se pudieron cargar los presupuestos')
  falla(m.error, 'No se pudieron cargar los movimientos')
  // Lo facturado es neto de notas de crédito y débito (si la base todavía no tiene la tabla de notas, queda el bruto).
  const { data: notas } = await supabase.from('notas').select('*')
  return { presupuestos: p.data, facturados: conNotasAplicadas(m.data.filter(x => x.estado_proyeccion !== 'no_cumple'), notas ?? []) }
}

export async function movimientosDeFactura(id) {
  const { data, error } = await supabase.from('movimientos').select('id, obra_id, rubro_id, periodo, monto_bruto, fecha_pago, forma_pago, estado, estado_proyeccion')
    .eq('factura_id', id).order('fecha_pago')
  falla(error, 'No se pudieron cargar los movimientos de la factura')
  return data ?? []
}

export async function nombresDeUsuarios() {
  const { data } = await supabase.from('usuarios').select('id, nombre, apellido')
  return Object.fromEntries((data ?? []).map(u => [u.id, `${u.nombre} ${u.apellido}`]))
}

// Acepta la factura: crea sus movimientos proyectados en una sola operación (todo o nada).
export async function aprobarFactura(facturaId, cuentaId, movimientos) {
  const payload = movimientos.map(m => ({ factura_obra_id: m.factura_obra_id, factura_pago_id: m.factura_pago_id, monto_bruto: m.monto_bruto }))
  const { data, error } = await supabase.rpc('aprobar_factura', { p_factura_id: facturaId, p_cuenta_id: cuentaId, p_movimientos: payload })
  falla(error, 'No se pudo aceptar la factura')
  return data
}

// decision: 'devuelta' (vuelve a Jonatan con tu comentario) o 'rechazada'.
export async function resolverFactura(facturaId, decision, comentario) {
  const { error } = await supabase.rpc('resolver_factura', { p_factura_id: facturaId, p_decision: decision, p_comentario: comentario })
  falla(error, 'No se pudo guardar la decisión')
}

// ── Cambios después de aprobar (etapa 4) ────────────────────────────────────────────────────────

// Jonatan: pide cambiar una factura ya incorporada. propuesta = { factura, obras, pagos } (cómo quedaría); resumen = [{campo, antes, despues}].
export async function pedirCambio(facturaId, propuesta, resumen) {
  const { data, error } = await supabase.rpc('pedir_cambio', { p_factura_id: facturaId, p_tipo: 'cambio', p_propuesta: propuesta, p_resumen: resumen, p_motivo: null })
  falla(error, 'No se pudo enviar el pedido de cambio')
  return data
}
export async function pedirAnulacion(facturaId, motivo) {
  const { data, error } = await supabase.rpc('pedir_cambio', { p_factura_id: facturaId, p_tipo: 'anulacion', p_propuesta: null, p_resumen: null, p_motivo: motivo })
  falla(error, 'No se pudo enviar el pedido de anulación')
  return data
}
export async function retirarPedido(id) {
  const { error } = await supabase.rpc('retirar_pedido', { p_solicitud_id: id })
  falla(error, 'No se pudo retirar el pedido')
}

// Santiago: resolver.
export async function aceptarCambio(solicitudId, movimientos, comentario) {
  const { data, error } = await supabase.rpc('aceptar_cambio', { p_solicitud_id: solicitudId, p_movimientos: movimientos, p_comentario: comentario || null })
  falla(error, 'No se pudo aceptar el cambio')
  return data
}
export async function aceptarAnulacion(solicitudId, comentario) {
  const { data, error } = await supabase.rpc('aceptar_anulacion', { p_solicitud_id: solicitudId, p_comentario: comentario || null })
  falla(error, 'No se pudo aceptar la anulación')
  return data
}
export async function rechazarCambio(solicitudId, comentario) {
  const { error } = await supabase.rpc('rechazar_cambio', { p_solicitud_id: solicitudId, p_comentario: comentario })
  falla(error, 'No se pudo rechazar el pedido')
}
export async function anularFactura(facturaId, motivo) {
  const { data, error } = await supabase.rpc('anular_factura', { p_factura_id: facturaId, p_motivo: motivo })
  falla(error, 'No se pudo anular la factura')
  return data
}

// ── Sin aprobación de Santiago (16/12/2026) ─────────────────────────────────────────────────────
// Lo que carga Jonatan impacta directo en el Cash Flow: estas funciones hacen, apenas él guarda, lo mismo que antes hacía Santiago al aceptar.
// Son las MISMAS funciones de la base de siempre (con todos sus controles); sql/facturas_sin_aprobacion.sql solo abre quién las puede llamar.
// Ninguna tira error: devuelven { aplicado, motivo }. Si no se pudo (duplicada probable, importes que no cierran, un pago ya hecho...), todo
// queda como antes (esperando en la bandeja de Santiago) y `motivo` dice por qué, para mostrárselo a Jonatan.

// Factura o nota que quedó esperando a Santiago → entra al Cash Flow.
export async function incorporarAutomatico(facturaId) {
  try {
    const r = await obtenerFactura(facturaId)
    const f = r.factura
    if (!f || f.incorporada || f.decision !== 'pendiente_santiago') return { aplicado: false, motivo: null }
    if (['NC', 'ND'].includes(f.tipo)) {
      await aprobarNota(f.id, null)      // sin elegir movimiento: si la factura tiene varios, se reparte proporcional
      return { aplicado: true, motivo: null }
    }
    // Una duplicada probable (mismo número con otro proveedor escrito, o mismo proveedor e importe) la mira Santiago.
    const coin = clasificarCoincidencias(await buscarCoincidentes(f.numero_factura, f.importe_total, f.id),
      { proveedor: f.proveedor, numero: f.numero_factura, monto: Number(f.importe_total) })
    if (coin.exactas.length || coin.probables.length) {
      return { aplicado: false, motivo: 'Se parece a otra factura ya cargada (mismo número o mismo proveedor e importe): la tiene que mirar Santiago por si está repetida.' }
    }
    const movs = generarMovimientos(f, r.obras, r.pagos, { cuentaId: 'x', userId: 'x' })
    await aprobarFactura(f.id, null, movs)   // sin cuenta: la base usa Galicia
    return { aplicado: true, motivo: null }
  } catch (e) { return { aplicado: false, motivo: e.message } }
}

// Cambio pedido sobre una factura ya incorporada (pedirCambio ya devolvió el id del pedido).
export async function aplicarCambioAutomatico(solicitudId, propuesta) {
  try {
    await aceptarCambio(solicitudId, paraLaBase(movimientosDePropuesta(propuesta)), 'Aplicado directo (sin aprobación de Santiago)')
    return { aplicado: true, motivo: null }
  } catch (e) { return { aplicado: false, motivo: e.message } }
}

// Anulación pedida sobre una factura ya incorporada.
export async function aplicarAnulacionAutomatica(solicitudId) {
  try { await aceptarAnulacion(solicitudId, 'Aplicado directo (sin aprobación de Santiago)'); return { aplicado: true, motivo: null } }
  catch (e) { return { aplicado: false, motivo: e.message } }
}

// Movimientos de una factura con lo que hace falta para compararlos (sin los «no cumple»).
export async function movimientosVivosDeFactura(id) {
  const { data, error } = await supabase.from('movimientos')
    .select('id, factura_obra_id, factura_pago_id, obra_id, rubro_id, periodo, monto_bruto, monto_neto, fecha_pago, forma_pago, estado, estado_proyeccion')
    .eq('factura_id', id).order('fecha_pago')
  falla(error, 'No se pudieron cargar los movimientos de la factura')
  return (data ?? []).filter(m => m.estado_proyeccion !== 'no_cumple')
}

// Pedidos pendientes de todas las facturas (bandeja de Santiago).
export async function listarPedidosPendientes() {
  const { data, error } = await supabase.from('solicitudes_cambio').select('*').eq('estado', 'pendiente').order('pedida_en')
  falla(error, 'No se pudieron cargar los pedidos pendientes')
  return data ?? []
}

// ── Notas de crédito y débito (etapa 5) ─────────────────────────────────────────────────────────

// Santiago acepta una NC/ND de Jonatan y la aplica a un movimiento de la factura original.
// movimientoId puede ser null si la factura tiene un solo movimiento.
export async function aprobarNota(notaId, movimientoId) {
  const { data, error } = await supabase.rpc('aprobar_nota', { p_nota_id: notaId, p_movimiento_id: movimientoId ?? null })
  falla(error, 'No se pudo aceptar la nota')
  return data
}

// Las notas ya aplicadas a movimientos (tabla `notas`), de una lista de movimientos.
export async function notasDeMovimientos(movimientoIds) {
  if (!movimientoIds.length) return []
  const { data, error } = await supabase.from('notas').select('*').in('movimiento_id', movimientoIds)
  falla(error, 'No se pudieron cargar las notas de los movimientos')
  return data ?? []
}

// Créditos a favor con proveedores (NC que llegaron después del pago y todavía no se descontaron). Si la base
// todavía no tiene la etapa 5, devuelve una lista vacía.
export async function creditosAFavor() {
  const { data, error } = await supabase.rpc('creditos_a_favor')
  if (error) return []
  return data ?? []
}
export async function aplicarCredito(notaId, comentario) {
  const { error } = await supabase.rpc('aplicar_credito', { p_nota_id: notaId, p_comentario: comentario || null })
  falla(error, 'No se pudo marcar el crédito como aplicado')
}
