-- Limpieza de las facturas de PRUEBA del módulo «Facturas a Pagar» (11/12/2026).
-- Borra SOLO estas 6 facturas (ids fijos) y lo que cuelga de ellas: notas, 2 movimientos de prueba ($10 y $2, ya en «no se cumple»),
-- pedidos de cambio, pagos, obras e historial.
--   · 3 facturas «PRUEBA BORRAR» (9999-00000001, 9999-00000002, 9999-00000003) y sus 2 notas de crédito (NC-9999-1, NC-9999-2)
--   · la factura «Destin» nº 44 por $100.000.000.000 (la prueba de Jonatan; su movimiento ya no está en el Cash Flow)
-- NO toca ninguna otra factura, ni los movimientos reales de Destin de septiembre/octubre (esos no están ligados a ninguna factura del módulo).
-- Se corre una sola vez en el SQL Editor de Supabase. Al final muestra cuántas facturas quedan (tiene que dar 0 de las 6).

DO $$
DECLARE
  v_fac uuid[] := ARRAY[
    '0dc7ba76-363c-47cc-9f19-6f427ea02087', '9206900d-b690-4288-8ac4-5e8d658cbb95', '36174898-2df8-482d-b443-878af0390695',
    '5c0745c3-4f59-42da-b185-4b23364206b7', '043e8962-aaaf-4cba-9df0-5c55b381f361', 'f931aacf-8ba2-4113-a3dc-afd6776c9d23'
  ]::uuid[];
BEGIN
  -- Las funciones del módulo se saltean los candados con esta marca; la limpieza también.
  PERFORM set_config('app.factura_fn', '1', true);

  -- Regla del módulo: las facturas nunca se borran, se anulan. Para esta limpieza única se apaga ese candado (y el registro de eventos)
  -- mientras dura el borrado, y se vuelve a encender al final. Todo es una sola operación: si algo falla, no queda nada a medias.
  ALTER TABLE public.facturas DISABLE TRIGGER factura_no_borrar;
  ALTER TABLE public.facturas DISABLE TRIGGER z_evento_facturas;
  ALTER TABLE public.factura_obras DISABLE TRIGGER z_evento_factura_obras;
  ALTER TABLE public.factura_pagos DISABLE TRIGGER z_evento_factura_pagos;

  -- Seguridad: si alguna de las 6 tiene un movimiento que NO esté en «no se cumple», se frena todo.
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE factura_id = ANY (v_fac) AND coalesce(estado_proyeccion, '') <> 'no_cumple') THEN
    RAISE EXCEPTION 'Alguna factura de prueba tiene movimientos vivos en el Cash Flow: no se borra nada.';
  END IF;

  DELETE FROM public.notas WHERE movimiento_id IN (SELECT id FROM public.movimientos WHERE factura_id = ANY (v_fac));
  DELETE FROM public.notas WHERE factura_nota_id = ANY (v_fac);
  DELETE FROM public.movimientos WHERE factura_id = ANY (v_fac);
  DELETE FROM public.solicitudes_cambio WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_pagos WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_obras WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_eventos WHERE factura_id = ANY (v_fac);
  DELETE FROM public.facturas WHERE id = ANY (v_fac) AND tipo IN ('NC', 'ND');
  DELETE FROM public.facturas WHERE id = ANY (v_fac);

  ALTER TABLE public.facturas ENABLE TRIGGER factura_no_borrar;
  ALTER TABLE public.facturas ENABLE TRIGGER z_evento_facturas;
  ALTER TABLE public.factura_obras ENABLE TRIGGER z_evento_factura_obras;
  ALTER TABLE public.factura_pagos ENABLE TRIGGER z_evento_factura_pagos;
END $$;

SELECT count(*) AS facturas_de_prueba_que_quedan FROM public.facturas
 WHERE id IN ('0dc7ba76-363c-47cc-9f19-6f427ea02087', '9206900d-b690-4288-8ac4-5e8d658cbb95', '36174898-2df8-482d-b443-878af0390695',
              '5c0745c3-4f59-42da-b185-4b23364206b7', '043e8962-aaaf-4cba-9df0-5c55b381f361', 'f931aacf-8ba2-4113-a3dc-afd6776c9d23');
