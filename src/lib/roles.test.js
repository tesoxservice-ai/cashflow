import test from 'node:test'
import assert from 'node:assert/strict'
import { etiquetaRol } from './roles.js'

test('el rol finanzas se muestra como Administración y los demás quedan igual', () => {
  assert.equal(etiquetaRol('finanzas'), 'Administración')
  assert.equal(etiquetaRol('operaciones'), 'operaciones')
  assert.equal(etiquetaRol('directorio'), 'directorio')
  assert.equal(etiquetaRol(undefined), undefined)
})
