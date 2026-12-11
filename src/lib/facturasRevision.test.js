import { test } from 'node:test'
import assert from 'node:assert/strict'
import { impactoPresupuesto, resumenMovimientos } from './facturasRevision.js'

const L = (obra, importe, periodo = '2026-12-01') => ({ obra_id: obra, rubro_id: 'r', periodo, importe })

test('impacto: presupuestado, ya facturado, esta factura y lo que queda', () => {
  const r = impactoPresupuesto([L('o1', 4_000_000)], [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto: 10_000_000 }],
    [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto_bruto: 3_000_000, factura_id: null }])
  assert.deepEqual(r, [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', presupuestado: 10_000_000, facturado: 3_000_000, esta: 4_000_000, quedan: 3_000_000, estado: 'ok' }])
})
test('impacto: se pasa del presupuesto', () => {
  const r = impactoPresupuesto([L('o1', 8_000_000)], [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto: 10_000_000 }],
    [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto_bruto: 5_000_000, factura_id: null }])
  assert.equal(r[0].estado, 'se_pasa'); assert.equal(r[0].quedan, -3_000_000)
})
test('impacto: período sin presupuesto', () => {
  assert.equal(impactoPresupuesto([L('o1', 100)], [], [])[0].estado, 'sin_presupuesto')
})
test('impacto: los movimientos de la propia factura no cuentan como ya facturado', () => {
  const r = impactoPresupuesto([L('o1', 4_000_000)], [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto: 10_000_000 }],
    [{ obra_id: 'o1', rubro_id: 'r', periodo: '2026-12-01', monto_bruto: 4_000_000, factura_id: 'F1' }], 'F1')
  assert.equal(r[0].facturado, 0); assert.equal(r[0].quedan, 6_000_000)
})
test('impacto: dos líneas de la misma obra, rubro y período se suman', () => {
  const r = impactoPresupuesto([L('o1', 1_000_000), L('o1', 2_000_000), L('o2', 5)], [], [])
  assert.equal(r.length, 2); assert.equal(r.find(x => x.obra_id === 'o1').esta, 3_000_000)
})
test('resumen de movimientos: cantidad, total y total por fecha', () => {
  const r = resumenMovimientos([
    { monto_bruto: 1_500_000, fecha_pago: '2026-12-10' }, { monto_bruto: 1_250_000, fecha_pago: '2026-12-10' }, { monto_bruto: 2_250_000, fecha_pago: '2026-12-18' },
  ])
  assert.equal(r.cantidad, 3); assert.equal(r.total, 5_000_000)
  assert.deepEqual(r.porFecha, [{ fecha: '2026-12-10', total: 2_750_000 }, { fecha: '2026-12-18', total: 2_250_000 }])
})
