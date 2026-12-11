import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMonto, mismoNro, mismoProveedor } from './facturasTexto.js'

test('lee montos en formato argentino y americano', () => {
  assert.equal(parseMonto('$1.441.412,50'), 1441412.5)
  assert.equal(parseMonto('$1,441,412.50'), 1441412.5)
  assert.equal(parseMonto('$ 382.235,37'), 382235.37)
  assert.equal(parseMonto('$244,855.54'), 244855.54)
  assert.equal(parseMonto('4.600.000'), 4600000)
  assert.equal(parseMonto('4600000'), 4600000)
  assert.equal(parseMonto('12,50'), 12.5)
  assert.equal(parseMonto('#####'), null)
  assert.equal(parseMonto(''), null)
})

test('el proveedor se reconoce aunque esté escrito distinto', () => {
  assert.ok(mismoProveedor('FEITO DANIEL', 'DANIEL FEITO'))
  assert.ok(mismoProveedor('DOS.H SRL', 'DOS HS SRL'))
  assert.ok(mismoProveedor('MB LOGISTICA S. A. S.', 'MB LOGISTICA S. A.'))
  assert.ok(!mismoProveedor('LEGUIZA JULIO', 'LEGUIZA LEANDRO'))
  assert.ok(!mismoProveedor('WICOM', 'PLANEX'))
})

test('el número de factura tolera lo que Excel hace con 7-3909', () => {
  assert.equal(mismoNro('jul-09', '7-3909'), true)
  assert.equal(mismoNro('2-15', 'feb-15'), true)
  assert.equal(mismoNro('1-532', '1-536'), false)
  assert.equal(mismoNro(null, '1-536'), null)
})
