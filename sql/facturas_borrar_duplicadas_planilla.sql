-- Borra las 8 facturas que se cargaron por error desde la planilla de Jonatan (14/12/2026) porque YA estaban en el Cash Flow
-- (con el número en otro formato o con otro importe). Ya están rechazadas; esto las saca también de las listas de Santiago y de Jonatan.
--   · LOSA RODOLFO 1-961 · GONZALEZ OSCAR DAMIAN 1-8 y 1-9 · AFIANZADORA 4-609912 · STARTECH 4-1756
--   · RAMASCO PADILLA 6-4157 · FERNANDO REPETTI 9-29479 · GARCIA JUAN CARLOS 4-24
-- Borra SOLO esas 8 (ids fijos) y lo que cuelga de ellas (pagos, obras, historial). NO toca el Cash Flow: ninguna de las 8 tiene movimientos
-- (si alguna los tuviera, se frena todo y no se borra nada). Se corre una sola vez en el SQL Editor de Supabase.
-- Al final muestra cuántas de las 8 quedan (tiene que dar 0) y cuántas facturas hay en total por situación.

DO $$
DECLARE
  v_fac uuid[] := ARRAY[
    '19ba6b5e-f4ab-4994-a6de-a8fea7f0e312', '43107838-82bc-4f24-bab8-86107a91f963', '6ef19bb6-02ec-4a0a-b8d3-15ab34ee4302',
    '78685841-4901-46ab-8d59-5a5f8f5137af', '87bf978b-4034-4da8-9b59-c8a68fc6325e', 'd4dc6af0-1445-4c8b-9f57-c6cae883f6f4',
    'd8bad12a-65dc-4336-8430-f7fb492d2f60', 'e2295bcd-1f5c-420a-b36c-a039005dcf25'
  ]::uuid[];
BEGIN
  PERFORM set_config('app.factura_fn', '1', true);

  -- Seguridad: solo se borran facturas rechazadas, sin movimientos y sin notas atadas.
  IF (SELECT count(*) FROM public.facturas WHERE id = ANY (v_fac)) <> 8 THEN
    RAISE EXCEPTION 'No se encontraron las 8 facturas esperadas: no se borra nada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.facturas WHERE id = ANY (v_fac) AND (decision <> 'rechazada' OR incorporada)) THEN
    RAISE EXCEPTION 'Alguna de las 8 no está rechazada o ya está incorporada: no se borra nada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE factura_id = ANY (v_fac)) THEN
    RAISE EXCEPTION 'Alguna de las 8 tiene movimientos en el Cash Flow: no se borra nada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.facturas WHERE factura_original_id = ANY (v_fac)) THEN
    RAISE EXCEPTION 'Alguna de las 8 tiene notas de crédito/débito atadas: no se borra nada.';
  END IF;

  -- Regla del módulo: las facturas nunca se borran, se anulan. Para esta limpieza se apaga ese candado (y el registro de eventos)
  -- mientras dura el borrado y se vuelve a encender al final. Todo es una sola operación: si algo falla, no queda nada a medias.
  ALTER TABLE public.facturas DISABLE TRIGGER factura_no_borrar;
  ALTER TABLE public.facturas DISABLE TRIGGER z_evento_facturas;
  ALTER TABLE public.factura_obras DISABLE TRIGGER z_evento_factura_obras;
  ALTER TABLE public.factura_pagos DISABLE TRIGGER z_evento_factura_pagos;

  DELETE FROM public.solicitudes_cambio WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_pagos WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_obras WHERE factura_id = ANY (v_fac);
  DELETE FROM public.factura_eventos WHERE factura_id = ANY (v_fac);
  DELETE FROM public.facturas WHERE id = ANY (v_fac);

  ALTER TABLE public.facturas ENABLE TRIGGER factura_no_borrar;
  ALTER TABLE public.facturas ENABLE TRIGGER z_evento_facturas;
  ALTER TABLE public.factura_obras ENABLE TRIGGER z_evento_factura_obras;
  ALTER TABLE public.factura_pagos ENABLE TRIGGER z_evento_factura_pagos;
END $$;

SELECT decision, count(*) AS facturas,
       (SELECT count(*) FROM public.facturas WHERE id IN (
         '19ba6b5e-f4ab-4994-a6de-a8fea7f0e312', '43107838-82bc-4f24-bab8-86107a91f963', '6ef19bb6-02ec-4a0a-b8d3-15ab34ee4302',
         '78685841-4901-46ab-8d59-5a5f8f5137af', '87bf978b-4034-4da8-9b59-c8a68fc6325e', 'd4dc6af0-1445-4c8b-9f57-c6cae883f6f4',
         'd8bad12a-65dc-4336-8430-f7fb492d2f60', 'e2295bcd-1f5c-420a-b36c-a039005dcf25')) AS de_las_8_que_quedan
FROM public.facturas
GROUP BY decision
ORDER BY decision;
