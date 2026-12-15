-- Corrige el PERÍODO de 19 facturas que quedó pisado al "reprogramar" la fecha de pago en el Cash Flow.
--
-- Qué pasó: hasta ahora, reprogramar la fecha de pago de un movimiento también cambiaba su período al mes de la fecha nueva.
-- El período decide cuánto se descuenta del gasto proyectado (obra + rubro + período), así que esas facturas dejaron de descontar
-- donde correspondía (por ejemplo, las 3 de la obra 681 Subcontratos: unos $46,5 M quedaron en diciembre).
-- El error ya está arreglado en la app: reprogramar mueve solo la fecha de pago.
--
-- Períodos: salen de la planilla de Jonatan ("PROYECCION DE PAGOS", columna "Periodo Facturado"), fila por fila (se buscó cada factura por
-- proveedor, fecha de factura e importe). Las de noviembre figuran en OCTUBRE; las de octubre figuran en SEPTIEMBRE (RAFAC, PALAZETTI,
-- SUANES, SUPERLIM, FOSSI) u OCTUBRE (el resto). Las facturas de noviembre de la obra 681 (RODAZCONNEXION, LEGUIZA x2) quedan en octubre.
--
-- Seguro: solo toca esas 19 filas (por id), solo si todavía tienen el período equivocado y siguen "reprogramadas". Se puede correr
-- más de una vez (la segunda no cambia nada). No toca fechas, importes ni estados. El resultado muestra cada factura, de qué período a cuál.
-- IMPORTANTE: correr en el proyecto de la app (wfiunzglndquuygenepp).

UPDATE public.movimientos m
   SET periodo = v.a::date
  FROM (VALUES
    ('122f7224-e608-4beb-a886-e025d6eda884', '2026-12-01', '2026-10-01'), -- WICOM 1-548
    ('1ff42a96-0433-4179-bed6-95783f12227b', '2026-12-01', '2026-10-01'), -- CAVENAGHI YAMIL 3-56
    ('239319db-106a-456a-867f-880828de2b38', '2026-11-01', '2026-09-01'), -- RAFAC 3-1572
    ('2e39577f-121f-4026-bf68-629baf302a06', '2026-12-01', '2026-10-01'), -- LINK UP SOLUCIONES 1-135
    ('2fb4c39b-8d93-41cb-9ace-c421753153d7', '2026-11-01', '2026-10-01'), -- ELECTRONICA MEGATONE 5749-42557
    ('4048d856-852a-4ce0-90f7-b8efc0cb86b7', '2026-11-01', '2026-10-01'), -- TECNO LIGHT 4-28992
    ('4e00fefd-0b67-4ccf-9ead-97994fdba9a1', '2026-11-01', '2026-10-01'), -- REIG IGNACIO 2-6314
    ('546aad10-d695-45c4-9181-643a467ee0d5', '2026-12-01', '2026-10-01'), -- RODAZCONNEXION 1-174 ($31,4 M, obra 681)
    ('5486c0f9-2aab-4131-a4c8-f9680a5c9f7a', '2026-11-01', '2026-09-01'), -- PALAZETTI 1-70
    ('5b67afad-7c93-4828-ac90-c8027f7ad031', '2026-11-01', '2026-09-01'), -- SUANES HECTOR 2-63
    ('650f93a7-7f36-4f16-8497-a1088971d613', '2026-11-01', '2026-10-01'), -- ELECTRONICA MEGATONE 5749-42559
    ('8634dc3d-ef40-4d93-a8b2-d7aefcd119e6', '2026-11-01', '2026-10-01'), -- PRONE AGUSTIN 2-840
    ('9a784b8b-d88d-468d-b29e-a9f6564edded', '2026-11-01', '2026-09-01'), -- SUPERLIM 3-17538
    ('a3cbda6e-9e89-4dd1-9d64-df7ace237557', '2026-11-01', '2026-10-01'), -- GOMERIA ALICIA 8-8011
    ('ac5b1ae7-0c10-4c8f-9a61-57088c00c1cb', '2026-12-01', '2026-10-01'), -- LEGUIZA JULIO 1-22 (obra 681)
    ('b429c898-d97e-429d-afc2-ae42af8c3a74', '2026-11-01', '2026-10-01'), -- LUNA INDUMENTARIA 3-12416
    ('c6462388-b492-4cf2-ae9e-07e4f682178b', '2026-11-01', '2026-10-01'), -- TIO TOM 69-1939
    ('e52b89df-6dfe-4e61-81c9-6366d5c6dcd7', '2026-12-01', '2026-10-01'), -- LEGUIZA LEANDRO DAMIAN 1-52 (obra 681)
    ('f15c6a88-e836-4f5e-bc33-2abeac971d85', '2026-11-01', '2026-09-01')  -- FOSSI ARIEL 1-18
  ) AS v(id, desde, a)
 WHERE m.id = v.id::uuid
   AND m.periodo = v.desde::date
   AND m.estado_proyeccion = 'reprogramado'
RETURNING m.proveedor_cliente AS proveedor, m.numero_factura AS factura, m.monto_bruto AS importe,
          v.desde AS periodo_antes, m.periodo AS periodo_ahora;
