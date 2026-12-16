-- Módulo «Facturas a Pagar» — NOTAS DE CRÉDITO/DÉBITO SOBRE FACTURAS REPARTIDAS (16/12/2026).
-- Se corre DESPUÉS de facturas_etapa5.sql. Es seguro correrlo más de una vez. NO toca datos existentes.
--
-- Problema: si la factura original está repartida entre dos obras (o tiene varios pagos), la nota obligaba a elegir UN movimiento
-- y toda la nota iba a esa obra.
-- Ahora: si no se elige un movimiento (p_movimiento_id vacío) y la factura tiene varios, la nota se REPARTE proporcional al importe
-- de cada movimiento (la última parte se lleva el resto para que sumen exacto). Si se elige uno, va a ese solo (como antes).
-- Cada parte queda como una fila en `notas` y se trata por separado: si ese pago ya se hizo, esa parte queda como crédito a favor
-- y la caja no cambia; si todavía no, baja (o sube) el pago. Una ND con alguna parte ya pagada se frena, igual que antes.
-- Anular la nota saca todas las partes (anular_factura ya borra todas las filas de la nota).

-- 1. Una fila de `notas` por movimiento (antes: una por nota).
DROP INDEX IF EXISTS public.notas_factura_nota_unica;
CREATE UNIQUE INDEX IF NOT EXISTS notas_factura_nota_mov_unica ON public.notas (factura_nota_id, movimiento_id) WHERE factura_nota_id IS NOT NULL;

-- 2. aprobar_nota: reparte proporcional entre los movimientos vigentes si no se elige uno.
CREATE OR REPLACE FUNCTION public.aprobar_nota(p_nota_id uuid, p_movimiento_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n  public.facturas%ROWTYPE;
  o  public.facturas%ROWTYPE;
  mv public.movimientos%ROWTYPE;
  v_ids uuid[]; v_n integer; v_i integer := 0; v_sumw numeric; v_resto numeric; v_parte numeric;
  v_deb numeric; v_cred numeric; v_nuevo numeric; v_caja boolean; v_id uuid; v_primera uuid; v_partes jsonb := '[]'::jsonb; v_credito boolean := false;
BEGIN
  IF NOT public.es_santiago() THEN RAISE EXCEPTION 'Solo Santiago Verdinelli puede aprobar notas.'; END IF;
  PERFORM set_config('app.factura_fn', '1', true);

  SELECT * INTO n FROM public.facturas WHERE id = p_nota_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La nota no existe.'; END IF;
  IF n.tipo NOT IN ('NC', 'ND') THEN RAISE EXCEPTION 'Esto no es una nota de crédito ni de débito.'; END IF;
  IF n.decision <> 'pendiente_santiago' THEN RAISE EXCEPTION 'La nota no está esperando tu aprobación (estado: %).', n.decision; END IF;
  IF n.factura_original_id IS NULL THEN RAISE EXCEPTION 'La nota no está ligada a ninguna factura.'; END IF;

  SELECT * INTO o FROM public.facturas WHERE id = n.factura_original_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura de la nota no existe.'; END IF;
  IF NOT o.incorporada OR o.decision <> 'incorporada' THEN
    RAISE EXCEPTION 'Primero hay que aceptar la factura original (%): todavía no está en el Cash Flow.', coalesce(o.numero_factura, 's/n');
  END IF;

  IF p_movimiento_id IS NULL THEN
    SELECT array_agg(id) INTO v_ids FROM public.movimientos WHERE factura_id = o.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
  ELSE
    SELECT array_agg(id) INTO v_ids FROM public.movimientos WHERE id = p_movimiento_id AND factura_id = o.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
    IF v_ids IS NULL THEN RAISE EXCEPTION 'Ese movimiento no es de la factura o ya no cuenta.'; END IF;
  END IF;
  IF v_ids IS NULL THEN RAISE EXCEPTION 'La factura no tiene movimientos vigentes.'; END IF;
  v_n := array_length(v_ids, 1);
  SELECT sum(monto_bruto) INTO v_sumw FROM public.movimientos WHERE id = ANY (v_ids);
  IF v_n > 1 AND coalesce(v_sumw, 0) <= 0 THEN RAISE EXCEPTION 'Los movimientos de la factura no tienen importe para repartir la nota.'; END IF;

  v_resto := n.importe_total;
  FOR mv IN SELECT * FROM public.movimientos WHERE id = ANY (v_ids) ORDER BY fecha_pago, id LOOP
    v_i := v_i + 1;
    IF v_n = 1 THEN v_parte := n.importe_total;
    ELSIF v_i = v_n THEN v_parte := v_resto;
    ELSE v_parte := round(n.importe_total * mv.monto_bruto / v_sumw, 2); v_resto := v_resto - v_parte;
    END IF;
    CONTINUE WHEN v_parte = 0;

    SELECT coalesce(sum(monto) FILTER (WHERE tipo_nota = 'debito'), 0), coalesce(sum(monto) FILTER (WHERE tipo_nota = 'credito'), 0)
      INTO v_deb, v_cred FROM public.notas WHERE movimiento_id = mv.id;
    v_nuevo := mv.monto_bruto + v_deb - v_cred + CASE n.tipo WHEN 'ND' THEN v_parte ELSE -v_parte END;
    IF v_nuevo < 0 THEN RAISE EXCEPTION 'La nota es mayor que lo facturado en uno de los movimientos (pago del %).', mv.fecha_pago; END IF;

    v_caja := mv.estado IS DISTINCT FROM 'ejecutado';
    IF NOT v_caja AND n.tipo = 'ND' THEN
      RAISE EXCEPTION 'Un pago ya se hizo y la nota de débito es posterior: cargala como una factura nueva.';
    END IF;
    IF NOT v_caja THEN v_credito := true; END IF;

    INSERT INTO public.notas (movimiento_id, tipo_nota, numero_nota, monto, concepto, created_by, factura_nota_id, afecta_caja)
    VALUES (mv.id, CASE n.tipo WHEN 'NC' THEN 'credito' ELSE 'debito' END, n.numero_factura, v_parte,
            'Nota cargada en Facturas a Pagar' || CASE WHEN v_n > 1 THEN ' (repartida proporcional)' ELSE '' END
              || CASE WHEN v_caja THEN '' ELSE ' (llegó después del pago: crédito a favor)' END,
            auth.uid(), n.id, v_caja)
    RETURNING id INTO v_id;
    v_primera := coalesce(v_primera, v_id);
    v_partes := v_partes || jsonb_build_object('movimiento_id', mv.id, 'importe', v_parte, 'credito_a_favor', NOT v_caja);
  END LOOP;

  UPDATE public.facturas
     SET incorporada = true, decision = 'incorporada', decision_por = auth.uid(), decision_en = now(), decision_comentario = NULL
   WHERE id = n.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (n.id, 'aprobada', jsonb_build_object('nota', n.tipo, 'importe', n.importe_total, 'credito_a_favor', v_credito, 'partes', v_partes));
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (o.id, 'nota_incorporada', jsonb_build_object('nota_id', n.id, 'tipo', n.tipo, 'numero', n.numero_factura, 'importe', n.importe_total, 'credito_a_favor', v_credito, 'partes', v_partes));
  RETURN v_primera;
END $$;

REVOKE ALL ON FUNCTION public.aprobar_nota(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_nota(uuid, uuid) TO authenticated;

-- Control: el índice nuevo existe y la función quedó con 2 parámetros.
SELECT indexname FROM pg_indexes WHERE tablename = 'notas' AND indexname LIKE 'notas_factura_nota%';
SELECT proname, pg_get_function_arguments(oid) FROM pg_proc WHERE proname = 'aprobar_nota';
