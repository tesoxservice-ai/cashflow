-- Módulo «Facturas a Pagar» — ETAPA 1: base técnica (ver docs/propuesta-facturas-a-pagar.md).
--
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp), no en otro.
-- Es seguro correrlo más de una vez. NO modifica ni borra ningún dato existente:
--   · crea tablas nuevas (facturas, factura_obras, factura_pagos, factura_eventos, solicitudes_cambio),
--   · agrega 3 columnas OPCIONALES a movimientos (factura_id, factura_obra_id, factura_pago_id) y un índice único,
--   · habilita el rol «facturas» en la tabla usuarios,
--   · crea las funciones de aprobación (solo Santiago).
-- El Cash Flow, Operaciones y Directorio siguen funcionando exactamente igual: las columnas nuevas quedan vacías
-- hasta que se apruebe una factura nueva.
--
-- Quién puede qué (se aplica acá, en la base, no solo en pantalla):
--   * Santiago Verdinelli (sverdinelli@psdata.com.ar): ve todo, aprueba / devuelve / rechaza / anula.
--     Es el ÚNICO que puede escribir en movimientos a través de una factura.
--   * Rol «facturas» (Jonatan): crea y edita facturas, obras y pagos mientras NO estén incorporadas; no toca movimientos.
--   * Una factura ya incorporada al Cash Flow queda bloqueada: sus datos financieros no se pueden cambiar directo.
--   * factura_eventos (la línea de tiempo) solo se escribe automáticamente y NO se puede editar ni borrar.
--   * Nadie puede borrar facturas (se anulan).

-- ── 0. Funciones de ayuda ───────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.es_santiago() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'sverdinelli@psdata.com.ar'
$$;

CREATE OR REPLACE FUNCTION public.rol_usuario() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.rol::text FROM public.usuarios u WHERE u.id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.puede_cargar_facturas() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT public.es_santiago() OR public.rol_usuario() = 'facturas'
$$;

-- ── 1. Rol «facturas» en usuarios ───────────────────────────────────────────────────────────────
-- Si la columna rol es un tipo enumerado se le agrega el valor; si tiene una restricción CHECK, se la ajusta.

DO $$
DECLARE
  v_tipo text; v_udt text; c record;
BEGIN
  SELECT data_type, udt_name INTO v_tipo, v_udt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'usuarios' AND column_name = 'rol';

  IF v_tipo = 'USER-DEFINED' THEN
    EXECUTE format('ALTER TYPE public.%I ADD VALUE IF NOT EXISTS %L', v_udt, 'facturas');
    RAISE NOTICE 'Rol facturas agregado al tipo %.', v_udt;
  ELSE
    FOR c IN
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
      WHERE conrelid = 'public.usuarios'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%rol%'
    LOOP
      IF c.def NOT ILIKE '%facturas%' THEN
        EXECUTE format('ALTER TABLE public.usuarios DROP CONSTRAINT %I', c.conname);
        EXECUTE format('ALTER TABLE public.usuarios ADD CONSTRAINT %I %s', c.conname,
                       replace(c.def, 'ARRAY[', 'ARRAY[''facturas''::text, '));
        RAISE NOTICE 'Restricción % ajustada para aceptar el rol facturas.', c.conname;
      END IF;
    END LOOP;
  END IF;
END $$;

-- ── 2. Tablas ───────────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.facturas (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo               text        NOT NULL DEFAULT 'FC' CHECK (tipo IN ('FC', 'NC', 'ND', 'OP')),
  proveedor          text        NOT NULL CHECK (length(btrim(proveedor)) > 0),
  numero_factura     text,
  factura_original_id uuid       REFERENCES public.facturas(id),        -- para NC / ND: a qué factura corresponde
  rubro_id           uuid        REFERENCES public.rubros(id),
  periodo            date,                                               -- período facturado (primer día del mes)
  fecha_factura      date,
  importe_total      numeric(18,2) NOT NULL CHECK (importe_total > 0),
  plazo_dias         integer,
  plazo_texto        text,                                               -- «pari passu» / «a cobro» (sin número de días)
  fecha_comprometida date,                                               -- libres para Jonatan (sin reglas cruzadas)
  fecha_cashflow     date,
  aprobador_obra     text,                                               -- dato informativo (Furini / Enrique / Peralta)
  estado_jonatan     text        NOT NULL DEFAULT 'Pendiente'
                     CHECK (estado_jonatan IN ('Pendiente', 'Pre Aprobada', 'Aprobada', 'OP DIRECTA', 'Desaprobada', 'Sin obra', 'Sin cargar')),
  decision           text        NOT NULL DEFAULT 'sin_solicitud'
                     CHECK (decision IN ('sin_solicitud', 'pendiente_santiago', 'incorporada', 'devuelta', 'rechazada', 'anulada')),
  incorporada        boolean     NOT NULL DEFAULT false,                 -- TIENE movimientos en el Cash Flow (dato explícito)
  decision_por       uuid,
  decision_en        timestamptz,
  decision_comentario text,
  estado_pago        text        NOT NULL DEFAULT 'programada' CHECK (estado_pago IN ('programada', 'parcial', 'pagada')),
  observaciones      text,
  ingreso_por        uuid        DEFAULT auth.uid(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- Mismo proveedor + mismo número + mismo tipo: una sola factura viva (las anuladas / rechazadas no cuentan).
CREATE UNIQUE INDEX IF NOT EXISTS facturas_proveedor_numero_unico
  ON public.facturas (lower(btrim(proveedor)), btrim(numero_factura), tipo)
  WHERE numero_factura IS NOT NULL AND btrim(numero_factura) <> '' AND decision NOT IN ('anulada', 'rechazada');
CREATE INDEX IF NOT EXISTS facturas_decision_idx ON public.facturas (decision);

CREATE TABLE IF NOT EXISTS public.factura_obras (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id  uuid NOT NULL REFERENCES public.facturas(id),
  obra_id     uuid NOT NULL REFERENCES public.obras(id),
  rubro_id    uuid NOT NULL REFERENCES public.rubros(id),
  periodo     date NOT NULL,
  porcentaje  numeric(9,6),                                  -- informativo: el importe manda
  importe     numeric(18,2) NOT NULL CHECK (importe > 0)
);
CREATE INDEX IF NOT EXISTS factura_obras_factura_idx ON public.factura_obras (factura_id);

CREATE TABLE IF NOT EXISTS public.factura_pagos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id     uuid NOT NULL REFERENCES public.facturas(id),
  forma          text NOT NULL CHECK (forma IN ('transferencia', 'echeq', 'debito_automatico')),
  importe        numeric(18,2) NOT NULL CHECK (importe > 0),
  fecha_pago     date NOT NULL,
  fecha_emision  date,                                       -- cheques
  numero_cheque  text,
  banco          text,
  estado         text NOT NULL DEFAULT 'programado' CHECK (estado IN ('programado', 'pagado'))
);
CREATE INDEX IF NOT EXISTS factura_pagos_factura_idx ON public.factura_pagos (factura_id);

-- Línea de tiempo: quién, cuándo, qué, antes y después. Solo se escribe desde triggers y funciones.
CREATE TABLE IF NOT EXISTS public.factura_eventos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  factura_id    uuid        NOT NULL,                        -- sin FK a propósito: la historia no depende de la fila
  creado_en     timestamptz NOT NULL DEFAULT now(),
  usuario_id    uuid        DEFAULT auth.uid(),
  usuario_email text        DEFAULT (auth.jwt() ->> 'email'),
  tipo          text        NOT NULL,
  detalle       jsonb
);
CREATE INDEX IF NOT EXISTS factura_eventos_factura_idx ON public.factura_eventos (factura_id, creado_en);

CREATE TABLE IF NOT EXISTS public.solicitudes_cambio (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id    uuid NOT NULL REFERENCES public.facturas(id),
  cambios       jsonb NOT NULL,                              -- [{campo, antes, despues}]
  motivo        text,
  estado        text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aceptada', 'rechazada')),
  pedida_por    uuid DEFAULT auth.uid(),
  pedida_en     timestamptz NOT NULL DEFAULT now(),
  resuelta_por  uuid,
  resuelta_en   timestamptz,
  comentario    text
);
CREATE INDEX IF NOT EXISTS solicitudes_cambio_factura_idx ON public.solicitudes_cambio (factura_id, estado);

-- ── 3. Cash Flow: columnas opcionales que vinculan cada movimiento con su factura ───────────────

ALTER TABLE public.movimientos
  ADD COLUMN IF NOT EXISTS factura_id        uuid REFERENCES public.facturas(id),
  ADD COLUMN IF NOT EXISTS factura_obra_id   uuid REFERENCES public.factura_obras(id),
  ADD COLUMN IF NOT EXISTS factura_pago_id   uuid REFERENCES public.factura_pagos(id);

-- Un mismo (pago × línea de obra) no puede generar dos movimientos vivos: protege contra aprobar dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS movimientos_factura_unico
  ON public.movimientos (factura_pago_id, factura_obra_id)
  WHERE factura_pago_id IS NOT NULL AND factura_obra_id IS NOT NULL
    AND coalesce(estado_proyeccion, '') <> 'no_cumple';
CREATE INDEX IF NOT EXISTS movimientos_factura_idx ON public.movimientos (factura_id) WHERE factura_id IS NOT NULL;

-- ── 4. Candados y automatismos (triggers) ───────────────────────────────────────────────────────
-- La bandera app.factura_fn la prende solo una función de aprobación (más abajo) durante su transacción.

CREATE OR REPLACE FUNCTION public.factura_en_funcion() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.factura_fn', true), '') = '1' $$;

-- 4a. Línea de tiempo: cada alta / cambio / baja queda con foto anterior y nueva.
CREATE OR REPLACE FUNCTION public.factura_registrar_evento() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_factura uuid;
BEGIN
  IF TG_TABLE_NAME = 'facturas' THEN
    v_factura := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  ELSE
    v_factura := CASE WHEN TG_OP = 'DELETE' THEN OLD.factura_id ELSE NEW.factura_id END;
  END IF;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (v_factura, TG_TABLE_NAME || '.' || lower(TG_OP),
          jsonb_build_object('antes', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
                             'despues', CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END));
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS z_evento_facturas ON public.facturas;
CREATE TRIGGER z_evento_facturas AFTER INSERT OR UPDATE OR DELETE ON public.facturas
  FOR EACH ROW EXECUTE FUNCTION public.factura_registrar_evento();
DROP TRIGGER IF EXISTS z_evento_factura_obras ON public.factura_obras;
CREATE TRIGGER z_evento_factura_obras AFTER INSERT OR UPDATE OR DELETE ON public.factura_obras
  FOR EACH ROW EXECUTE FUNCTION public.factura_registrar_evento();
DROP TRIGGER IF EXISTS z_evento_factura_pagos ON public.factura_pagos;
CREATE TRIGGER z_evento_factura_pagos AFTER INSERT OR UPDATE OR DELETE ON public.factura_pagos
  FOR EACH ROW EXECUTE FUNCTION public.factura_registrar_evento();

-- 4b. Guardia de facturas: la decisión y la marca «incorporada» solo las mueven las funciones de Santiago,
--     y una factura incorporada no admite cambios financieros directos.
CREATE OR REPLACE FUNCTION public.a_factura_guardia() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF public.factura_en_funcion() THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.decision := 'sin_solicitud'; NEW.incorporada := false;
    NEW.decision_por := NULL; NEW.decision_en := NULL; NEW.decision_comentario := NULL;
    NEW.ingreso_por := coalesce(NEW.ingreso_por, auth.uid());
    RETURN NEW;
  END IF;

  -- UPDATE
  IF (NEW.decision, NEW.incorporada, NEW.decision_por, NEW.decision_en, NEW.decision_comentario)
     IS DISTINCT FROM (OLD.decision, OLD.incorporada, OLD.decision_por, OLD.decision_en, OLD.decision_comentario)
  THEN
    -- La única excepción es el automatismo de abajo (b_factura_estado), que corre después de este trigger;
    -- por eso acá se vuelve a los valores viejos y se deja que él decida.
    NEW.decision := OLD.decision; NEW.incorporada := OLD.incorporada;
    NEW.decision_por := OLD.decision_por; NEW.decision_en := OLD.decision_en; NEW.decision_comentario := OLD.decision_comentario;
  END IF;

  IF OLD.incorporada AND (
       NEW.importe_total, NEW.periodo, NEW.rubro_id, NEW.fecha_comprometida, NEW.fecha_cashflow, NEW.tipo, NEW.proveedor, NEW.numero_factura
     ) IS DISTINCT FROM (
       OLD.importe_total, OLD.periodo, OLD.rubro_id, OLD.fecha_comprometida, OLD.fecha_cashflow, OLD.tipo, OLD.proveedor, OLD.numero_factura
     )
  THEN
    RAISE EXCEPTION 'La factura ya está incorporada al Cash Flow: los datos financieros no se pueden cambiar directo. Hay que pedir el cambio.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- 4c. Solicitud automática (sección 4.2 de la propuesta): según el estado de Jonatan, la factura pasa a la bandeja
--     de Santiago («pendiente_santiago») o se retira de ella. Una factura ya incorporada NUNCA vuelve a la bandeja.
CREATE OR REPLACE FUNCTION public.b_factura_estado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_dispara boolean; v_nueva text; v_accion text := 'nada'; v_reenvio boolean := false;
BEGIN
  IF public.factura_en_funcion() THEN RETURN NEW; END IF;
  -- (Regla vigente desde el 14/12/2026: «Pendiente» también dispara; ver sql/facturas_pendiente_dispara.sql.)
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

DROP TRIGGER IF EXISTS a_factura_guardia ON public.facturas;
CREATE TRIGGER a_factura_guardia BEFORE INSERT OR UPDATE ON public.facturas
  FOR EACH ROW EXECUTE FUNCTION public.a_factura_guardia();
DROP TRIGGER IF EXISTS b_factura_estado ON public.facturas;
CREATE TRIGGER b_factura_estado BEFORE INSERT OR UPDATE ON public.facturas
  FOR EACH ROW EXECUTE FUNCTION public.b_factura_estado();

-- Facturas nunca se borran (se anulan).
CREATE OR REPLACE FUNCTION public.factura_no_borrar() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Las facturas no se borran: se anulan.'; END $$;
DROP TRIGGER IF EXISTS factura_no_borrar ON public.facturas;
CREATE TRIGGER factura_no_borrar BEFORE DELETE ON public.facturas
  FOR EACH ROW EXECUTE FUNCTION public.factura_no_borrar();

-- 4d. Obras y pagos de una factura incorporada: bloqueados (solo las funciones pueden tocarlos).
CREATE OR REPLACE FUNCTION public.factura_hijos_candado() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_factura uuid; v_inc boolean;
BEGIN
  IF public.factura_en_funcion() THEN RETURN coalesce(NEW, OLD); END IF;
  v_factura := CASE WHEN TG_OP = 'DELETE' THEN OLD.factura_id ELSE NEW.factura_id END;
  SELECT incorporada INTO v_inc FROM public.facturas WHERE id = v_factura;
  IF coalesce(v_inc, false) THEN
    RAISE EXCEPTION 'La factura ya está incorporada al Cash Flow: sus obras y pagos no se pueden cambiar directo. Hay que pedir el cambio.';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS factura_obras_candado ON public.factura_obras;
CREATE TRIGGER factura_obras_candado BEFORE INSERT OR UPDATE OR DELETE ON public.factura_obras
  FOR EACH ROW EXECUTE FUNCTION public.factura_hijos_candado();
DROP TRIGGER IF EXISTS factura_pagos_candado ON public.factura_pagos;
CREATE TRIGGER factura_pagos_candado BEFORE INSERT OR UPDATE OR DELETE ON public.factura_pagos
  FOR EACH ROW EXECUTE FUNCTION public.factura_hijos_candado();

-- ── 5. Permisos de tabla y políticas (RLS) ──────────────────────────────────────────────────────

ALTER TABLE public.facturas            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factura_obras       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factura_pagos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factura_eventos     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes_cambio  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.facturas, public.factura_obras, public.factura_pagos, public.factura_eventos, public.solicitudes_cambio
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.facturas TO authenticated;                 -- sin DELETE
GRANT SELECT, INSERT, UPDATE, DELETE ON public.factura_obras, public.factura_pagos TO authenticated;
GRANT SELECT ON public.factura_eventos TO authenticated;                          -- solo lectura
GRANT SELECT, INSERT, UPDATE ON public.solicitudes_cambio TO authenticated;

DROP POLICY IF EXISTS facturas_select ON public.facturas;
DROP POLICY IF EXISTS facturas_insert ON public.facturas;
DROP POLICY IF EXISTS facturas_update ON public.facturas;
CREATE POLICY facturas_select ON public.facturas FOR SELECT TO authenticated USING (public.puede_cargar_facturas());
CREATE POLICY facturas_insert ON public.facturas FOR INSERT TO authenticated WITH CHECK (public.puede_cargar_facturas());
CREATE POLICY facturas_update ON public.facturas FOR UPDATE TO authenticated
  USING (public.puede_cargar_facturas()) WITH CHECK (public.puede_cargar_facturas());

DROP POLICY IF EXISTS factura_obras_all ON public.factura_obras;
CREATE POLICY factura_obras_all ON public.factura_obras FOR ALL TO authenticated
  USING (public.puede_cargar_facturas()) WITH CHECK (public.puede_cargar_facturas());
DROP POLICY IF EXISTS factura_pagos_all ON public.factura_pagos;
CREATE POLICY factura_pagos_all ON public.factura_pagos FOR ALL TO authenticated
  USING (public.puede_cargar_facturas()) WITH CHECK (public.puede_cargar_facturas());

DROP POLICY IF EXISTS factura_eventos_select ON public.factura_eventos;
CREATE POLICY factura_eventos_select ON public.factura_eventos FOR SELECT TO authenticated USING (public.puede_cargar_facturas());

-- Pedidos de cambio: Jonatan los crea (siempre «pendiente»); solo Santiago los resuelve.
DROP POLICY IF EXISTS solicitudes_cambio_select ON public.solicitudes_cambio;
DROP POLICY IF EXISTS solicitudes_cambio_insert ON public.solicitudes_cambio;
DROP POLICY IF EXISTS solicitudes_cambio_update ON public.solicitudes_cambio;
CREATE POLICY solicitudes_cambio_select ON public.solicitudes_cambio FOR SELECT TO authenticated USING (public.puede_cargar_facturas());
CREATE POLICY solicitudes_cambio_insert ON public.solicitudes_cambio FOR INSERT TO authenticated
  WITH CHECK (public.puede_cargar_facturas() AND estado = 'pendiente');
CREATE POLICY solicitudes_cambio_update ON public.solicitudes_cambio FOR UPDATE TO authenticated
  USING (public.es_santiago()) WITH CHECK (public.es_santiago());

-- ── 6. Funciones de decisión (solo Santiago) ────────────────────────────────────────────────────

-- Aprobar: crea los movimientos proyectados de la factura en UNA sola transacción (todo o nada).
-- p_movimientos: [{ "factura_obra_id": ..., "factura_pago_id": ..., "monto_bruto": ... }] calculado en la app
-- (src/lib/facturasNegocio.js). La base NO se fía: revisa que cada pago y cada línea de obra sumen exacto,
-- y toma el resto de los datos (proveedor, obra, rubro, período, forma, fecha) de la propia factura.
CREATE OR REPLACE FUNCTION public.aprobar_factura(p_factura_id uuid, p_cuenta_id uuid, p_movimientos jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f public.facturas%ROWTYPE;
  v_n integer;
  v_malos integer;
BEGIN
  IF NOT public.es_santiago() THEN RAISE EXCEPTION 'Solo Santiago Verdinelli puede aprobar facturas.'; END IF;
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

-- Devolver (a Jonatan, con comentario) o rechazar: solo una factura que está esperando tu decisión.
CREATE OR REPLACE FUNCTION public.resolver_factura(p_factura_id uuid, p_decision text, p_comentario text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.facturas%ROWTYPE;
BEGIN
  IF NOT public.es_santiago() THEN RAISE EXCEPTION 'Solo Santiago Verdinelli puede resolver facturas.'; END IF;
  IF p_decision NOT IN ('devuelta', 'rechazada') THEN RAISE EXCEPTION 'Decisión no válida: %.', p_decision; END IF;
  PERFORM set_config('app.factura_fn', '1', true);
  SELECT * INTO f FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.'; END IF;
  IF f.decision <> 'pendiente_santiago' THEN RAISE EXCEPTION 'La factura no está esperando tu decisión (estado: %).', f.decision; END IF;
  UPDATE public.facturas SET decision = p_decision, decision_por = auth.uid(), decision_en = now(), decision_comentario = p_comentario
   WHERE id = f.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (f.id, p_decision, jsonb_build_object('comentario', p_comentario));
END $$;

-- Anular una factura incorporada: reversión controlada. Los movimientos pasan a «no_cumple» (nunca se borran).
-- No se puede si alguno ya se pagó (ejecutado): ahí hay que resolverlo a mano.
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
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE factura_id = f.id AND estado = 'ejecutado' AND coalesce(estado_proyeccion, '') <> 'no_cumple') THEN
    RAISE EXCEPTION 'La factura tiene pagos ya ejecutados: no se puede anular desde acá.';
  END IF;
  UPDATE public.movimientos SET estado_proyeccion = 'no_cumple'
   WHERE factura_id = f.id AND coalesce(estado_proyeccion, '') <> 'no_cumple';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.facturas
     SET incorporada = false, decision = 'anulada', decision_por = auth.uid(), decision_en = now(), decision_comentario = p_motivo
   WHERE id = f.id;
  INSERT INTO public.factura_eventos (factura_id, tipo, detalle)
  VALUES (f.id, 'anulada', jsonb_build_object('motivo', p_motivo, 'movimientos_revertidos', v_n));
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.aprobar_factura(uuid, uuid, jsonb), public.resolver_factura(uuid, text, text), public.anular_factura(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_factura(uuid, uuid, jsonb), public.resolver_factura(uuid, text, text), public.anular_factura(uuid, text)
  TO authenticated;

-- ── 7. Verificación ─────────────────────────────────────────────────────────────────────────────
-- (a) Políticas de movimientos: ninguna debería dejar escribir al rol «facturas». Si aparece alguna con
--     condición abierta (por ejemplo "true"), avisame y la ajustamos.
SELECT policyname, cmd, roles, qual AS condicion_using, with_check AS condicion_with_check
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'movimientos' ORDER BY cmd, policyname;

-- (b) Lo nuevo quedó creado.
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN ('facturas', 'factura_obras', 'factura_pagos', 'factura_eventos', 'solicitudes_cambio')
ORDER BY table_name;
