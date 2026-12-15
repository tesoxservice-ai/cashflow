// src/lib/presupuestoAlertas.js
//
// Presupuesto vs. Real: desde qué período se marca en rojo lo que se pasó del presupuesto.
//
// Hasta septiembre de 2026 se movieron facturas y presupuestos de un período a otro para ordenar
// la carga, así que ahí "gasté 200 y tenía 100" no es una alarma. El control empieza en octubre
// de 2026: de ahí en adelante sí se marca en rojo. Los períodos anteriores se siguen mostrando
// con sus números, pero sin alerta, y no pesan en el rojo del rubro ni del total general.
//
// Para cambiar la fecha de corte, tocar solo PRIMER_PERIODO_CONTROLADO.

export const PRIMER_PERIODO_CONTROLADO = '2026-10-01'

// `periodo` es una fecha 'YYYY-MM-DD' (el día 1 del mes).
export const esPeriodoControlado = periodo => !!periodo && String(periodo).slice(0, 10) >= PRIMER_PERIODO_CONTROLADO

// Resumen de control de un rubro (o de toda la obra) a partir de sus filas por período
// [{ periodo, pres, gasto }]: suma solo los períodos controlados y dice si se pasó.
//   superado:  se gastó más de lo presupuestado en los períodos controlados (y había presupuesto).
//   alertaPct: % ejecutado de los períodos controlados, o null si no hay presupuesto controlado (no hay nada que marcar).
export function resumenControl(filasPeriodo) {
  let pres = 0, gasto = 0
  for (const f of filasPeriodo) {
    if (!esPeriodoControlado(f.periodo)) continue
    pres += Number(f.pres) || 0
    gasto += Number(f.gasto) || 0
  }
  const alertaPct = pres > 0 ? (gasto / pres) * 100 : null
  return { pres, gasto, alertaPct, superado: alertaPct !== null && alertaPct > 100 }
}
