-- Control de facturas repetidas, más fino (21/12/2026).
-- Caso que se escapó: LOSA RODOLFO ERNESTO, «1-961» por $77.500 en el módulo y «C 00001-00000961» por $93.775 (= 77.500 + 21 % de IVA)
-- en el Cash Flow, cargada de la planilla. El número estaba escrito distinto y el importe también, así que no se detectó y quedó dos veces.
-- Ahora la base devuelve como candidatas también las que tienen el mismo ÚLTIMO número (961) y las que tienen el mismo importe con o sin 21 % de IVA.
-- La app decide después (comparando proveedor, punto de venta y número) si es repetida exacta o probable.
-- Solo cambia la lectura: no toca ningún dato. Es seguro correrlo más de una vez.

CREATE OR REPLACE FUNCTION public.facturas_coincidentes(p_numero text, p_monto numeric, p_excluir uuid DEFAULT NULL)
RETURNS TABLE (origen text, factura_id uuid, proveedor text, numero_factura text, monto numeric, fecha_pago date, obra text, decision text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_n   text    := lower(regexp_replace(coalesce(p_numero, ''), '[^0-9a-zA-Z]', '', 'g'));
  v_ult numeric := NULLIF(substring(coalesce(p_numero, '') from '(\d+)\D*$'), '')::numeric;   -- último grupo de dígitos: «961» en «C 00001-00000961»
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'Sin permiso.'; END IF;
  RETURN QUERY
    SELECT 'cash_flow'::text, NULL::uuid, m.proveedor_cliente, m.numero_factura, m.monto_bruto, m.fecha_pago, o.codigo::text, NULL::text
    FROM public.movimientos m LEFT JOIN public.obras o ON o.id = m.obra_id
    WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
      AND m.factura_id IS NULL
      AND ((v_n <> '' AND lower(regexp_replace(coalesce(m.numero_factura, ''), '[^0-9a-zA-Z]', '', 'g')) = v_n)
           OR (v_ult IS NOT NULL AND NULLIF(substring(coalesce(m.numero_factura, '') from '(\d+)\D*$'), '')::numeric = v_ult)
           OR (p_monto IS NOT NULL AND (abs(m.monto_bruto - p_monto) < 0.01 OR abs(m.monto_bruto - p_monto * 1.21) < 1 OR abs(m.monto_bruto * 1.21 - p_monto) < 1)))
    UNION ALL
    SELECT 'facturas'::text, f.id, f.proveedor, f.numero_factura, f.importe_total, NULL::date, NULL::text, f.decision
    FROM public.facturas f
    WHERE f.tipo IN ('FC', 'OP') AND f.decision NOT IN ('anulada', 'rechazada')
      AND (p_excluir IS NULL OR f.id <> p_excluir)
      AND ((v_n <> '' AND lower(regexp_replace(coalesce(f.numero_factura, ''), '[^0-9a-zA-Z]', '', 'g')) = v_n)
           OR (v_ult IS NOT NULL AND NULLIF(substring(coalesce(f.numero_factura, '') from '(\d+)\D*$'), '')::numeric = v_ult)
           OR (p_monto IS NOT NULL AND (abs(f.importe_total - p_monto) < 0.01 OR abs(f.importe_total - p_monto * 1.21) < 1 OR abs(f.importe_total * 1.21 - p_monto) < 1)));
END $$;

REVOKE ALL ON FUNCTION public.facturas_coincidentes(text, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.facturas_coincidentes(text, numeric, uuid) TO authenticated;

-- Control: con el caso de Losa tiene que devolver la copia vieja del Cash Flow (la que sigue vigente hasta que se anule).
SELECT origen, proveedor, numero_factura, monto FROM public.facturas_coincidentes('1-961', 77500, NULL) WHERE proveedor ILIKE '%LOSA%';
