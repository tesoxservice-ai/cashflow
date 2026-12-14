-- Módulo «Facturas a Pagar» — CAMBIO DE REGLA (14/12/2026): «Pendiente» también le llega a Santiago.
-- Antes la barrera era Pre Aprobada / Aprobada / OP DIRECTA. Ahora, apenas Jonatan guarda una factura (en cualquier estado
-- menos Desaprobada / Sin obra / Sin cargar) aparece en la bandeja «Facturas a aprobar» de Santiago.
--
-- QUÉ HACE (es seguro correrlo más de una vez; no borra nada; no toca el Cash Flow):
--   1. Actualiza el automatismo b_factura_estado: «Pendiente» pasa a disparar la solicitud.
--      Además, una factura que Santiago DEVOLVIÓ y que Jonatan vuelve a guardar (aunque deje el mismo estado) vuelve sola a la bandeja
--      (si no, una factura en Pendiente devuelta no tendría forma de reenviarse).
--   2. Pasa a la bandeja de Santiago las facturas que HOY están en Pendiente, sin decisión todavía y que no están en el Cash Flow
--      (las 44 que se cargaron desde la planilla, más cualquier otra). No toca las devueltas, rechazadas, anuladas ni incorporadas.
--   3. Muestra al final cuántas facturas hay en cada situación.

-- ── 1. Automatismo ──────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.b_factura_estado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_dispara boolean; v_nueva text; v_accion text := 'nada'; v_reenvio boolean := false;
BEGIN
  IF public.factura_en_funcion() THEN RETURN NEW; END IF;
  v_dispara := NEW.estado_jonatan IN ('Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA');
  -- Una factura devuelta que Jonatan vuelve a guardar (aunque no cambie el estado) vuelve a la bandeja de Santiago.
  v_reenvio := CASE WHEN TG_OP = 'UPDATE' THEN (OLD.decision = 'devuelta' AND NEW.decision = 'devuelta' AND v_dispara) ELSE false END;
  IF TG_OP = 'UPDATE' AND NOT v_reenvio AND NEW.estado_jonatan IS NOT DISTINCT FROM OLD.estado_jonatan THEN RETURN NEW; END IF;
  v_nueva := NEW.decision;

  IF v_dispara THEN
    IF NEW.incorporada OR NEW.decision = 'incorporada' THEN v_accion := 'solo_registrar';
    ELSIF NEW.decision = 'pendiente_santiago' THEN v_accion := 'misma_solicitud';
    ELSIF NEW.decision = 'anulada' THEN v_accion := 'confirmar_anulada';
    ELSE v_nueva := 'pendiente_santiago'; v_accion := 'crear_solicitud';
    END IF;
  ELSE
    IF NEW.incorporada OR NEW.decision = 'incorporada' THEN v_accion := 'avisar_anular';
    ELSIF NEW.decision = 'pendiente_santiago' THEN v_nueva := 'sin_solicitud'; v_accion := 'retirar_solicitud';
    END IF;
  END IF;

  IF v_nueva IS DISTINCT FROM NEW.decision THEN
    NEW.decision := v_nueva; NEW.decision_en := now(); NEW.decision_por := NULL;
  END IF;

  IF v_accion <> 'nada' THEN
    INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
    VALUES (NEW.id, 'estado_jonatan', jsonb_build_object(
      'accion', v_accion, 'estado_nuevo', NEW.estado_jonatan,
      'estado_anterior', CASE WHEN TG_OP = 'UPDATE' THEN OLD.estado_jonatan END,
      'reenviada', v_reenvio));
  END IF;
  RETURN NEW;
END $$;

-- ── 2. Las que ya están en Pendiente pasan a la bandeja de Santiago ─────────────────────────────

DO $$
BEGIN
  -- La bandera la prende solo esta transacción: permite mover la decisión (los candados normales la bloquean).
  PERFORM set_config('app.factura_fn', '1', true);
  WITH pasadas AS (
    UPDATE public.facturas
       SET decision = 'pendiente_santiago', decision_en = now(), decision_por = NULL
     WHERE estado_jonatan = 'Pendiente' AND decision = 'sin_solicitud' AND incorporada = false
       AND proveedor NOT ILIKE '%PRUEBA%'
    RETURNING id
  )
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  SELECT id, 'estado_jonatan', jsonb_build_object(
    'accion', 'crear_solicitud', 'estado_nuevo', 'Pendiente', 'estado_anterior', 'Pendiente',
    'motivo', 'Cambio de regla: Pendiente también le llega a Santiago')
  FROM pasadas;
END $$;

-- ── 3. Resumen ──────────────────────────────────────────────────────────────────────────────────

SELECT decision, estado_jonatan AS estado, count(*) AS facturas
FROM public.facturas
GROUP BY decision, estado_jonatan
ORDER BY decision, estado_jonatan;
