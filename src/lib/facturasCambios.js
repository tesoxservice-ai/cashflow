// src/lib/facturasCambios.js
//
// Etapa 4 · cambios después de aprobar. Lógica pura (sin pantalla ni base) para:
//   · armar la «propuesta» que Jonatan pide (cómo quedaría la factura entera),
//   · mostrarle a Santiago qué cambia (datos, obras, pagos y movimientos del Cash Flow),
//   · calcular los movimientos que la base va a aplicar al aceptar.
// Tests en facturasCambios.test.js.

import { aCentavos, deCentavos, validarFactura, repartirObrasPorPagos } from './facturasNegocio.js'
import { ETIQUETA_CAMPO } from './facturasUI.js'

// Lo que Jonatan puede pedir cambiar en una factura ya incorporada (el estado y las observaciones son libres).
export const CAMPOS_PEDIDO = [
  'proveedor', 'numero_factura', 'importe_total', 'periodo', 'rubro_id', 'fecha_factura', 'plazo_dias', 'plazo_texto',
  'fecha_comprometida', 'fecha_cashflow', 'aprobador_obra',
]
const CAMPOS_OBRA = ['obra_id', 'rubro_id', 'periodo', 'importe']
const CAMPOS_PAGO = ['forma', 'importe', 'fecha_pago', 'fecha_emision', 'numero_cheque', 'banco']

const vacioANull = v => (v === '' || v === undefined ? null : v)
const dia = v => (v ? String(v).slice(0, 10) : null)
const normalizar = (campo, v) => {
  v = vacioANull(v)
  if (v === null) return null
  if (['importe_total', 'importe', 'plazo_dias'].includes(campo)) return Number(v)
  if (['periodo', 'fecha_factura', 'fecha_comprometida', 'fecha_cashflow', 'fecha_pago', 'fecha_emision'].includes(campo)) return dia(v)
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim()
  return v
}

// Estado actual de una factura → el mismo formato que la propuesta { factura, obras, pagos } (para comparar).
export function estadoComoPropuesta(f, obras, pagos) {
  const factura = {}
  for (const c of CAMPOS_PEDIDO) factura[c] = normalizar(c, f[c])
  return {
    factura,
    obras: (obras ?? []).map(o => ({ id: o.id, ...Object.fromEntries(CAMPOS_OBRA.map(c => [c, normalizar(c, o[c])])) })),
    pagos: (pagos ?? []).map(p => ({ id: p.id, ...Object.fromEntries(CAMPOS_PAGO.map(c => [c, normalizar(c, p[c])])) })),
  }
}

const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

function compararLineas(antes, despues, campos) {
  const porId = Object.fromEntries(antes.map(x => [x.id, x]))
  const idsDespues = new Set(despues.map(x => x.id))
  const filas = []
  for (const d of despues) {
    const a = porId[d.id]
    if (!a) filas.push({ tipo: 'nueva', id: d.id, antes: null, despues: d })
    else if (campos.some(c => !igual(normalizar(c, a[c]), normalizar(c, d[c])))) filas.push({ tipo: 'cambiada', id: d.id, antes: a, despues: d })
  }
  for (const a of antes) if (!idsDespues.has(a.id)) filas.push({ tipo: 'quitada', id: a.id, antes: a, despues: null })
  return filas
}

// Qué cambia entre lo vigente (actual) y lo pedido (propuesta). Ambos en formato { factura, obras, pagos }.
export function diferencias(actual, propuesta) {
  const campos = CAMPOS_PEDIDO
    .filter(c => c in (propuesta.factura ?? {}) && !igual(normalizar(c, actual.factura?.[c]), normalizar(c, propuesta.factura[c])))
    .map(c => ({ campo: c, etiqueta: ETIQUETA_CAMPO[c] ?? c, antes: normalizar(c, actual.factura?.[c]), despues: normalizar(c, propuesta.factura[c]) }))
  const obras = compararLineas(actual.obras ?? [], propuesta.obras ?? [], CAMPOS_OBRA)
  const pagos = compararLineas(actual.pagos ?? [], propuesta.pagos ?? [], CAMPOS_PAGO)
  return { campos, obras, pagos, hay: campos.length + obras.length + pagos.length > 0 }
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
function textoLineas(filas) {
  const n = t => filas.filter(f => f.tipo === t).length
  return [n('nueva') && plural(n('nueva'), 'nueva', 'nuevas'), n('quitada') && plural(n('quitada'), 'quitada', 'quitadas'), n('cambiada') && plural(n('cambiada'), 'modificada', 'modificadas')]
    .filter(Boolean).join(', ')
}

// Resumen corto que se guarda con el pedido ([{campo, antes, despues}]), para mostrarlo en listas y en la línea de tiempo.
export function resumenParaGuardar(dif) {
  const filas = dif.campos.map(c => ({ campo: c.etiqueta, antes: c.antes, despues: c.despues }))
  if (dif.obras.length) filas.push({ campo: 'Reparto entre obras', antes: null, despues: textoLineas(dif.obras) })
  if (dif.pagos.length) filas.push({ campo: 'Pagos', antes: null, despues: textoLineas(dif.pagos) })
  return filas
}

// Movimientos (obra × pago) que resultan de una propuesta, con los datos para mostrarlos.
// Devuelve [{ factura_obra_id, factura_pago_id, monto_bruto, obra_id, rubro_id, periodo, forma, fecha_pago }]
export function movimientosDePropuesta(propuesta) {
  const obras = propuesta.obras ?? [], pagos = propuesta.pagos ?? []
  const errores = validarFactura(propuesta.factura, obras, pagos)
  if (errores.length) throw new Error(errores.join(' '))
  return repartirObrasPorPagos(obras.map(o => aCentavos(o.importe)), pagos.map(p => aCentavos(p.importe)))
    .map(({ obra_index, pago_index, monto_centavos }) => {
      const o = obras[obra_index], p = pagos[pago_index]
      return {
        factura_obra_id: o.id, factura_pago_id: p.id, monto_bruto: deCentavos(monto_centavos),
        obra_id: o.obra_id, rubro_id: o.rubro_id, periodo: dia(o.periodo), forma: p.forma, fecha_pago: dia(p.fecha_pago),
      }
    })
}

// Solo lo que recibe la función de la base.
export const paraLaBase = movs => movs.map(m => ({ factura_obra_id: m.factura_obra_id, factura_pago_id: m.factura_pago_id, monto_bruto: m.monto_bruto }))

// Qué pasa en el Cash Flow: movimientos vivos hoy (vivos: filas de `movimientos` con factura_obra_id / factura_pago_id)
// contra los que quedan (nuevos: movimientosDePropuesta). Una fila por combinación obra × pago.
//   estado: 'igual' | 'cambia' | 'nuevo' | 'se_quita'
export function compararMovimientos(vivos, nuevos) {
  const clave = (o, p) => `${o}|${p}`
  const hoy = Object.fromEntries(vivos.map(m => [clave(m.factura_obra_id, m.factura_pago_id), m]))
  const filas = []
  const vistos = new Set()
  for (const n of nuevos) {
    const k = clave(n.factura_obra_id, n.factura_pago_id)
    vistos.add(k)
    const a = hoy[k]
    const despues = { obra_id: n.obra_id, periodo: n.periodo, forma: n.forma, fecha_pago: n.fecha_pago, monto: n.monto_bruto }
    if (!a) { filas.push({ estado: 'nuevo', antes: null, despues }); continue }
    const antes = { obra_id: a.obra_id, periodo: dia(a.periodo), forma: a.forma_pago, fecha_pago: dia(a.fecha_pago), monto: Number(a.monto_bruto) }
    filas.push({ estado: igual(antes, despues) ? 'igual' : 'cambia', antes, despues })
  }
  for (const a of vivos) {
    if (vistos.has(clave(a.factura_obra_id, a.factura_pago_id))) continue
    filas.push({ estado: 'se_quita', antes: { obra_id: a.obra_id, periodo: dia(a.periodo), forma: a.forma_pago, fecha_pago: dia(a.fecha_pago), monto: Number(a.monto_bruto) }, despues: null })
  }
  return filas
}

// ¿Algún movimiento vivo ya se pagó? Si sí, la base no deja aplicar el cambio (se avisa antes de intentarlo).
export const hayPagosEjecutados = vivos => vivos.some(m => m.estado === 'ejecutado')

// Pedido pendiente más reciente de cada tipo, a partir de la lista de pedidos de una factura.
export function pedidoPendiente(pedidos, tipo) {
  return (pedidos ?? []).filter(p => p.estado === 'pendiente' && p.tipo === tipo).sort((a, b) => b.pedida_en.localeCompare(a.pedida_en))[0] ?? null
}
