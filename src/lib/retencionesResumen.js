// Retenciones a favor: cuánto hay acumulado, cuánto se va a sumar con los cobros proyectados y cuánto queda para pagar de impuestos.
//
// El saldo de hoy y lo que se debe de cada impuesto vienen del sistema contable y se cargan a mano (tabla retenciones_saldos).
// Lo que se va a sumar sale solo del Cash Flow: cada venta que todavía no se cobró trae su desglose estimado de retenciones
// (`_retenciones`, ver retencionesClientes.js). Todo es estimado: lo exacto está en los recibos y en las declaraciones juradas.

export const TIPOS = [
  { clave: 'iva', etiqueta: 'IVA', grupo: 'iva' },
  { clave: 'ganancias', etiqueta: 'Ganancias', grupo: 'ganancias' },
  { clave: 'iibb_sf', etiqueta: 'IIBB Santa Fe', grupo: 'iibb' },
  { clave: 'iibb_caba', etiqueta: 'IIBB Capital', grupo: 'iibb' },
  { clave: 'iibb_pba', etiqueta: 'IIBB Buenos Aires', grupo: 'iibb' },
  { clave: 'iibb_otras', etiqueta: 'IIBB otras jurisdicciones', grupo: 'iibb' },
  { clave: 'suss', etiqueta: 'SUSS', grupo: 'suss' },
  { clave: 'otras', etiqueta: 'Otras retenciones', grupo: 'otras' },
]
// Los impuestos que se pagan (una retención de IIBB de cualquier provincia se descuenta del mismo IIBB a pagar).
export const GRUPOS = [
  { clave: 'iva', etiqueta: 'IVA' },
  { clave: 'ganancias', etiqueta: 'Ganancias' },
  { clave: 'iibb', etiqueta: 'Ingresos Brutos (IIBB)' },
  { clave: 'suss', etiqueta: 'SUSS' },
  { clave: 'otras', etiqueta: 'Otras' },
]
export const grupoDeTipo = tipo => TIPOS.find(t => t.clave === tipo)?.grupo ?? 'otras'

// A qué tipo pertenece una retención de un cobro (por su clave, su nombre o su marca de IVA).
export function tipoDeRetencion(it) {
  const texto = `${it?.clave ?? ''} ${it?.etiqueta ?? ''}`.toLowerCase()
  if (it?.esIVA || /(^|[^a-z])iva([^a-z]|$)/.test(texto)) return 'iva'
  if (/ganancias/.test(texto)) return 'ganancias'
  if (/suss/.test(texto)) return 'suss'
  if (/iibb|ingresos brutos/.test(texto)) {
    if (/santa fe|sta fe|_sf|\bsf\b/.test(texto)) return 'iibb_sf'
    if (/capital|caba|cap fed/.test(texto)) return 'iibb_caba'
    if (/buenos aires|bs as|pba/.test(texto)) return 'iibb_pba'
    return 'iibb_otras'
  }
  return 'otras'
}

const sumar = (obj, clave, monto) => { obj[clave] = Math.round(((obj[clave] ?? 0) + monto) * 100) / 100 }

// Junta lo que van a retener las ventas todavía no cobradas, por mes de cobro, por tipo y por cliente.
// `filas` = lo que devuelve combinarConProyeccion (las ventas con retenciones traen `_retenciones`).
export function proyectarRetenciones(filas) {
  const meses = {}      // 'AAAA-MM' -> { tipo: monto }
  const porCliente = {} // cliente -> { total, iva, ventas }
  let ventas = 0
  ;(filas ?? []).forEach(m => {
    if (!m._retenciones || m.tipo !== 'ingreso' || !m.fecha_pago) return
    ventas += 1
    const mes = m.fecha_pago.slice(0, 7)
    const cli = (porCliente[m._retenciones.perfil] ??= { total: 0, iva: 0, ventas: 0 })
    cli.ventas += 1
    m._retenciones.retenciones.forEach(it => {
      const tipo = tipoDeRetencion(it)
      sumar((meses[mes] ??= {}), tipo, it.monto)
      cli.total = Math.round((cli.total + it.monto) * 100) / 100
      if (tipo === 'iva') cli.iva = Math.round((cli.iva + it.monto) * 100) / 100
    })
  })
  return { meses, porCliente, ventas }
}

const sumarDiasISO = (iso, n) => {
  const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const redondear2 = n => Math.round((Number(n) || 0) * 100) / 100

// ─── Cómo se van gastando las retenciones ────────────────────────────────────────────────────
// IVA e Ingresos Brutos se liquidan todos los meses y ahí se gastan las retenciones. Ganancias se usa una vez por año: al cerrar el
// ejercicio (31/12) todo lo retenido queda aplicado al impuesto de ese año y se vuelve a empezar de cero.
// `impuesto` = promedio por mes de las declaraciones de 2026 (enero a noviembre). `pagoComo` = nombre del pago en el Cash Flow.
export const CIERRE_GANANCIAS = '12-31'
export const IMPUESTOS_MENSUALES = [
  { grupo: 'iibb', pagoComo: 'Ingresos Brutos', impuesto: 18000000, dia: 15 },
  { grupo: 'iva', pagoComo: 'IVA', impuesto: 97000000, dia: 18 },
]

// Para cada vencimiento posterior al mes del saldo cargado: retenciones que se gastan = impuesto del mes − lo que se paga en
// plata según el Cash Flow (si el pago se edita, esto cambia solo). `desde` = fecha del saldo; `hasta` = hasta qué día mirar.
export function usosDeRetenciones(filas, desde, hasta) {
  const pagos = (filas ?? []).filter(f => f.categoria === 'impuesto' && f.tipo === 'egreso' && f.estado_proyeccion !== 'no_cumple')
  const usos = []
  let [anio, mes] = desde.slice(0, 7).split('-').map(Number)
  for (;;) {
    mes += 1
    if (mes > 12) { mes = 1; anio += 1 }
    const clave = `${anio}-${String(mes).padStart(2, '0')}`
    if (clave > hasta.slice(0, 7)) return usos
    IMPUESTOS_MENSUALES.forEach(i => {
      const fecha = `${clave}-${i.dia}`
      if (fecha > hasta) return
      const pago = redondear2(pagos.filter(p => p.proveedor_cliente === i.pagoComo && String(p.fecha_pago).slice(0, 7) === clave)
        .reduce((s, p) => s + (Number(p.montoEfectivo ?? p.monto_neto ?? p.monto_bruto) || 0), 0))
      usos.push({ fecha, grupo: i.grupo, pago, usa: Math.max(0, redondear2(i.impuesto - pago)) })
    })
  }
}

// Saldo de cada retención al día `limite`: lo que hay, más lo que retienen los cobros hasta ese día, menos lo que se gasta en
// cada vencimiento de IVA e IIBB y en el cierre del ejercicio de Ganancias (nunca queda por debajo de cero). `desde` = null para no descontar nada.
export function simularRetenciones(filas, saldos, limite, desde = null, excluir = ['suss']) {
  const tipos = TIPOS.filter(t => !excluir.includes(t.clave))
  const res = Object.fromEntries(tipos.map(t => [t.clave, { hoy: Number(saldos?.[t.clave] ?? 0), seSuma: 0, seUsa: 0 }]))
  const eventos = []
  ;(filas ?? []).forEach(m => {
    if (!m._retenciones || m.tipo !== 'ingreso' || !m.fecha_pago) return
    const fecha = String(m.fecha_pago).slice(0, 10)
    if (fecha > limite) return
    m._retenciones.retenciones.forEach(it => {
      const tipo = tipoDeRetencion(it)
      if (res[tipo]) eventos.push({ fecha, orden: 0, tipo, monto: Number(it.monto) || 0 })
    })
  })
  if (desde) {
    usosDeRetenciones(filas, desde, limite).forEach(u => eventos.push({ ...u, orden: 1 }))
    for (let anio = Number(desde.slice(0, 4)); anio <= Number(limite.slice(0, 4)); anio++) {
      const fecha = `${anio}-${CIERRE_GANANCIAS}`
      if (fecha >= desde && fecha <= limite) eventos.push({ fecha, orden: 1, grupo: 'ganancias', cierre: fecha })
    }
  }
  eventos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden)

  const saldoDe = k => res[k].hoy + res[k].seSuma - res[k].seUsa
  eventos.forEach(e => {
    if (e.orden === 0) { res[e.tipo].seSuma += e.monto; return }
    // Se gasta de las distintas provincias en proporción a lo que hay en cada una.
    const claves = tipos.filter(t => t.grupo === e.grupo && saldoDe(t.clave) > 0).map(t => t.clave)
    const disponible = claves.reduce((s, k) => s + saldoDe(k), 0)
    // Ganancias: todo lo retenido hasta el cierre (el saldo cargado más los cobros hasta el 31/12) que no se haya usado ya.
    const pedido = e.cierre
      ? res.ganancias.hoy - res.ganancias.seUsa + eventos.reduce((s, x) => s + (x.tipo === 'ganancias' && x.fecha <= e.cierre ? x.monto : 0), 0)
      : e.usa
    const gasto = Math.min(pedido, disponible)
    if (!(gasto > 0)) return
    const partes = claves.map(k => gasto * saldoDe(k) / disponible)
    claves.forEach((k, i) => { res[k].seUsa += partes[i] })
  })

  Object.values(res).forEach(r => {
    r.seSuma = redondear2(r.seSuma); r.seUsa = redondear2(r.seUsa); r.total = redondear2(r.hoy + r.seSuma - r.seUsa)
  })
  return res
}

// Un saldo de Ganancias cargado antes de un cierre que ya pasó quedó aplicado a ese ejercicio: ya no está disponible.
// `filas` = las de retenciones_saldos.
export function saldosVigentes(filas, hoy) {
  return (filas ?? []).map(f => {
    if (f.clave !== 'saldo:ganancias' || !f.fecha) return f
    const cierre = `${String(f.fecha).slice(0, 4)}-${CIERRE_GANANCIAS}`
    return f.fecha < cierre && hoy >= cierre ? { ...f, monto: 0 } : f
  })
}

// Retenciones a favor "hoy, a 30, 60 y 90 días" (para las cards del Directorio). Para cada horizonte:
//   hoy     = lo que ya tenemos a favor (el saldo cargado desde las declaraciones juradas)
//   seSuma  = lo que van a retener los cobros proyectados con fecha hasta ese día (los cobros atrasados que todavía no entraron cuentan: se van a retener igual)
//   seUsa   = lo que se gasta en los vencimientos de IVA e IIBB (y en el cierre de Ganancias) hasta ese día (solo si se pasa `uso` = { desde: fecha del saldo })
//   total   = hoy + seSuma − seUsa
// Con horizonte 0 no se suma nada: es solo lo que hay hoy. SUSS no se calcula (igual que en la pantalla de Retenciones).
// `filas` = lo que devuelve combinarConProyeccion; `saldos` = { tipo: monto } (ordenarSaldos). Devuelve, por horizonte:
//   { dias, fecha, tipos: [{ clave, etiqueta, grupo, hoy, seSuma, seUsa, total }], porGrupo: { iva, ganancias, iibb, otras }, hoy, seSuma, seUsa, total }
export function retencionesPorHorizonte(filas, saldos, hoy, horizontes = [0, 30, 60, 90], excluir = ['suss'], uso = null) {
  const tiposValidos = TIPOS.filter(t => !excluir.includes(t.clave))
  const desde = uso ? (uso.desde ?? hoy) : null
  return horizontes.map(dias => {
    const limite = sumarDiasISO(hoy, dias)
    const sim = simularRetenciones(dias > 0 ? filas : [], saldos, limite, dias > 0 ? desde : null, excluir)
    const tipos = tiposValidos.map(t => ({ clave: t.clave, etiqueta: t.etiqueta, grupo: t.grupo, ...sim[t.clave] }))
    const porGrupo = {}
    tipos.forEach(t => { porGrupo[t.grupo] = redondear2((porGrupo[t.grupo] ?? 0) + t.total) })
    const sumaDe = campo => redondear2(tipos.reduce((s, t) => s + t[campo], 0))
    return { dias, fecha: limite, tipos, porGrupo, hoy: sumaDe('hoy'), seSuma: sumaDe('seSuma'), seUsa: sumaDe('seUsa'), total: sumaDe('total') }
  })
}

// Fin de mes de 'AAAA-MM' como 'AAAA-MM' (sirve para comparar: lo proyectado hasta ese mes inclusive).
export const sumaHastaMes = (meses, hastaMes) => {
  const por = {}
  Object.entries(meses).forEach(([mes, tipos]) => {
    if (hastaMes && mes > hastaMes) return
    Object.entries(tipos).forEach(([tipo, monto]) => sumar(por, tipo, monto))
  })
  return por
}

// Cuadro por tipo: lo que hay hoy, lo que se suma hasta el mes elegido y lo que queda. `saldos` = { tipo: monto }.
export function resumenPorTipo(saldos, meses, hastaMes) {
  const suma = sumaHastaMes(meses, hastaMes)
  return TIPOS.map(t => {
    const hoy = Number(saldos?.[t.clave] ?? 0)
    const seSuma = suma[t.clave] ?? 0
    return { ...t, hoy, seSuma, proyectado: Math.round((hoy + seSuma) * 100) / 100 }
  })
}

// ¿Cuánto se va a pagar? Por tipo: lo que se debe menos las retenciones a favor DEL MISMO tipo (las de IIBB de una provincia solo se
// descuentan del IIBB de esa provincia; las de IVA, del IVA). Positivo = hay que pagar; negativo = sobra a favor.
// `pagar` = { tipo: monto } con lo que se debe hoy (lo carga Finanzas con el contador). No proyecta impuestos futuros.
export function resumenImpuestos(filasTipo, pagar) {
  return filasTipo.map(t => {
    const debes = Number(pagar?.[t.clave] ?? 0)
    const resultado = Math.round((debes - t.proyectado) * 100) / 100
    return { clave: t.clave, etiqueta: t.etiqueta, aFavor: t.proyectado, debes, resultado, estado: resultado > 0 ? 'pagar' : resultado < 0 ? 'a_favor' : 'parejo' }
  })
}

// Los saldos que vienen de la base (filas { clave, monto, fecha, nota }) separados en saldo por tipo y deuda por impuesto.
export function ordenarSaldos(filas) {
  const saldos = {}, pagar = {}, fechas = [], notas = {}
  ;(filas ?? []).forEach(f => {
    const [tipo, clave] = String(f.clave ?? '').split(':')
    if (!clave) return
    const monto = Number(f.monto)
    if (!Number.isFinite(monto)) return
    if (tipo === 'saldo') saldos[clave] = monto
    else if (tipo === 'pagar') pagar[clave] = monto
    else return
    if (f.fecha) fechas.push(f.fecha)
    if (f.nota) notas[f.clave] = f.nota
  })
  return { saldos, pagar, fechaDato: fechas.sort().slice(-1)[0] ?? null, notas }
}

// Los próximos `cantidad` meses ('AAAA-MM') desde el mes de `hoy` (inclusive), para elegir hasta cuándo proyectar.
export function proximosMeses(hoy = new Date(), cantidad = 12) {
  return Array.from({ length: cantidad }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() + i, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
}
