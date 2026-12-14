-- Agenda de pagos de Jonatan (14/12/2026): que vea lo MISMO que ve Administración, o sea todas las facturas que hay en el Cash Flow
-- (hoy no le aparecían las que estaban desde antes del módulo, p. ej. los pagos del 15/12).
-- Jonatan no puede leer la tabla `movimientos`; esta función le devuelve SOLO lo necesario para la agenda (proveedor, número, importe,
-- fecha de pago, forma de pago, obra, si ya se pagó y el estado de Jonatan: el de su factura si viene del módulo, o el copiado de la
-- planilla si es una carga vieja). Es de solo lectura: no cambia nada. Solo responde a Jonatan y a Santiago.
-- Se corre una sola vez en el SQL Editor de Supabase, ANTES de que se publique la pantalla nueva.

CREATE OR REPLACE FUNCTION public.agenda_cashflow_facturas()
RETURNS TABLE (id uuid, tipo text, categoria text, estado text, estado_proyeccion text, fecha_pago date, monto_bruto numeric,
               proveedor_cliente text, numero_factura text, forma_pago text, obra_id uuid, factura_id uuid, estado_jonatan text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id, m.tipo::text, m.categoria::text, m.estado::text, m.estado_proyeccion::text, m.fecha_pago, m.monto_bruto,
         m.proveedor_cliente::text, m.numero_factura::text, m.forma_pago::text, m.obra_id, m.factura_id,
         coalesce(f.estado_jonatan, m.estado_jonatan)::text
    FROM public.movimientos m
    LEFT JOIN public.facturas f ON f.id = m.factura_id
   WHERE public.puede_cargar_facturas()
     AND m.categoria = 'factura' AND m.tipo = 'egreso'
     AND m.fecha_pago IS NOT NULL
     AND m.estado_proyeccion IS DISTINCT FROM 'no_cumple'
   ORDER BY m.fecha_pago, m.id
$$;

REVOKE ALL ON FUNCTION public.agenda_cashflow_facturas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenda_cashflow_facturas() TO authenticated;

-- Control: cuántas filas devuelve para vos (Santiago) y cuántas son del 15/12 (tienen que ser 5).
SELECT count(*) AS filas, count(*) FILTER (WHERE fecha_pago = '2026-12-15') AS del_15_12 FROM public.agenda_cashflow_facturas();
