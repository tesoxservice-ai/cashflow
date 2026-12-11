// src/lib/roles.js
//
// Cómo se muestra el nombre de un rol en pantalla. El rol interno «finanzas» (en la base, en las rutas y en los permisos)
// no cambia; lo que ve la gente es «Administración».

const ETIQUETAS = { finanzas: 'Administración' }

export const etiquetaRol = rol => ETIQUETAS[rol] ?? rol
