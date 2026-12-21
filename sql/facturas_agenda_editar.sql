-- Agenda de pagos: Jonatan cambia el ESTADO y la FECHA de pago tocando la fila (21/12/2026).
-- Una sola función para todas las filas de la agenda, vengan del módulo nuevo o de las cargas viejas de la planilla:
--   · Fila del módulo (tiene factura): el estado se cambia en la factura (queda en su línea de tiempo) y la fecha mueve el pago de la factura
--     y todos los movimientos de ese pago (si el pago estaba repartido entre obras, se mueven juntos).
--   · Fila vieja de la planilla (sin factura): se cambia el estado y la fecha del movimiento.
-- La fecha se mueve como «Reprogramar» del Cash Flow: guarda la fecha original, marca el movimiento como reprogramado y NO toca el período.
-- Lo que ya se pagó (ejecutado) no se puede mover de fecha. Puede llamarla Santiago y Jonatan (rol facturas).
-- Se corre una sola vez en el SQL Editor de Supabase (se puede volver a correr sin problema).

CREATE OR REPLACE FUNCTION public.agenda_modificar(p_movimiento_id uuid, p_estado text DEFAULT NULL, p_fecha date DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.movimientos; v_n integer := 0;
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  IF p_estado IS NULL AND p_fecha IS NULL THEN RAISE EXCEPTION 'No hay nada para cambiar.'; END IF;
  IF p_estado IS NOT NULL AND p_estado NOT IN ('Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Sin obra') THEN
    RAISE EXCEPTION 'Estado no válido: %.', p_estado;
  END IF;
  SELECT * INTO m FROM public.movimientos WHERE id = p_movimiento_id FOR UPDATE;
  IF NOT FOUND OR m.categoria IS DISTINCT FROM 'factura' OR m.tipo IS DISTINCT FROM 'egreso' THEN RAISE EXCEPTION 'No es un pago de factura.'; END IF;
  IF m.estado_proyeccion = 'no_cumple' THEN RAISE EXCEPTION 'Este pago está anulado.'; END IF;

  -- Estado
  IF p_estado IS NOT NULL THEN
    IF m.factura_id IS NOT NULL THEN
      UPDATE public.facturas SET estado_jonatan = p_estado WHERE id = m.factura_id AND estado_jonatan IS DISTINCT FROM p_estado;
    ELSE
      UPDATE public.movimientos SET estado_jonatan = p_estado WHERE id = m.id;
    END IF;
  END IF;

  -- Fecha
  IF p_fecha IS NOT NULL AND p_fecha IS DISTINCT FROM m.fecha_pago THEN
    IF m.estado = 'ejecutado' THEN RAISE EXCEPTION 'Este pago ya se hizo: la fecha no se puede mover.'; END IF;
    UPDATE public.movimientos x
       SET fecha_pago_original = coalesce(x.fecha_pago_original, x.fecha_pago), fecha_pago = p_fecha, estado_proyeccion = 'reprogramado'
     WHERE x.estado IS DISTINCT FROM 'ejecutado' AND coalesce(x.estado_proyeccion, '') <> 'no_cumple'
       AND (x.id = m.id OR (m.factura_pago_id IS NOT NULL AND x.factura_pago_id = m.factura_pago_id));
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.agenda_modificar(uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenda_modificar(uuid, text, date) TO authenticated;

SELECT 'agenda_modificar lista' AS resultado;
