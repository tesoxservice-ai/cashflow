import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estadoComoPropuesta, diferencias, resumenParaGuardar, movimientosDePropuesta, compararMovimientos, paraLaBase, pedidoPendiente, hayPagosEjecutados } from './facturasCambios.js'

const f = { proveedor: 'P SA', numero_factura: '1-1', importe_total: '10000000.00', periodo: '2026-12-01', rubro_id: 'r', fecha_factura: '2026-12-01', plazo_dias: 30, plazo_texto: null, fecha_comprometida: null, fecha_cashflow: '2026-12-18', aprobador_obra: 'FURINI' }
const obras = [{ id: 'o1', obra_id: 'A', rubro_id: 'r', periodo: '2026-12-01', importe: '6000000.00' }, { id: 'o2', obra_id: 'B', rubro_id: 'r', periodo: '2026-12-01', importe: '4000000.00' }]
const pagos = [{ id: 'p1', forma: 'transferencia', importe: '6000000.00', fecha_pago: '2026-12-18', fecha_emision: null }, { id: 'p2', forma: 'echeq', importe: '4000000.00', fecha_pago: '2026-12-28', numero_cheque: '' }]
const hoy = () => estadoComoPropuesta(f, obras, pagos)
const copia = x => JSON.parse(JSON.stringify(x))

test('estadoComoPropuesta normaliza importes y fechas; vacío = null', () => {
  const e = hoy()
  assert.equal(e.factura.importe_total, 10000000); assert.equal(e.obras[0].importe, 6000000)
  assert.equal(e.pagos[1].numero_cheque, null); assert.equal(e.factura.fecha_comprometida, null)
})
test('sin cambios: diferencias vacías', () => {
  const d = diferencias(hoy(), copia(hoy()))
  assert.equal(d.hay, false)
})
test('escribir distinto el mismo dato (texto vacío vs null, 6000000 vs "6.000.000,00" ya numérico) no cuenta como cambio', () => {
  const p = copia(hoy()); p.factura.plazo_texto = ''; p.pagos[1].numero_cheque = '  '; p.obras[0].importe = 6000000.0
  assert.equal(diferencias(hoy(), p).hay, false)
})
test('cambia una fecha de pago', () => {
  const p = copia(hoy()); p.pagos[0].fecha_pago = '2026-12-22'
  const d = diferencias(hoy(), p)
  assert.deepEqual(d.pagos.map(x => [x.tipo, x.id]), [['cambiada', 'p1']]); assert.equal(d.campos.length, 0)
  assert.deepEqual(resumenParaGuardar(d), [{ campo: 'Pagos', antes: null, despues: '1 modificada' }])
})
test('cambia el importe y se quita una obra y entra otra', () => {
  const p = copia(hoy()); p.factura.importe_total = 8000000
  p.obras = [{ id: 'o1', obra_id: 'A', rubro_id: 'r', periodo: '2026-12-01', importe: 5000000 }, { id: 'nuevo', obra_id: 'C', rubro_id: 'r', periodo: '2027-01-01', importe: 3000000 }]
  const d = diferencias(hoy(), p)
  assert.equal(d.campos[0].etiqueta, 'Importe')
  assert.deepEqual(d.obras.map(x => x.tipo).sort(), ['cambiada', 'nueva', 'quitada'])
  const r = resumenParaGuardar(d)
  assert.equal(r.find(x => x.campo === 'Reparto entre obras').despues, '1 nueva, 1 quitada, 1 modificada')
})
test('movimientosDePropuesta: cada pago y cada obra suman exacto', () => {
  const m = movimientosDePropuesta(hoy())
  assert.equal(m.reduce((s, x) => s + x.monto_bruto, 0), 10000000)
  for (const p of hoy().pagos) assert.equal(m.filter(x => x.factura_pago_id === p.id).reduce((s, x) => s + x.monto_bruto, 0), p.importe)
  for (const o of hoy().obras) assert.equal(m.filter(x => x.factura_obra_id === o.id).reduce((s, x) => s + x.monto_bruto, 0), o.importe)
  assert.deepEqual(Object.keys(paraLaBase(m)[0]), ['factura_obra_id', 'factura_pago_id', 'monto_bruto'])
})
test('movimientosDePropuesta falla si la propuesta no cierra', () => {
  const p = copia(hoy()); p.pagos[0].importe = 1
  assert.throws(() => movimientosDePropuesta(p), /pagos suman/)
})
test('compararMovimientos: igual / cambia / nuevo / se_quita', () => {
  const vivos = movimientosDePropuesta(hoy()).map(m => ({ factura_obra_id: m.factura_obra_id, factura_pago_id: m.factura_pago_id, obra_id: m.obra_id, periodo: m.periodo, forma_pago: m.forma, fecha_pago: m.fecha_pago, monto_bruto: m.monto_bruto, estado: 'proyectado' }))
  assert.ok(compararMovimientos(vivos, movimientosDePropuesta(hoy())).every(x => x.estado === 'igual'))
  const p = copia(hoy()); p.pagos[0].fecha_pago = '2026-12-22'
  const c = compararMovimientos(vivos, movimientosDePropuesta(p))
  assert.equal(c.filter(x => x.estado === 'cambia').length, 2); assert.equal(c.filter(x => x.estado === 'igual').length, 2)
  assert.equal(c.find(x => x.estado === 'cambia').despues.fecha_pago, '2026-12-22')
  const q = { factura: { ...hoy().factura, importe_total: 6000000 }, obras: [hoy().obras[0]], pagos: [{ ...hoy().pagos[0] }] }
  const c2 = compararMovimientos(vivos, movimientosDePropuesta(q))
  assert.equal(c2.filter(x => x.estado === 'se_quita').length, 3); assert.equal(c2.filter(x => x.estado === 'cambia').length, 1)
  const z = copia(hoy()); z.obras.push({ id: 'n', obra_id: 'C', rubro_id: 'r', periodo: '2026-12-01', importe: 1 }); z.factura.importe_total = 10000001; z.pagos[1].importe = 4000001
  assert.ok(compararMovimientos(vivos, movimientosDePropuesta(z)).some(x => x.estado === 'nuevo'))
})
test('pedidoPendiente y hayPagosEjecutados', () => {
  const ps = [{ id: 1, tipo: 'cambio', estado: 'aceptada', pedida_en: '2026-12-01' }, { id: 2, tipo: 'cambio', estado: 'pendiente', pedida_en: '2026-12-02' }, { id: 3, tipo: 'anulacion', estado: 'pendiente', pedida_en: '2026-12-03' }]
  assert.equal(pedidoPendiente(ps, 'cambio').id, 2); assert.equal(pedidoPendiente(ps, 'anulacion').id, 3); assert.equal(pedidoPendiente([], 'cambio'), null)
  assert.equal(hayPagosEjecutados([{ estado: 'proyectado' }, { estado: 'ejecutado' }]), true); assert.equal(hayPagosEjecutados([{ estado: 'proyectado' }]), false)
})
