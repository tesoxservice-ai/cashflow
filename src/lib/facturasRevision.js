// src/lib/facturasRevision.js
//
// Lo que necesita la pantalla donde Santiago revisa una factura antes de aceptarla (etapa 3):
//   · impacto en el presupuesto por obra / rubro / período,
//   · resumen de los movimientos que se van a crear.
// Funciones puras (facturasRevision.test.js).

import { aCentavos, deCentavos } from './facturasNegocio.js'

const clave = (o, r, p) => `${o}|${r}|${p}`

// lineas:       líneas de obra de la factura [{ obra_id, rubro_id, periodo, importe }]
// presupuestos: [{ obra_id, rubro_id, periodo, monto }]
// facturados:   movimientos de factura ya existentes [{ obra_id, rubro_id, periodo, monto_bruto, factura_id }]
// facturaId:    los movimientos de ESTA factura no cuentan como «ya facturado» (si ya se aceptó, no se suma dos veces)
// Devuelve una fila por (obra, rubro, período), ordenada, con presupuestado, ya facturado, esta factura y lo que queda.
export function impactoPresupuesto(lineas, presupuestos, facturados, facturaId = null) {
  const filas = new Map()
  for (const l of lineas) {
    const k = clave(l.obra_id, l.rubro_id, l.periodo)
    if (!filas.has(k)) filas.set(k, { obra_id: l.obra_id, rubro_id: l.rubro_id, periodo: l.periodo, esta: 0 })
    filas.get(k).esta += aCentavos(l.importe)
  }
  const suma = (items, campo, filtro = () => true) => {
    const m = {}
    for (const x of items) if (filtro(x)) { const k = clave(x.obra_id, x.rubro_id, x.periodo); m[k] = (m[k] ?? 0) + aCentavos(x[campo]) }
    return m
  }
  const pres = suma(presupuestos, 'monto')
  const fact = suma(facturados, 'monto_bruto', x => x.factura_id !== facturaId || facturaId == null)
  return [...filas.entries()].map(([k, f]) => {
    const presupuestado = pres[k] ?? 0, facturado = fact[k] ?? 0
    const quedan = presupuestado - facturado - f.esta
    return {
      obra_id: f.obra_id, rubro_id: f.rubro_id, periodo: f.periodo,
      presupuestado: deCentavos(presupuestado), facturado: deCentavos(facturado), esta: deCentavos(f.esta), quedan: deCentavos(quedan),
      estado: presupuestado <= 0 ? 'sin_presupuesto' : quedan < 0 ? 'se_pasa' : 'ok',
    }
  }).sort((a, b) => clave(a.obra_id, a.rubro_id, a.periodo).localeCompare(clave(b.obra_id, b.rubro_id, b.periodo)))
}

// Movimientos a crear → { cantidad, total, porFecha: [{fecha, total}] } para mostrar «6 movimientos por $10 M».
export function resumenMovimientos(movimientos) {
  const porFecha = {}
  let total = 0
  for (const m of movimientos) {
    const c = aCentavos(m.monto_bruto)
    total += c
    porFecha[m.fecha_pago] = (porFecha[m.fecha_pago] ?? 0) + c
  }
  return {
    cantidad: movimientos.length, total: deCentavos(total),
    porFecha: Object.entries(porFecha).sort(([a], [b]) => a.localeCompare(b)).map(([fecha, c]) => ({ fecha, total: deCentavos(c) })),
  }
}
