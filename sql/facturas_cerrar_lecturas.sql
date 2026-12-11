-- Cierra lo que el rol «facturas» (Jonatan) NO debe ver: ventas proyectadas, retenciones y la lista de usuarios.
--
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp). Es seguro correrlo más de una vez.
--
-- Qué se encontró (probado con el usuario de Jonatan el 9/12/2026): estas tablas las puede leer CUALQUIER usuario
-- con sesión, no solo su rol:
--   ventas_proyectadas (236 filas), retenciones_config (2), retenciones_saldos (6) y usuarios (nombre y rol de todos).
-- Qué hace este script: agrega una política «restrictiva» que le saca la lectura SOLO al rol «facturas».
--   · Las políticas restrictivas se suman a las que ya existen: no se cambia ni se borra ninguna.
--   · Finanzas, Operaciones y Directorio siguen viendo exactamente lo mismo que hoy.
--   · En usuarios, Jonatan sigue viendo su propia fila (la app la necesita para saber su rol).

DROP POLICY IF EXISTS facturas_sin_lectura ON public.ventas_proyectadas;
CREATE POLICY facturas_sin_lectura ON public.ventas_proyectadas AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.rol_usuario() IS DISTINCT FROM 'facturas');

DROP POLICY IF EXISTS facturas_sin_lectura ON public.retenciones_config;
CREATE POLICY facturas_sin_lectura ON public.retenciones_config AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.rol_usuario() IS DISTINCT FROM 'facturas');

DROP POLICY IF EXISTS facturas_sin_lectura ON public.retenciones_saldos;
CREATE POLICY facturas_sin_lectura ON public.retenciones_saldos AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.rol_usuario() IS DISTINCT FROM 'facturas');

DROP POLICY IF EXISTS facturas_solo_su_fila ON public.usuarios;
CREATE POLICY facturas_solo_su_fila ON public.usuarios AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.rol_usuario() IS DISTINCT FROM 'facturas' OR id = auth.uid());

-- Verificación: las 4 políticas quedaron creadas.
SELECT tablename, policyname, permissive, cmd FROM pg_policies
WHERE schemaname = 'public' AND policyname IN ('facturas_sin_lectura', 'facturas_solo_su_fila')
ORDER BY tablename;
