-- Recarga los PLANES DE FACILIDADES (ARCA, Mis Facilidades) que todavia no se pagaron: del 16/12/2026 en adelante.
--
-- Que hace:
--   1) Borra las cuotas de PLAN FACILIDADES que estan "proyectadas" desde el 16/12/2026 (son 5: la de $73.000.000 del 16/12 que estaba mal,
--      la cuota 6 de W300059 y las cuotas 4, 5 y 6 de W638030, que estaban al importe del 2do vencimiento).
--   2) Carga las 24 cuotas que corresponden, con el importe del 1er vencimiento (dia 16), leidas de ARCA el 15/12/2026:
--      W191875 (1 cuota), W300059 (2), W638030 (4), W768679 (5), W918086 (6) y X019692 (6).
--   Total del 16/12/2026: $47.201.809,47 (antes habia $73.000.000).
-- No toca las cuotas ya pagadas (estado "ejecutado") ni ningun otro movimiento.
-- Si conviene pagar en el 2do vencimiento (dia 26), el interes resarcitorio es 0,9167% de la cuota; eso se decide aparte, desde el Cash Flow.
-- Se puede correr mas de una vez: borra y vuelve a cargar lo mismo, queda igual.
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp).

BEGIN;

DELETE FROM public.movimientos
 WHERE proveedor_cliente = 'PLAN FACILIDADES'
   AND categoria = 'impuesto'
   AND estado = 'proyectado'
   AND fecha_pago >= DATE '2026-12-16';

INSERT INTO public.movimientos
  (tipo, categoria, proveedor_cliente, numero_factura, monto_bruto, rubro_id, obra_id, periodo, fecha_pago, cuenta_id, estado, estado_proyeccion, created_by)
SELECT 'egreso', 'impuesto', 'PLAN FACILIDADES', v.nro, v.monto,
       '8222ec98-27a0-4264-b0b1-d9acf7acd3e5'::uuid, 'ed3e1f37-c9da-4436-9496-93834ca3955d'::uuid,
       date_trunc('month', v.fecha::date)::date, v.fecha::date,
       'a0e31d3a-7683-4359-8c6c-2a7798ba0c08'::uuid, 'proyectado', 'normal', 'fe185a44-4cba-4e97-81de-1bfe91898fce'::uuid
  FROM (VALUES
    ('W191875 CUOTA 6', 7304714.65, '2026-12-16'),
    ('W300059 CUOTA 5', 12226012.16, '2026-12-16'),
    ('W300059 CUOTA 6', 12226012.16, '2027-01-16'),
    ('W638030 CUOTA 3', 8782753.46, '2026-12-16'),
    ('W638030 CUOTA 4', 8782753.46, '2027-01-16'),
    ('W638030 CUOTA 5', 8782753.46, '2027-02-16'),
    ('W638030 CUOTA 6', 8782753.46, '2027-03-16'),
    ('W768679 CUOTA 2', 9538028.41, '2026-12-16'),
    ('W768679 CUOTA 3', 9538028.41, '2027-01-16'),
    ('W768679 CUOTA 4', 9538028.41, '2027-02-16'),
    ('W768679 CUOTA 5', 9538028.41, '2027-03-16'),
    ('W768679 CUOTA 6', 9538028.41, '2027-04-16'),
    ('W918086 CUOTA 1', 9350300.79, '2026-12-16'),
    ('W918086 CUOTA 2', 9350300.79, '2027-01-16'),
    ('W918086 CUOTA 3', 9350300.79, '2027-02-16'),
    ('W918086 CUOTA 4', 9350300.79, '2027-03-16'),
    ('W918086 CUOTA 5', 9350300.79, '2027-04-16'),
    ('W918086 CUOTA 6', 9350300.79, '2027-05-16'),
    ('X019692 CUOTA 1', 9245190.11, '2027-01-16'),
    ('X019692 CUOTA 2', 9245190.11, '2027-02-16'),
    ('X019692 CUOTA 3', 9245190.11, '2027-03-16'),
    ('X019692 CUOTA 4', 9245190.11, '2027-04-16'),
    ('X019692 CUOTA 5', 9245190.11, '2027-05-16'),
    ('X019692 CUOTA 6', 9245190.11, '2027-06-16')
  ) AS v(nro, monto, fecha);

COMMIT;

-- Control: lo que queda proyectado de planes, por fecha (el 16/12/2026 tiene que dar 5 cuotas y 47.201.809,47).
SELECT fecha_pago, count(*) AS cuotas, sum(monto_bruto) AS total
  FROM public.movimientos
 WHERE proveedor_cliente = 'PLAN FACILIDADES' AND estado = 'proyectado'
 GROUP BY fecha_pago
 ORDER BY fecha_pago;
