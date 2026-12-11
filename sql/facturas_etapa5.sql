-- Módulo «Facturas a Pagar» — ETAPA 5: notas de crédito (NC) y de débito (ND) (ver docs/propuesta-facturas-a-pagar.md, sección 8).
-- Se corre DESPUÉS de facturas_etapa1.sql, facturas_etapa2.sql y facturas_etapa4.sql.
--
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp). Es seguro correrlo más de una vez.
-- NO modifica ni borra datos existentes (la tabla `notas` hoy está vacía). Agrega:
--   · Columnas nuevas en `notas`: de qué nota de Jonatan viene, si afecta la caja, y si el crédito ya se aplicó.
--   · aprobar_nota():     Santiago acepta una NC/ND que cargó Jonatan: la aplica a UN movimiento de la factura original.
--                         NC/ND antes del pago → cambia el movimiento (caja y presupuesto).
--                         NC después del pago  → la caja NO cambia (el banco ya movió esa plata); baja lo facturado del
--                                                presupuesto y queda un «crédito a favor» con el proveedor.
--                         ND después del pago  → se frena: se carga como una factura nueva.
--   · anular_factura():   se reemplaza: ahora también sabe anular una nota ya incorporada (la saca del movimiento).
--   · creditos_a_favor(): lista los créditos abiertos de los proveedores (la ven Santiago y Jonatan).
--   · aplicar_credito():  Santiago marca un crédito como aplicado (cuando ya se descontó en una factura).
--   · presupuesto_disponible(): ahora el «facturado» es neto de notas (para que Jonatan vea el presupuesto bien).
--   · Un candado en `notas`: las notas que vienen de este módulo no se editan ni se borran a mano desde el Cash Flow.

-- ── 1. Columnas nuevas en `notas` ───────────────────────────────────────────────────────────────

ALTER TABLE public.notas
  ADD COLUMN IF NOT EXISTS factura_nota_id uuid REFERENCES public.facturas(id),   -- la NC/ND de Jonatan de la que viene
  ADD COLUMN IF NOT EXISTS afecta_caja     boolean NOT NULL DEFAULT true,         -- false: llegó después del pago (crédito a favor)
  ADD COLUMN IF NOT EXISTS aplicada_en     timestamptz,                           -- crédito a favor ya descontado en otra factura
  ADD COLUMN IF NOT EXISTS aplicada_por    uuid;

CREATE UNIQUE INDEX IF NOT EXISTS notas_factura_nota_unica ON public.notas (factura_nota_id) WHERE factura_nota_id IS NOT NULL;

-- ── 2. Candado: las notas de este módulo solo las mueven las funciones de abajo ─────────────────

CREATE OR REPLACE FUNCTION public.notas_candado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF public.factura_en_funcion() THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.factura_nota_id IS NOT NULL OR NEW.afecta_caja IS DISTINCT FROM true OR NEW.aplicada_en IS NOT NULL THEN
      RAISE EXCEPTION 'Las notas de Facturas a Pagar se incorporan desde «Facturas a aprobar», no a mano.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.factura_nota_id IS NOT NULL THEN
    RAISE EXCEPTION 'Esta nota viene de una nota cargada en Facturas a Pagar: se anula desde «Facturas a aprobar».';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.factura_nota_id IS NOT NULL OR NEW.afecta_caja IS DISTINCT FROM OLD.afecta_caja) THEN
    RAISE EXCEPTION 'Esa marca de la nota no se puede cambiar a mano.';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS notas_candado ON public.notas;
CREATE TRIGGER notas_candado BEFORE INSERT OR UPDATE OR DELETE ON public.notas
  FOR EACH ROW EXECUTE FUNCTION public.notas_candado();

-- ── 3. Santiago: aceptar una nota ───────────────────────────────────────────────────────────────
-- p_movimiento_id: a cuál de los movimientos de la factura se aplica. Si la factura tiene uno solo se puede dejar vacío.

CREATE OR REPLACE FUNCTION public.aprobar_nota(p_nota_id uuid, p_movimiento_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n  public.facturas%ROWTYPE;
  o  public.facturas%ROWTYPE;
  mv public.movimientos%ROWTYPE;
  v_vivos integer; v_id uuid; v_deb numeric; v_cred numeric; v_nuevo numeric; v_caja boolean;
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

  SELECT count(*) INTO v_vivos FROM public.movimientos WHERE factura_id = o.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
  IF p_movimiento_id IS NULL THEN
    IF v_vivos <> 1 THEN RAISE EXCEPTION 'La factura tiene % movimientos: elegí a cuál se aplica la nota.', v_vivos; END IF;
    SELECT * INTO mv FROM public.movimientos WHERE factura_id = o.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
  ELSE
    SELECT * INTO mv FROM public.movimientos WHERE id = p_movimiento_id AND factura_id = o.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
    IF NOT FOUND THEN RAISE EXCEPTION 'Ese movimiento no es de la factura o ya no cuenta.'; END IF;
  END IF;

  SELECT coalesce(sum(monto) FILTER (WHERE tipo_nota = 'debito'), 0), coalesce(sum(monto) FILTER (WHERE tipo_nota = 'credito'), 0)
    INTO v_deb, v_cred FROM public.notas WHERE movimiento_id = mv.id;
  v_nuevo := mv.monto_bruto + v_deb - v_cred + CASE n.tipo WHEN 'ND' THEN n.importe_total ELSE -n.importe_total END;
  IF v_nuevo < 0 THEN RAISE EXCEPTION 'La nota es mayor que lo facturado en ese movimiento.'; END IF;

  v_caja := mv.estado IS DISTINCT FROM 'ejecutado';
  IF NOT v_caja AND n.tipo = 'ND' THEN
    RAISE EXCEPTION 'El pago ya se hizo y la nota de débito es posterior: cargala como una factura nueva.';
  END IF;

  INSERT INTO public.notas (movimiento_id, tipo_nota, numero_nota, monto, concepto, created_by, factura_nota_id, afecta_caja)
  VALUES (mv.id, CASE n.tipo WHEN 'NC' THEN 'credito' ELSE 'debito' END, n.numero_factura, n.importe_total,
          'Nota cargada en Facturas a Pagar' || CASE WHEN v_caja THEN '' ELSE ' (llegó después del pago: crédito a favor)' END,
          auth.uid(), n.id, v_caja)
  RETURNING id INTO v_id;

  UPDATE public.facturas
     SET incorporada = true, decision = 'incorporada', decision_por = auth.uid(), decision_en = now(), decision_comentario = NULL
   WHERE id = n.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (n.id, 'aprobada', jsonb_build_object('nota', n.tipo, 'movimiento_id', mv.id, 'importe', n.importe_total, 'credito_a_favor', NOT v_caja));
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (o.id, 'nota_incorporada', jsonb_build_object('nota_id', n.id, 'tipo', n.tipo, 'numero', n.numero_factura, 'importe', n.importe_total, 'credito_a_favor', NOT v_caja));
  RETURN v_id;
END $$;

-- ── 4. Anular (reemplaza la de la etapa 4: ahora también anula una nota ya incorporada) ─────────

CREATE OR REPLACE FUNCTION public.anular_factura(p_factura_id uuid, p_motivo text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.facturas%ROWTYPE; v_n integer;
BEGIN
  IF NOT public.es_santiago() THEN RAISE EXCEPTION 'Solo Santiago Verdinelli puede anular facturas.'; END IF;
  PERFORM set_config('app.factura_fn', '1', true);
  SELECT * INTO f FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.'; END IF;
  IF NOT f.incorporada THEN RAISE EXCEPTION 'La factura no está incorporada al Cash Flow.'; END IF;

  IF f.tipo IN ('NC', 'ND') THEN
    -- Una nota: se saca del movimiento (el movimiento vuelve a su importe anterior). Si el crédito ya se usó, no.
    IF EXISTS (SELECT 1 FROM public.notas WHERE factura_nota_id = f.id AND aplicada_en IS NOT NULL) THEN
      RAISE EXCEPTION 'El crédito de esta nota ya se aplicó en otra factura: no se puede anular desde acá.';
    END IF;
    DELETE FROM public.notas WHERE factura_nota_id = f.id;
    v_n := 0;
  ELSE
    IF EXISTS (SELECT 1 FROM public.movimientos WHERE factura_id = f.id AND estado = 'ejecutado' AND coalesce(estado_proyeccion, '') <> 'no_cumple') THEN
      RAISE EXCEPTION 'La factura tiene pagos ya ejecutados: no se puede anular desde acá.';
    END IF;
    UPDATE public.movimientos SET estado_proyeccion = 'no_cumple'
     WHERE factura_id = f.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;

  UPDATE public.facturas
     SET incorporada = false, decision = 'anulada', decision_por = auth.uid(), decision_en = now(), decision_comentario = p_motivo
   WHERE id = f.id;
  -- Los pedidos que quedaban abiertos ya no tienen sentido.
  UPDATE public.solicitudes_cambio
     SET estado = 'rechazada', resuelta_por = auth.uid(), resuelta_en = now(), comentario = 'La factura fue anulada.'
   WHERE factura_id = f.id AND estado = 'pendiente';
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (f.id, 'anulada', jsonb_build_object('motivo', p_motivo, 'movimientos_revertidos', v_n));
  RETURN v_n;
END $$;

-- ── 5. Créditos a favor con proveedores ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.creditos_a_favor()
RETURNS TABLE (nota_id uuid, factura_nota_id uuid, proveedor text, numero_nota text, importe numeric, factura_numero text, fecha date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY
    SELECT n.id, n.factura_nota_id, coalesce(f.proveedor, m.proveedor_cliente), n.numero_nota, n.monto,
           coalesce(f.numero_factura, m.numero_factura), n.created_at::date
      FROM public.notas n
      JOIN public.movimientos m ON m.id = n.movimiento_id
      LEFT JOIN public.facturas f ON f.id = m.factura_id
     WHERE n.afecta_caja = false AND n.tipo_nota = 'credito' AND n.aplicada_en IS NULL
     ORDER BY n.created_at;
END $$;

CREATE OR REPLACE FUNCTION public.aplicar_credito(p_nota_id uuid, p_comentario text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n public.notas%ROWTYPE;
BEGIN
  IF NOT public.es_santiago() THEN RAISE EXCEPTION 'Solo Santiago Verdinelli puede marcar un crédito como aplicado.'; END IF;
  PERFORM set_config('app.factura_fn', '1', true);
  SELECT * INTO n FROM public.notas WHERE id = p_nota_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El crédito no existe.'; END IF;
  IF n.afecta_caja OR n.tipo_nota <> 'credito' THEN RAISE EXCEPTION 'Esa nota no es un crédito a favor.'; END IF;
  IF n.aplicada_en IS NOT NULL THEN RAISE EXCEPTION 'Ese crédito ya estaba aplicado.'; END IF;
  UPDATE public.notas SET aplicada_en = now(), aplicada_por = auth.uid() WHERE id = n.id;
  IF n.factura_nota_id IS NOT NULL THEN
    INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
    VALUES (n.factura_nota_id, 'credito_aplicado', jsonb_build_object('importe', n.monto, 'comentario', nullif(btrim(p_comentario), '')));
  END IF;
END $$;

-- ── 6. Presupuesto: el facturado que ve Jonatan ya es neto de notas ─────────────────────────────

CREATE OR REPLACE FUNCTION public.presupuesto_disponible(p_obra uuid, p_rubro uuid, p_periodo date)
RETURNS TABLE (presupuestado numeric, facturado numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY SELECT
    coalesce((SELECT sum(p.monto) FROM public.presupuestos p
               WHERE p.obra_id = p_obra AND p.rubro_id = p_rubro AND p.periodo = p_periodo), 0)::numeric,
    coalesce((SELECT sum(m.monto_bruto + coalesce((SELECT sum(CASE n.tipo_nota WHEN 'debito' THEN n.monto WHEN 'credito' THEN -n.monto ELSE 0 END)
                                                     FROM public.notas n WHERE n.movimiento_id = m.id), 0))
                FROM public.movimientos m
               WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
                 AND m.obra_id = p_obra AND m.rubro_id = p_rubro AND m.periodo = p_periodo), 0)::numeric;
END $$;

-- ── 7. Permisos de las funciones ────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION
  public.aprobar_nota(uuid, uuid), public.anular_factura(uuid, text), public.creditos_a_favor(), public.aplicar_credito(uuid, text),
  public.presupuesto_disponible(uuid, uuid, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.aprobar_nota(uuid, uuid), public.anular_factura(uuid, text), public.creditos_a_favor(), public.aplicar_credito(uuid, text),
  public.presupuesto_disponible(uuid, uuid, date)
  TO authenticated;

-- ── 8. Verificación: tienen que aparecer las 5 funciones y el candado ───────────────────────────
SELECT p.proname AS funcion FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN ('aprobar_nota', 'anular_factura', 'creditos_a_favor', 'aplicar_credito', 'presupuesto_disponible')
UNION ALL
SELECT 'trigger: ' || tgname FROM pg_trigger WHERE tgrelid = 'public.notas'::regclass AND tgname = 'notas_candado'
ORDER BY 1;
