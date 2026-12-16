-- Módulo «Facturas a Pagar» — SIN APROBACIÓN DE SANTIAGO (16/12/2026).
-- Decisión de Santiago: lo que carga Jonatan impacta directo en el Cash Flow, sin pasar por la bandeja «Facturas a aprobar».
-- Se corre DESPUÉS de facturas_etapa1, 2, 4, 5 y 5b. Es seguro correrlo más de una vez. NO toca datos existentes.
--
-- Qué hace: las mismas funciones que hoy ejecuta Santiago (con todos sus controles: importes que cierran, pagos ya ejecutados,
-- duplicados, etc.) pasan a poder ejecutarlas también el rol «facturas» (Jonatan). Lo único que se cambia es QUIÉN las puede llamar.
--   · aprobar_factura:   crea los movimientos de una factura nueva. Si no se le pasa cuenta, usa la cuenta Galicia.
--   · aceptar_cambio:    aplica un cambio de fecha / importe / obra / pagos de una factura ya incorporada.
--   · aceptar_anulacion: aplica una anulación pedida.
--   · anular_factura:    anula una factura o nota incorporada.
--   · aprobar_nota:      aplica una NC / ND (repartida proporcional si la factura tiene varios movimientos).
-- Siguen siendo SOLO de Santiago: rechazar / devolver, y marcar un crédito a favor como aplicado.
-- La pantalla de Jonatan las llama sola al guardar; si alguna falla (por ejemplo una duplicada probable), la factura queda esperando
-- en la bandeja de Santiago como antes.

CREATE OR REPLACE FUNCTION public.aprobar_factura(p_factura_id uuid, p_cuenta_id uuid, p_movimientos jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f public.facturas%ROWTYPE;
  v_n integer;
  v_malos integer;
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para incorporar facturas.'; END IF;
  PERFORM set_config('app.factura_fn', '1', true);

  SELECT * INTO f FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.'; END IF;
  IF f.incorporada OR f.decision = 'incorporada' OR EXISTS (
       SELECT 1 FROM public.movimientos m WHERE m.factura_id = f.id AND coalesce(m.estado_proyeccion, '') <> 'no_cumple')
  THEN RAISE EXCEPTION 'La factura ya está incorporada al Cash Flow.'; END IF;
  IF f.decision <> 'pendiente_santiago' THEN
    RAISE EXCEPTION 'La factura no está esperando tu aprobación (estado: %).', f.decision;
  END IF;
  IF f.tipo NOT IN ('FC', 'OP') THEN RAISE EXCEPTION 'Las notas de crédito/débito todavía no se incorporan por acá.'; END IF;
  -- Sin cuenta: se usa la cuenta Galicia (Jonatan no puede leer la tabla de cuentas).
  IF p_cuenta_id IS NULL THEN SELECT id INTO p_cuenta_id FROM public.cuentas WHERE nombre = 'Galicia' ORDER BY id LIMIT 1; END IF;
  IF p_cuenta_id IS NULL THEN RAISE EXCEPTION 'Falta la cuenta.'; END IF;

  CREATE TEMP TABLE IF NOT EXISTS _mov_factura (
    factura_obra_id uuid, factura_pago_id uuid, monto_bruto numeric(18,2)
  ) ON COMMIT DROP;
  DELETE FROM _mov_factura WHERE true;
  INSERT INTO _mov_factura
  SELECT (x ->> 'factura_obra_id')::uuid, (x ->> 'factura_pago_id')::uuid, round((x ->> 'monto_bruto')::numeric, 2)
  FROM jsonb_array_elements(p_movimientos) x;

  SELECT count(*) INTO v_n FROM _mov_factura;
  IF v_n = 0 THEN RAISE EXCEPTION 'No hay movimientos para crear.'; END IF;
  IF EXISTS (SELECT 1 FROM _mov_factura WHERE monto_bruto IS NULL OR monto_bruto <= 0 OR factura_obra_id IS NULL OR factura_pago_id IS NULL) THEN
    RAISE EXCEPTION 'Hay movimientos sin importe o sin pago/obra.';
  END IF;
  IF EXISTS (SELECT 1 FROM _mov_factura GROUP BY factura_obra_id, factura_pago_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Hay movimientos repetidos para el mismo pago y la misma obra.';
  END IF;
  IF EXISTS (SELECT 1 FROM _mov_factura t WHERE NOT EXISTS (SELECT 1 FROM public.factura_obras o WHERE o.id = t.factura_obra_id AND o.factura_id = f.id)
                                             OR NOT EXISTS (SELECT 1 FROM public.factura_pagos p WHERE p.id = t.factura_pago_id AND p.factura_id = f.id)) THEN
    RAISE EXCEPTION 'Hay movimientos que no pertenecen a esta factura.';
  END IF;

  -- La factura tiene que cerrar: líneas de obra = total; pagos = total.
  IF (SELECT coalesce(sum(importe), 0) FROM public.factura_obras WHERE factura_id = f.id) <> f.importe_total THEN
    RAISE EXCEPTION 'Las obras no suman el importe de la factura.';
  END IF;
  IF (SELECT coalesce(sum(importe), 0) FROM public.factura_pagos WHERE factura_id = f.id) <> f.importe_total THEN
    RAISE EXCEPTION 'Los pagos no suman el importe de la factura.';
  END IF;
  -- Cada pago y cada línea de obra tienen que sumar exacto en los movimientos.
  SELECT count(*) INTO v_malos FROM public.factura_pagos p
    WHERE p.factura_id = f.id AND p.importe <> coalesce((SELECT sum(monto_bruto) FROM _mov_factura t WHERE t.factura_pago_id = p.id), 0);
  IF v_malos > 0 THEN RAISE EXCEPTION 'Los movimientos no suman exacto el importe de cada pago.'; END IF;
  SELECT count(*) INTO v_malos FROM public.factura_obras o
    WHERE o.factura_id = f.id AND o.importe <> coalesce((SELECT sum(monto_bruto) FROM _mov_factura t WHERE t.factura_obra_id = o.id), 0);
  IF v_malos > 0 THEN RAISE EXCEPTION 'Los movimientos no suman exacto el importe de cada obra.'; END IF;

  INSERT INTO public.movimientos
    (tipo, categoria, estado, periodo, cuenta_id, monto_bruto, created_by, proveedor_cliente, numero_factura, fecha_factura,
     obra_id, rubro_id, concepto, forma_pago, numero_op, fecha_pago, observaciones, factura_id, factura_obra_id, factura_pago_id)
  SELECT 'egreso', 'factura', 'proyectado', o.periodo, p_cuenta_id, t.monto_bruto, auth.uid(), f.proveedor, f.numero_factura, f.fecha_factura,
         o.obra_id, o.rubro_id, NULL, p.forma, NULL, p.fecha_pago, f.observaciones, f.id, o.id, p.id
  FROM _mov_factura t
  JOIN public.factura_obras o ON o.id = t.factura_obra_id
  JOIN public.factura_pagos p ON p.id = t.factura_pago_id;

  UPDATE public.facturas
     SET incorporada = true, decision = 'incorporada', decision_por = auth.uid(), decision_en = now(), decision_comentario = NULL
   WHERE id = f.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (f.id, 'aprobada', jsonb_build_object('movimientos', v_n, 'importe_total', f.importe_total));
  RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION public.aceptar_cambio(p_solicitud_id uuid, p_movimientos jsonb, p_comentario text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.solicitudes_cambio%ROWTYPE;
  f public.facturas%ROWTYPE;
  v_prop jsonb; v_fx jsonb;
  v_cuenta uuid; v_n integer; v_malos integer; v_total numeric(18,2);
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para aplicar cambios.'; END IF;
  PERFORM set_config('app.factura_fn', '1', true);

  SELECT * INTO s FROM public.solicitudes_cambio WHERE id = p_solicitud_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El pedido no existe.'; END IF;
  IF s.estado <> 'pendiente' THEN RAISE EXCEPTION 'El pedido ya fue resuelto.'; END IF;
  IF s.tipo <> 'cambio' THEN RAISE EXCEPTION 'Este pedido es de anulación: usá aceptar_anulacion.'; END IF;

  SELECT * INTO f FROM public.facturas WHERE id = s.factura_id FOR UPDATE;
  IF NOT f.incorporada OR f.decision <> 'incorporada' THEN RAISE EXCEPTION 'La factura ya no está incorporada al Cash Flow.'; END IF;
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE factura_id = f.id AND estado = 'ejecutado' AND coalesce(estado_proyeccion, '') <> 'no_cumple') THEN
    RAISE EXCEPTION 'La factura tiene pagos ya ejecutados: el cambio no se puede aplicar desde acá. Resolvelo a mano en el Cash Flow.';
  END IF;

  v_prop := s.propuesta; v_fx := v_prop -> 'factura';
  IF v_prop IS NULL OR v_fx IS NULL THEN RAISE EXCEPTION 'El pedido no tiene propuesta.'; END IF;
  SELECT cuenta_id INTO v_cuenta FROM public.movimientos
   WHERE factura_id = f.id AND coalesce(estado_proyeccion, '') <> 'no_cumple' AND cuenta_id IS NOT NULL LIMIT 1;
  IF v_cuenta IS NULL THEN SELECT cuenta_id INTO v_cuenta FROM public.movimientos WHERE factura_id = f.id AND cuenta_id IS NOT NULL LIMIT 1; END IF;
  IF v_cuenta IS NULL THEN RAISE EXCEPTION 'No se encontró la cuenta de los movimientos de la factura.'; END IF;

  -- Lo que la propuesta dice que queda (ids existentes = se actualizan; ids nuevos = se crean; los que faltan = se quitan).
  CREATE TEMP TABLE IF NOT EXISTS _c_obras (id uuid, obra_id uuid, rubro_id uuid, periodo date, porcentaje numeric, importe numeric(18,2)) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _c_pagos (id uuid, forma text, importe numeric(18,2), fecha_pago date, fecha_emision date, numero_cheque text, banco text) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _c_mov (factura_obra_id uuid, factura_pago_id uuid, monto_bruto numeric(18,2)) ON COMMIT DROP;
  DELETE FROM _c_obras WHERE true; DELETE FROM _c_pagos WHERE true; DELETE FROM _c_mov WHERE true;
  INSERT INTO _c_obras
    SELECT (x ->> 'id')::uuid, (x ->> 'obra_id')::uuid, (x ->> 'rubro_id')::uuid, (x ->> 'periodo')::date,
           nullif(x ->> 'porcentaje', '')::numeric, round((x ->> 'importe')::numeric, 2)
    FROM jsonb_array_elements(v_prop -> 'obras') x;
  INSERT INTO _c_pagos
    SELECT (x ->> 'id')::uuid, x ->> 'forma', round((x ->> 'importe')::numeric, 2), (x ->> 'fecha_pago')::date,
           nullif(x ->> 'fecha_emision', '')::date, nullif(x ->> 'numero_cheque', ''), nullif(x ->> 'banco', '')
    FROM jsonb_array_elements(v_prop -> 'pagos') x;
  INSERT INTO _c_mov
    SELECT (x ->> 'factura_obra_id')::uuid, (x ->> 'factura_pago_id')::uuid, round((x ->> 'monto_bruto')::numeric, 2)
    FROM jsonb_array_elements(p_movimientos) x;

  IF EXISTS (SELECT 1 FROM _c_obras WHERE id IS NULL OR obra_id IS NULL OR rubro_id IS NULL OR periodo IS NULL OR importe IS NULL OR importe <= 0) THEN
    RAISE EXCEPTION 'Hay líneas de obra incompletas en el pedido.'; END IF;
  IF EXISTS (SELECT 1 FROM _c_pagos WHERE id IS NULL OR forma IS NULL OR fecha_pago IS NULL OR importe IS NULL OR importe <= 0) THEN
    RAISE EXCEPTION 'Hay pagos incompletos en el pedido.'; END IF;
  IF (SELECT count(*) FROM _c_obras) = 0 OR (SELECT count(*) FROM _c_pagos) = 0 THEN RAISE EXCEPTION 'El pedido deja la factura sin obras o sin pagos.'; END IF;
  IF (SELECT count(DISTINCT id) FROM _c_obras) <> (SELECT count(*) FROM _c_obras)
     OR (SELECT count(DISTINCT id) FROM _c_pagos) <> (SELECT count(*) FROM _c_pagos) THEN
    RAISE EXCEPTION 'El pedido repite líneas.'; END IF;
  -- Un id «existente» tiene que ser de ESTA factura; uno nuevo no puede ser de otra.
  IF EXISTS (SELECT 1 FROM _c_obras t JOIN public.factura_obras o ON o.id = t.id WHERE o.factura_id <> f.id)
     OR EXISTS (SELECT 1 FROM _c_pagos t JOIN public.factura_pagos p ON p.id = t.id WHERE p.factura_id <> f.id) THEN
    RAISE EXCEPTION 'El pedido incluye líneas de otra factura.'; END IF;

  v_total := coalesce(nullif(v_fx ->> 'importe_total', '')::numeric, f.importe_total);
  IF v_total <= 0 THEN RAISE EXCEPTION 'El importe tiene que ser mayor a 0.'; END IF;
  IF (SELECT sum(importe) FROM _c_obras) <> v_total THEN RAISE EXCEPTION 'Las obras no suman el importe de la factura.'; END IF;
  IF (SELECT sum(importe) FROM _c_pagos) <> v_total THEN RAISE EXCEPTION 'Los pagos no suman el importe de la factura.'; END IF;

  -- Movimientos: sin repetidos, de esta propuesta, y cada pago y cada obra suman exacto.
  IF EXISTS (SELECT 1 FROM _c_mov WHERE monto_bruto IS NULL OR monto_bruto <= 0 OR factura_obra_id IS NULL OR factura_pago_id IS NULL) THEN
    RAISE EXCEPTION 'Hay movimientos sin importe o sin pago/obra.'; END IF;
  IF EXISTS (SELECT 1 FROM _c_mov GROUP BY factura_obra_id, factura_pago_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Hay movimientos repetidos para el mismo pago y la misma obra.'; END IF;
  IF EXISTS (SELECT 1 FROM _c_mov t WHERE NOT EXISTS (SELECT 1 FROM _c_obras o WHERE o.id = t.factura_obra_id)
                                       OR NOT EXISTS (SELECT 1 FROM _c_pagos p WHERE p.id = t.factura_pago_id)) THEN
    RAISE EXCEPTION 'Hay movimientos que no pertenecen a la propuesta.'; END IF;
  SELECT count(*) INTO v_malos FROM _c_pagos p WHERE p.importe <> coalesce((SELECT sum(monto_bruto) FROM _c_mov t WHERE t.factura_pago_id = p.id), 0);
  IF v_malos > 0 THEN RAISE EXCEPTION 'Los movimientos no suman exacto el importe de cada pago.'; END IF;
  SELECT count(*) INTO v_malos FROM _c_obras o WHERE o.importe <> coalesce((SELECT sum(monto_bruto) FROM _c_mov t WHERE t.factura_obra_id = o.id), 0);
  IF v_malos > 0 THEN RAISE EXCEPTION 'Los movimientos no suman exacto el importe de cada obra.'; END IF;

  -- 1) Datos de la factura (solo los campos que Jonatan puede pedir cambiar).
  UPDATE public.facturas SET
    proveedor          = CASE WHEN v_fx ? 'proveedor'          THEN btrim(v_fx ->> 'proveedor')                         ELSE proveedor END,
    numero_factura     = CASE WHEN v_fx ? 'numero_factura'     THEN nullif(btrim(v_fx ->> 'numero_factura'), '')        ELSE numero_factura END,
    importe_total      = v_total,
    periodo            = CASE WHEN v_fx ? 'periodo'            THEN nullif(v_fx ->> 'periodo', '')::date                ELSE periodo END,
    rubro_id           = CASE WHEN v_fx ? 'rubro_id'           THEN nullif(v_fx ->> 'rubro_id', '')::uuid               ELSE rubro_id END,
    fecha_factura      = CASE WHEN v_fx ? 'fecha_factura'      THEN nullif(v_fx ->> 'fecha_factura', '')::date          ELSE fecha_factura END,
    plazo_dias         = CASE WHEN v_fx ? 'plazo_dias'         THEN nullif(v_fx ->> 'plazo_dias', '')::integer          ELSE plazo_dias END,
    plazo_texto        = CASE WHEN v_fx ? 'plazo_texto'        THEN nullif(v_fx ->> 'plazo_texto', '')                  ELSE plazo_texto END,
    fecha_comprometida = CASE WHEN v_fx ? 'fecha_comprometida' THEN nullif(v_fx ->> 'fecha_comprometida', '')::date    ELSE fecha_comprometida END,
    fecha_cashflow     = CASE WHEN v_fx ? 'fecha_cashflow'     THEN nullif(v_fx ->> 'fecha_cashflow', '')::date         ELSE fecha_cashflow END,
    aprobador_obra     = CASE WHEN v_fx ? 'aprobador_obra'     THEN nullif(v_fx ->> 'aprobador_obra', '')               ELSE aprobador_obra END
   WHERE id = f.id;
  SELECT * INTO f FROM public.facturas WHERE id = f.id;

  -- 2) Líneas quitadas: sus movimientos pasan a «no_cumple» y se sueltan de la línea (que se borra).
  UPDATE public.movimientos
     SET estado_proyeccion = CASE WHEN coalesce(estado_proyeccion, '') <> 'no_cumple' THEN 'no_cumple' ELSE estado_proyeccion END,
         factura_obra_id = NULL
   WHERE factura_obra_id IN (SELECT o.id FROM public.factura_obras o WHERE o.factura_id = f.id AND o.id NOT IN (SELECT id FROM _c_obras));
  DELETE FROM public.factura_obras WHERE factura_id = f.id AND id NOT IN (SELECT id FROM _c_obras);
  UPDATE public.movimientos
     SET estado_proyeccion = CASE WHEN coalesce(estado_proyeccion, '') <> 'no_cumple' THEN 'no_cumple' ELSE estado_proyeccion END,
         factura_pago_id = NULL
   WHERE factura_pago_id IN (SELECT p.id FROM public.factura_pagos p WHERE p.factura_id = f.id AND p.id NOT IN (SELECT id FROM _c_pagos));
  DELETE FROM public.factura_pagos WHERE factura_id = f.id AND id NOT IN (SELECT id FROM _c_pagos);

  -- 3) Líneas que siguen (se actualizan) y líneas nuevas (se crean con el id que trae la propuesta).
  UPDATE public.factura_obras o
     SET obra_id = t.obra_id, rubro_id = t.rubro_id, periodo = t.periodo, porcentaje = t.porcentaje, importe = t.importe
    FROM _c_obras t WHERE o.id = t.id AND o.factura_id = f.id;
  INSERT INTO public.factura_obras (id, factura_id, obra_id, rubro_id, periodo, porcentaje, importe)
    SELECT t.id, f.id, t.obra_id, t.rubro_id, t.periodo, t.porcentaje, t.importe FROM _c_obras t
     WHERE NOT EXISTS (SELECT 1 FROM public.factura_obras o WHERE o.id = t.id);
  UPDATE public.factura_pagos p
     SET forma = t.forma, importe = t.importe, fecha_pago = t.fecha_pago, fecha_emision = t.fecha_emision,
         numero_cheque = t.numero_cheque, banco = t.banco
    FROM _c_pagos t WHERE p.id = t.id AND p.factura_id = f.id;
  INSERT INTO public.factura_pagos (id, factura_id, forma, importe, fecha_pago, fecha_emision, numero_cheque, banco)
    SELECT t.id, f.id, t.forma, t.importe, t.fecha_pago, t.fecha_emision, t.numero_cheque, t.banco FROM _c_pagos t
     WHERE NOT EXISTS (SELECT 1 FROM public.factura_pagos p WHERE p.id = t.id);

  -- 4) Movimientos vivos que ya no corresponden a ninguna combinación obra × pago: pasan a «no_cumple».
  UPDATE public.movimientos m SET estado_proyeccion = 'no_cumple'
   WHERE m.factura_id = f.id AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
     AND NOT EXISTS (SELECT 1 FROM _c_mov t WHERE t.factura_obra_id = m.factura_obra_id AND t.factura_pago_id = m.factura_pago_id);

  -- 5) Movimientos que siguen: se actualizan. Si la fecha cambió queda «reprogramado» con la fecha original (como hoy).
  UPDATE public.movimientos m SET
      monto_bruto       = t.monto_bruto,
      periodo           = o.periodo, obra_id = o.obra_id, rubro_id = o.rubro_id,
      proveedor_cliente = f.proveedor, numero_factura = f.numero_factura, fecha_factura = f.fecha_factura,
      forma_pago        = p.forma,
      fecha_pago_original = CASE WHEN m.fecha_pago IS DISTINCT FROM p.fecha_pago
                                 THEN CASE WHEN m.fecha_pago_original = p.fecha_pago THEN NULL ELSE coalesce(m.fecha_pago_original, m.fecha_pago) END
                                 ELSE m.fecha_pago_original END,
      estado_proyeccion = CASE WHEN m.fecha_pago IS DISTINCT FROM p.fecha_pago
                               THEN CASE WHEN m.fecha_pago_original = p.fecha_pago THEN NULL ELSE 'reprogramado' END
                               ELSE m.estado_proyeccion END,
      fecha_pago        = p.fecha_pago
    FROM _c_mov t
    JOIN public.factura_obras o ON o.id = t.factura_obra_id
    JOIN public.factura_pagos p ON p.id = t.factura_pago_id
   WHERE m.factura_id = f.id AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
     AND m.factura_obra_id = t.factura_obra_id AND m.factura_pago_id = t.factura_pago_id;

  -- 6) Combinaciones nuevas: se crean proyectadas.
  INSERT INTO public.movimientos
    (tipo, categoria, estado, periodo, cuenta_id, monto_bruto, created_by, proveedor_cliente, numero_factura, fecha_factura,
     obra_id, rubro_id, concepto, forma_pago, numero_op, fecha_pago, observaciones, factura_id, factura_obra_id, factura_pago_id)
  SELECT 'egreso', 'factura', 'proyectado', o.periodo, v_cuenta, t.monto_bruto, auth.uid(), f.proveedor, f.numero_factura, f.fecha_factura,
         o.obra_id, o.rubro_id, NULL, p.forma, NULL, p.fecha_pago, f.observaciones, f.id, o.id, p.id
    FROM _c_mov t
    JOIN public.factura_obras o ON o.id = t.factura_obra_id
    JOIN public.factura_pagos p ON p.id = t.factura_pago_id
   WHERE NOT EXISTS (SELECT 1 FROM public.movimientos m
                      WHERE m.factura_obra_id = t.factura_obra_id AND m.factura_pago_id = t.factura_pago_id
                        AND coalesce(m.estado_proyeccion, '') <> 'no_cumple');

  SELECT count(*) INTO v_n FROM public.movimientos WHERE factura_id = f.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
  UPDATE public.solicitudes_cambio
     SET estado = 'aceptada', resuelta_por = auth.uid(), resuelta_en = now(), comentario = nullif(btrim(p_comentario), '')
   WHERE id = s.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (f.id, 'cambio_aceptado', jsonb_build_object('solicitud_id', s.id, 'cambios', s.cambios, 'movimientos', v_n, 'comentario', nullif(btrim(p_comentario), '')));
  RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION public.aceptar_anulacion(p_solicitud_id uuid, p_comentario text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.solicitudes_cambio%ROWTYPE;
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para anular facturas.'; END IF;
  SELECT * INTO s FROM public.solicitudes_cambio WHERE id = p_solicitud_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El pedido no existe.'; END IF;
  IF s.estado <> 'pendiente' OR s.tipo <> 'anulacion' THEN RAISE EXCEPTION 'No es un pedido de anulación pendiente.'; END IF;
  UPDATE public.solicitudes_cambio
     SET estado = 'aceptada', resuelta_por = auth.uid(), resuelta_en = now(), comentario = nullif(btrim(p_comentario), '')
   WHERE id = s.id;
  RETURN public.anular_factura(s.factura_id, coalesce(s.motivo, 'Anulación pedida por Jonatan'));
END $$;

CREATE OR REPLACE FUNCTION public.anular_factura(p_factura_id uuid, p_motivo text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.facturas%ROWTYPE; v_n integer;
BEGIN
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para anular facturas.'; END IF;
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
  IF NOT public.puede_cargar_facturas() THEN RAISE EXCEPTION 'No tenés permiso para aprobar notas.'; END IF;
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

REVOKE ALL ON FUNCTION
  public.aprobar_factura(uuid, uuid, jsonb), public.aceptar_cambio(uuid, jsonb, text), public.aceptar_anulacion(uuid, text),
  public.anular_factura(uuid, text), public.aprobar_nota(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.aprobar_factura(uuid, uuid, jsonb), public.aceptar_cambio(uuid, jsonb, text), public.aceptar_anulacion(uuid, text),
  public.anular_factura(uuid, text), public.aprobar_nota(uuid, uuid)
  TO authenticated;

-- Control: las 5 funciones existen y aceptan al rol facturas (prosrc ya no pide es_santiago).
SELECT proname, (prosrc LIKE '%es_santiago()%') AS sigue_pidiendo_santiago
  FROM pg_proc WHERE proname IN ('aprobar_factura', 'aceptar_cambio', 'aceptar_anulacion', 'anular_factura', 'aprobar_nota') ORDER BY proname;
