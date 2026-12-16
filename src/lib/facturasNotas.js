// src/lib/facturasNotas.js
//
// Etapa 5 del módulo «Facturas a Pagar»: notas de crédito (NC) y de débito (ND).
// Funciones puras, con pruebas en facturasNotas.test.js. La base (sql/facturas_etapa5.sql → aprobar_nota)
// vuelve a controlar todo; esto es para mostrarle a Santiago qué va a pasar ANTES de aceptar.
//
// Reglas (decididas con Santiago el 9/12):
//   · La nota se aplica a UN movimiento de la factura, o se reparte proporcional entre todos (16/12: antes se obligaba a
//     elegir una sola obra). Si la factura tiene un solo movimiento, es ese.
//   · NC antes del pago:   el movimiento baja → baja la caja y baja lo facturado del presupuesto.
//   · ND antes del pago:   el movimiento sube.
//   · NC DESPUÉS del pago: la caja no cambia (el banco ya movió esa plata). Baja lo facturado del presupuesto y
//                          queda un «crédito a favor» con el proveedor para descontar de la próxima factura.
//   · ND después del pago: no se aplica; se carga como una factura nueva.

import { importeBase, importeEfectivo, importeFacturado } from './importeEfectivo.js'
import { mismoProveedor } from './facturasTexto.js'

const redondear = n => Math.round((Number(n) || 0) * 100) / 100

// ¿A qué movimiento se aplica la nota? Si la factura tiene uno solo, es ese; si tiene varios, elige Santiago.
export function movimientoUnico(movimientos = []) {
  const vivos = movimientos.filter(m => m.estado_proyeccion !== 'no_cumple')
  return { cantidad: vivos.length, unico: vivos.length === 1 ? vivos[0] : null }
}

// nota: { tipo: 'NC' | 'ND', importe_total }   movimiento: fila de movimientos   notasPrevias: filas de `notas` de ese movimiento
export function efectoDeNota(nota, movimiento, notasPrevias = []) {
  if (!movimiento) return { ok: false, error: 'Elegí a qué movimiento de la factura se aplica la nota.' }
  const importe = redondear(nota.importe_total)
  const signo = nota.tipo === 'ND' ? 1 : -1
  const m = { ...movimiento, categoria: 'factura' }
  const pagado = movimiento.estado === 'ejecutado'

  const facturadoAntes = redondear(importeFacturado(m, notasPrevias))
  const facturadoDespues = redondear(facturadoAntes + signo * importe)
  const cajaAntes = redondear(importeEfectivo(m, notasPrevias))

  if (pagado && nota.tipo === 'ND') {
    return { ok: false, error: 'El pago ya se hizo y la nota de débito es posterior: cargala como una factura nueva.' }
  }
  if (facturadoDespues < 0) {
    return { ok: false, error: `La nota es mayor que lo facturado en ese movimiento (${redondear(facturadoAntes)}).` }
  }
  const creditoAFavor = pagado && nota.tipo === 'NC'
  const cajaDespues = pagado ? cajaAntes : redondear(cajaAntes + signo * importe)
  return {
    ok: true, error: null, pagado, creditoAFavor, afectaCaja: !pagado,
    facturadoAntes, facturadoDespues, cajaAntes, cajaDespues,
    baseBanco: importeBase(m),
  }
}

// Reparto de una nota entre TODOS los movimientos vigentes de la factura (cuando está repartida entre obras o en varios pagos).
// Cada movimiento se lleva una parte proporcional a su importe; la última se lleva el resto para que sumen exacto.
// Tiene que dar lo mismo que aprobar_nota() en sql/facturas_etapa5b_nota_repartida.sql (mismo orden: fecha de pago, después id).
// movimientos: filas de movimientos vigentes   notasPorMov: { [movimiento_id]: filas de `notas` previas }
export function repartirNota(nota, movimientos = [], notasPorMov = {}) {
  const vivos = movimientos.filter(m => m.estado_proyeccion !== 'no_cumple')
    .sort((a, b) => String(a.fecha_pago ?? '9999').localeCompare(String(b.fecha_pago ?? '9999')) || String(a.id).localeCompare(String(b.id)))
  if (!vivos.length) return { ok: false, error: 'La factura no tiene movimientos vigentes.' }
  const total = redondear(nota.importe_total)
  const pesoTotal = vivos.reduce((s, m) => s + Number(m.monto_bruto || 0), 0)
  if (vivos.length > 1 && pesoTotal <= 0) return { ok: false, error: 'Los movimientos de la factura no tienen importe para repartir la nota.' }

  let resto = total
  const partes = []
  for (let i = 0; i < vivos.length; i++) {
    const m = vivos[i]
    const importe = vivos.length === 1 ? total : i === vivos.length - 1 ? redondear(resto) : redondear(total * Number(m.monto_bruto || 0) / pesoTotal)
    resto = redondear(resto - importe)
    if (importe === 0) continue
    const efecto = efectoDeNota({ tipo: nota.tipo, importe_total: importe }, m, notasPorMov[m.id] ?? [])
    if (!efecto.ok) return { ok: false, error: `En el movimiento de ${m.fecha_pago ?? 's/f'}: ${efecto.error}` }
    partes.push({ movimiento: m, importe, efecto })
  }
  const suma = k => redondear(partes.reduce((s, p) => s + p.efecto[k], 0))
  return {
    ok: true, error: null, partes,
    creditoAFavor: partes.some(p => p.efecto.creditoAFavor),
    creditoImporte: redondear(partes.filter(p => p.efecto.creditoAFavor).reduce((s, p) => s + p.importe, 0)),
    afectaCaja: partes.some(p => p.efecto.afectaCaja),
    facturadoAntes: suma('facturadoAntes'), facturadoDespues: suma('facturadoDespues'),
    cajaAntes: suma('cajaAntes'), cajaDespues: suma('cajaDespues'),
  }
}

// Créditos a favor abiertos de un proveedor (nombre tolerante a mayúsculas, puntos y abreviaturas).
export function creditosDelProveedor(creditos = [], proveedor) {
  return creditos.filter(c => mismoProveedor(c.proveedor, proveedor))
}
export function totalCreditos(creditos = []) {
  return redondear(creditos.reduce((s, c) => s + Number(c.importe), 0))
}
