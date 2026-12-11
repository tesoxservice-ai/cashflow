-- Módulo «Facturas a Pagar» — ETAPA 2: carga de Jonatan (ver docs/propuesta-facturas-a-pagar.md).
-- Se corre DESPUÉS de facturas_etapa1.sql.
--
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp). Es seguro correrlo más de una vez.
-- NO modifica ni borra datos. Agrega:
--   · lectura de obras y rubros para el rol «facturas» (solo SELECT, políticas nuevas; no toca las existentes),
--   · guardar_factura(): guarda factura + obras + pagos en UNA sola operación (todo o nada),
--   · presupuesto_disponible(): cuánto hay presupuestado y facturado de una obra/rubro/período (solo totales),
--   · facturas_coincidentes(): busca facturas ya cargadas (en el Cash Flow y en el módulo nuevo) para avisar duplicados,
--   · proveedores_conocidos(): lista de nombres de proveedores para las sugerencias al tipear.
-- Jonatan NO ve movimientos, saldos ni el Cash Flow: las funciones de arriba devuelven solo lo mínimo.

-- ── 1. Obras y rubros: lectura para el rol «facturas» ───────────────────────────────────────────

DROP POLICY IF EXISTS obras_facturas_select ON public.obras;
CREATE POLICY obras_facturas_select ON public.obras FOR SELECT TO authenticated
  USING (public.rol_usuario() = 'facturas');

DROP POLICY IF EXISTS rubros_facturas_select ON public.rubros;
CREATE POLICY rubros_facturas_select ON public.rubros FOR SELECT TO authenticated
  USING (public.rol_usuario() = 'facturas');

-- ── 2. Guardar una factura completa (alta o edición) ────────────────────────────────────────────
-- Corre con los permisos de quien llama (no es SECURITY DEFINER): valen las políticas y los candados de la etapa 1.
-- p_factura: { id?, tipo, proveedor, numero_factura, rubro_id, periodo, fecha_factura, importe_total, plazo_dias,
--              plazo_texto, fecha_comprometida, fecha_cashflow, aprobador_obra, estado_jonatan, observaciones }
-- p_obras:   [{ obra_id, rubro_id, periodo, importe, porcentaje? }]
-- p_pagos:   [{ forma, importe, fecha_pago, fecha_emision?, numero_cheque?, banco? }]

CREATE OR REPLACE FUNCTION public.guardar_factura(p_factura jsonb, p_obras jsonb, p_pagos jsonb)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := nullif(p_factura ->> 'id', '')::uuid;
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para cargar facturas.'; END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.facturas
      (tipo, proveedor, numero_factura, rubro_id, periodo, fecha_factura, importe_total, plazo_dias, plazo_texto,
       fecha_comprometida, fecha_cashflow, aprobador_obra, estado_jonatan, observaciones)
    VALUES
      (coalesce(nullif(p_factura ->> 'tipo', ''), 'FC'), btrim(p_factura ->> 'proveedor'), nullif(btrim(p_factura ->> 'numero_factura'), ''),
       nullif(p_factura ->> 'rubro_id', '')::uuid, nullif(p_factura ->> 'periodo', '')::date, nullif(p_factura ->> 'fecha_factura', '')::date,
       (p_factura ->> 'importe_total')::numeric, nullif(p_factura ->> 'plazo_dias', '')::integer, nullif(p_factura ->> 'plazo_texto', ''),
       nullif(p_factura ->> 'fecha_comprometida', '')::date, nullif(p_factura ->> 'fecha_cashflow', '')::date,
       nullif(p_factura ->> 'aprobador_obra', ''), coalesce(nullif(p_factura ->> 'estado_jonatan', ''), 'Pendiente'),
       nullif(p_factura ->> 'observaciones', ''))
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.facturas SET
      tipo = coalesce(nullif(p_factura ->> 'tipo', ''), tipo),
      proveedor = btrim(p_factura ->> 'proveedor'),
      numero_factura = nullif(btrim(p_factura ->> 'numero_factura'), ''),
      rubro_id = nullif(p_factura ->> 'rubro_id', '')::uuid,
      periodo = nullif(p_factura ->> 'periodo', '')::date,
      fecha_factura = nullif(p_factura ->> 'fecha_factura', '')::date,
      importe_total = (p_factura ->> 'importe_total')::numeric,
      plazo_dias = nullif(p_factura ->> 'plazo_dias', '')::integer,
      plazo_texto = nullif(p_factura ->> 'plazo_texto', ''),
      fecha_comprometida = nullif(p_factura ->> 'fecha_comprometida', '')::date,
      fecha_cashflow = nullif(p_factura ->> 'fecha_cashflow', '')::date,
      aprobador_obra = nullif(p_factura ->> 'aprobador_obra', ''),
      estado_jonatan = coalesce(nullif(p_factura ->> 'estado_jonatan', ''), estado_jonatan),
      observaciones = nullif(p_factura ->> 'observaciones', '')
    WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe o no podés verla.'; END IF;
    DELETE FROM public.factura_obras WHERE factura_id = v_id;
    DELETE FROM public.factura_pagos WHERE factura_id = v_id;
  END IF;

  INSERT INTO public.factura_obras (factura_id, obra_id, rubro_id, periodo, porcentaje, importe)
  SELECT v_id, (x ->> 'obra_id')::uuid, (x ->> 'rubro_id')::uuid, (x ->> 'periodo')::date,
         nullif(x ->> 'porcentaje', '')::numeric, (x ->> 'importe')::numeric
  FROM jsonb_array_elements(coalesce(p_obras, '[]'::jsonb)) x;

  INSERT INTO public.factura_pagos (factura_id, forma, importe, fecha_pago, fecha_emision, numero_cheque, banco)
  SELECT v_id, x ->> 'forma', (x ->> 'importe')::numeric, (x ->> 'fecha_pago')::date,
         nullif(x ->> 'fecha_emision', '')::date, nullif(x ->> 'numero_cheque', ''), nullif(x ->> 'banco', '')
  FROM jsonb_array_elements(coalesce(p_pagos, '[]'::jsonb)) x;

  RETURN v_id;
END $$;

-- ── 3. Presupuesto de una obra / rubro / período (solo totales) ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.presupuesto_disponible(p_obra uuid, p_rubro uuid, p_periodo date)
RETURNS TABLE (presupuestado numeric, facturado numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY SELECT
    coalesce((SELECT sum(p.monto) FROM public.presupuestos p
               WHERE p.obra_id = p_obra AND p.rubro_id = p_rubro AND p.periodo = p_periodo), 0)::numeric,
    coalesce((SELECT sum(m.monto_bruto) FROM public.movimientos m
               WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
                 AND m.obra_id = p_obra AND m.rubro_id = p_rubro AND m.periodo = p_periodo), 0)::numeric;
END $$;

-- ── 4. Facturas que podrían ser la misma (para avisar duplicados) ───────────────────────────────
-- Devuelve candidatas por mismo número (ignorando guiones, puntos y espacios) o mismo importe, tanto del Cash Flow
-- (facturas ya importadas) como del módulo nuevo. La app decide si es duplicado exacto o probable.

CREATE OR REPLACE FUNCTION public.facturas_coincidentes(p_numero text, p_monto numeric, p_excluir uuid DEFAULT NULL)
RETURNS TABLE (origen text, factura_id uuid, proveedor text, numero_factura text, monto numeric, fecha_pago date, obra text, decision text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n text := lower(regexp_replace(coalesce(p_numero, ''), '[^0-9a-zA-Z]', '', 'g'));
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY
    SELECT 'cash_flow'::text, NULL::uuid, m.proveedor_cliente, m.numero_factura, m.monto_bruto, m.fecha_pago, o.codigo::text, NULL::text
    FROM public.movimientos m LEFT JOIN public.obras o ON o.id = m.obra_id
    WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
      AND m.factura_id IS NULL
      AND ((v_n <> '' AND lower(regexp_replace(coalesce(m.numero_factura, ''), '[^0-9a-zA-Z]', '', 'g')) = v_n)
           OR (p_monto IS NOT NULL AND abs(m.monto_bruto - p_monto) < 0.01))
    UNION ALL
    SELECT 'facturas'::text, f.id, f.proveedor, f.numero_factura, f.importe_total, NULL::date, NULL::text, f.decision
    FROM public.facturas f
    WHERE f.tipo IN ('FC', 'OP') AND f.decision NOT IN ('anulada', 'rechazada')
      AND (p_excluir IS NULL OR f.id <> p_excluir)
      AND ((v_n <> '' AND lower(regexp_replace(coalesce(f.numero_factura, ''), '[^0-9a-zA-Z]', '', 'g')) = v_n)
           OR (p_monto IS NOT NULL AND abs(f.importe_total - p_monto) < 0.01));
END $$;

-- ── 5. Nombres de proveedores ya usados (sugerencias al escribir) ───────────────────────────────

CREATE OR REPLACE FUNCTION public.proveedores_conocidos()
RETURNS TABLE (proveedor text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY
    SELECT DISTINCT btrim(x.nombre) FROM (
      SELECT m.proveedor_cliente AS nombre FROM public.movimientos m WHERE m.categoria = 'factura'
      UNION ALL SELECT f.proveedor FROM public.facturas f
    ) x WHERE x.nombre IS NOT NULL AND btrim(x.nombre) <> '' ORDER BY 1;
END $$;

REVOKE ALL ON FUNCTION public.guardar_factura(jsonb, jsonb, jsonb), public.presupuesto_disponible(uuid, uuid, date),
  public.facturas_coincidentes(text, numeric, uuid), public.proveedores_conocidos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_factura(jsonb, jsonb, jsonb), public.presupuesto_disponible(uuid, uuid, date),
  public.facturas_coincidentes(text, numeric, uuid), public.proveedores_conocidos() TO authenticated;

-- Verificación: las funciones nuevas quedaron creadas.
SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('guardar_factura', 'presupuesto_disponible', 'facturas_coincidentes', 'proveedores_conocidos')
ORDER BY proname;
