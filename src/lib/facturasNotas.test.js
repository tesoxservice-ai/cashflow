import test from 'node:test'
import assert from 'node:assert/strict'
import { movimientoUnico, efectoDeNota, creditosDelProveedor, totalCreditos } from './facturasNotas.js'
import { importeEfectivo, importeFacturado } from './importeEfectivo.js'

const M = 1_000_000
const mov = (extra = {}) => ({ id: 'm1', categoria: 'factura', estado: 'proyectado', monto_bruto: 10 * M, monto_neto: null, estado_proyeccion: 'normal', ...extra })

test('NC de $2 M sobre una FC de $10 M antes del pago: caja y presupuesto pasan a $8 M', () => {
  const e = efectoDeNota({ tipo: 'NC', importe_total: 2 * M }, mov())
  assert.equal(e.ok, true)
  assert.equal(e.facturadoDespues, 8 * M)
  assert.equal(e.cajaDespues, 8 * M)
  assert.equal(e.creditoAFavor, false)
  assert.equal(e.afectaCaja, true)
})

test('ND antes del pago suma; varias notas se acumulan sobre lo que ya había', () => {
  const previas = [{ tipo_nota: 'credito', monto: 1 * M }]
  const e = efectoDeNota({ tipo: 'ND', importe_total: 500_000 }, mov(), previas)
  assert.equal(e.facturadoAntes, 9 * M)
  assert.equal(e.facturadoDespues, 9_500_000)
  assert.equal(e.cajaDespues, 9_500_000)
})

test('NC DESPUÉS del pago: la caja no se toca, el presupuesto sí, y queda como crédito a favor', () => {
  const pagado = mov({ estado: 'ejecutado', monto_neto: 9_800_000 })
  const e = efectoDeNota({ tipo: 'NC', importe_total: 2 * M }, pagado)
  assert.equal(e.ok, true)
  assert.equal(e.creditoAFavor, true)
  assert.equal(e.afectaCaja, false)
  assert.equal(e.cajaAntes, 9_800_000)
  assert.equal(e.cajaDespues, 9_800_000)          // el banco ya movió esa plata
  assert.equal(e.facturadoAntes, 10 * M)
  assert.equal(e.facturadoDespues, 8 * M)         // lo facturado sí baja
})

test('ND después del pago no se aplica', () => {
  const e = efectoDeNota({ tipo: 'ND', importe_total: 100 }, mov({ estado: 'ejecutado' }))
  assert.equal(e.ok, false)
  assert.match(e.error, /factura nueva/)
})

test('una NC mayor que lo facturado no se acepta; sin movimiento elegido tampoco', () => {
  assert.equal(efectoDeNota({ tipo: 'NC', importe_total: 11 * M }, mov()).ok, false)
  assert.equal(efectoDeNota({ tipo: 'NC', importe_total: 1 }, null).ok, false)
})

test('una nota que no afecta la caja (llegó después del pago) no mueve importeEfectivo pero sí importeFacturado', () => {
  const m = mov({ estado: 'ejecutado', monto_neto: 9_800_000 })
  const notas = [{ tipo_nota: 'credito', monto: 2 * M, afecta_caja: false }]
  assert.equal(importeEfectivo(m, notas), 9_800_000)
  assert.equal(importeFacturado(m, notas), 8 * M)
  // una nota común (sin la marca, como las que ya existían) sigue sumando a la caja como siempre
  assert.equal(importeEfectivo(mov(), [{ tipo_nota: 'credito', monto: 2 * M }]), 8 * M)
})

test('movimientoUnico: uno solo se elige solo; varios los elige Santiago; los «no cumple» no cuentan', () => {
  assert.equal(movimientoUnico([mov()]).unico.id, 'm1')
  assert.equal(movimientoUnico([mov(), mov({ id: 'm2' })]).unico, null)
  assert.equal(movimientoUnico([mov(), mov({ id: 'm2', estado_proyeccion: 'no_cumple' })]).unico.id, 'm1')
})

test('créditos a favor: se reconoce al proveedor aunque el nombre venga escrito distinto', () => {
  const cs = [{ proveedor: 'WICOM S.A.', importe: 1000 }, { proveedor: 'OTRO SRL', importe: 500 }]
  assert.equal(creditosDelProveedor(cs, 'Wicom SA').length, 1)
  assert.equal(totalCreditos(cs), 1500)
  assert.equal(creditosDelProveedor(cs, 'Nadie').length, 0)
})

import { conNotasAplicadas } from './importeEfectivo.js'
test('conNotasAplicadas: Presupuesto vs. Real ve las facturas netas de notas', () => {
  const movs = [{ id: 'a', monto_bruto: 1000 }, { id: 'b', monto_bruto: 500 }]
  const notas = [{ movimiento_id: 'a', tipo_nota: 'credito', monto: 200 }, { movimiento_id: 'a', tipo_nota: 'debito', monto: 50, afecta_caja: false }]
  assert.deepEqual(conNotasAplicadas(movs, notas).map(m => m.monto_bruto), [850, 500])
  assert.deepEqual(conNotasAplicadas(movs, []).map(m => m.monto_bruto), [1000, 500])
})

import { calcularGastosProyectados } from './proyeccionPresupuesto.js'
test('el gasto proyectado descuenta lo facturado NETO de notas: una NC libera presupuesto', () => {
  const pres = [{ obra_id: 'o1', rubro_id: 'r1', periodo: '2026-12-01', monto: 100 }]
  const factura = { categoria: 'factura', tipo: 'egreso', obra_id: 'o1', rubro_id: 'r1', periodo: '2026-12-01', monto_bruto: 100, estado_proyeccion: 'normal', fecha_pago: '2027-01-10' }
  const hoy = new Date(2026, 11, 11)
  const sinNota = calcularGastosProyectados(pres, [{ ...factura, montoFacturado: 100 }], [], [{ id: 'o1' }], hoy)
  assert.equal(sinNota.length, 0)                                     // todo facturado: no queda saldo
  const conNC = calcularGastosProyectados(pres, [{ ...factura, montoFacturado: 80 }], [], [{ id: 'o1' }], hoy)
  assert.equal(conNC.reduce((s, f) => s + f.saldoProyectado, 0), 20)  // la NC de 20 vuelve a estar disponible
  // sin el campo (pantallas viejas) se sigue usando el bruto, como siempre
  assert.equal(calcularGastosProyectados(pres, [factura], [], [{ id: 'o1' }], hoy).length, 0)
})
