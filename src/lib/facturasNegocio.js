// src/lib/facturasNegocio.js
//
// Reglas del módulo «Facturas a Pagar» (ver docs/propuesta-facturas-a-pagar.md). Todo funciones puras,
// sin pantalla ni base de datos, para poder probarlas (facturasNegocio.test.js).
//
//   1. Qué estados de Jonatan generan una solicitud para Santiago y qué pasa en cada caso (sección 4.2).
//   2. Qué cambios sobre una factura ya incorporada son financieros (van como pedido de cambio).
//   3. Reparto de importes en centavos (entre obras y entre pagos) sin perder ni inventar un centavo.
//   4. Validación de una factura y generación de los movimientos del Cash Flow (obra × pago).

// ── Estados ─────────────────────────────────────────────────────────────────────────────────────

export const ESTADOS_JONATAN = ['Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Desaprobada', 'Sin obra', 'Sin cargar']
// Desde el 14/12/2026 «Pendiente» también dispara: apenas Jonatan carga una factura le llega a Santiago (antes la barrera era Pre Aprobada).
export const ESTADOS_QUE_DISPARAN = ['Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA']

export const DECISIONES = ['sin_solicitud', 'pendiente_santiago', 'incorporada', 'devuelta', 'rechazada', 'anulada']
export const FORMAS_PAGO = ['transferencia', 'echeq', 'debito_automatico']

export const dispara = estado => ESTADOS_QUE_DISPARAN.includes(estado)

// Qué hacer cuando Jonatan cambia el estado de una factura.
//   decision:    estado de la decisión de Santiago ('sin_solicitud', 'pendiente_santiago', 'incorporada', ...)
//   incorporada: true si la factura YA tiene movimientos en el Cash Flow (se guarda explícito; no se deduce de estados)
// Devuelve una acción:
//   'crear_solicitud'      aparece en la bandeja de Santiago (primera vez, o de nuevo si la devolvió/rechazó)
//   'misma_solicitud'      ya estaba en su bandeja: es la misma, solo cambia el estado que ve
//   'solo_registrar'       ya incorporada: no vuelve a la bandeja, solo queda en la línea de tiempo
//   'confirmar_anulada'    estaba anulada: hay que confirmar antes de generar otra solicitud
//   'avisar_anular'        ya incorporada y Jonatan la baja a Desaprobada / Sin obra / Sin cargar: aviso, no se toca el Cash Flow
//   'retirar_solicitud'    estaba en la bandeja sin resolver y Jonatan la baja: sale de la bandeja
//   'nada'                 sin efecto
export function accionPorCambioDeEstado({ estadoNuevo, decision, incorporada }) {
  if (dispara(estadoNuevo)) {
    if (incorporada || decision === 'incorporada') return 'solo_registrar'
    if (decision === 'pendiente_santiago') return 'misma_solicitud'
    if (decision === 'anulada') return 'confirmar_anulada'
    return 'crear_solicitud' // sin_solicitud, devuelta, rechazada
  }
  if (incorporada || decision === 'incorporada') return 'avisar_anular'
  if (decision === 'pendiente_santiago') return 'retirar_solicitud'
  return 'nada'
}

// Campos que, en una factura ya incorporada, Jonatan no puede cambiar directo: van como pedido de cambio.
export const CAMPOS_FINANCIEROS = [
  'importe_total', 'fecha_comprometida', 'fecha_cashflow', 'periodo', 'rubro_id',
  'obras', 'pagos', 'forma_pago',
]

const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// Compara dos versiones de una factura y devuelve los campos financieros que cambiaron:
//   [{ campo, antes, despues }]
export function cambiosFinancieros(antes, despues) {
  return CAMPOS_FINANCIEROS
    .filter(c => c in despues && !igual(antes?.[c], despues[c]))
    .map(campo => ({ campo, antes: antes?.[campo] ?? null, despues: despues[campo] ?? null }))
}

// Qué hacer con una edición de Jonatan.
//   - Factura NO incorporada: edición libre (no hay nada en el Cash Flow que proteger).
//   - Factura incorporada: lo financiero va como pedido de cambio; lo demás (estado, observaciones...) pasa libre.
export function clasificarEdicion({ incorporada, antes, despues }) {
  const financieros = cambiosFinancieros(antes, despues)
  if (!incorporada) return { libre: true, pedidoDeCambio: [] }
  return { libre: financieros.length === 0, pedidoDeCambio: financieros }
}

// ── Centavos ────────────────────────────────────────────────────────────────────────────────────

export const aCentavos = v => Math.round(Number(v) * 100)
export const deCentavos = c => c / 100

// Reparte `totalC` (centavos, entero) en partes proporcionales a `pesos` (números ≥ 0).
// Cada parte se redondea al centavo y la diferencia va a la parte MAYOR, así la suma da exacto.
export function repartirCentavos(totalC, pesos) {
  const suma = pesos.reduce((s, p) => s + p, 0)
  if (!pesos.length) return []
  if (!(suma > 0)) throw new Error('No se puede repartir: los pesos suman 0.')
  const partes = pesos.map(p => Math.round((totalC * p) / suma))
  const diff = totalC - partes.reduce((s, p) => s + p, 0)
  if (diff !== 0) {
    let mayor = 0
    pesos.forEach((p, i) => { if (p > pesos[mayor]) mayor = i })
    partes[mayor] += diff
  }
  return partes
}

// Reparte un importe en pesos según porcentajes (ej. 30/25/45) → importes en pesos que suman exacto.
export function prorratearPorPorcentaje(importeTotal, porcentajes) {
  return repartirCentavos(aCentavos(importeTotal), porcentajes).map(deCentavos)
}

// ── Reparto entre obras por porcentaje ──────────────────────────────────────────────────────────

// «33,5» / «33.5» / «33,5 %» → 33.5. Null si está vacío o no es un número (acá el punto SIEMPRE es decimal).
export function parsePorcentaje(v) {
  const s = String(v ?? '').replace('%', '').replace(/\s/g, '').replace(',', '.')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

// Importe de un porcentaje sobre el total, redondeado al centavo. Null si no se puede calcular.
export function importeDePorcentaje(total, pct) {
  const t = Number(total), p = Number(pct)
  if (!(t > 0) || !Number.isFinite(p) || pct === null || pct === '') return null
  return deCentavos(Math.round((aCentavos(t) * p) / 100))
}

// Porcentaje que representa un importe sobre el total (hasta 4 decimales). Null si no se puede calcular.
export function porcentajeDeImporte(total, importe) {
  const t = Number(total), i = Number(importe)
  if (!(t > 0) || importe === null || importe === '' || !Number.isFinite(i)) return null
  return Math.round((i / t) * 1e6) / 1e4
}

// Importes de cada renglón a partir de sus porcentajes (null = renglón sin porcentaje, queda null).
// Si TODOS tienen porcentaje y suman 100, los importes suman exacto el total (el centavo que sobra va al renglón más grande).
export function importesPorPorcentajes(total, pcts) {
  const todos = pcts.length > 0 && pcts.every(p => p !== null && Number.isFinite(p))
  if (todos && Number(total) > 0 && Math.abs(pcts.reduce((s, p) => s + p, 0) - 100) < 0.005) return prorratearPorPorcentaje(total, pcts)
  return pcts.map(p => (p === null ? null : importeDePorcentaje(total, p)))
}

// ── Validación ──────────────────────────────────────────────────────────────────────────────────

// factura: { importe_total }, obras: [{ obra_id, rubro_id, periodo, importe }], pagos: [{ forma, importe, fecha_pago }]
// Devuelve una lista de errores en castellano ([] si está todo bien).
export function validarFactura(factura, obras, pagos) {
  const errores = []
  const total = aCentavos(factura.importe_total)
  if (!(total > 0)) errores.push('El importe de la factura tiene que ser mayor a 0.')

  if (!obras?.length) errores.push('Falta asignar la factura a al menos una obra.')
  obras?.forEach((o, i) => {
    if (!o.obra_id) errores.push(`Línea de obra ${i + 1}: falta la obra.`)
    if (!o.rubro_id) errores.push(`Línea de obra ${i + 1}: falta el rubro.`)
    if (!o.periodo) errores.push(`Línea de obra ${i + 1}: falta el período.`)
    if (!(aCentavos(o.importe) > 0)) errores.push(`Línea de obra ${i + 1}: el importe tiene que ser mayor a 0.`)
  })
  const sumaObras = (obras ?? []).reduce((s, o) => s + aCentavos(o.importe), 0)
  if (obras?.length && sumaObras !== total) {
    errores.push(`Asignado $${deCentavos(sumaObras)} de $${deCentavos(total)}: ${sumaObras < total ? 'falta' : 'sobra'} $${Math.abs(deCentavos(total - sumaObras))}.`)
  }

  if (!pagos?.length) errores.push('Falta cargar al menos un pago.')
  pagos?.forEach((p, i) => {
    if (!FORMAS_PAGO.includes(p.forma)) errores.push(`Pago ${i + 1}: forma de pago no válida.`)
    if (!p.fecha_pago) errores.push(`Pago ${i + 1}: falta la fecha.`)
    if (!(aCentavos(p.importe) > 0)) errores.push(`Pago ${i + 1}: el importe tiene que ser mayor a 0.`)
  })
  const sumaPagos = (pagos ?? []).reduce((s, p) => s + aCentavos(p.importe), 0)
  if (pagos?.length && sumaPagos !== total) {
    errores.push(`Los pagos suman $${deCentavos(sumaPagos)} y la factura es de $${deCentavos(total)}.`)
  }
  return errores
}

// ── Generación de movimientos ───────────────────────────────────────────────────────────────────

// Por cada (línea de obra × pago) se crea un movimiento proyectado. Los importes se reparten en centavos
// de manera que:
//   · cada PAGO suma exactamente su importe (lo que sale del banco ese día), y
//   · cada LÍNEA DE OBRA suma exactamente su importe (lo que descuenta del presupuesto de esa obra).
// Método: pago por pago, cada línea recibe su parte proporcional a lo que le FALTA cubrir; la diferencia de
// centavos va a la línea con más saldo; el último pago toma todo lo que queda.
//
// Devuelve [{ obra_index, pago_index, monto_centavos }] (solo con monto > 0).
export function repartirObrasPorPagos(importesObrasC, importesPagosC) {
  const restante = [...importesObrasC]
  const filas = []
  importesPagosC.forEach((pagoC, k) => {
    let partes
    if (k === importesPagosC.length - 1) partes = [...restante]
    else {
      partes = repartirCentavos(pagoC, restante)
      // Nunca asignar más de lo que le falta a una línea: el sobrante pasa a la línea con más saldo.
      let exceso = 0
      partes = partes.map((p, i) => { if (p > restante[i]) { exceso += p - restante[i]; return restante[i] } return p })
      if (exceso > 0) {
        let mayor = 0
        restante.forEach((r, i) => { if (r - partes[i] > restante[mayor] - partes[mayor]) mayor = i })
        partes[mayor] += exceso
      }
    }
    partes.forEach((p, i) => { restante[i] -= p; if (p > 0) filas.push({ obra_index: i, pago_index: k, monto_centavos: p }) })
  })
  return filas
}

// factura: { id, proveedor, numero_factura, fecha_factura, observaciones }
// obras:   [{ id, obra_id, rubro_id, periodo, importe }]
// pagos:   [{ id, forma, importe, fecha_pago }]
// ctx:     { cuentaId, userId }
// Devuelve las filas listas para insertar en `movimientos` (mismas columnas que arma el importador actual,
// más factura_id / factura_obra_id / factura_pago_id).
export function generarMovimientos(factura, obras, pagos, { cuentaId, userId }) {
  const errores = validarFactura(factura, obras, pagos)
  if (errores.length) throw new Error(errores.join(' '))
  const filas = repartirObrasPorPagos(obras.map(o => aCentavos(o.importe)), pagos.map(p => aCentavos(p.importe)))
  return filas.map(({ obra_index, pago_index, monto_centavos }) => {
    const o = obras[obra_index], p = pagos[pago_index]
    return {
      tipo: 'egreso',
      categoria: 'factura',
      estado: 'proyectado',
      periodo: o.periodo,
      cuenta_id: cuentaId,
      monto_bruto: deCentavos(monto_centavos),
      created_by: userId,
      proveedor_cliente: factura.proveedor,
      numero_factura: factura.numero_factura ?? null,
      fecha_factura: factura.fecha_factura ?? null,
      obra_id: o.obra_id,
      rubro_id: o.rubro_id,
      concepto: null,
      forma_pago: p.forma,
      numero_op: null,
      fecha_pago: p.fecha_pago,
      observaciones: factura.observaciones ?? null,
      factura_id: factura.id,
      factura_obra_id: o.id,
      factura_pago_id: p.id,
    }
  })
}

// Importe neto de una factura con sus notas: total − NC + ND (solo las notas aprobadas cuentan).
// notas: [{ tipo: 'NC' | 'ND', importe, estado }]  — estado 'aprobada' cuenta; el resto no.
export function importeNetoFactura(importeTotal, notas = []) {
  let c = aCentavos(importeTotal)
  for (const n of notas) {
    if (n.estado !== 'aprobada') continue
    c += (n.tipo === 'ND' ? 1 : -1) * aCentavos(n.importe)
  }
  return deCentavos(c)
}
