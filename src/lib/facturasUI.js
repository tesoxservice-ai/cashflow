// src/lib/facturasUI.js
//
// Lógica de las pantallas de Jonatan (módulo «Facturas a Pagar»), en funciones puras para poder probarla:
//   · cómo se ve cada decisión de Santiago,
//   · duplicados exactos y probables (reutiliza la comparación del importador actual),
//   · contadores de la bandeja de trabajo,
//   · agenda de pagos por semana,
//   · neto de una factura con sus notas.

import { mismoNro, mismoNroCompleto, mismoProveedor } from './facturasTexto.js'
import { validarFactura, aCentavos, deCentavos } from './facturasNegocio.js'

export const PLAZOS = ['7', '10', '15', '30', 'pari passu']
export const APROBADORES = ['FURINI', 'PERALTA', 'ENRIQUE']

// Cómo le aparece a Jonatan lo que decidió Santiago.
export const DECISION_VISTA = {
  sin_solicitud:      { texto: 'Sin enviar',               tono: 'slate' },
  pendiente_santiago: { texto: 'En revisión de Santiago',  tono: 'amber' },
  incorporada:        { texto: 'Incorporada al Cash Flow', tono: 'emerald' },
  devuelta:           { texto: 'Devuelta por Administración',    tono: 'rose' },
  rechazada:          { texto: 'Rechazada',                tono: 'rose' },
  anulada:            { texto: 'Anulada',                  tono: 'slate' },
}

// ¿Jonatan puede editarla directo? Solo si no está en el Cash Flow, ni anulada ni rechazada.
export const sePuedeEditar = f => !f.incorporada && !['incorporada', 'anulada', 'rechazada'].includes(f.decision)

// ── Duplicados ─────────────────────────────────────────────────────────────────────────────────

// candidatas: lo que devuelve facturas_coincidentes() ([{origen, proveedor, numero_factura, monto, ...}])
// nueva: { proveedor, numero, monto }
//   exacta   = mismo proveedor + mismo número  → se bloquea
//   probable = mismo número con otro proveedor escrito, o mismo proveedor e importe con otro número → se advierte
export function clasificarCoincidencias(candidatas, nueva) {
  const exactas = [], probables = []
  for (const c of candidatas ?? []) {
    const nro = nueva.numero ? (mismoNro(c.numero_factura, nueva.numero) === true || mismoNroCompleto(c.numero_factura, nueva.numero)) : false
    const prov = nueva.proveedor ? mismoProveedor(c.proveedor, nueva.proveedor) : false
    // El mismo importe, o el mismo con / sin 21 % de IVA (una copia cargada con IVA y la otra sin).
    const a = Number(c.monto), b = Number(nueva.monto)
    const monto = Math.abs(a - b) < 0.01 || Math.abs(a - b * 1.21) < 1 || Math.abs(a * 1.21 - b) < 1
    if (nro && prov) exactas.push(c)
    else if (nro || (prov && monto)) probables.push(c)
  }
  return { exactas, probables }
}

// ── Bandeja de trabajo ─────────────────────────────────────────────────────────────────────────

const sumarDias = (iso, d) => {
  const f = new Date(`${iso}T12:00:00`)
  f.setDate(f.getDate() + d)
  return f.toISOString().slice(0, 10)
}

// facturas: [{id, tipo, decision, incorporada, importe_total}] (FC/OP/NC/ND),
// obrasPorFactura: { id: [{importe,...}] }, pagosPorFactura: { id: [{importe, fecha_pago, estado, forma}] }
// Devuelve { paraCompletar, devueltas, esperando, vencenSemana, vencidas, conNota } → arrays de ids.
export function contarBandeja(facturas, obrasPorFactura, pagosPorFactura, hoyISO) {
  const r = { paraCompletar: [], devueltas: [], esperando: [], vencenSemana: [], vencidas: [], conNota: [] }
  const limite = sumarDias(hoyISO, 7)
  const vivas = facturas.filter(f => ['FC', 'OP'].includes(f.tipo))
  for (const f of vivas) {
    const abierta = !['anulada', 'rechazada'].includes(f.decision)
    if (!abierta) continue
    const obras = obrasPorFactura[f.id] ?? [], pagos = pagosPorFactura[f.id] ?? []
    if (!f.incorporada && f.decision !== 'incorporada' && validarFactura(f, obras, pagos).length) r.paraCompletar.push(f.id)
    if (f.decision === 'devuelta') r.devueltas.push(f.id)
    if (f.decision === 'pendiente_santiago') r.esperando.push(f.id)
    const programados = pagos.filter(p => p.estado === 'programado' && p.fecha_pago)
    if (programados.some(p => p.fecha_pago < hoyISO)) r.vencidas.push(f.id)
    if (programados.some(p => p.fecha_pago >= hoyISO && p.fecha_pago <= limite)) r.vencenSemana.push(f.id)
  }
  const conNotaPendiente = new Set(
    facturas.filter(n => ['NC', 'ND'].includes(n.tipo) && n.decision === 'pendiente_santiago' && n.factura_original_id).map(n => n.factura_original_id))
  r.conNota = vivas.filter(f => conNotaPendiente.has(f.id)).map(f => f.id)
  return r
}

// ── Novedades (centro de notificaciones de Santiago) ───────────────────────────────────────────
// Qué fue llegando de Jonatan, más nuevo primero. facturas: filas de `facturas` (FC, OP, NC, ND); solicitudes: filas de `solicitudes_cambio`
// (cambios y anulaciones sobre facturas ya incorporadas); desdeISO: solo lo posterior a esa fecha.
//   clase:  'factura' | 'nota' | 'cambio' | 'anulacion'
//   estado: 'en_cashflow' | 'esperando' | 'devuelta' | 'rechazada' | 'anulada' | 'borrador' | 'aplicado' | 'rechazado'
const ESTADO_DE_DECISION = { incorporada: 'en_cashflow', pendiente_santiago: 'esperando', devuelta: 'devuelta', rechazada: 'rechazada', anulada: 'anulada', sin_solicitud: 'borrador' }
export function armarNovedades(facturas = [], solicitudes = [], desdeISO = '') {
  const porId = Object.fromEntries(facturas.map(f => [f.id, f]))
  const eventos = []
  for (const f of facturas) {
    if (!f.created_at || f.created_at < desdeISO) continue
    eventos.push({ id: 'f-' + f.id, fecha: f.created_at, clase: ['NC', 'ND'].includes(f.tipo) ? 'nota' : 'factura', factura: f, estado: ESTADO_DE_DECISION[f.decision] ?? 'borrador' })
  }
  for (const s of solicitudes) {
    const f = porId[s.factura_id]
    if (!f || !s.pedida_en || s.pedida_en < desdeISO) continue
    eventos.push({ id: 's-' + s.id, fecha: s.pedida_en, clase: s.tipo === 'anulacion' ? 'anulacion' : 'cambio', factura: f, solicitud: s,
      estado: s.estado === 'aceptada' ? 'aplicado' : s.estado === 'rechazada' ? 'rechazado' : 'esperando' })
  }
  return eventos.sort((a, b) => b.fecha.localeCompare(a.fecha))
}

// ── Agenda de pagos ────────────────────────────────────────────────────────────────────────────

// Lunes de la semana de una fecha ISO.
export function lunesDe(iso) {
  const f = new Date(`${iso}T12:00:00`)
  const dia = (f.getDay() + 6) % 7 // lunes = 0
  f.setDate(f.getDate() - dia)
  return f.toISOString().slice(0, 10)
}

// pagos: [{fecha_pago, importe, ...}] → [{ semana, total, dias: [{ fecha, total, pagos: [...] }] }] ordenado por fecha y, dentro de cada día,
// por proveedor en orden alfabético (así las facturas de un mismo proveedor quedan juntas), después por número de factura y por importe.
const porProveedor = (a, b) => String(a.proveedor ?? '').localeCompare(String(b.proveedor ?? ''), 'es', { sensitivity: 'base', ignorePunctuation: true })
export function agruparAgenda(pagos) {
  const semanas = new Map()
  const orden = (a, b) => a.fecha_pago.localeCompare(b.fecha_pago) || porProveedor(a, b)
    || String(a.numero_factura ?? '').localeCompare(String(b.numero_factura ?? ''), 'es', { numeric: true }) || Number(b.importe) - Number(a.importe)
  for (const p of [...pagos].sort(orden)) {
    const s = lunesDe(p.fecha_pago)
    if (!semanas.has(s)) semanas.set(s, { semana: s, total: 0, dias: new Map() })
    const sem = semanas.get(s)
    sem.total += aCentavos(p.importe)
    if (!sem.dias.has(p.fecha_pago)) sem.dias.set(p.fecha_pago, { fecha: p.fecha_pago, total: 0, pagos: [] })
    const d = sem.dias.get(p.fecha_pago)
    d.total += aCentavos(p.importe)
    d.pagos.push(p)
  }
  return [...semanas.values()].map(s => ({
    semana: s.semana, total: deCentavos(s.total),
    dias: [...s.dias.values()].map(d => ({ ...d, total: deCentavos(d.total) })),
  }))
}

// ── Agenda de pagos de Administración (sobre las facturas que hay en el Cash Flow) ─────────────

// movimientos: filas de `movimientos` (egresos de categoría «factura»); facturasPorId: { id: { estado_jonatan, ... } }.
// Devuelve las filas listas para agruparAgenda(): una por movimiento con fecha de pago, sin los «no se cumple».
//   estadoJonatan = lo que Jonatan puso en su factura (Pendiente, Pre Aprobada, Aprobada, OP DIRECTA...); null si el movimiento
//                   no viene del módulo (carga histórica) y por lo tanto Jonatan no lo marcó.
//   estadoPago    = 'pagado' (ya ejecutado), 'vencido' (sigue proyectado y la fecha ya pasó) o 'programado'.
// Buscador de la agenda: cada palabra escrita tiene que aparecer en el proveedor, el número, el código de obra, el estado o el importe
// (sin importar mayúsculas, acentos ni puntos). «961», «losa 961», «670» o «93775» encuentran lo que corresponde.
const plano = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export function coincideBusqueda(fila, texto, codigoObra = '') {
  const palabras = plano(texto).split(/\s+/).filter(Boolean)
  if (!palabras.length) return true
  const letras = plano(`${fila.proveedor ?? ''} ${fila.numero_factura ?? ''} ${codigoObra} ${fila.estadoJonatan ?? ''}`)
  const importe = String(Math.round(Number(fila.importe) || 0))
  return palabras.every(w => letras.includes(w) || (/^[\d.,]+$/.test(w) && importe.includes(w.replace(/[.,]/g, ''))))
}

export function armarAgendaCashFlow(movimientos, facturasPorId = {}, hoy) {
  return (movimientos ?? [])
    .filter(m => m.tipo === 'egreso' && m.categoria === 'factura' && m.fecha_pago && m.estado_proyeccion !== 'no_cumple')
    .map(m => ({
      id: m.id,
      fecha_pago: m.fecha_pago,
      importe: m.monto_bruto,
      proveedor: m.proveedor_cliente,
      numero_factura: m.numero_factura,
      forma_pago: m.forma_pago,
      obra_id: m.obra_id,
      factura_id: m.factura_id ?? null,
      // Si viene del módulo, el estado de su factura (se actualiza solo); si es una carga vieja, el que se copió de la planilla de Jonatan.
      estadoJonatan: (m.factura_id && facturasPorId[m.factura_id]?.estado_jonatan) || m.estado_jonatan || null,
      estadoPago: m.estado === 'ejecutado' ? 'pagado' : m.fecha_pago < hoy ? 'vencido' : 'programado',
    }))
}

// ── Neto con notas ─────────────────────────────────────────────────────────────────────────────

// notas: filas de `facturas` con tipo NC / ND. Cuentan todas salvo las rechazadas, anuladas o devueltas
// (las que todavía esperan a Santiago se muestran como parte del neto, marcadas como pendientes en pantalla).
export function netoConNotas(importeTotal, notas = []) {
  let c = aCentavos(importeTotal)
  for (const n of notas) {
    if (['rechazada', 'anulada', 'devuelta'].includes(n.decision)) continue
    c += (n.tipo === 'ND' ? 1 : -1) * aCentavos(n.importe_total)
  }
  return deCentavos(c)
}

// ── Línea de tiempo ────────────────────────────────────────────────────────────────────────────

export const ETIQUETA_CAMPO = {
  proveedor: 'Proveedor', numero_factura: 'N° de factura', importe_total: 'Importe', fecha_factura: 'Fecha de la factura',
  periodo: 'Período', plazo_dias: 'Plazo (días)', plazo_texto: 'Plazo', fecha_comprometida: 'Fecha comprometida',
  fecha_cashflow: 'Fecha de cash flow', aprobador_obra: 'Aprobador de obra', estado_jonatan: 'Estado',
  observaciones: 'Observaciones', estado_pago: 'Estado de pago',
}

const TEXTO_ACCION = {
  crear_solicitud:   'Le llegó a Santiago para que la acepte',
  misma_solicitud:   'Cambió el estado (sigue esperando a Santiago, es la misma solicitud)',
  solo_registrar:    'Cambió el estado (ya estaba incorporada: no vuelve a la bandeja de Santiago)',
  confirmar_anulada: 'Estaba anulada: hay que confirmar con Santiago antes de volver a enviarla',
  avisar_anular:     'Ya estaba en el Cash Flow: se le avisa a Santiago por si quiere anularla (el Cash Flow no se toca)',
  retirar_solicitud: 'Salió de la bandeja de Santiago',
}

// Un evento de factura_eventos → { titulo, detalle: [{campo, antes, despues}] } o null si no aporta nada al usuario.
export function describirEvento(ev) {
  const d = ev.detalle ?? {}
  switch (ev.tipo) {
    case 'facturas.insert': return { titulo: 'Se cargó la factura', detalle: [] }
    case 'facturas.update': {
      const detalle = Object.keys(ETIQUETA_CAMPO)
        .filter(k => JSON.stringify(d.antes?.[k] ?? null) !== JSON.stringify(d.despues?.[k] ?? null))
        .map(k => ({ campo: ETIQUETA_CAMPO[k], antes: d.antes?.[k] ?? null, despues: d.despues?.[k] ?? null }))
      return detalle.length ? { titulo: 'Se modificó la factura', detalle } : null
    }
    case 'factura_obras.insert': case 'factura_obras.update': case 'factura_obras.delete':
      return { titulo: 'Se actualizó el reparto entre obras', detalle: [], agrupar: 'obras' }
    case 'factura_pagos.insert': case 'factura_pagos.update': case 'factura_pagos.delete':
      return { titulo: 'Se actualizaron los pagos', detalle: [], agrupar: 'pagos' }
    case 'estado_jonatan':
      return { titulo: `Estado: ${d.estado_anterior ?? '—'} → ${d.estado_nuevo}`, detalle: [], nota: TEXTO_ACCION[d.accion] ?? null }
    case 'aprobada':
      if (d.nota) return { titulo: 'Santiago aceptó la nota', detalle: [], nota: d.credito_a_favor ? 'Llegó después del pago: queda como crédito a favor con el proveedor.' : 'Se aplicó al movimiento de la factura.' }
      return { titulo: 'Santiago la incorporó al Cash Flow', detalle: [], nota: d.movimientos ? `Se crearon ${d.movimientos} movimientos.` : null }
    case 'nota_incorporada': return { titulo: `Santiago aceptó la ${d.tipo === 'ND' ? 'nota de débito' : 'nota de crédito'} ${d.numero ?? 's/n'}`, detalle: [], nota: d.credito_a_favor ? 'Llegó después del pago: crédito a favor.' : null }
    case 'credito_aplicado': return { titulo: 'Santiago marcó el crédito como aplicado', detalle: [], nota: d.comentario ?? null }
    case 'devuelta': return { titulo: 'Santiago la devolvió', detalle: [], nota: d.comentario ?? null }
    case 'rechazada': return { titulo: 'Santiago la rechazó', detalle: [], nota: d.comentario ?? null }
    case 'anulada': return { titulo: 'Santiago la anuló', detalle: [], nota: d.motivo ?? null }
    case 'cambio_pedido': return { titulo: 'Jonatan pidió un cambio', detalle: (d.cambios ?? []).map(c => ({ campo: c.campo, antes: c.antes ?? null, despues: c.despues ?? null })) }
    case 'anulacion_pedida': return { titulo: 'Jonatan pidió anular la factura', detalle: [], nota: d.motivo ?? null }
    case 'pedido_retirado': return { titulo: 'Jonatan retiró su pedido', detalle: [] }
    case 'cambio_aceptado': return { titulo: 'Santiago aceptó el cambio', detalle: [], nota: [d.movimientos != null && `Quedaron ${d.movimientos} movimientos en el Cash Flow.`, d.comentario].filter(Boolean).join(' ') || null }
    case 'cambio_rechazado': return { titulo: 'Santiago rechazó el pedido', detalle: [], nota: d.comentario ?? null }
    case 'fecha_movida_en_cashflow': return { titulo: 'Se movió la fecha de un pago en el Cash Flow', detalle: [{ campo: 'Fecha de pago', antes: d.antes ?? null, despues: d.despues ?? null }] }
    default: return null
  }
}

// Eventos (del más nuevo al más viejo) → entradas legibles. Un guardado toca varias filas de obras y pagos a la vez:
// se juntan en una sola línea por guardado.
export function armarLineaDeTiempo(eventos) {
  const salida = []
  for (const ev of eventos) {
    const d = describirEvento(ev)
    if (!d) continue
    const previa = salida[salida.length - 1]
    if (d.agrupar && previa?.agrupar === d.agrupar && Math.abs(new Date(previa.cuando) - new Date(ev.creado_en)) < 5000) continue
    salida.push({ ...d, cuando: ev.creado_en, quien: ev.usuario_email })
  }
  return salida
}
