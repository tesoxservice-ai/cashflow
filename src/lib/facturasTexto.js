// src/lib/facturasTexto.js
//
// Ayudantes chicos para leer y comparar los textos de una factura: montos escritos a mano, números de factura
// (que Excel a veces convierte en fecha) y nombres de proveedor escritos de distinta forma.
// Con pruebas en facturasTexto.test.js.

const sinAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
const pad = n => String(n).padStart(2, '0')


// "$1.441.412,50" (AR) · "$1,441,412.50" (US) · "1441412.5" · "-$ 500" → número. Null si no se entiende.
export function parseMonto(valor) {
  let s = String(valor ?? '').replace(/[$\s ]/g, '')
  if (s === '' || /[a-zA-Z#]/.test(s)) return null
  let negativo = false
  if (/^\(.*\)$/.test(s)) { negativo = true; s = s.slice(1, -1) }
  if (s.startsWith('-')) { negativo = !negativo; s = s.slice(1) }
  if (!/^[\d.,]+$/.test(s)) return null
  const ultimoPunto = s.lastIndexOf('.'), ultimaComa = s.lastIndexOf(',')
  let decimal = null
  if (ultimoPunto >= 0 && ultimaComa >= 0) decimal = ultimoPunto > ultimaComa ? '.' : ','
  else if (ultimaComa >= 0) decimal = (s.match(/,/g).length === 1 && s.length - ultimaComa - 1 !== 3) ? ',' : null
  else if (ultimoPunto >= 0) decimal = (s.match(/\./g).length === 1 && s.length - ultimoPunto - 1 !== 3) ? '.' : null
  let limpio = decimal ? s.split(decimal === '.' ? ',' : '.').join('') : s.replace(/[.,]/g, '')
  if (decimal === ',') limpio = limpio.replace(',', '.')
  const n = Number(limpio)
  if (!Number.isFinite(n)) return null
  return Math.round((negativo ? -n : n) * 100) / 100
}

const MES_ABREV = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12 }

// Compara números de factura tolerando lo que Excel hace con "7-3909" (lo convierte en la fecha "jul-09").
export function normalizarNro(s) {
  if (s == null || String(s).trim() === '') return null
  s = String(s).trim().toLowerCase().replace(/\s/g, '')
  let m
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${Number(m[2])}|${m[1].slice(-2)}`
  if ((m = s.match(/^([a-z]{3})-(\d+)$/)) && MES_ABREV[m[1]]) return `${MES_ABREV[m[1]]}|${m[2].slice(-2)}`
  if ((m = s.match(/^(\d+)-([a-z]{3})$/)) && MES_ABREV[m[2]]) return `${Number(m[1])}|${pad(MES_ABREV[m[2]])}`
  if ((m = s.match(/^(\d+)-(\d+)$/))) return `${Number(m[1])}|${m[2].slice(-2)}`
  return s
}
export function mismoNro(a, b) {
  const x = normalizarNro(a), y = normalizarNro(b)
  if (x == null || y == null) return null
  return x === y
}

// Dos números de factura con distinto formato que son el mismo: «1-961» y «C 00001-00000961» (punto de venta 1, número 961).
// Compara los dos últimos grupos de dígitos como números; hacen falta los dos grupos (punto de venta y número) de cada lado.
const corridas = s => (String(s ?? '').match(/\d+/g) ?? []).map(Number)
export function mismoNroCompleto(a, b) {
  const x = corridas(a), y = corridas(b)
  if (x.length < 2 || y.length < 2) return false
  return x.at(-1) === y.at(-1) && x.at(-2) === y.at(-2)
}

// Palabras "importantes" del nombre (3+ letras), para decidir si dos proveedores son el mismo aunque estén
// escritos distinto ("DANIEL FEITO" / "FEITO DANIEL", "DOS.H SRL" / "DOS HS SRL").
const tokens = s => sinAcentos(s).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(t => t.length >= 3)
export function mismoProveedor(a, b) {
  const ta = tokens(a), tb = tokens(b)
  if (!ta.length || !tb.length) return false
  const [chico, grande] = ta.length <= tb.length ? [ta, tb] : [tb, ta]
  return chico.every(t => grande.some(u => u.startsWith(t) || t.startsWith(u)))
}
