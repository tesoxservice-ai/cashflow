// src/lib/importeEfectivo.js
//
// UNA sola forma de calcular "cuánto vale" un movimiento. Antes esta cuenta estaba copiada en tres
// lugares (Cash Flow, Dashboard de Directorio y useCajaBase); ahora la usan todos desde acá.
//
//   importeBase     lo que se paga o cobra: ejecutado → neto que movió el banco (si no hay, el bruto);
//                   cualquier otro estado → bruto.
//   importeEfectivo importeBase + notas de débito − notas de crédito, SOLO para facturas.
//                   Es lo que mueve la caja. Una nota que llegó DESPUÉS del pago (afecta_caja = false) no
//                   toca la caja: el banco ya movió esa plata; queda como crédito a favor con el proveedor.
//   importeFacturado bruto + ND − NC (sin mirar el neto del banco y contando TODAS las notas). Es lo que
//                   descuenta el presupuesto: lo facturado, aunque después el banco movió otra cosa por
//                   retenciones o la nota haya llegado después del pago.
//
// `notas`: [{ tipo_nota: 'debito' | 'credito', monto, afecta_caja? }] de la tabla `notas`.

const num = v => Number(v ?? 0) || 0

// soloCaja: deja afuera las notas que no afectan la caja (las que llegaron después del pago).
export function totalesNotas(notas = [], { soloCaja = false } = {}) {
  let debitos = 0, creditos = 0
  for (const n of notas ?? []) {
    if (soloCaja && n.afecta_caja === false) continue
    if (n.tipo_nota === 'debito') debitos += num(n.monto)
    else if (n.tipo_nota === 'credito') creditos += num(n.monto)
  }
  return { debitos, creditos }
}

export function importeBase(m) {
  return m.estado === 'ejecutado' ? num(m.monto_neto ?? m.monto_bruto) : num(m.monto_bruto)
}

export function importeEfectivo(m, notas = []) {
  const base = importeBase(m)
  if (m.categoria !== 'factura') return base
  const { debitos, creditos } = totalesNotas(notas, { soloCaja: true })
  return base + debitos - creditos
}

export function importeFacturado(m, notas = []) {
  const bruto = num(m.monto_bruto)
  if (m.categoria !== 'factura') return bruto
  const { debitos, creditos } = totalesNotas(notas)
  return bruto + debitos - creditos
}

// Para las pantallas que suman "lo gastado" con monto_bruto (Presupuesto vs. Real): devuelve los mismos movimientos de
// factura con monto_bruto = bruto + ND − NC. `notas` es la lista completa de la tabla `notas`.
export function conNotasAplicadas(movimientos = [], notas = []) {
  const porMov = {}
  for (const n of notas ?? []) (porMov[n.movimiento_id] ??= []).push(n)
  return (movimientos ?? []).map(m => ({ ...m, monto_bruto: importeFacturado({ ...m, categoria: 'factura' }, porMov[m.id] ?? []) }))
}
