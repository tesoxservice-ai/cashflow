import { test } from 'node:test'
import assert from 'node:assert/strict'
import { armarNovedades, coincideBusqueda, clasificarCoincidencias, contarBandeja, agruparAgenda, lunesDe, netoConNotas, sePuedeEditar } from './facturasUI.js'

test('duplicado exacto: mismo proveedor (aunque escrito distinto) + mismo número', () => {
  const c = [{ origen: 'cash_flow', proveedor: 'FEITO DANIEL', numero_factura: '0001-00001234', monto: 500 }]
  const r = clasificarCoincidencias(c, { proveedor: 'Daniel Feito', numero: '0001-00001234', monto: 999 })
  assert.equal(r.exactas.length, 1); assert.equal(r.probables.length, 0)
})
test('duplicado probable: mismo número con el proveedor escrito muy distinto', () => {
  const c = [{ proveedor: 'Constructora Norte SA', numero_factura: '7-3909', monto: 500 }]
  const r = clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '7-3909', monto: 500 })
  assert.equal(r.exactas.length, 0); assert.equal(r.probables.length, 1)
})
test('duplicado probable: mismo proveedor e importe con otro número', () => {
  const c = [{ proveedor: 'Pinturas del Sur SRL', numero_factura: '0001-55', monto: 1000 }]
  assert.equal(clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '0001-56', monto: 1000 }).probables.length, 1)
  assert.equal(clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '0001-56', monto: 1001 }).probables.length, 0)
})
test('mismo importe con otro proveedor y otro número no es duplicado', () => {
  const c = [{ proveedor: 'Otro Proveedor', numero_factura: '9', monto: 1000 }]
  const r = clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '10', monto: 1000 })
  assert.equal(r.exactas.length + r.probables.length, 0)
})
test('Excel convierte 7-3909 en fecha: se sigue detectando', () => {
  const c = [{ proveedor: 'Proveedor SA', numero_factura: 'jul-09', monto: 1 }]
  assert.equal(clasificarCoincidencias(c, { proveedor: 'Proveedor SA', numero: '7-3909', monto: 5 }).exactas.length, 1)
})

const obra = importe => ({ obra_id: 'o', rubro_id: 'r', periodo: '2026-12-01', importe })
const pago = (importe, fecha, estado = 'programado') => ({ forma: 'transferencia', importe, fecha_pago: fecha, estado })

test('bandeja: para completar, devueltas, esperando, vencen esta semana, vencidas y con nota', () => {
  const hoy = '2026-12-09'
  const facturas = [
    { id: 'a', tipo: 'FC', decision: 'sin_solicitud', incorporada: false, importe_total: 100 },     // sin obras ni pagos
    { id: 'b', tipo: 'FC', decision: 'devuelta', incorporada: false, importe_total: 100 },          // completa y devuelta
    { id: 'c', tipo: 'FC', decision: 'pendiente_santiago', incorporada: false, importe_total: 100 },
    { id: 'd', tipo: 'FC', decision: 'incorporada', incorporada: true, importe_total: 100 },        // vencida
    { id: 'e', tipo: 'FC', decision: 'anulada', incorporada: false, importe_total: 100 },           // no cuenta
    { id: 'n1', tipo: 'NC', decision: 'pendiente_santiago', factura_original_id: 'd', importe_total: 10 },
  ]
  const obras = { b: [obra(100)], c: [obra(100)], d: [obra(100)] }
  const pagos = { b: [pago(100, '2026-12-30')], c: [pago(100, '2026-12-12')], d: [pago(100, '2026-12-01')] }
  const r = contarBandeja(facturas, obras, pagos, hoy)
  assert.deepEqual(r.paraCompletar, ['a'])
  assert.deepEqual(r.devueltas, ['b'])
  assert.deepEqual(r.esperando, ['c'])
  assert.deepEqual(r.vencenSemana, ['c'])
  assert.deepEqual(r.vencidas, ['d'])
  assert.deepEqual(r.conNota, ['d'])
})
test('bandeja: un pago ya pagado no vence', () => {
  const r = contarBandeja([{ id: 'x', tipo: 'FC', decision: 'incorporada', incorporada: true, importe_total: 5 }],
    { x: [obra(5)] }, { x: [pago(5, '2026-12-01', 'pagado')] }, '2026-12-09')
  assert.deepEqual(r.vencidas, [])
})

test('lunes de la semana', () => {
  assert.equal(lunesDe('2026-12-09'), '2026-12-07') // miércoles
  assert.equal(lunesDe('2026-12-07'), '2026-12-07')
  assert.equal(lunesDe('2026-12-13'), '2026-12-07') // domingo
})
test('agenda: agrupa por semana y por día con totales', () => {
  const g = agruparAgenda([
    { fecha_pago: '2026-12-10', importe: 100.5 }, { fecha_pago: '2026-12-10', importe: 50 },
    { fecha_pago: '2026-12-18', importe: 200 }, { fecha_pago: '2026-12-09', importe: 10 },
  ])
  assert.equal(g.length, 2)
  assert.equal(g[0].semana, '2026-12-07'); assert.equal(g[0].total, 160.5)
  assert.deepEqual(g[0].dias.map(d => d.fecha), ['2026-12-09', '2026-12-10'])
  assert.equal(g[0].dias[1].total, 150.5)
  assert.equal(g[1].semana, '2026-12-14')
})

test('neto: factura $10 M − NC $2 M + ND $0,5 M; las rechazadas no cuentan', () => {
  const notas = [
    { tipo: 'NC', importe_total: 2_000_000, decision: 'incorporada' },
    { tipo: 'ND', importe_total: 500_000, decision: 'pendiente_santiago' },
    { tipo: 'NC', importe_total: 999, decision: 'rechazada' },
  ]
  assert.equal(netoConNotas(10_000_000, notas), 8_500_000)
  assert.equal(netoConNotas(10_000_000, []), 10_000_000)
})
test('se puede editar solo si no está incorporada, anulada ni rechazada', () => {
  assert.equal(sePuedeEditar({ decision: 'sin_solicitud', incorporada: false }), true)
  assert.equal(sePuedeEditar({ decision: 'devuelta', incorporada: false }), true)
  assert.equal(sePuedeEditar({ decision: 'pendiente_santiago', incorporada: false }), true)
  assert.equal(sePuedeEditar({ decision: 'incorporada', incorporada: true }), false)
  assert.equal(sePuedeEditar({ decision: 'anulada', incorporada: false }), false)
})

import { describirEvento, armarLineaDeTiempo } from './facturasUI.js'

test('línea de tiempo: describe cambios con antes y después, y ignora lo que no aporta', () => {
  const e = describirEvento({ tipo: 'facturas.update', detalle: { antes: { fecha_cashflow: '2026-12-10', updated_at: 'a', decision: 'x' }, despues: { fecha_cashflow: '2026-12-20', updated_at: 'b', decision: 'y' } } })
  assert.deepEqual(e.detalle, [{ campo: 'Fecha de cash flow', antes: '2026-12-10', despues: '2026-12-20' }])
  assert.equal(describirEvento({ tipo: 'facturas.update', detalle: { antes: { decision: 'a' }, despues: { decision: 'b' } } }), null)
  assert.equal(describirEvento({ tipo: 'algo.raro', detalle: {} }), null)
})
test('línea de tiempo: un guardado que toca varias obras y pagos se muestra una sola vez', () => {
  const t = '2026-12-09T10:00:00.000Z'
  const evs = [
    { tipo: 'factura_pagos.insert', creado_en: t, detalle: {} }, { tipo: 'factura_pagos.insert', creado_en: t, detalle: {} },
    { tipo: 'factura_obras.insert', creado_en: t, detalle: {} }, { tipo: 'factura_obras.insert', creado_en: t, detalle: {} },
    { tipo: 'estado_jonatan', creado_en: t, detalle: { accion: 'crear_solicitud', estado_nuevo: 'Pre Aprobada', estado_anterior: 'Pendiente' } },
  ]
  const r = armarLineaDeTiempo(evs)
  assert.equal(r.length, 3)
  assert.match(r[2].titulo, /Pre Aprobada/)
  assert.match(r[2].nota, /Santiago/)
})

import { armarAgendaCashFlow } from './facturasUI.js'

test('agenda de Administración: toma el estado que puso Jonatan y marca pagado / vencido / programado', () => {
  const mov = (id, extra) => ({ id, tipo: 'egreso', categoria: 'factura', estado: 'proyectado', fecha_pago: '2026-12-20', monto_bruto: 100, proveedor_cliente: 'X', ...extra })
  const facturas = { f1: { estado_jonatan: 'Pre Aprobada' }, f2: { estado_jonatan: 'Aprobada' } }
  const r = armarAgendaCashFlow([
    mov('a', { factura_id: 'f1' }),
    mov('b', { factura_id: 'f2', estado: 'ejecutado', fecha_pago: '2026-12-10' }),
    mov('c', { fecha_pago: '2026-12-01' }),                       // histórico, sin factura del módulo, ya pasó y no se pagó
    mov('d', { estado_proyeccion: 'no_cumple' }),                  // no se cumple: afuera
    mov('e', { fecha_pago: null }),                                // sin fecha: afuera
    mov('f', { categoria: 'sueldo' }),                             // no es factura: afuera
    mov('g', { tipo: 'ingreso' }),                                 // no es egreso: afuera
  ], facturas, '2026-12-14')
  assert.deepEqual(r.map(x => x.id), ['a', 'b', 'c'])
  assert.deepEqual(r.map(x => x.estadoJonatan), ['Pre Aprobada', 'Aprobada', null])
  assert.deepEqual(r.map(x => x.estadoPago), ['programado', 'pagado', 'vencido'])
  // Un movimiento viejo (sin factura del módulo) usa el estado copiado de la planilla; si tiene factura, manda el de la factura.
  const v = armarAgendaCashFlow([mov('h', { estado_jonatan: 'Aprobada' }), mov('i', { factura_id: 'f1', estado_jonatan: 'Aprobada' })], facturas, '2026-12-14')
  assert.deepEqual(v.map(x => x.estadoJonatan), ['Aprobada', 'Pre Aprobada'])
})

test('armarNovedades: factura, nota, cambio y anulación, lo más nuevo primero, y solo lo posterior a la fecha', () => {
  const facturas = [
    { id: 'a', tipo: 'FC', decision: 'incorporada', created_at: '2026-12-10T10:00:00Z' },
    { id: 'b', tipo: 'NC', decision: 'pendiente_santiago', created_at: '2026-12-12T10:00:00Z', factura_original_id: 'a' },
    { id: 'c', tipo: 'FC', decision: 'devuelta', created_at: '2026-11-01T10:00:00Z' },
  ]
  const solicitudes = [
    { id: 's1', factura_id: 'a', tipo: 'cambio', estado: 'aceptada', pedida_en: '2026-12-11T10:00:00Z' },
    { id: 's2', factura_id: 'a', tipo: 'anulacion', estado: 'pendiente', pedida_en: '2026-12-13T10:00:00Z' },
    { id: 's3', factura_id: 'zzz', tipo: 'cambio', estado: 'pendiente', pedida_en: '2026-12-13T11:00:00Z' },
  ]
  const n = armarNovedades(facturas, solicitudes, '2026-12-01T00:00:00Z')
  assert.deepEqual(n.map(x => [x.clase, x.estado]), [['anulacion', 'esperando'], ['nota', 'esperando'], ['cambio', 'aplicado'], ['factura', 'en_cashflow']])
  assert.equal(armarNovedades(facturas, solicitudes, '').length, 5)
})

test('caso Losa: mismo proveedor y mismo número escrito distinto («1-961» / «C 00001-00000961») es repetida aunque el importe difiera', () => {
  const c = [{ origen: 'cash_flow', proveedor: 'LOSA RODOLFO ERNESTO', numero_factura: 'C 00001-00000961', monto: 93775 }]
  const r = clasificarCoincidencias(c, { proveedor: 'LOSA RODOLFO ERNESTO', numero: '1-961', monto: 77500 })
  assert.equal(r.exactas.length, 1)
})
test('mismo proveedor e importe con y sin 21 % de IVA es repetida probable', () => {
  const c = [{ proveedor: 'Pinturas del Sur SRL', numero_factura: '0001-55', monto: 93775 }]
  assert.equal(clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '0001-99', monto: 77500 }).probables.length, 1)
  assert.equal(clasificarCoincidencias(c, { proveedor: 'Pinturas del Sur', numero: '0001-99', monto: 80000 }).probables.length, 0)
})
test('mismo número de factura en otro punto de venta NO es repetida (1-961 contra 2-961)', () => {
  const c = [{ proveedor: 'Otro SA', numero_factura: '2-961', monto: 1 }]
  const r = clasificarCoincidencias(c, { proveedor: 'LOSA RODOLFO ERNESTO', numero: '1-961', monto: 5 })
  assert.equal(r.exactas.length + r.probables.length, 0)
})

test('buscador de la agenda: proveedor, número, obra, estado e importe; sin importar mayúsculas ni acentos', () => {
  const fila = { proveedor: 'LOSA RODOLFO ERNESTO', numero_factura: 'C 00001-00000961', importe: 93775, estadoJonatan: 'Pre Aprobada' }
  const q = t => coincideBusqueda(fila, t, '670')
  assert.equal(q(''), true)
  assert.equal(q('losa'), true)
  assert.equal(q('LOSA 961'), true)
  assert.equal(q('rodolfo ernesto'), true)
  assert.equal(q('670'), true)
  assert.equal(q('pre aprobada'), true)
  assert.equal(q('93.775'), true)
  assert.equal(q('93775'), true)
  assert.equal(q('losa 962'), false)
  assert.equal(q('bruno'), false)
  assert.equal(coincideBusqueda({ proveedor: 'Pinturería Ñandú', importe: 1 }, 'pintureria nandu'), true)
})

test('agenda: dentro de cada día, orden alfabético por proveedor (los del mismo proveedor quedan juntos)', () => {
  const g = agruparAgenda([
    { fecha_pago: '2026-12-10', proveedor: 'Zeta SA', numero_factura: '1-5', importe: 10 },
    { fecha_pago: '2026-12-10', proveedor: 'álamo SRL', numero_factura: '1-9', importe: 20 },
    { fecha_pago: '2026-12-10', proveedor: 'Bruno Debora', numero_factura: '2-3', importe: 30 },
    { fecha_pago: '2026-12-10', proveedor: 'Álamo SRL', numero_factura: '1-10', importe: 40 },
    { fecha_pago: '2026-12-09', proveedor: 'Zeta SA', numero_factura: '1-1', importe: 5 },
  ])
  assert.deepEqual(g[0].dias.map(d => d.fecha), ['2026-12-09', '2026-12-10'])
  assert.deepEqual(g[0].dias[1].pagos.map(p => `${p.proveedor}|${p.numero_factura}`),
    ['álamo SRL|1-9', 'Álamo SRL|1-10', 'Bruno Debora|2-3', 'Zeta SA|1-5'])
})
