-- Agenda de pagos de Administración (16/12/2026): que vea EXACTAMENTE lo mismo que Jonatan y que Santiago.
-- Problema: Administración (rol «finanzas») no puede leer la tabla `facturas` (solo Santiago y Jonatan), así que las facturas que vienen
-- del módulo le aparecían «Sin estado de Jonatan». La función que ya usa Jonatan resuelve el estado adentro de la base; acá se le
-- permite también a los roles finanzas y directorio. Sigue siendo de solo lectura y devuelve solo lo necesario para la agenda.
-- Se corre una sola vez en el SQL Editor de Supabase (reemplaza la función anterior).

CREATE OR REPLACE FUNCTION public.agenda_cashflow_facturas()
RETURNS TABLE (id uuid, tipo text, categoria text, estado text, estado_proyeccion text, fecha_pago date, monto_bruto numeric,
               proveedor_cliente text, numero_factura text, forma_pago text, obra_id uuid, factura_id uuid, estado_jonatan text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id, m.tipo::text, m.categoria::text, m.estado::text, m.estado_proyeccion::text, m.fecha_pago, m.monto_bruto,
         m.proveedor_cliente::text, m.numero_factura::text, m.forma_pago::text, m.obra_id, m.factura_id,
         coalesce(f.estado_jonatan, m.estado_jonatan)::text
    FROM public.movimientos m
    LEFT JOIN public.facturas f ON f.id = m.factura_id
   WHERE (public.puede_cargar_facturas() OR public.rol_usuario() IN ('finanzas', 'directorio'))
     AND m.categoria = 'factura' AND m.tipo = 'egreso'
     AND m.fecha_pago IS NOT NULL
     AND m.estado_proyeccion IS DISTINCT FROM 'no_cumple'
   ORDER BY m.fecha_pago, m.id
$$;

REVOKE ALL ON FUNCTION public.agenda_cashflow_facturas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenda_cashflow_facturas() TO authenticated;

-- Control: para vos tiene que dar las mismas filas que antes (140 desde hoy + las pasadas y pagadas).
SELECT count(*) AS filas, count(*) FILTER (WHERE estado_jonatan IS NULL AND fecha_pago >= current_date AND estado <> 'ejecutado') AS sin_estado_futuras
  FROM public.agenda_cashflow_facturas();
