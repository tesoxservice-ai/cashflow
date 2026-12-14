-- Carga de las retenciones a favor al 14/12/2026 (sale de las DDJJ presentadas, no del sistema contable).
-- Correr en el SQL Editor del proyecto de la app (wfiunzglndquuygenepp). Es seguro correrlo más de una vez: pisa los mismos datos.
--
-- IVA:        la DDJJ de noviembre 2026 (F.2051, original, presentada el 14/12) gastó todo el saldo de libre disponibilidad de octubre (78.932.124,53):
--             a favor = 0 y queda a pagar 72.242.836,43 (saldo técnico 151.617.773,17 - 78.932.124,53 - retenciones/percepciones nov 442.812,21).
--             El contador usa al pagar los 2 LEC (créditos fiscales, 40.101.614,54): se paga 32.141.221,89 en efectivo.
-- IIBB:       saldo a favor de la DDJJ CM03 de noviembre 2026, Rectificativa 2 (presentada el 11/12): total 98.317.276,34.
--             Santa Fe 73.110.813,94 + CABA 24.443.884,49 + Buenos Aires 60.939,19 + otras provincias 701.638,72.
-- Ganancias:  retenciones y percepciones de 2026 informadas en ARCA (Mis Retenciones, 01/01 al 14/12/2026), aún sin usar (se usan en la DDJJ anual 2026).

INSERT INTO public.retenciones_saldos (clave, monto, fecha, nota) VALUES
  ('saldo:iva',        0,            '2026-12-14', 'IVA: DDJJ nov-2026 usó todo el saldo a favor'),
  ('pagar:iva',        32141221.89,  '2026-12-14', 'IVA a pagar nov-2026: 72.242.836,43 menos 40.101.614,54 de LEC (según contador)'),
  ('saldo:iibb_sf',    73110813.94,  '2026-12-14', 'IIBB: DDJJ CM03 nov-2026 rect. 2'),
  ('saldo:iibb_caba',  24443884.49,  '2026-12-14', 'IIBB: DDJJ CM03 nov-2026 rect. 2'),
  ('saldo:iibb_pba',   60939.19,     '2026-12-14', 'IIBB: DDJJ CM03 nov-2026 rect. 2'),
  ('saldo:iibb_otras', 701638.72,    '2026-12-14', 'IIBB: DDJJ CM03 nov-2026 rect. 2'),
  ('saldo:ganancias',  146797692.43, '2026-12-14', 'Ganancias: retenciones 2026 según ARCA, sin usar')
ON CONFLICT (clave) DO UPDATE
  SET monto = EXCLUDED.monto, fecha = EXCLUDED.fecha, nota = EXCLUDED.nota, updated_at = now();

-- Verificación: tienen que salir 7 filas (6 'saldo:' y 'pagar:iva'); la suma de las 4 de IIBB da 98.317.276,34.
SELECT clave, monto, fecha, nota FROM public.retenciones_saldos WHERE fecha = '2026-12-14' ORDER BY clave;
