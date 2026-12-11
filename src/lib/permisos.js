// src/lib/permisos.js
// Permisos puntuales que no dependen del rol.
//
// Editar y agregar presupuestos desde Finanzas: solo Santiago Verdinelli. El resto de Finanzas
// (y Directorio) no ve el módulo. Operaciones sigue cargando presupuestos como siempre.
// La restricción real contra la base está en sql/presupuestos_solo_santiago_finanzas.sql;
// esto es lo que decide qué ve cada uno en pantalla.

export const EMAIL_EDITOR_PRESUPUESTOS_FINANZAS = 'sverdinelli@psdata.com.ar'

export const puedeEditarPresupuestosEnFinanzas = user =>
  (user?.email ?? '').trim().toLowerCase() === EMAIL_EDITOR_PRESUPUESTOS_FINANZAS

// Importar facturas pegadas desde el Excel: también exclusivo de Santiago Verdinelli.
// (La herramienta guarda por la misma vía que "Nuevo movimiento"; esto decide quién la ve y la puede abrir.)
export const puedeImportarFacturas = user => puedeEditarPresupuestosEnFinanzas(user)

// Historial de proyecciones ("fotos"): guardar y comparar. Solo el rol Directorio y Santiago Verdinelli.
// La restricción real contra la base está en sql/snapshots_proyeccion.sql.
export const puedeGuardarSnapshots = (user, perfil) =>
  perfil?.rol === 'directorio' || puedeEditarPresupuestosEnFinanzas(user)

// Módulo «Facturas a Pagar» (docs/propuesta-facturas-a-pagar.md).
//   · Aprobar facturas (lo que escribe en el Cash Flow): solo Santiago Verdinelli.
//   · Cargar y editar facturas (todavía sin aprobar) y proponer cambios: el rol «facturas» (Jonatan) y Santiago.
//   · La restricción real contra la base está en sql/facturas_etapa1.sql; esto decide qué ve cada uno en pantalla.
export const EMAIL_FACTURAS = 'jluchetti@psdata.com.ar'
export const ROL_FACTURAS = 'facturas'

export const puedeAprobarFacturas = user => puedeEditarPresupuestosEnFinanzas(user)

export const puedeCargarFacturas = (user, perfil) =>
  perfil?.rol === ROL_FACTURAS || puedeAprobarFacturas(user)
