// src/lib/proyeccionPresupuesto.js
//
// Convierte el presupuesto y las ventas que carga Operaciones en una
// proyección de Cash Flow. Por cada Obra + Rubro + Período presupuestado, lo
// que todavía no se facturó (una factura real con esa misma Obra + Rubro +
// Período) se muestra como una fila virtual "Gasto proyectado" — nunca se
// guarda en la base, así el presupuesto original nunca se toca y la
// proyección se recalcula sola apenas entra una factura real. El saldo
// proyectado nunca baja de $0 (si el gasto real supera el presupuesto, el
// excedente ya está reflejado por la factura real misma).
//
// Misma lógica para las ventas proyectadas: por cada Obra + Período, lo que
// Operaciones estimó vender menos lo que ya entró como venta real (cualquier
// movimiento de Ventas con esa Obra + Período, se haya cargado con el botón
// "Registrar" o a mano) se muestra como "Venta proyectada". Así nunca queda
// duplicado un movimiento cargado a mano por fuera del botón Registrar.
//
// El gasto proyectado proyecta desde el mes en curso en adelante (octubre se ve
// igual que noviembre o diciembre), igual que la venta proyectada.
//
// La fecha de estas filas grises arranca en el último día del período, pero
// Finanzas la puede pisar con una fecha estimada propia (ver
// gasto_proyectado_fecha_estimada y venta_proyectada_fecha_estimada) sin
// tocar el presupuesto/venta original de Operaciones.
//
// Pago a 30 días (solo gasto proyectado): Operaciones estima cuánto gasta en el
// mes pero no cuándo, y casi todo se paga a 30 días y en miércoles. Para todos los
// períodos desde PAGO_A_30_DIAS_DESDE, cada fila gris NO se divide: se reubica
// entera en uno de los primeros 4 miércoles del mes siguiente. El reparto busca que
// los 4 miércoles queden con un monto parecido en total (cada línea, de la más grande
// a la más chica, va al miércoles que lleva menos plata, contando también los pagos
// reales que ya están cargados ese día), y es determinístico: no cambia al recargar ni
// entre usuarios. Las facturas se siguen descontando igual que antes.
//
// Miércoles y jueves: en los extractos del 30/9 al 8/11/2026 el 44% de lo pagado a proveedores salió el miércoles y el 50% el
// jueves (los pagos de $ 5 M o más, 40% y 60%). Por eso cada línea automática con presupuesto de $ 1 M o más se parte en dos:
// PORCENTAJE_MIERCOLES el miércoles que le toca y el resto el jueves siguiente. Se reparte el saldo que queda DESPUÉS de
// descontar las facturas, así que cada factura baja las dos partes en proporción. Las líneas más chicas quedan enteras el miércoles.
//
// Excepción (DIVIDIR_EN_MIERCOLES): una línea muy grande y poco real se reparte en partes iguales
// entre los 4 miércoles de pago (y, si se indica, además el primer miércoles del mes siguiente), en vez de caer
// entera en uno solo.
//
// División manual (gasto y venta proyectados): Finanzas puede partir una línea en varias partes, cada una con su
// porcentaje y su fecha (columna `partes`, ver normalizarPartes). El saldo que se reparte es el que queda DESPUÉS
// de descontar las facturas (o ventas reales): si llega una factura, todas las partes bajan en proporción, y si la
// línea se factura entera desaparecen todas. Una división manual manda sobre la fecha única y sobre las divisiones
// fijas de este archivo; "cerrar proyección" manda sobre todo.
import { RETENCIONES_POR_CLIENTE, perfilOGeneral, resolverRetenciones, desgloseDeCobro, mapaDeAjustes, claveAjusteVenta, claveAjusteCliente } from './retencionesClientes.js'

// NOTA: lo de abajo es el cálculo ANTERIOR de impuestos por cobro (filas grises con tasas generales). Hoy, con
// RETENCIONES_POR_CLIENTE.activa = true (lo normal), cada venta se muestra en NETO con retenciones por cliente, editables, y no hay
// filas grises (ver retencionesClientes.js y aplicarRetencionesNetas). Esto sigue vivo solo para `activa: false`.
//
// Impuestos de los cobros. Cada factura de venta que todavía no se cobró genera CUATRO egresos proyectados propios, en la
// misma fecha del cobro y calculados sobre el importe de esa factura: IIBB 3% (el banco lo retiene sobre lo acreditado: en
// los extractos de septiembre y octubre de 2026 fue exactamente 3,00%), SUSS 2%, Ganancias 2% y Ley 25413 sobre el crédito
// 0,60% (también exacta en esos extractos). Una venta de $ 100 trae $ 3 + $ 2 + $ 2 + $ 0,60. La Ley 25413 sobre lo que SALE
// del banco (0,6% de los pagos) no está proyectada. Alcanza a la venta proyectada de Operaciones (cada parte, si está dividida) y a las ventas ya cargadas
// que todavía están proyectadas, desde hoy en adelante; no a FIMA, ni a lo "no se cumple", ni a períodos que no afectan el
// saldo. Cuando la venta se cobra (se marca ejecutada) estas filas desaparecen y los impuestos reales se cargan del
// extracto. Si cambia o se mueve la venta, los egresos se mueven con ella. Las tasas se cambian acá. A los cobros de NEC se les
// suma una quinta fila (ver RETENCION_TOTAL_NEC).
export const TASAS_IMPUESTOS_COBRO = [
  { clave: 'iibb', etiqueta: 'IIBB', tasa: 0.03 },
  { clave: 'suss', etiqueta: 'SUSS', tasa: 0.02 },
  { clave: 'ganancias', etiqueta: 'Ganancias', tasa: 0.02 },
  { clave: 'ley25413', etiqueta: 'Ley 25413', tasa: 0.006 },
]

// NEC retiene mucho más que el resto. Medido en los 29 recibos de NEC de septiembre a noviembre de 2026 ($ 1.810 M cobrados):
// NEC retiene 19,3% del total facturado (IVA 13,9% = el 80% del IVA, Ganancias 1,6%, IIBB Santa Fe 3,1%, IIBB Capital 0,7%).
// Después el banco le saca IIBB 3% + Ley 25413 0,6% a lo que acredita (80,7% del total): 3,6% x 0,807 = 2,9%. Total: 22,2%
// de cada cobro de NEC (el 12% que había antes era un estimado a ojo). A sus cobros se les suma una quinta fila,
// "Retenciones NEC", por la diferencia con las tasas de arriba (22,2% - 7,6% = 14,6%). La retención de IVA es un adelanto
// que se recupera contra el IVA a pagar: eso se ve aparte, en lo "a favor" (no acá, que es la plata que entra al banco).
// Es NEC el cobro de una factura cargada a nombre de NEC ARGENTINA, o la venta proyectada de una de sus obras (OBRAS_NEC).
export const RETENCION_TOTAL_NEC = 0.222
export const OBRAS_NEC = ['658', '659', '661', '677', '678', '680']
export const esCobroDeNEC = m =>
  /NEC\s+ARGENTINA/i.test(m.proveedor_cliente ?? '') ||
  (m.categoria === 'venta_proyectada' && OBRAS_NEC.includes(m.obras?.codigo))

const tasaRetencionNEC = tasas => ({
  clave: 'nec', etiqueta: 'Retenciones NEC',
  tasa: Math.round((RETENCION_TOTAL_NEC - tasas.reduce((s, t) => s + t.tasa, 0)) * 1e6) / 1e6,
})

const montoDe = m => Number(m.montoEfectivo ?? (m.estado === 'ejecutado' ? (m.monto_neto ?? m.monto_bruto) : m.monto_bruto)) || 0
const porcentajeTexto = tasa => `${Math.round(tasa * 10000) / 100}%`

// filas: movimientos reales + filas virtuales. Devuelve un objeto por impuesto y por venta:
// { origen, impuesto, etiqueta, tasa, fecha, base, monto }, ordenado por fecha.
export function calcularImpuestosDeCobros(filas, hoy = new Date(), tasas = TASAS_IMPUESTOS_COBRO) {
  const hoyISO = isoLocalDe(hoy)
  const resultado = []
  filas.forEach((m, i) => {
    if (m.tipo !== 'ingreso' || (m.categoria !== 'ingreso_cliente' && m.categoria !== 'venta_proyectada')) return
    if (m.estado === 'ejecutado' || m.estado_proyeccion === 'no_cumple' || m._afectaCashflow === false) return
    if (!m.fecha_pago || m.fecha_pago < hoyISO) return
    const baseCobro = montoDe(m)
    if (!(baseCobro > 0)) return
    const tasasDeEsteCobro = esCobroDeNEC(m) ? [...tasas, tasaRetencionNEC(tasas)] : tasas
    tasasDeEsteCobro.forEach((t, ti) => {
      const monto = Math.round(baseCobro * t.tasa * 100) / 100
      if (monto > 0) resultado.push({ origen: m, origenId: m.id ?? `fila-${i}`, orden: ti + 1, impuesto: t.clave, etiqueta: t.etiqueta, tasa: t.tasa, fecha: m.fecha_pago, base: baseCobro, monto })
    })
  })
  return resultado.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
}

// Fila con la forma de un movimiento real, marcada _virtual e _impuestoVenta (la pantalla no ofrece editarla ni cerrarla).
export function construirFilaVirtualImpuestoVenta(g) {
  const o = g.origen
  return {
    id: `virtual-impuesto-${g.origenId}-${g.orden}-${g.impuesto}`, // ordena por venta y, dentro de cada una, IIBB, SUSS, Ganancias
    _virtual: true,
    _impuestoVenta: true,
    _impuestoEtiqueta: g.etiqueta,
    _tasa: g.tasa,
    _baseCobro: g.base,
    _clienteVenta: o.proveedor_cliente ?? o._conceptoManual ?? null,
    tipo: 'egreso',
    categoria: 'impuesto_venta_proyectado',
    proveedor_cliente: null,
    numero_factura: o.numero_factura ?? null,
    concepto: `${g.etiqueta} ${porcentajeTexto(g.tasa)} s/ cobro`,
    observaciones: null,
    periodo: o.periodo ?? `${g.fecha.slice(0, 7)}-01`,
    fecha_pago: g.fecha,
    fecha_pago_original: null,
    estado: 'proyectado',
    estado_proyeccion: 'normal',
    cuenta_id: null,
    obra_id: null,
    rubro_id: null,
    obras: o.obras ?? null,
    rubros: null,
    cuentas: null,
    monto_bruto: g.monto,
    monto_neto: null,
    montoEfectivo: g.monto,
  }
}

// Rubros que Operaciones puede presupuestar pero que NO generan gasto proyectado en el Cash Flow: no son un pago
// futuro de proveedores sino un reparto interno (Gastos Generales = 13% de las ventas, administración de obra) o
// plata que ya sale por otro lado (Impuestos). Se siguen cargando y se ven en Presupuesto vs Real; solo se
// excluyen de la proyección de caja, y las facturas reales de esos rubros no se tocan.
export const RUBROS_SIN_IMPACTO_EN_CASHFLOW = ['Gastos Generales', 'Impuestos']

const normalizarNombre = s => String(s ?? '').trim().toLowerCase()

export function presupuestosConImpacto(presupuestos, rubros) {
  const excluidos = new Set(RUBROS_SIN_IMPACTO_EN_CASHFLOW.map(normalizarNombre))
  const idsExcluidos = new Set((rubros ?? []).filter(r => excluidos.has(normalizarNombre(r.nombre))).map(r => r.id))
  return idsExcluidos.size ? presupuestos.filter(p => !idsExcluidos.has(p.rubro_id)) : presupuestos
}

export function ultimoDiaPeriodo(periodo) {
  const [anio, mes] = periodo.split('-').map(Number)
  const ultimo = new Date(anio, mes, 0) // día 0 del mes siguiente = último día de "mes"
  return `${ultimo.getFullYear()}-${String(ultimo.getMonth() + 1).padStart(2, '0')}-${String(ultimo.getDate()).padStart(2, '0')}`
}

function inicioMesDe(fecha) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-01`
}

// ─── Pago a 30 días: fecha por defecto de los gastos proyectados ──────────────

// El gasto proyectado de este período en adelante se paga a 30 días (en miércoles del mes
// siguiente): octubre se paga en noviembre, noviembre en diciembre, y así.
const PAGO_A_30_DIAS_DESDE = '2026-10-01'
const CANTIDAD_MIERCOLES_DE_PAGO = 4
const pagaA30Dias = periodo => periodo >= PAGO_A_30_DIAS_DESDE

// Reparto miércoles / jueves de las líneas automáticas. El umbral se mide sobre lo presupuestado y no sobre el saldo, para
// que una línea no pase de dos partes a una sola (y cambie de día su plata) cuando entra una factura.
const PORCENTAJE_MIERCOLES = 55
const UMBRAL_REPARTO_JUEVES = 1_000_000

// Líneas (obra + rubro + período) que NO caen enteras en un miércoles: su saldo sin facturar se divide
// en partes iguales entre los 4 miércoles de pago. Es una decisión puntual de Finanzas, no una regla general.
//   - Obra 678 (Proyecto 2000 Cámaras - Santa Fe) · Subcontratos · octubre 2026 ($ 241.412.500, "A DEFINIR"):
//     5 partes iguales = los 4 miércoles de noviembre + el primer miércoles de diciembre (2/12/2026).
// Si Finanzas le pone una fecha a mano ("Editar fecha") o la cierra, esa decisión manda y no se divide.
// El valor es la cantidad de miércoles extra del mes siguiente al de pago.
const DIVIDIR_EN_MIERCOLES = new Map([
  ['70be9f6d-fc01-423a-a978-24ec9f8cbe27|9a94f4be-7ea9-49a3-ad21-823e72dedaab|2026-10-01', 1],
])

// ─── Nivelación diaria del gasto proyectado ──────────────────────────────────
// Lo que se paga por día lo decide Finanzas, no el presupuesto: ≈ topeMiercoles cada miércoles y ≈ topeOtroDia cada
// lunes, martes, jueves y viernes (nunca sábado ni domingo). TODO el gasto proyectado respeta ese tope, también lo que
// Finanzas puso a mano (fecha, división en partes o "mover"): esa fecha vale como "no antes de este día".
//   1. Las facturas ya cargadas no se mueven (son pagos reales con su fecha) y ocupan lugar en su día.
//   2. Primero se acomoda lo que Finanzas puso a mano, desde su fecha. Después, lo automático: cada línea
//      (obra + rubro + período) desde el mes siguiente al período (pago a 30 días), de los períodos más viejos a los nuevos.
//   3. Cada pieza va al primer día con lugar desde su fecha. Si un día se llena, lo que sobra pasa al siguiente día
//      con lugar, y así en cadena. El total proyectado no cambia, solo cuándo sale.
//   4. Una línea más grande que un miércoles se parte en miércoles. Una parte armada a mano no se parte más.
// `activa: false` vuelve al reparto anterior (cada línea entera en un miércoles y 55% / 45% miércoles / jueves).
export const NIVELACION_DIARIA = {
  activa: true,
  topeMiercoles: 60_000_000,
  topeOtroDia: 8_000_000,
}

const aCentavos = n => Math.round(n * 100)
const fechaDeISO = iso => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d) }

// piezas = [{ tipo: 'linea', prioritaria, desde, obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado }
//           { tipo: 'fila', prioritaria: true, desde, fila }]   (desde = 'AAAA-MM-DD' o null = mes siguiente al período)
// cargaFija = { 'AAAA-MM-DD': monto } con las facturas ya cargadas.
// Devuelve las filas ya con fecha; una línea muy grande (más que el tope de un miércoles) se parte en varios miércoles.
function nivelarGasto(piezas, cargaFija, hoy, cfg = NIVELACION_DIARIA) {
  const restante = new Map() // 'AAAA-MM-DD' -> centavos que todavía caben ese día
  const tocado = new Set()   // días en los que ya se puso algo
  const cupoDe = d => {
    const f = isoLocalDe(d)
    if (!restante.has(f)) {
      const dia = d.getDay()
      const tope = dia === 3 ? cfg.topeMiercoles : (dia >= 1 && dia <= 5 ? cfg.topeOtroDia : 0)
      restante.set(f, Math.max(0, aCentavos(tope) - aCentavos(cargaFija[f] ?? 0)))
    }
    return f
  }
  const poner = (f, centavos) => { restante.set(f, Math.max(0, restante.get(f) - centavos)); tocado.add(f) }
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1)
  const MAX_DIAS = 540
  const datos = p => (p.tipo === 'fila' ? p.fila : p)
  const desdeDe = p => {
    let d
    if (p.desde) d = fechaDeISO(p.desde)
    else { const [anio, mes] = datos(p).periodo.split('-').map(Number); d = new Date(anio, mes, 1) } // día 1 del mes siguiente
    return d > manana ? d : manana
  }
  const claveLinea = p => `${datos(p).obra_id}|${datos(p).rubro_id}`
  const ordenadas = piezas.map(p => ({ p, desde: desdeDe(p) })).sort((a, b) =>
    (b.p.prioritaria ? 1 : 0) - (a.p.prioritaria ? 1 : 0) ||
    a.desde - b.desde ||
    datos(a.p).periodo.localeCompare(datos(b.p).periodo) ||
    datos(b.p).presupuestado - datos(a.p).presupuestado ||
    hashEstable(claveLinea(a.p)) - hashEstable(claveLinea(b.p)) ||
    claveLinea(a.p).localeCompare(claveLinea(b.p)) ||
    (datos(a.p).parte ?? 0) - (datos(b.p).parte ?? 0))
  const filas = []
  ordenadas.forEach(({ p, desde }) => {
    const diaDesde = i => new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + i)

    if (p.tipo === 'fila') {
      // Parte armada a mano: entera, en el primer día con lugar para toda la parte.
      const total = aCentavos(p.fila.saldoProyectado)
      let fecha = null
      for (let i = 0; i < MAX_DIAS && !fecha; i++) {
        const f = cupoDe(diaDesde(i))
        if (restante.get(f) >= total) { fecha = f; poner(f, total) }
      }
      for (let i = 0; i < MAX_DIAS && !fecha; i++) { // más grande que un día entero: el primer miércoles que no se usó
        const d = diaDesde(i)
        if (d.getDay() !== 3) continue
        const f = cupoDe(d)
        if (!tocado.has(f)) { fecha = f; poner(f, total) }
      }
      filas.push({ ...p.fila, fechaPago: fecha ?? isoLocalDe(diaDesde(MAX_DIAS)) })
      return
    }

    const total = aCentavos(p.saldoProyectado)
    const trozos = [] // [{ fecha, centavos }]
    if (total <= aCentavos(cfg.topeMiercoles)) {
      // Entera, en el primer día que tenga lugar para toda la línea.
      for (let i = 0; i < MAX_DIAS && !trozos.length; i++) {
        const f = cupoDe(diaDesde(i))
        if (restante.get(f) >= total) { poner(f, total); trozos.push({ fecha: f, centavos: total }) }
      }
    } else {
      // Más grande que un miércoles entero: se parte en los miércoles siguientes (así no quedan decenas de filas
      // chicas en los otros días), sin dejar partes de menos de $ 1 M.
      let falta = total
      for (let i = 0; i < MAX_DIAS && falta > 0; i++) {
        const d = diaDesde(i)
        if (d.getDay() !== 3) continue
        const f = cupoDe(d)
        const lugar = restante.get(f)
        if (lugar <= 0 || (lugar < 100_000_000 && lugar < falta)) continue
        const toma = Math.min(lugar, falta)
        poner(f, toma); falta -= toma; trozos.push({ fecha: f, centavos: toma })
      }
    }
    if (!trozos.reduce((s, t) => s + t.centavos, 0)) {
      // Sin lugar en todo el horizonte (no debería pasar): queda entera en el último día revisado, sin perder plata.
      trozos.length = 0
      trozos.push({ fecha: isoLocalDe(diaDesde(MAX_DIAS)), centavos: total })
    } else {
      const resto = total - trozos.reduce((s, t) => s + t.centavos, 0)
      if (resto > 0) trozos[trozos.length - 1].centavos += resto
    }
    const n = trozos.length
    const porcentajes = trozos.map((t, i) => (i === n - 1
      ? 100 - trozos.slice(0, -1).reduce((s, x) => s + Math.round(x.centavos / total * 10000) / 100, 0)
      : Math.round(t.centavos / total * 10000) / 100))
    const division = n > 1 ? trozos.map((t, i) => ({ porcentaje: Math.round(porcentajes[i] * 100) / 100, fecha: t.fecha })) : null
    trozos.forEach((t, i) => {
      filas.push({
        obra_id: p.obra_id, rubro_id: p.rubro_id, periodo: p.periodo, presupuestado: p.presupuestado, gastoReal: p.gastoReal,
        saldoProyectado: t.centavos / 100, fechaPago: t.fecha,
        ...(n > 1 ? { parte: i + 1, partes: n, porcentaje: division[i].porcentaje, division, repartoSemanal: true } : {}),
      })
    })
  })
  return filas
}

// Mes siguiente a un período "AAAA-MM-01" (para sumar el primer miércoles del mes que sigue al de pago).
function periodoSiguiente(periodo) {
  const [anio, mes] = periodo.split('-').map(Number)
  const d = new Date(anio, mes, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// Ventas proyectadas (obra + período) que se cobran en varias fechas en vez de una sola. El saldo sin facturar se
// divide en partes iguales, una por fecha; `null` = la fecha que le corresponde a la venta (la que Finanzas
// puso con "Editar fecha", o fin de período). Es una decisión puntual de Finanzas, no una regla general.
//   - Obra 678 (Proyecto 2000 Cámaras - Santa Fe) · octubre 2026 (cobro a 60 días): 21/12/2026 y 18/1/2027 (las dos
//     primeras partes) y la fecha manual (16/11/2026). Reordenado el 27/10/2026 junto con todos los cobros de NEC:
//     pagos de ~$ 280M cada 14 días, como muestra el banco, sin adelantar nunca una fecha respecto de la original.
//     Antes eran 24/11, 22/12 y 10/11 (ver sql/revertir_reorden_nec_20261027.sql).
// Si Finanzas cierra la proyección, desaparecen todas las partes. La descripción es la misma en las 3.
const DIVIDIR_VENTA_EN_FECHAS = {
  '70be9f6d-fc01-423a-a978-24ec9f8cbe27|2026-10-01': ['2026-12-21', '2027-01-18', null],
}

// Divide un monto en `n` partes iguales al centavo; la última absorbe el resto para que la suma sea exacta.
function dividirEnPartes(monto, n) {
  const centavos = Math.round(monto * 100)
  const base = Math.floor(centavos / n)
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? centavos - base * (n - 1) : base) / 100)
}

// División manual (la que Finanzas arma en el Cash Flow con "Editar fecha → Dividir en partes"): una lista
// [{ porcentaje, fecha }] guardada en la columna `partes` de gasto_proyectado_fecha_estimada /
// venta_proyectada_fecha_estimada. Los porcentajes suman 100 y cada parte tiene su fecha. Si la lista está mal
// formada (menos de 2 partes, fecha inválida, porcentaje <= 0 o que no suma 100) se ignora, así un dato roto
// nunca hace desaparecer plata de la proyección.
export function normalizarPartes(partes) {
  if (!Array.isArray(partes) || partes.length < 2) return null
  const lista = partes.map(p => ({ porcentaje: Number(p?.porcentaje), fecha: String(p?.fecha ?? '').slice(0, 10) }))
  if (lista.some(p => !(p.porcentaje > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(p.fecha))) return null
  if (Math.abs(lista.reduce((s, p) => s + p.porcentaje, 0) - 100) > 0.005) return null
  return lista
}

// Reparte `monto` según los porcentajes, al centavo; la última parte absorbe el resto para que la suma sea exacta.
export function dividirPorPorcentajes(monto, partes) {
  const total = Math.round(monto * 100)
  let acumulado = 0
  return partes.map((p, i) => {
    const c = i === partes.length - 1 ? total - acumulado : Math.round(total * p.porcentaje / 100)
    acumulado += c
    return c / 100
  })
}

// Día siguiente a una fecha "AAAA-MM-DD".
function diaSiguiente(fechaISO) {
  const [a, m, d] = fechaISO.split('-').map(Number)
  return isoLocalDe(new Date(a, m - 1, d + 1))
}

function isoLocalDe(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Los primeros `cantidad` miércoles del mes siguiente al período (ej. octubre -> 4, 11 y 18 de noviembre de 2026).
function primerosMiercolesDelMesSiguiente(periodo, cantidad) {
  const [anio, mes] = periodo.split('-').map(Number)
  const d = new Date(anio, mes, 1) // "mes" va de 1 a 12, así que esto es el día 1 del mes siguiente
  while (d.getDay() !== 3) d.setDate(d.getDate() + 1)
  const fechas = []
  while (fechas.length < cantidad) { fechas.push(isoLocalDe(d)); d.setDate(d.getDate() + 7) }
  return fechas
}

// Primer miércoles estrictamente posterior a hoy (nunca se proyecta un pago en el pasado ni hoy).
function proximoMiercolesDespuesDe(hoy) {
  const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1)
  while (d.getDay() !== 3) d.setDate(d.getDate() + 1)
  return isoLocalDe(d)
}

// Hash estable (FNV-1a con mezcla final): el mismo texto da siempre el mismo número.
function hashEstable(texto) {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619) }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16
  return h >>> 0
}

// Reparte las líneas (obra|rubro|período) entre los miércoles de pago para que cada miércoles
// quede con un monto parecido: se van asignando de la más grande a la más chica, cada una al
// miércoles que lleva menos plata. Las líneas no se dividen (cada una cae entera en un día).
// `lineas` = [{ clave, peso }] (el peso es el monto presupuestado, no el saldo, para que la fecha de
// una línea no cambie cuando entra una factura). `precarga` = { 'AAAA-MM-DD': monto } con lo que ya
// tiene fijo cada miércoles (líneas divididas o con fecha puesta por Finanzas). Es determinístico:
// el mismo presupuesto da siempre el mismo reparto, al recargar y entre usuarios.
function repartirEnMiercoles(lineas, periodo, precarga = {}) {
  const miercoles = primerosMiercolesDelMesSiguiente(periodo, CANTIDAD_MIERCOLES_DE_PAGO)
  // La carga de cada semana de pago es la del miércoles más la del jueves siguiente (ahí cae la otra parte de cada línea).
  const carga = miercoles.map(f => (precarga[f] ?? 0) + (precarga[diaSiguiente(f)] ?? 0))
  const ordenadas = [...lineas].sort((a, b) =>
    b.peso - a.peso || hashEstable(a.clave) - hashEstable(b.clave) || a.clave.localeCompare(b.clave))
  const mapa = {}
  ordenadas.forEach(l => {
    let menor = 0
    carga.forEach((c, i) => { if (c < carga[menor]) menor = i })
    mapa[l.clave] = miercoles[menor]
    carga[menor] += l.peso
  })
  return mapa
}

// presupuestos: [{ obra_id, rubro_id, periodo, monto }]
// movimientos:  [{ categoria, tipo, obra_id, rubro_id, periodo, monto_bruto, estado_proyeccion }]
// fechasEstimadas: [{ obra_id, rubro_id, periodo, fecha_estimada }] (gasto_proyectado_fecha_estimada)
// obras:        [{ id, ... }] -- solo obras activas: una obra ya cerrada no
//   genera proyección nueva en el Cash Flow.
// Devuelve: [{ obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado, fechaPago }]
export function calcularGastosProyectados(presupuestos, movimientos, fechasEstimadas = [], obras = [], hoy = new Date()) {
  const desde = inicioMesDe(hoy)
  // Un período con pago a 30 días se sigue proyectando mientras tenga saldo sin facturar, hasta que se
  // pague (las facturas lo descuentan) o Finanzas lo cierre a mano: octubre se paga en noviembre, pero si
  // al 1/12 todavía quedan líneas sin pagar (con fecha en diciembre) tienen que seguir contando. Antes se
  // cortaban al terminar el mes de pago y esa plata desaparecía de la proyección sin que nadie la pagara.
  const obrasActivas = new Set(obras.map(o => o.id))

  const presPorClave = {}
  presupuestos.forEach(p => {
    if (!p.obra_id || !p.rubro_id || !p.periodo) return
    if (p.periodo < desde && !pagaA30Dias(p.periodo)) return
    if (!obrasActivas.has(p.obra_id)) return
    const k = `${p.obra_id}|${p.rubro_id}|${p.periodo}`
    presPorClave[k] = (presPorClave[k] ?? 0) + Number(p.monto)
  })

  const gastoPorClave = {}
  movimientos.forEach(m => {
    if (m.categoria !== 'factura' || m.tipo !== 'egreso') return
    if (m.estado_proyeccion === 'no_cumple') return
    if (!m.obra_id || !m.rubro_id || !m.periodo) return
    const k = `${m.obra_id}|${m.rubro_id}|${m.periodo}`
    // montoFacturado = bruto + ND - NC (lo arman useCajaBase / Cash Flow / Directorio). Sin notas es el bruto de siempre.
    gastoPorClave[k] = (gastoPorClave[k] ?? 0) + Number(m.montoFacturado ?? m.monto_bruto)
  })

  const fechaEstimadaPorClave = {}
  const cerradoPorClave = {}
  const partesPorClave = {}
  ;(fechasEstimadas ?? []).forEach(f => {
    const k = `${f.obra_id}|${f.rubro_id}|${f.periodo}`
    fechaEstimadaPorClave[k] = f.fecha_estimada
    cerradoPorClave[k] = f.cerrado
    const partes = normalizarPartes(f.partes)
    if (partes) partesPorClave[k] = partes
  })

  // Pago a 30 días: el miércoles de cada línea se define sobre TODAS las líneas presupuestadas del
  // período (no solo las que siguen pendientes) y según su monto presupuestado. Se busca que cada
  // miércoles termine con un monto parecido CONTANDO lo que ya está fijo ese día: los pagos reales ya
  // cargados (facturas, sueldos, impuestos...), las líneas con fecha puesta por Finanzas y las divididas en
  // partes. Esas no se mueven, pero lo proyectado se acomoda alrededor: un miércoles que ya tiene
  // $ 130 M de facturas recibe menos gasto proyectado que uno vacío. (Si se carga una factura con fecha en
  // un miércoles de pago, lo proyectado puede acomodarse distinto; es lo que se busca.)
  const cargaFija = {}
  const sumarFija = (fecha, monto) => { cargaFija[fecha] = (cargaFija[fecha] ?? 0) + monto }
  movimientos.forEach(m => {
    if (m.tipo !== 'egreso' || m.categoria === 'fima' || m.estado_proyeccion === 'no_cumple' || !m.fecha_pago) return
    sumarFija(m.fecha_pago, Number(m.estado === 'ejecutado' ? (m.monto_neto ?? m.monto_bruto) : m.monto_bruto) || 0)
  })
  const lineasPorPeriodo = {}
  Object.entries(presPorClave).forEach(([k, presupuestado]) => {
    if (cerradoPorClave[k]) return // no genera ningún pago
    const periodo = k.split('|')[2]
    if (!pagaA30Dias(periodo)) return
    if (partesPorClave[k]) {
      partesPorClave[k].forEach(p => sumarFija(p.fecha, presupuestado * p.porcentaje / 100))
    } else if (fechaEstimadaPorClave[k]) {
      sumarFija(fechaEstimadaPorClave[k], presupuestado)
    } else if (DIVIDIR_EN_MIERCOLES.has(k)) {
      const extra = DIVIDIR_EN_MIERCOLES.get(k) ?? 0
      const fechas = [
        ...primerosMiercolesDelMesSiguiente(periodo, CANTIDAD_MIERCOLES_DE_PAGO),
        ...(extra > 0 ? primerosMiercolesDelMesSiguiente(periodoSiguiente(periodo), extra) : []),
      ]
      fechas.forEach(f => sumarFija(f, presupuestado / fechas.length))
    } else {
      ;(lineasPorPeriodo[periodo] ??= []).push({ clave: k, peso: presupuestado })
    }
  })
  const miercolesPorClave = {}
  Object.entries(lineasPorPeriodo).forEach(([periodo, lineas]) => {
    Object.assign(miercolesPorClave, repartirEnMiercoles(lineas, periodo, cargaFija))
  })
  const hoyISO = isoLocalDe(hoy)
  const proximoMiercoles = proximoMiercolesDespuesDe(hoy)

  const resultado = []
  const piezas = [] // lo que se acomoda día por día con la nivelación (ver nivelarGasto)
  // Con la nivelación activa, una parte armada a mano entra a la cola con su fecha como "no antes de"; si no, queda como está.
  const empujarFila = (fila, desde) => {
    if (NIVELACION_DIARIA.activa && pagaA30Dias(fila.periodo)) piezas.push({ tipo: 'fila', prioritaria: true, desde, fila })
    else resultado.push(fila)
  }
  Object.entries(presPorClave).forEach(([k, presupuestado]) => {
    if (cerradoPorClave[k]) return // Finanzas revisó y cerró esta proyección a mano
    const gastoReal = gastoPorClave[k] ?? 0
    const saldoProyectado = Math.max(0, presupuestado - gastoReal)
    if (saldoProyectado <= 0) return
    const [obra_id, rubro_id, periodo] = k.split('|')
    // División armada por Finanzas: el saldo (ya descontadas las facturas) se reparte por porcentaje, cada
    // parte en su fecha. Manda sobre la fecha única y sobre la división fija de abajo.
    if (partesPorClave[k]) {
      const partes = partesPorClave[k]
      const montos = dividirPorPorcentajes(saldoProyectado, partes)
      partes.forEach((p, i) => {
        empujarFila({ obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado: montos[i],
          fechaPago: p.fecha, parte: i + 1, partes: partes.length, porcentaje: p.porcentaje, division: partes, divisionManual: true }, p.fecha)
      })
      return
    }
    let fechaPago = fechaEstimadaPorClave[k] // si Finanzas puso una fecha, esa manda
    if (!fechaPago && DIVIDIR_EN_MIERCOLES.has(k) && pagaA30Dias(periodo)) {
      const extra = DIVIDIR_EN_MIERCOLES.get(k) ?? 0
      const fechas = [
        ...primerosMiercolesDelMesSiguiente(periodo, CANTIDAD_MIERCOLES_DE_PAGO),
        ...(extra > 0 ? primerosMiercolesDelMesSiguiente(periodoSiguiente(periodo), extra) : []),
      ]
      const montos = dividirEnPartes(saldoProyectado, fechas.length)
      const porcentajes = dividirEnPartes(100, fechas.length)
      // Igual que el resto: una parte nunca queda en el pasado (se corre al próximo miércoles).
      const fechasParte = fechas.map(f => (f <= hoyISO ? proximoMiercoles : f))
      fechas.forEach((f, i) => {
        empujarFila({ obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado: montos[i],
          fechaPago: fechasParte[i], parte: i + 1, partes: fechas.length, porcentaje: porcentajes[i],
          division: fechasParte.map((fp, j) => ({ porcentaje: porcentajes[j], fecha: fp })) }, fechasParte[i])
      })
      return
    }
    if (NIVELACION_DIARIA.activa && pagaA30Dias(periodo)) {
      // Fecha puesta por Finanzas: entra con prioridad y "no antes de" ese día. Sin fecha: línea automática, desde el
      // mes siguiente al período. La fecha final se define al terminar, acomodando todo junto contra el tope de cada día.
      piezas.push({ tipo: 'linea', prioritaria: !!fechaPago, desde: fechaPago ?? null, obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado })
      return
    }
    if (!fechaPago) {
      fechaPago = miercolesPorClave[k] ?? ultimoDiaPeriodo(periodo)
      // Si el miércoles asignado ya pasó y todavía queda gasto sin facturar, se corre al próximo
      // miércoles: una fila proyectada nunca queda en el pasado (no tiene que tocar el saldo de hoy).
      if (miercolesPorClave[k] && fechaPago <= hoyISO) fechaPago = proximoMiercoles
      // Miércoles y jueves: las líneas de $ 1 M o más se parten (saldo ya descontado por las facturas).
      if (miercolesPorClave[k] && presupuestado >= UMBRAL_REPARTO_JUEVES) {
        const porcentajes = [PORCENTAJE_MIERCOLES, 100 - PORCENTAJE_MIERCOLES]
        const fechas = [fechaPago, diaSiguiente(fechaPago)]
        const montos = dividirPorPorcentajes(saldoProyectado, porcentajes.map(p => ({ porcentaje: p })))
        const division = fechas.map((f, i) => ({ porcentaje: porcentajes[i], fecha: f }))
        fechas.forEach((f, i) => {
          if (montos[i] <= 0) return
          resultado.push({ obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado: montos[i], fechaPago: f,
            parte: i + 1, partes: 2, porcentaje: porcentajes[i], division, repartoSemanal: true })
        })
        return
      }
    }
    resultado.push({ obra_id, rubro_id, periodo, presupuestado, gastoReal, saldoProyectado, fechaPago })
  })
  if (piezas.length) {
    // Lo que ya está fijo cada día: las facturas cargadas (pagos reales, no se mueven).
    const cargaDiaria = {}
    const sumarDia = (fecha, monto) => { cargaDiaria[fecha] = (cargaDiaria[fecha] ?? 0) + monto }
    movimientos.forEach(m => {
      if (m.tipo !== 'egreso' || m.categoria !== 'factura' || m.estado_proyeccion === 'no_cumple' || !m.fecha_pago) return
      sumarDia(m.fecha_pago, Number(m.estado === 'ejecutado' ? (m.monto_neto ?? m.monto_bruto) : m.monto_bruto) || 0)
    })
    resultado.forEach(r => sumarDia(r.fechaPago, r.saldoProyectado)) // filas que no entran a la nivelación
    resultado.push(...nivelarGasto(piezas, cargaDiaria, hoy))
  }
  return resultado
}

// Arma un objeto con la misma forma que un movimiento real, para que fluya por
// los mismos cálculos de saldo/filtros/orden que ya existen en el Cash Flow.
// Se marca con _virtual para que la UI no ofrezca Editar/Ajustar/Proyección
// (solo un editor de fecha estimada, ver _claveFecha).
export function construirFilaVirtual(proyectado, obras, rubros) {
  const obra = obras.find(o => o.id === proyectado.obra_id)
  const rubro = rubros.find(r => r.id === proyectado.rubro_id)
  const key = `${proyectado.obra_id}|${proyectado.rubro_id}|${proyectado.periodo}`
  return {
    id: proyectado.parte ? `virtual-${key}|parte-${proyectado.parte}` : `virtual-${key}`,
    _virtual: true,
    _presupuestado: proyectado.presupuestado,
    _gastoReal: proyectado.gastoReal,
    _claveFecha: { obra_id: proyectado.obra_id, rubro_id: proyectado.rubro_id, periodo: proyectado.periodo },
    _division: proyectado.division ?? null,
    _divisionManual: !!proyectado.divisionManual,
    _parte: proyectado.parte ?? null,
    _partes: proyectado.partes ?? null,
    _porcentaje: proyectado.porcentaje ?? null,
    tipo: 'egreso',
    categoria: 'gasto_proyectado',
    proveedor_cliente: null,
    numero_factura: null,
    concepto: proyectado.parte
      ? `Saldo de presupuesto todavía sin facturar (parte ${proyectado.parte} de ${proyectado.partes})`
      : 'Saldo de presupuesto todavía sin facturar',
    observaciones: null,
    periodo: proyectado.periodo,
    fecha_pago: proyectado.fechaPago,
    fecha_pago_original: null,
    estado: 'proyectado',
    estado_proyeccion: 'normal',
    cuenta_id: null,
    obra_id: proyectado.obra_id,
    rubro_id: proyectado.rubro_id,
    obras: obra ? { id: obra.id, codigo: obra.codigo, nombre: obra.nombre } : null,
    rubros: rubro ? { id: rubro.id, nombre: rubro.nombre } : null,
    cuentas: null,
    monto_bruto: proyectado.saldoProyectado,
    monto_neto: null,
    montoEfectivo: proyectado.saldoProyectado,
  }
}

// ventasProyectadas: [{ obra_id, periodo, monto }]  (se suman TODAS, registradas
//   o no: si ya se registraron, su movimiento real ya las va a descontar solo)
// movimientos:        [{ categoria, tipo, obra_id, periodo, monto_bruto, estado_proyeccion }]
// fechasEstimadas:    [{ obra_id, periodo, fecha_estimada }] (venta_proyectada_fecha_estimada)
// obras:              [{ id, ... }] -- solo obras activas: una obra ya cerrada
//   no genera proyección nueva en el Cash Flow.
// Devuelve: [{ obra_id, periodo, presupuestado, ventaReal, saldoProyectado, fechaPago, afectaCashflow }]
//
// A diferencia del gasto proyectado, acá se muestra el saldo pendiente de
// TODOS los períodos (incluidos los anteriores al mes en curso), para que
// Finanzas siempre vea si quedó una venta proyectada vieja sin facturar. Pero
// solo las del mes en curso en adelante suman/restan en el saldo acumulado
// del Cash Flow -- las anteriores quedan como dato informativo
// (afectaCashflow: false), porque esos períodos ya pasaron del todo y no son
// una proyección real de caja futura.
export function calcularVentasProyectadas(ventasProyectadas, movimientos, fechasEstimadas = [], obras = [], hoy = new Date()) {
  const desde = inicioMesDe(hoy)
  const obrasActivas = new Set(obras.map(o => o.id))

  const presPorClave = {}
  ;(ventasProyectadas ?? []).forEach(v => {
    if (!v.obra_id || !v.periodo) return
    if (!obrasActivas.has(v.obra_id)) return
    const k = `${v.obra_id}|${v.periodo}`
    presPorClave[k] = (presPorClave[k] ?? 0) + Number(v.monto)
  })

  const ventaRealPorClave = {}
  movimientos.forEach(m => {
    if (m.categoria !== 'ingreso_cliente' || m.tipo !== 'ingreso') return
    if (m.estado_proyeccion === 'no_cumple') return
    if (!m.obra_id || !m.periodo) return
    const k = `${m.obra_id}|${m.periodo}`
    ventaRealPorClave[k] = (ventaRealPorClave[k] ?? 0) + Number(m.monto_bruto)
  })

  const fechaEstimadaPorClave = {}
  const cerradoPorClave = {}
  const conceptoPorClave = {}
  const partesPorClave = {}
  ;(fechasEstimadas ?? []).forEach(f => {
    const k = `${f.obra_id}|${f.periodo}`
    fechaEstimadaPorClave[k] = f.fecha_estimada
    cerradoPorClave[k] = f.cerrado
    conceptoPorClave[k] = f.concepto
    const partes = normalizarPartes(f.partes)
    if (partes) partesPorClave[k] = partes
  })

  const resultado = []
  Object.entries(presPorClave).forEach(([k, presupuestado]) => {
    if (cerradoPorClave[k]) return // Finanzas revisó y cerró esta proyección a mano
    const ventaReal = ventaRealPorClave[k] ?? 0
    const saldoProyectado = Math.max(0, presupuestado - ventaReal)
    if (saldoProyectado <= 0) return
    const [obra_id, periodo] = k.split('|')
    const fechaPago = fechaEstimadaPorClave[k] ?? ultimoDiaPeriodo(periodo)
    const concepto = conceptoPorClave[k] ?? null
    // Por default se mira el período: si es viejo, es solo informativo. Pero
    // si Finanzas pisó la fecha a mano con "Editar fecha" (fechaEstimadaPorClave),
    // es porque sabe cuándo se va a cobrar de verdad -- esa fecha manda, aunque
    // el período original ya haya pasado.
    // División armada por Finanzas en el Cash Flow: el saldo (ya descontadas las ventas reales) se reparte por
    // porcentaje, cada parte en su fecha. Manda sobre la fecha única y sobre la división fija de abajo.
    const partesManuales = partesPorClave[k]
    if (partesManuales) {
      const montos = dividirPorPorcentajes(saldoProyectado, partesManuales)
      partesManuales.forEach((p, i) => {
        resultado.push({ obra_id, periodo, presupuestado, ventaReal, saldoProyectado: montos[i], fechaPago: p.fecha, concepto,
          afectaCashflow: p.fecha >= desde, parte: i + 1, partes: partesManuales.length, porcentaje: p.porcentaje,
          division: partesManuales, divisionManual: true })
      })
      return
    }
    const fechasDivididas = DIVIDIR_VENTA_EN_FECHAS[k]
    if (fechasDivididas) {
      const montos = dividirEnPartes(saldoProyectado, fechasDivididas.length)
      const porcentajes = dividirEnPartes(100, fechasDivididas.length)
      const fechasParte = fechasDivididas.map(f => f ?? fechaPago)
      fechasDivididas.forEach((f, i) => {
        resultado.push({ obra_id, periodo, presupuestado, ventaReal, saldoProyectado: montos[i], fechaPago: fechasParte[i], concepto,
          afectaCashflow: fechasParte[i] >= desde, parte: i + 1, partes: fechasDivididas.length, porcentaje: porcentajes[i],
          division: fechasParte.map((fp, j) => ({ porcentaje: porcentajes[j], fecha: fp })) })
      })
      return
    }
    const afectaCashflow = fechaPago >= desde
    resultado.push({ obra_id, periodo, presupuestado, ventaReal, saldoProyectado, fechaPago, concepto, afectaCashflow })
  })
  return resultado
}

// Cobertura de venta proyectada por Obra + Período: cuánto de lo proyectado
// por Operaciones ya está cubierto por ingresos reales de Ventas, sin
// importar qué fila puntual (rubro) lo originó ni cómo se cargó el ingreso
// real. Reemplaza al flag manual "registrado" (que solo se activaba si
// Finanzas usaba un botón dedicado, y quedaba desactualizado si el ingreso
// se cargaba directo en Movimientos como cualquier otro). Se usa tanto para
// bloquear la edición en Operaciones como para el estado de solo lectura
// que ve Finanzas.
// ventasProyectadas: [{ obra_id, periodo, monto }]
// movimientos:       [{ categoria, tipo, obra_id, periodo, monto_bruto, estado_proyeccion }]
// Devuelve: { 'obra_id|periodo': { proyectado, real, pendiente, cubierto } }
export function calcularCoberturaVentas(ventasProyectadas, movimientos) {
  const proyectadoPorClave = {}
  ;(ventasProyectadas ?? []).forEach(v => {
    if (!v.obra_id || !v.periodo) return
    const k = `${v.obra_id}|${v.periodo}`
    proyectadoPorClave[k] = (proyectadoPorClave[k] ?? 0) + Number(v.monto)
  })

  const realPorClave = {}
  ;(movimientos ?? []).forEach(m => {
    if (m.categoria !== 'ingreso_cliente' || m.tipo !== 'ingreso') return
    if (m.estado_proyeccion === 'no_cumple') return
    if (!m.obra_id || !m.periodo) return
    const k = `${m.obra_id}|${m.periodo}`
    realPorClave[k] = (realPorClave[k] ?? 0) + Number(m.monto_bruto)
  })

  const resultado = {}
  Object.keys(proyectadoPorClave).forEach(k => {
    const proyectado = proyectadoPorClave[k]
    const real = realPorClave[k] ?? 0
    const pendiente = Math.max(0, proyectado - real)
    resultado[k] = { proyectado, real, pendiente, cubierto: pendiente <= 0 }
  })
  return resultado
}

// Misma idea que construirFilaVirtual pero para el saldo de ventas proyectadas
// todavía sin facturar de una Obra + Período. Conserva el período original del
// presupuesto de ventas (proyectada.periodo) aunque la fecha se haya movido a
// otro mes con "Editar fecha" — así en el Cash Flow siempre se sabe de qué mes
// viene, y Finanzas puede anotar un concepto propio (proyectada.concepto).
export function construirFilaVirtualVenta(proyectada, obras) {
  const obra = obras.find(o => o.id === proyectada.obra_id)
  const key = `${proyectada.obra_id}|${proyectada.periodo}`
  return {
    id: proyectada.parte ? `virtual-venta-${key}|parte-${proyectada.parte}` : `virtual-venta-${key}`,
    _virtual: true,
    _presupuestado: proyectada.presupuestado,
    _gastoReal: proyectada.ventaReal,
    _conceptoManual: proyectada.concepto ?? null,
    _afectaCashflow: proyectada.afectaCashflow !== false,
    _claveFecha: { obra_id: proyectada.obra_id, periodo: proyectada.periodo },
    _division: proyectada.division ?? null,
    _divisionManual: !!proyectada.divisionManual,
    _parte: proyectada.parte ?? null,
    _partes: proyectada.partes ?? null,
    _porcentaje: proyectada.porcentaje ?? null,
    tipo: 'ingreso',
    categoria: 'venta_proyectada',
    proveedor_cliente: null,
    numero_factura: null,
    concepto: 'Venta proyectada — saldo sin facturar',
    observaciones: null,
    periodo: proyectada.periodo,
    fecha_pago: proyectada.fechaPago,
    fecha_pago_original: null,
    estado: 'proyectado',
    estado_proyeccion: 'normal',
    cuenta_id: null,
    obra_id: proyectada.obra_id,
    rubro_id: null,
    obras: obra ? { id: obra.id, codigo: obra.codigo, nombre: obra.nombre } : null,
    rubros: null,
    cuentas: null,
    monto_bruto: proyectada.saldoProyectado,
    monto_neto: null,
    montoEfectivo: proyectada.saldoProyectado,
  }
}

// ─── Cobros en neto (retenciones e impuestos aplicados) ──────────────────────────────────────────
// Cada venta que todavía no se cobró (factura de venta o venta proyectada, desde hoy en adelante) pasa a mostrarse por lo que
// REALMENTE nos va a quedar: importe de la factura menos las retenciones del cliente y los impuestos del banco. El detalle
// queda en `_retenciones` (la pantalla lo muestra en un desplegable, editable) y el importe de la factura en `_brutoFC`.
// No se agregan filas aparte: el saldo acumulado da lo mismo que con las filas grises, pero en una sola fila por venta.
// No se tocan los objetos originales: las ventas que no entran se devuelven iguales.
export function esCobroConRetenciones(m, hoyISO) {
  if (m.tipo !== 'ingreso' || (m.categoria !== 'ingreso_cliente' && m.categoria !== 'venta_proyectada')) return false
  if (m.estado === 'ejecutado' || m.estado_proyeccion === 'no_cumple' || m._afectaCashflow === false) return false
  if (!m.fecha_pago || m.fecha_pago < hoyISO) return false
  return montoDe(m) > 0
}

export function aplicarRetencionesNetas(filas, hoy = new Date(), ajustes = []) {
  const hoyISO = isoLocalDe(hoy)
  const config = ajustes instanceof Map ? ajustes : mapaDeAjustes(ajustes)
  return filas.map(m => {
    if (!esCobroConRetenciones(m, hoyISO)) return m
    const bruto = montoDe(m)
    const perfil = perfilOGeneral(m)
    const origen = resolverRetenciones(m, perfil, config)
    const d = desgloseDeCobro(bruto, origen)
    return {
      ...m,
      montoEfectivo: d.disponible,
      _brutoFC: bruto,
      _retenciones: {
        ...d, perfil: perfil.nombre, perfilClave: perfil.clave, fuente: origen.fuente,
        claveVenta: claveAjusteVenta(m), claveCliente: perfil.clave !== 'general' ? claveAjusteCliente(perfil) : null,
        estandar: perfil.retenciones,
      },
    }
  })
}

// Combina movimientos reales con las filas virtuales de proyección (gastos
// pendientes de facturar + ventas pendientes de facturar) y ordena por fecha
// de pago (a igualdad de fecha, los reales van antes que las proyecciones, y
// después se desempata por id para que el orden sea estable).
export function combinarConProyeccion(movimientos, presupuestos, ventasProyectadas, fechasEstimadasGasto, fechasEstimadasVenta, obras, rubros, hoy = new Date(), ajustesRetenciones = []) {
  const gastosProyectados = calcularGastosProyectados(presupuestosConImpacto(presupuestos, rubros), movimientos, fechasEstimadasGasto, obras, hoy)
  const ventasPendientes  = calcularVentasProyectadas(ventasProyectadas, movimientos, fechasEstimadasVenta, obras, hoy)
  const virtuales = [
    ...gastosProyectados.map(p => construirFilaVirtual(p, obras, rubros)),
    ...ventasPendientes.map(v => construirFilaVirtualVenta(v, obras)),
  ]
  // Los impuestos se calculan sobre cada venta (la proyectada y las ya cargadas), por eso van después de armar las demás filas.
  // Con retenciones por cliente (lo normal) la venta pasa a su neto y no hay filas grises; apagado, vuelven las filas grises.
  let todas
  if (RETENCIONES_POR_CLIENTE.activa) {
    todas = aplicarRetencionesNetas([...movimientos, ...virtuales], hoy, ajustesRetenciones)
  } else {
    const impuestosVenta = calcularImpuestosDeCobros([...movimientos, ...virtuales], hoy).map(g => construirFilaVirtualImpuestoVenta(g))
    todas = [...movimientos, ...virtuales, ...impuestosVenta]
  }
  return todas.sort((a, b) => {
    const fa = a.fecha_pago ?? a.periodo ?? ''
    const fb = b.fecha_pago ?? b.periodo ?? ''
    if (fa !== fb) return fa < fb ? -1 : 1
    if (!!a._virtual !== !!b._virtual) return a._virtual ? 1 : -1
    return String(a.id).localeCompare(String(b.id))
  })
}

// ─── Qué hay registrado contra cada línea gris ───────────────────────────────────────────────────

const mesVecino = (periodo, delta) => {
  const [a, m] = periodo.split('-').map(Number)
  const d = new Date(a, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// Arma, una sola vez, los índices con lo que ya está registrado: las facturas por obra + rubro + período (lo que descuenta el
// gasto proyectado) y las ventas por obra + período (lo que descuenta la venta proyectada), con las mismas reglas del cálculo.
export function indexarRegistrado(movimientos) {
  const facturas = {}
  const ventas = {}
  ;(movimientos ?? []).forEach(m => {
    if (m.estado_proyeccion === 'no_cumple' || !m.obra_id || !m.periodo) return
    if (m.categoria === 'factura' && m.tipo === 'egreso' && m.rubro_id) (facturas[`${m.obra_id}|${m.rubro_id}|${m.periodo}`] ??= []).push(m)
    else if (m.categoria === 'ingreso_cliente' && m.tipo === 'ingreso') (ventas[`${m.obra_id}|${m.periodo}`] ??= []).push(m)
  })
  return { facturas, ventas }
}

// Detalle de una línea gris para poder revisarla y corregir lo que esté mal cargado.
//   cuenta:     lo que hoy descuenta de la línea (mismo cálculo que el Cash Flow).
//   candidatos: movimientos que NO descuentan pero podrían ser de esta línea, con el motivo:
//               gasto -> otro rubro (misma obra y período), otro período (mes anterior o siguiente), otra obra sin
//                        presupuesto de ese rubro y período;
//               venta -> otro período (mes anterior o siguiente) de la misma obra.
// linea: { obra_id, rubro_id?, periodo }. presupuestos: [{ obra_id, rubro_id, periodo, monto }].
export function desgloseDeLinea(linea, movimientos, indice, presupuestos = [], tipo = 'gasto') {
  const esGasto = tipo === 'gasto'
  const { obra_id, rubro_id, periodo } = linea
  const cuenta = esGasto ? (indice.facturas[`${obra_id}|${rubro_id}|${periodo}`] ?? []) : (indice.ventas[`${obra_id}|${periodo}`] ?? [])
  const total = Math.round(cuenta.reduce((s, m) => s + Number(m.monto_bruto), 0) * 100) / 100
  const valido = m => m.estado_proyeccion !== 'no_cumple'
  const mismoTipo = m => (esGasto ? (m.categoria === 'factura' && m.tipo === 'egreso') : (m.categoria === 'ingreso_cliente' && m.tipo === 'ingreso'))
  const candidatos = []
  const vecinos = [mesVecino(periodo, -1), mesVecino(periodo, 1)]
  ;(movimientos ?? []).forEach(m => {
    if (!valido(m) || !mismoTipo(m)) return
    if (esGasto) {
      if (m.obra_id === obra_id && m.periodo === periodo && m.rubro_id !== rubro_id) candidatos.push({ mov: m, motivo: 'otro_rubro' })
      else if (m.obra_id === obra_id && m.rubro_id === rubro_id && vecinos.includes(m.periodo)) candidatos.push({ mov: m, motivo: 'otro_periodo' })
      else if (m.obra_id && m.obra_id !== obra_id && m.rubro_id === rubro_id && m.periodo === periodo
        && !presupuestos.some(p => p.obra_id === m.obra_id && p.rubro_id === rubro_id && p.periodo === periodo)) candidatos.push({ mov: m, motivo: 'otra_obra' })
    } else if (m.obra_id === obra_id && vecinos.includes(m.periodo)) candidatos.push({ mov: m, motivo: 'otro_periodo' })
  })
  candidatos.sort((a, b) => Number(b.mov.monto_bruto) - Number(a.mov.monto_bruto))
  return { cuenta, total, candidatos }
}
