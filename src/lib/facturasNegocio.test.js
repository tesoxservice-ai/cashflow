import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  accionPorCambioDeEstado, cambiosFinancieros, clasificarEdicion, repartirCentavos, prorratearPorPorcentaje,
  validarFactura, repartirObrasPorPagos, generarMovimientos, importeNetoFactura, aCentavos,
} from './facturasNegocio.js'
import { importeEfectivo, importeFacturado, importeBase } from './importeEfectivo.js'

// ── Solicitud automática (sección 4.2: los 8 casos) ────────────────────────────────────────────

test('caso 1: Pre Aprobada y todavía no la miraste → aparece en la bandeja', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Pre Aprobada', decision: 'sin_solicitud', incorporada: false }), 'crear_solicitud')
})
test('caso 2: está en la bandeja y pasa de Pre Aprobada a Aprobada → misma solicitud', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'pendiente_santiago', incorporada: false }), 'misma_solicitud')
})
test('caso 3: ya aprobada por Santiago y pasa a Aprobada → no vuelve, solo se registra', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'incorporada', incorporada: true }), 'solo_registrar')
})
test('caso 4: cargada directo como Aprobada u OP DIRECTA → aparece (primera vez)', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'sin_solicitud', incorporada: false }), 'crear_solicitud')
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'OP DIRECTA', decision: 'sin_solicitud', incorporada: false }), 'crear_solicitud')
})
test('caso 6: incorporada y vuelve a Desaprobada / Sin obra / Sin cargar → aviso, sin tocar el Cash Flow', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Desaprobada', decision: 'incorporada', incorporada: true }), 'avisar_anular')
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Sin obra', decision: 'incorporada', incorporada: true }), 'avisar_anular')
})
test('caso 6b: incorporada y pasa a Pendiente → ya no es motivo de aviso, solo se registra', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Pendiente', decision: 'incorporada', incorporada: true }), 'solo_registrar')
})
test('ya aceptada por Santiago estando en Pendiente y Jonatan la pasa a Pre Aprobada / Aprobada / OP DIRECTA → no vuelve a la bandeja', () => {
  for (const e of ['Pre Aprobada', 'Aprobada', 'OP DIRECTA']) {
    assert.equal(accionPorCambioDeEstado({ estadoNuevo: e, decision: 'incorporada', incorporada: true }), 'solo_registrar')
  }
})
test('Pendiente cargada por primera vez → aparece en la bandeja de Santiago', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Pendiente', decision: 'sin_solicitud', incorporada: false }), 'crear_solicitud')
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Pendiente', decision: 'devuelta', incorporada: false }), 'crear_solicitud')
})
test('caso 7: devuelta o rechazada y Jonatan la vuelve a marcar → solicitud nueva', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Pre Aprobada', decision: 'devuelta', incorporada: false }), 'crear_solicitud')
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'rechazada', incorporada: false }), 'crear_solicitud')
})
test('caso 8: anulada y la quieren volver a marcar → pide confirmación', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'anulada', incorporada: false }), 'confirmar_anulada')
})
test('estados que no disparan no generan solicitud', () => {
  for (const e of ['Desaprobada', 'Sin obra', 'Sin cargar']) {
    assert.equal(accionPorCambioDeEstado({ estadoNuevo: e, decision: 'sin_solicitud', incorporada: false }), 'nada')
  }
})
test('"incorporada" se toma del dato explícito aunque la decisión no lo diga', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'sin_solicitud', incorporada: true }), 'solo_registrar')
})
test('en la bandeja sin resolver y Jonatan la baja a Desaprobada → sale de la bandeja', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Desaprobada', decision: 'pendiente_santiago', incorporada: false }), 'retirar_solicitud')
})
test('en la bandeja sin resolver y pasa de Pendiente a Aprobada → es la misma solicitud', () => {
  assert.equal(accionPorCambioDeEstado({ estadoNuevo: 'Aprobada', decision: 'pendiente_santiago', incorporada: false }), 'misma_solicitud')
})

// ── Edición de una factura ya incorporada (caso 5) ─────────────────────────────────────────────

test('incorporada: cambia estado y fecha a la vez → el estado pasa, la fecha va como pedido de cambio', () => {
  const antes = { estado: 'Pre Aprobada', fecha_cashflow: '2026-12-10', importe_total: 100 }
  const despues = { estado: 'Aprobada', fecha_cashflow: '2026-12-20', importe_total: 100 }
  const r = clasificarEdicion({ incorporada: true, antes, despues })
  assert.equal(r.libre, false)
  assert.deepEqual(r.pedidoDeCambio, [{ campo: 'fecha_cashflow', antes: '2026-12-10', despues: '2026-12-20' }])
})
test('incorporada: solo cambia el estado → libre, sin pedido de cambio', () => {
  const r = clasificarEdicion({ incorporada: true, antes: { estado: 'Pre Aprobada', importe_total: 5 }, despues: { estado: 'Aprobada', importe_total: 5 } })
  assert.equal(r.libre, true)
  assert.deepEqual(r.pedidoDeCambio, [])
})
test('no incorporada: todo es edición libre', () => {
  const r = clasificarEdicion({ incorporada: false, antes: { importe_total: 5 }, despues: { importe_total: 9 } })
  assert.equal(r.libre, true)
  assert.deepEqual(r.pedidoDeCambio, [])
})
test('cambios financieros: reparto entre obras cambiado se detecta; sin cambios no devuelve nada', () => {
  const o1 = [{ obra_id: 'a', importe: 50 }, { obra_id: 'b', importe: 50 }]
  const o2 = [{ obra_id: 'a', importe: 60 }, { obra_id: 'b', importe: 40 }]
  assert.equal(cambiosFinancieros({ obras: o1 }, { obras: o2 }).length, 1)
  assert.equal(cambiosFinancieros({ obras: o1 }, { obras: [...o1] }).length, 0)
})

// ── Reparto en centavos ────────────────────────────────────────────────────────────────────────

test('prorrateo 30/25/45 de $10 M', () => {
  assert.deepEqual(prorratearPorPorcentaje(10_000_000, [30, 25, 45]), [3_000_000, 2_500_000, 4_500_000])
})
test('redondeo: $10.000.001 en tres partes iguales suma exacto y la diferencia va a la línea mayor', () => {
  const r = prorratearPorPorcentaje(10_000_001, [1, 1, 1])
  assert.equal(r.reduce((s, x) => s + aCentavos(x), 0), aCentavos(10_000_001))
  assert.equal(r.length, 3)
})
test('repartirCentavos: suma exacta siempre', () => {
  for (const total of [1, 7, 99, 100001, 123456789]) {
    for (const pesos of [[1, 1, 1], [3, 5, 7], [1, 2], [10]]) {
      assert.equal(repartirCentavos(total, pesos).reduce((s, x) => s + x, 0), total)
    }
  }
})

// ── Validación ─────────────────────────────────────────────────────────────────────────────────

const obraOk = (id, importe) => ({ id: `fo-${id}`, obra_id: id, rubro_id: 'r1', periodo: '2026-12-01', importe })
const pagoOk = (id, importe, fecha) => ({ id: `fp-${id}`, forma: 'transferencia', importe, fecha_pago: fecha })

test('validar: factura bien armada no tiene errores', () => {
  assert.deepEqual(validarFactura({ importe_total: 100 }, [obraOk('a', 100)], [pagoOk(1, 100, '2026-12-10')]), [])
})
test('validar: asignado menos del total avisa cuánto falta', () => {
  const e = validarFactura({ importe_total: 10_000_000 }, [obraOk('a', 7_500_000)], [pagoOk(1, 10_000_000, '2026-12-10')])
  assert.equal(e.length, 1)
  assert.match(e[0], /falta/)
})
test('validar: pagos que no suman el total', () => {
  const e = validarFactura({ importe_total: 100 }, [obraOk('a', 100)], [pagoOk(1, 40, '2026-12-10'), pagoOk(2, 40, '2026-12-18')])
  assert.equal(e.length, 1)
  assert.match(e[0], /pagos suman/)
})
test('validar: sin obra, sin pago, forma inválida', () => {
  assert.ok(validarFactura({ importe_total: 100 }, [], []).length >= 2)
  const e = validarFactura({ importe_total: 100 }, [obraOk('a', 100)], [{ id: 'p', forma: 'bitcoin', importe: 100, fecha_pago: '2026-12-10' }])
  assert.match(e.join(' '), /forma de pago/)
})

// ── Movimientos (obra × pago) ──────────────────────────────────────────────────────────────────

const sumaPor = (filas, key) => filas.reduce((m, f) => (m[f[key]] = (m[f[key]] ?? 0) + f.monto_centavos, m), {})

test('ejemplo de la propuesta: $10 M, 3 obras 30/25/45, 50% el 10/12 y 50% el 18/12 → 6 movimientos', () => {
  const obras = [3_000_000, 2_500_000, 4_500_000].map(aCentavos)
  const pagos = [5_000_000, 5_000_000].map(aCentavos)
  const filas = repartirObrasPorPagos(obras, pagos)
  assert.equal(filas.length, 6)
  const porPago = filas.filter(f => f.pago_index === 0).map(f => f.monto_centavos / 100)
  assert.deepEqual(porPago, [1_500_000, 1_250_000, 2_250_000])
  assert.deepEqual(Object.values(sumaPor(filas, 'obra_index')), obras)
  assert.deepEqual(Object.values(sumaPor(filas, 'pago_index')), pagos)
})
test('con centavos raros: cada pago y cada obra cierran exactos', () => {
  const obras = [333_333_34, 333_333_33, 333_333_33].map(Number)     // 1.000.000,00 en centavos
  const pagos = [250_000_01, 250_000_01, 499_999_98]
  assert.equal(obras.reduce((s, x) => s + x, 0), pagos.reduce((s, x) => s + x, 0))
  const filas = repartirObrasPorPagos(obras, pagos)
  assert.deepEqual(Object.values(sumaPor(filas, 'obra_index')), obras)
  assert.deepEqual(Object.values(sumaPor(filas, 'pago_index')), pagos)
  assert.ok(filas.every(f => f.monto_centavos > 0))
})
test('9 e-cheques iguales a 3 obras: todo cierra', () => {
  const obras = [20_000_000, 30_000_000, 8_437_044].map(aCentavos)
  const total = obras.reduce((s, x) => s + x, 0)
  const pagos = repartirCentavos(total, Array(9).fill(1))
  const filas = repartirObrasPorPagos(obras, pagos)
  assert.deepEqual(Object.values(sumaPor(filas, 'obra_index')), obras)
  assert.deepEqual(Object.values(sumaPor(filas, 'pago_index')), pagos)
})
test('generarMovimientos: arma filas como el importador actual y las vincula a la factura', () => {
  const factura = { id: 'F1', proveedor: 'Proveedor SA', numero_factura: '0001-123', fecha_factura: '2026-12-01', importe_total: 100 }
  const filas = generarMovimientos(factura, [obraOk('a', 100)], [pagoOk(1, 100, '2026-12-10')], { cuentaId: 'C1', userId: 'U1' })
  assert.equal(filas.length, 1)
  assert.deepEqual(filas[0], {
    tipo: 'egreso', categoria: 'factura', estado: 'proyectado', periodo: '2026-12-01', cuenta_id: 'C1', monto_bruto: 100,
    created_by: 'U1', proveedor_cliente: 'Proveedor SA', numero_factura: '0001-123', fecha_factura: '2026-12-01',
    obra_id: 'a', rubro_id: 'r1', concepto: null, forma_pago: 'transferencia', numero_op: null, fecha_pago: '2026-12-10',
    observaciones: null, factura_id: 'F1', factura_obra_id: 'fo-a', factura_pago_id: 'fp-1',
  })
})
test('generarMovimientos: factura inválida no genera nada', () => {
  assert.throws(() => generarMovimientos({ id: 'F', proveedor: 'X', importe_total: 100 }, [obraOk('a', 60)], [pagoOk(1, 100, '2026-12-10')], { cuentaId: 'C', userId: 'U' }))
})

// ── Importe efectivo ───────────────────────────────────────────────────────────────────────────

test('importeNetoFactura: $10 M − NC $2 M = $8 M; las notas no aprobadas no cuentan; ND suma', () => {
  assert.equal(importeNetoFactura(10_000_000, [{ tipo: 'NC', importe: 2_000_000, estado: 'aprobada' }]), 8_000_000)
  assert.equal(importeNetoFactura(10_000_000, [{ tipo: 'NC', importe: 2_000_000, estado: 'pendiente' }]), 10_000_000)
  assert.equal(importeNetoFactura(10_000_000, [{ tipo: 'NC', importe: 2_000_000, estado: 'aprobada' }, { tipo: 'ND', importe: 500_000, estado: 'aprobada' }]), 8_500_000)
})

// La cuenta de antes, copiada tal cual de Cash Flow / Dashboard / useCajaBase, tiene que dar lo mismo que la función nueva.
const cuentaVieja = (m, notas) => {
  const base = m.estado === 'ejecutado' ? Number(m.monto_neto ?? m.monto_bruto ?? 0) : Number(m.monto_bruto ?? 0)
  const deb = notas.filter(x => x.tipo_nota === 'debito').reduce((s, x) => s + Number(x.monto), 0)
  const cred = notas.filter(x => x.tipo_nota === 'credito').reduce((s, x) => s + Number(x.monto), 0)
  return m.categoria === 'factura' ? base + deb - cred : base
}
test('importeEfectivo da exactamente lo mismo que la cuenta que estaba copiada en tres lugares', () => {
  const movs = [
    { categoria: 'factura', estado: 'proyectado', monto_bruto: 1000, monto_neto: null },
    { categoria: 'factura', estado: 'ejecutado', monto_bruto: 1000, monto_neto: 950 },
    { categoria: 'factura', estado: 'ejecutado', monto_bruto: 1000, monto_neto: null },
    { categoria: 'impuesto', estado: 'ejecutado', monto_bruto: '500.50', monto_neto: '400' },
    { categoria: 'ingreso_cliente', estado: 'proyectado', monto_bruto: 77, monto_neto: null },
  ]
  const notasSets = [[], [{ tipo_nota: 'credito', monto: '200' }], [{ tipo_nota: 'debito', monto: 50 }, { tipo_nota: 'credito', monto: 20 }]]
  for (const m of movs) for (const n of notasSets) assert.equal(importeEfectivo(m, n), cuentaVieja(m, n))
})
test('importeFacturado ignora el neto del banco (para el presupuesto) pero aplica las notas', () => {
  const m = { categoria: 'factura', estado: 'ejecutado', monto_bruto: 1000, monto_neto: 900 }
  assert.equal(importeBase(m), 900)
  assert.equal(importeFacturado(m, [{ tipo_nota: 'credito', monto: 100 }]), 900)
  assert.equal(importeFacturado(m, []), 1000)
})

// ── Reparto entre obras por porcentaje ─────────────────────────────────────────────────────────

import { parsePorcentaje, importeDePorcentaje, porcentajeDeImporte, importesPorPorcentajes } from './facturasNegocio.js'

test('porcentaje: se lee con coma o punto (el punto es siempre decimal) y se calcula el importe', () => {
  assert.equal(parsePorcentaje('33,5'), 33.5)
  assert.equal(parsePorcentaje('33.333'), 33.333)
  assert.equal(parsePorcentaje(' 40 % '), 40)
  assert.equal(parsePorcentaje(''), null)
  assert.equal(parsePorcentaje('abc'), null)
  assert.equal(importeDePorcentaje(10_000_000, 30), 3_000_000)
  assert.equal(importeDePorcentaje(1000, 33.33), 333.3)
  assert.equal(importeDePorcentaje(0, 30), null)
  assert.equal(importeDePorcentaje(1000, null), null)
})
test('porcentaje: a partir de un importe se calcula el % (hasta 4 decimales)', () => {
  assert.equal(porcentajeDeImporte(10_000_000, 3_000_000), 30)
  assert.equal(porcentajeDeImporte(300, 100), 33.3333)
  assert.equal(porcentajeDeImporte(0, 100), null)
})
test('porcentajes que suman 100: los importes suman exacto el total, sin centavos perdidos', () => {
  const r = importesPorPorcentajes(100, [33.33, 33.33, 33.34])
  assert.equal(r.reduce((s, x) => s + aCentavos(x), 0), 10000)
  const r2 = importesPorPorcentajes(10_000_001, [1 / 3 * 100, 1 / 3 * 100, 1 / 3 * 100])
  assert.equal(r2.reduce((s, x) => s + aCentavos(x), 0), aCentavos(10_000_001))
  assert.deepEqual(importesPorPorcentajes(1000, [60, 40]), [600, 400])
})
test('porcentajes que todavía no suman 100: cada renglón calcula lo suyo y el que no tiene % queda vacío', () => {
  assert.deepEqual(importesPorPorcentajes(1000, [60, null]), [600, null])
  assert.deepEqual(importesPorPorcentajes(1000, [60, 30]), [600, 300])
})
