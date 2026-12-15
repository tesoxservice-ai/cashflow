import { test } from 'node:test'
import assert from 'node:assert/strict'
import { esPeriodoControlado, resumenControl, PRIMER_PERIODO_CONTROLADO } from './presupuestoAlertas.js'

test('el control empieza en octubre de 2026', () => {
  assert.equal(PRIMER_PERIODO_CONTROLADO, '2026-10-01')
  assert.equal(esPeriodoControlado('2026-09-01'), false)
  assert.equal(esPeriodoControlado('2025-03-01'), false)
  assert.equal(esPeriodoControlado('2026-10-01'), true)
  assert.equal(esPeriodoControlado('2027-01-01'), true)
  assert.equal(esPeriodoControlado(null), false)
})

test('gasté 200 con 100 presupuestado en septiembre y voy 60 de 100 en octubre: no hay alerta', () => {
  const r = resumenControl([
    { periodo: '2026-09-01', pres: 100, gasto: 200 },
    { periodo: '2026-10-01', pres: 100, gasto: 60 },
  ])
  assert.equal(r.superado, false)
  assert.equal(r.alertaPct, 60)
})

test('si octubre en adelante se pasa, sí marca', () => {
  const r = resumenControl([
    { periodo: '2026-09-01', pres: 100, gasto: 50 },
    { periodo: '2026-10-01', pres: 100, gasto: 130 },
  ])
  assert.equal(r.superado, true)
  assert.equal(r.alertaPct, 130)
})

test('sin presupuesto en períodos controlados no hay nada que marcar', () => {
  const r = resumenControl([{ periodo: '2026-09-01', pres: 100, gasto: 300 }, { periodo: '2026-11-01', pres: 0, gasto: 20 }])
  assert.equal(r.superado, false)
  assert.equal(r.alertaPct, null)
})
