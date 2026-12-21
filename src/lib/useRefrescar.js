// src/lib/useRefrescar.js
// Vuelve a pedir los datos de una pantalla cuando el usuario vuelve a la pestaña y cada minuto, así lo que cambió otra persona
// (por ejemplo Jonatan cambiando el estado de una factura) aparece solo, sin recargar. fn no debe borrar lo que ya se muestra mientras carga.

import { useEffect, useRef } from 'react'

export default function useRefrescar(fn, cadaMs = 60000) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const al = () => { if (document.visibilityState === 'visible') ref.current() }
    document.addEventListener('visibilitychange', al)
    window.addEventListener('focus', al)
    const t = setInterval(al, cadaMs)
    return () => { document.removeEventListener('visibilitychange', al); window.removeEventListener('focus', al); clearInterval(t) }
  }, [cadaMs])
}
