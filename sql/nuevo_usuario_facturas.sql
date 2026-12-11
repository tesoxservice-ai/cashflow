-- Alta del perfil de Jonatan para el módulo «Facturas a Pagar» (rol «facturas»).
--
-- PASO 1 (ya hecho): crear el usuario en Supabase > Authentication > Users.
-- PASO 2: revisá el nombre y el apellido de abajo (el email ya está) y corré este script en el SQL Editor.
--   Crea la fila en la tabla "usuarios" con rol 'facturas'.
--   Es seguro correrlo dos veces: si el perfil ya existe, no lo toca.
--   Requiere haber corrido antes sql/facturas_etapa1.sql (que habilita el rol «facturas»).

DO $$
DECLARE
  v_email    text := 'jluchetti@psdata.com.ar';   -- el mismo email del paso 1
  v_nombre   text := 'Jonatan';                    -- revisalo
  v_apellido text := 'Luchetti';                   -- revisalo
  v_id       uuid;
BEGIN
  SELECT id INTO v_id FROM auth.users WHERE lower(email) = lower(v_email);
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No existe un usuario de Auth con el email %. Crealo primero (paso 1).', v_email;
  END IF;

  IF EXISTS (SELECT 1 FROM public.usuarios WHERE id = v_id) THEN
    RAISE NOTICE 'El usuario % ya tiene perfil, no se modificó nada.', v_email;
  ELSE
    INSERT INTO public.usuarios (id, nombre, apellido, rol)
    VALUES (v_id, v_nombre, v_apellido, 'facturas');
    RAISE NOTICE 'Perfil de Facturas creado para %.', v_email;
  END IF;
END $$;

-- Verificación: lista los usuarios con rol facturas
SELECT u.nombre, u.apellido, u.rol, a.email
FROM public.usuarios u
JOIN auth.users a ON a.id = u.id
WHERE u.rol = 'facturas'
ORDER BY u.apellido;
