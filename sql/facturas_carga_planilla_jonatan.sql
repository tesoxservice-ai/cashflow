-- Carga de la planilla de Jonatan («PROYECCION DE PAGOS», hoja «Facturas a pagar») al módulo Facturas a Pagar.
-- Fecha de la planilla: 14/12/2026. Son las 107 filas que Santiago dejó con el filtro puesto (todas con ESTADO PAGO = PENDIENTE).
--
-- QUÉ HACE
--   · Carga cada fila como una factura de Jonatan (con su obra, su rubro y su pago programado), con el mismo estado que
--     tiene en la planilla (Pendiente / Pre Aprobada / Aprobada / OP DIRECTA). Las Pre Aprobadas / Aprobadas / OP DIRECTA
--     quedan solas en la bandeja de Santiago («Facturas a aprobar»), como pasa siempre. NO toca el Cash Flow: los movimientos
--     recién se crean cuando Santiago acepta cada factura.
--   · ANTES de cargar compara contra lo que ya existe y NO carga lo que ya está:
--       ya_en_modulo   = ya hay una factura igual en Facturas a Pagar (mismo proveedor y número, o mismo proveedor/importe/período si no tiene número)
--       ya_en_cash_flow= ya hay movimientos de esa factura en el Cash Flow (mismo número, proveedor parecido e importe igual)
--       revisar        = mismo número y proveedor en el Cash Flow pero OTRO importe, o mismo proveedor/importe/período con otro número
--                        (el número puede venir deformado por Excel). No se carga, se mira a mano.
--       sin_obra / sin_rubro = el código de obra o el rubro no existe en el sistema (no se carga)
--   · No modifica ni borra nada existente. Solo agrega filas (facturas, factura_obras, factura_pagos).
--
-- CÓMO USARLO (dos pasadas)
--   1) Correrlo TAL CUAL (viene en modo NO): no carga nada, solo muestra una tabla con lo que pasaría con cada fila.
--   2) Si está bien, cambiar la palabra 'NO' por 'SI' en la línea marcada (v_cargar) y correrlo de nuevo: carga las filas «nueva».
--      La tabla final muestra «CARGADA» en las que se cargaron.
--   Correrlo una segunda vez en modo SI no duplica nada (las que ya están pasan a ya_en_modulo).
--
-- SUPUESTOS (revisar en la tabla / avisarme si alguno está mal):
--   · Fecha de pago = columna «cash flow» de la planilla (igual que hacía «Importar facturas»). Un solo pago por factura.
--   · Las 12 filas «ACUERDO OUOCRA/OSPECON» (292.305 por mes) traen la obra vacía salvo la primera (2026): se les asigna la obra 2026.
--   · Rubros: SUBCONTRATO→Subcontratos, MATERIALES→Materiales, VEHICULOS→Vehículos, GASTOS OPERATIVOS / EPP / ALQ SEG HYS OTROS GASTOS→Otros Gastos Operativos.
--   · «OP DIRECTA» se carga como tipo OP (orden de pago directa); el resto como FC.
--   · La nota entre paréntesis del proveedor (ej. «(PAGO DEL 50 %)») pasa a observaciones.
--   · Dos fechas con error de tipeo en la planilla se corrigen solas: FALZONE FLORENCIA tiene FF 9/12/16 (queda 9/12/2026) y
--     PINTURERIAS TOKIO 5-7917 tiene F.COMP 3/02/26 (queda la fecha de cash flow 3/02/2027).
--   · Quien figura como «Ingresó» es Jonatan (jluchetti@psdata.com.ar) si existe su usuario.

-- ── Datos de la planilla (tal cual, sin interpretar) ────────────────────────────────────────────
-- columnas: proveedor, nro, rubro (S/G/A/M/V/E), período (mes), FF, importe, días, forma (T=transferencia, E=echeq),
--           estado (A=Aprobada, P=Pendiente, PA=Pre Aprobada, OP=OP DIRECTA), F.COMP, cash flow, obra, aprobador (F/E/P)

DROP TABLE IF EXISTS _datos;
CREATE TEMP TABLE _datos (
  n serial, prov text, nro text, rub text, per text, ff text, imp numeric(18,2), dias int, forma text, est text,
  comp text, cf text, obra text, aprob text
);

INSERT INTO _datos (prov, nro, rub, per, ff, imp, dias, forma, est, comp, cf, obra, aprob) VALUES
('GONZALEZ OSCAR DAMIAN','1-9','S','OCT','13/11',600000.00,30,'T','A','9/12','15/12','668','F'),
('GONZALEZ OSCAR DAMIAN','1-8','S','OCT','12/11',1560000.00,30,'T','A','9/12','15/12','668','F'),
('FUSTER RUTH GUADALUPE (PAGO DEL 50 %)','1-252','G','DIC','2/12',1140500.00,7,'T','A','16/12','15/12','2026','E'),
('NUEVO HORIZONTE VIAJES','1-1211','G','DIC','3/12',325975.00,7,'T','A','16/12','15/12','2026','E'),
('SOTIL CARLOS ANDRES','2-203','G','DIC','2/12',120000.00,7,'T','A','16/12','15/12','2026','F'),
('AFIANZADORA','4-609912','G','DIC','1/12',62955.28,15,'T','P','16/12','16/12','680','F'),
('AGUIRRE EDUARDO MANUEL','1-26','S','NOV','19/11',1823400.00,30,'T','A','16/12','16/12','678','F'),
('ALPHA 2000','1-8315','G','DIC','1/12',61135.51,15,'T','A','16/12','16/12','2026','P'),
('ETCHEPARE CLAUDINA','3-1059','G','NOV','26/11',133627.12,20,'T','A','16/12','16/12','2026','P'),
('EXPENSAS DOBLAS 11/2026','','A','NOV','1/12',309000.08,15,'T','OP','16/12','16/12','2026','P'),
('FEITO DANIEL','7-4031','G','NOV','13/11',83534.64,30,'T','A','16/12','16/12','677','F'),
('FERNANDO REPETTI','9-29479','M','NOV','20/11',20096.75,30,'T','A','16/12','16/12','678','F'),
('FERNANDO REPETTI','10-11392','M','NOV','19/11',19929.54,30,'T','A','16/12','16/12','678','F'),
('GARCIA JUAN CARLOS','4-24','A','DIC','4/12',2294300.13,10,'T','PA','16/12','16/12','2026-2','F'),
('GOMERIA ALICIA','8-8078','V','NOV','12/11',228900.00,30,'T','A','16/12','16/12','677','F'),
('LAVEREX STRAK SA','4-5361','G','NOV','1/12',281844.30,15,'T','P','16/12','16/12','2026-1','F'),
('LOSA RODOLFO','1-961','G','NOV','3/12',77500.00,15,'T','P','16/12','16/12','2026-1','F'),
('MAGARI','1-879','A','NOV','1/12',366849.00,15,'T','P','16/12','16/12','2026-2','F'),
('MAMELLA CRISTIAN','2-661','G','SEP','16/11',544863.00,30,'T','A','16/12','16/12','677','F'),
('MARIUTTI HNOS','8-120053','M','NOV','19/11',8846.00,30,'T','A','16/12','16/12','678','F'),
('MARIUTTI HNOS','8-119729','M','NOV','12/11',13900.00,30,'T','A','16/12','16/12','678','F'),
('MEDICINA PARA EMPRESAS','8-90864','G','NOV','1/12',520660.74,15,'T','P','16/12','16/12','2026-2','E'),
('OSDE 11/2026','41-4364233','G','NOV','25/11',1213172.59,20,'T','A','16/12','16/12','2026','P'),
('RAFAC','3-1607','G','OCT','16/11',1492837.50,30,'T','A','16/12','16/12','2026',''),
('RAMASCO PADILLA','6-4157','A','DIC','4/12',55522.06,10,'T','PA','16/12','16/12','2026-2','F'),
('REIG IGNACIO','2-6356','G','NOV','24/11',1161600.00,20,'T','A','16/12','16/12','2026','P'),
('REPUESTOS ALBERDI','4-1991','G','NOV','19/11',201600.00,30,'T','PA','16/12','16/12','677',''),
('SERVICIOS INTEGRALES','17-9856','G','DIC','1/12',36000.00,15,'T','A','16/12','16/12','2026','E'),
('STARTECH','4-1756','G','DIC','1/12',5713672.64,30,'E','PA','1/01/27','16/12','678','F'),
('STARTECH','4-1764','M','DIC','9/12',8744969.48,30,'E','P','9/01/27','16/12','678','F'),
('STARTECH','4-1767','M','DIC','10/12',600765.00,30,'E','P','9/01/27','16/12','678','F'),
('SUANES HECTOR ALEJANDRO','2-64','S','OCT','16/11',5500000.00,30,'T','A','16/12','16/12','671','F'),
('SUPERLIM','3-17734','S','OCT','10/11',1186763.29,30,'T','A','11/12','16/12','668','F'),
('TRANSPORTE PEDRITO','11-1265572','G','NOV','18/11',13808.24,30,'T','A','16/12','16/12','678','F'),
('TRANSPORTE PEDRITO','11-1264771','G','NOV','18/11',12027.40,30,'T','A','16/12','16/12','678','F'),
('VAZQUEZ HNOS','77-80688','G','NOV','13/11',86672.83,30,'T','A','16/12','16/12','677','F'),
('VAZQUEZ HNOS','77-80689','G','NOV','13/11',67984.12,30,'T','A','16/12','16/12','677','F'),
('BRUNO DEBORA ALEJANDRA','2-5760','G','NOV','24/11',508200.00,30,'T','A','23/12','23/12','2026-2','F'),
('CAPRIOTTI GABRIEL','2-2597','V','NOV','24/11',326700.00,30,'T','A','23/12','23/12','677','F'),
('CAPRIOTTI GABRIEL','2-2599','V','NOV','24/11',133100.00,30,'T','A','23/12','23/12','677','F'),
('CAPRIOTTI GABRIEL','2-2598','V','NOV','24/11',211750.00,30,'T','A','23/12','23/12','677','F'),
('EDGAR KILGELMAN','16-10925','V','NOV','24/11',740000.31,30,'T','A','23/12','23/12','3058','F'),
('FALZONE FLORENCIA','1-283','G','DIC','9/12/16',2200000.00,10,'T','P','23/12','23/12','2026-2','F'),
('GOMERIA ALICIA','8-8104','V','NOV','24/11',20000.01,30,'T','P','23/12','23/12','677','F'),
('INGIENIERIA BOGGIO','32-63364','G','NOV','24/11',242026.72,30,'T','A','23/12','23/12','678','F'),
('LOPEZ ANAHI','2-1836','A','NOV','2/12',400000.00,20,'T','A','23/12','23/12','2026','E'),
('MARIN IGNACIO','2-772','A','NOV','10/12',500000.00,NULL,'T','P','23/12','23/12','683','F'),
('PARPAL','11-79527','V','NOV','24/11',30000.00,30,'T','A','23/12','23/12','678','F'),
('POINTER POWER FLEET','13-279492','G','DIC','1/12',1006860.43,20,'T','P','23/12','23/12','2026','F'),
('PREVEN','8-3747','A','NOV','4/12',197835.00,20,'T','P','23/12','23/12','659','F'),
('RAFAC','3-1627','A','NOV','1/12',859100.00,20,'T','A','23/12','23/12','2026','P'),
('SHEQ SERVICIOS','1-2191','A','NOV','4/12',1607900.34,20,'T','P','23/12','23/12','2026-2','F'),
('VAZQUEZ HNOS','53-42683','E','NOV','25/11',161630.18,30,'T','P','23/12','23/12','677','F'),
('VISCUSSO ALEJANDRO','7-13','G','NOV','10/12',132000.00,15,'T','P','23/12','23/12','677','F'),
('ALLIANZ','4-1095861','G','DIC','2/12',26546.95,30,'T','P','30/12','30/12','2026-2','F'),
('ALLIANZ','4-1095898','G','DIC','2/12',26456.67,30,'T','P','30/12','30/12','2026-1','F'),
('AMCHAM','2-56313','A','DIC','1/12',335737.00,30,'T','A','30/12','30/12','2026','P'),
('CODINI DANIEL','2-1102','G','NOV','7/12',125000.00,20,'T','P','30/12','30/12','2026','E'),
('FEITO DANIEL','7-4066','G','NOV','30/11',188194.58,30,'T','P','30/12','30/12','677','F'),
('FOSSI ARIEL','1-22','S','SEP','30/11',915540.30,30,'T','P','30/12','30/12','668','F'),
('GOMERIA ALICIA','8-8112','V','NOV','26/11',20000.01,30,'T','P','30/12','30/12','677','F'),
('LEGUIZA JULIO','2-23','S','NOV','30/11',2017578.41,30,'T','A','30/12','30/12','669','F'),
('MARIUTTI HNOS','8-120459','G','NOV','27/11',21859.00,30,'T','P','30/12','30/12','678','F'),
('MARIUTTI HNOS','8-120474','G','NOV','27/11',8869.00,30,'T','P','30/12','30/12','678','F'),
('MARIUTTI HNOS','8-120607','G','DIC','1/12',8758.00,30,'T','P','30/12','30/12','678','F'),
('PARPAL','11-79625','G','NOV','30/11',50000.00,30,'T','P','30/12','30/12','3058','F'),
('SHEQ SERVICIOS','1-2196','G','DIC','9/12',426452.40,20,'T','P','30/12','30/12','2026-2','F'),
('VAZQUEZ HNOS','50-24202','E','NOV','30/11',181150.13,30,'T','P','30/12','30/12','677','F'),
('CAVENAGHI YAMIL','1-57','S','NOV','12/12',924300.00,15,'T','P','30/12','30/12','673','F'),
('EDGAR KILGELMAN','16-10993','V','DIC','3/12',199999.99,30,'T','P','6/01/27','6/01/27','3058','F'),
('GAREF','3-2948','M','DIC','2/12',2730534.40,30,'T','P','6/01/27','6/01/27','677','F'),
('MAMELLA CRISTIAN','2-667','G','OCT','9/12',544863.00,30,'T','P','6/01/27','6/01/27','677','F'),
('MAMELLA CRISTIAN','2-668','G','NOV','9/12',544863.00,30,'T','P','6/01/27','6/01/27','677','F'),
('ORDOÑEZ RONALD','4-18676','G','NOV','7/12',95287.50,30,'T','P','6/01/27','6/01/27','2026-1','F'),
('TRANSPORTE PEDRITO','11-1271208','G','DIC','2/12',62920.00,30,'T','P','6/01/27','6/01/27','678','F'),
('TRANSPORTE PEDRITO','11-1272337','G','DIC','4/12',17072.77,30,'T','P','6/01/27','6/01/27','678','F'),
('ACUERDO OUOCRA/OSPECON','','G','SEP',NULL,292305.00,NULL,'T','OP','12/01/27','12/01/27','2026',''),
('DOMINGUEZ RAMON EMILIO','2-1','S','NOV','14/12',7244270.00,30,'T','P','13/01/27','13/01/27','678','F'),
('LINK UP SOLUCIONES','1-153','S','DIC','14/12',1778138.80,30,'T','P','13/01/27','13/01/27','668','F'),
('LINKUP SOLUCIONES','1-152','S','SEP','14/12',3911905.36,30,'T','P','13/01/27','13/01/27','668','F'),
('LUNA INDUMENTARIA','3-12997','E','DIC','9/12',120940.71,30,'T','OP','13/01/27','13/01/27','2026','E'),
('MB LOGISTICA S. A. S.','1-45','S','NOV','11/12',1512016.00,30,'T','P','13/01/27','13/01/27','672','F'),
('PARPAL SEGURIDAD','11-79771','G','DIC','10/12',207000.00,30,'T','P','13/01/27','13/01/27','2026-1','F'),
('MB LOGISTICA S. A. S.','1-44','S','NOV','11/12',3326435.20,30,'T','P','13/01/27','13/01/27','672','F'),
('CABALLERO MUÑOZ RODRIGO','1-24','S','NOV','12/12',3000000.00,30,'T','P','13/01/27','13/01/27','670','F'),
('CABALLERO MUÑOZ RODRIGO','1-25','S','NOV','12/12',2000000.00,30,'T','P','13/01/27','13/01/27','670','F'),
('CAVENAGHI YAMIL','3-58','S','NOV','12/12',2033460.00,30,'T','P','13/01/27','13/01/27','673','F'),
('WICOM','1-558','S','NOV','11/12',9982500.00,30,'T','P','13/01/27','13/01/27','669','F'),
('WICOM','1-557','S','NOV','11/12',21961500.00,30,'T','P','13/01/27','13/01/27','669','F'),
('WICOM','1-556','S','NOV','11/12',7260000.00,30,'T','P','13/01/27','13/01/27','659','F'),
('CANDESA','10-141','M','NOV','18/11',46019999.97,60,'T','A','27/01/27','27/01/27','4026','P'),
('PINTURERIAS TOKIO','1-5570','G','OCT','23/10',4896283.00,120,'E','A','3/02/27','3/02/27','4026','P'),
('PINTURERIAS TOKIO','1-5591','G','OCT','29/10',4708853.00,120,'E','A','3/02/27','3/02/27','4026','P'),
('PINTURERIAS TOKIO','5-7893','G','OCT','22/10',5276563.00,120,'E','A','3/02/27','3/02/27','4026','P'),
('PINTURERIAS TOKIO','5-7917','G','OCT','26/10',5050300.00,120,'E','A','3/02/26','3/02/27','4026','P'),
('PINTURERIAS TOKIO','5-7931','G','OCT','27/10',4289001.00,120,'E','A','3/02/27','3/02/27','4026','P'),
('ACUERDO OUOCRA/OSPECON','','G','OCT',NULL,292305.00,NULL,'T','OP','12/02/27','12/02/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','NOV',NULL,292305.00,NULL,'T','OP','12/03/27','12/03/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','DIC',NULL,292305.00,NULL,'T','OP','12/04/27','12/04/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','ENE',NULL,292305.00,NULL,'T','OP','12/05/27','12/05/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','FEB',NULL,292305.00,NULL,'T','OP','12/06/27','12/06/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','MAR',NULL,292305.00,NULL,'T','OP','12/07/27','12/07/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','ABR',NULL,292305.00,NULL,'T','OP','12/08/27','12/08/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','MAY',NULL,292305.00,NULL,'T','OP','12/09/27','12/09/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','JUN',NULL,292305.00,NULL,'T','OP','12/10/27','12/10/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','JUL',NULL,292305.00,NULL,'T','OP','12/11/27','12/11/27','',''),
('ACUERDO OUOCRA/OSPECON','','G','AGO',NULL,292305.00,NULL,'T','OP','12/12/27','12/12/27','',''),
-- Agregadas después (Santiago sacó filtros en la planilla): estado SIN OBRA y obra vacía. Se cargan como «Sin obra», sin línea de obra:
-- quedan en «Para completar» de Jonatan y NO llegan a Santiago hasta que tengan obra y un estado que la envíe.
('SWISS MEDICAL 12/2026 MENOS NC 1020-930066','1020-1147521','G','NOV','4/12',1061708.00,15,'T','SO','16/12','16/12','','E'),
('FERNANDO REPETTI','10-11690','M','DIC','11/12',10669.47,30,'T','SO','13/01/27','13/01/27','','F'),
('INGIENIERIA BOGGIO','20-108462','M','DIC','9/12',376638.77,30,'T','SO','13/01/27','13/01/2027','','F');

-- ── Pasada 1: se interpreta cada fila y se compara con lo que ya existe ─────────────────────────

CREATE OR REPLACE FUNCTION pg_temp.fd(t text) RETURNS date LANGUAGE plpgsql AS $f$
DECLARE p text[]; y int;
BEGIN
  IF t IS NULL OR btrim(t) = '' THEN RETURN NULL; END IF;
  p := string_to_array(btrim(t), '/');
  y := CASE WHEN array_length(p, 1) >= 3 THEN p[3]::int ELSE 2026 END;
  IF y < 100 THEN y := y + 2000; END IF;
  IF y < 2025 OR y > 2028 THEN y := 2026; END IF;   -- error de tipeo en la planilla (ej. 9/12/16)
  RETURN make_date(y, p[2]::int, p[1]::int);
END $f$;

DROP TABLE IF EXISTS _carga;
CREATE TEMP TABLE _carga AS
WITH base AS (
  SELECT d.n,
         btrim(regexp_replace(regexp_replace(d.prov, '\s*\(.*\)\s*$', ''), '\s*-?\s*MENOS\s+NC\s*[0-9-]+\s*$', '', 'i')) AS proveedor,
         coalesce(substring(d.prov from '\((.*)\)'),
                  CASE WHEN d.prov ~* 'MENOS\s+NC' THEN 'Menos NC ' || substring(d.prov from '(?i)MENOS\s+NC\s*([0-9-]+)') END) AS nota,
         nullif(btrim(d.nro), '') AS nro,
         CASE WHEN d.est = 'OP' THEN 'OP' ELSE 'FC' END AS tipo,
         CASE d.rub WHEN 'S' THEN 'Subcontratos' WHEN 'M' THEN 'Materiales' WHEN 'V' THEN 'Vehículos' ELSE 'Otros Gastos Operativos' END AS rubro_nombre,
         d.imp AS importe, d.dias,
         CASE d.forma WHEN 'E' THEN 'echeq' ELSE 'transferencia' END AS forma,
         CASE d.est WHEN 'A' THEN 'Aprobada' WHEN 'P' THEN 'Pendiente' WHEN 'PA' THEN 'Pre Aprobada' WHEN 'SO' THEN 'Sin obra' ELSE 'OP DIRECTA' END AS estado_jonatan,
         CASE WHEN d.prov LIKE 'ACUERDO%' THEN NULL ELSE pg_temp.fd(d.ff) END AS fecha_factura,
         pg_temp.fd(d.comp) AS comp, pg_temp.fd(d.cf) AS fecha_cashflow,
         CASE WHEN d.est = 'SO' THEN NULL WHEN btrim(d.obra) = '' THEN '2026' ELSE btrim(d.obra) END AS obra_codigo,
         (btrim(d.obra) = '' AND d.est <> 'SO') AS obra_asumida,
         CASE d.aprob WHEN 'F' THEN 'FURINI' WHEN 'E' THEN 'ENRIQUE' WHEN 'P' THEN 'PERALTA' ELSE NULL END AS aprobador,
         d.per
  FROM _datos d
), fechas AS (
  SELECT b.*,
         -- F.COMP anterior a la fecha de la factura = error de tipeo: se usa la fecha de cash flow
         CASE WHEN b.comp < b.fecha_factura THEN b.fecha_cashflow ELSE b.comp END AS fecha_comprometida,
         COALESCE(b.fecha_factura, b.fecha_cashflow) AS ref,
         array_position(ARRAY['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'], b.per) AS mes
  FROM base b
), con_periodo AS (
  SELECT f.*,
         make_date(
           CASE WHEN f.mes > extract(month FROM f.ref)::int + 6 THEN extract(year FROM f.ref)::int - 1
                WHEN f.mes < extract(month FROM f.ref)::int - 6 THEN extract(year FROM f.ref)::int + 1
                ELSE extract(year FROM f.ref)::int END, f.mes, 1) AS periodo
  FROM fechas f
), resuelta AS (
  SELECT p.*,
         (SELECT o.id FROM public.obras o WHERE o.codigo::text = p.obra_codigo AND o.activa IS NOT FALSE ORDER BY o.id LIMIT 1) AS obra_id,
         (SELECT r.id FROM public.rubros r
           WHERE translate(lower(r.nombre), 'áéíóú', 'aeiou') = translate(lower(p.rubro_nombre), 'áéíóú', 'aeiou')
             AND r.tipo = 'obra' AND r.activo IS NOT FALSE ORDER BY r.id LIMIT 1) AS rubro_id,
         split_part(p.proveedor, ' ', 1) AS pal1,
         CASE WHEN length(split_part(p.proveedor, ' ', 2)) >= 4 THEN split_part(p.proveedor, ' ', 2) ELSE split_part(p.proveedor, ' ', 1) END AS pal2
  FROM con_periodo p
)
SELECT r.*,
  CASE
    WHEN r.obra_id IS NULL AND r.estado_jonatan <> 'Sin obra' THEN 'sin_obra'
    WHEN r.rubro_id IS NULL THEN 'sin_rubro'
    WHEN EXISTS (SELECT 1 FROM public.facturas f
                  WHERE f.decision NOT IN ('anulada', 'rechazada') AND f.tipo = r.tipo
                    AND lower(btrim(f.proveedor)) = lower(r.proveedor)
                    AND ((r.nro IS NOT NULL AND btrim(f.numero_factura) = r.nro)
                         OR (r.nro IS NULL AND abs(f.importe_total - r.importe) < 0.01 AND f.periodo = r.periodo)))
      THEN 'ya_en_modulo'
    WHEN r.nro IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.movimientos m
            WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
              AND m.factura_id IS NULL
              AND regexp_replace(lower(coalesce(m.numero_factura, '')), '[^0-9a-z]', '', 'g') = regexp_replace(lower(r.nro), '[^0-9a-z]', '', 'g')
              AND (m.proveedor_cliente ILIKE '%' || r.pal1 || '%' OR m.proveedor_cliente ILIKE '%' || r.pal2 || '%')
            HAVING abs(coalesce(sum(m.monto_bruto), 0) - r.importe) < 0.01)
      THEN 'ya_en_cash_flow'
    WHEN r.nro IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.movimientos m
            WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
              AND m.factura_id IS NULL
              AND regexp_replace(lower(coalesce(m.numero_factura, '')), '[^0-9a-z]', '', 'g') = regexp_replace(lower(r.nro), '[^0-9a-z]', '', 'g')
              AND (m.proveedor_cliente ILIKE '%' || r.pal1 || '%' OR m.proveedor_cliente ILIKE '%' || r.pal2 || '%'))
      THEN 'revisar'
    WHEN r.nro IS NULL AND EXISTS (
           SELECT 1 FROM public.movimientos m
            WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
              AND m.factura_id IS NULL AND m.periodo = r.periodo AND abs(m.monto_bruto - r.importe) < 0.01
              AND (m.proveedor_cliente ILIKE '%' || r.pal1 || '%' OR m.proveedor_cliente ILIKE '%' || r.pal2 || '%'))
      THEN 'ya_en_cash_flow'
    -- Mismo proveedor, mismo importe y mismo período en el Cash Flow pero con otro número (Excel suele convertir «1-9» en una fecha):
    -- puede ser la misma factura con el número deformado. No se carga: se mira a mano.
    WHEN r.nro IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.movimientos m
            WHERE m.categoria = 'factura' AND m.tipo = 'egreso' AND coalesce(m.estado_proyeccion, '') <> 'no_cumple'
              AND m.factura_id IS NULL AND m.periodo = r.periodo AND abs(m.monto_bruto - r.importe) < 0.01
              AND (m.proveedor_cliente ILIKE '%' || r.pal1 || '%' OR m.proveedor_cliente ILIKE '%' || r.pal2 || '%'))
      THEN 'revisar'
    ELSE 'nueva'
  END AS resultado
FROM resuelta r;

-- ── Pasada 2: la carga (solo si se cambia 'NO' por 'SI') ────────────────────────────────────────

DO $$
DECLARE
  v_cargar text := 'SI';          -- 'SI' = carga de verdad; 'NO' = solo muestra qué pasaría (la primera pasada ya se hizo en 'NO')
  c record;
  v_id uuid;
  v_jonatan uuid := (SELECT id FROM auth.users WHERE lower(email) = 'jluchetti@psdata.com.ar' LIMIT 1);
BEGIN
  IF v_cargar <> 'SI' THEN RETURN; END IF;
  FOR c IN SELECT * FROM _carga WHERE resultado = 'nueva' ORDER BY n LOOP
    INSERT INTO public.facturas
      (tipo, proveedor, numero_factura, rubro_id, periodo, fecha_factura, importe_total, plazo_dias,
       fecha_comprometida, fecha_cashflow, aprobador_obra, estado_jonatan, observaciones, ingreso_por)
    VALUES
      (c.tipo, c.proveedor, c.nro, c.rubro_id, c.periodo, c.fecha_factura, c.importe, c.dias,
       c.fecha_comprometida, c.fecha_cashflow, c.aprobador, c.estado_jonatan,
       concat_ws(' · ', c.nota,
                 CASE WHEN c.obra_asumida THEN 'Obra 2026 asumida: la planilla no traía la obra' END,
                 'Cargada desde la planilla de Jonatan (14/12/2026)'),
       v_jonatan)
    RETURNING id INTO v_id;

    IF c.obra_id IS NOT NULL THEN   -- las «Sin obra» se cargan sin línea de obra (Jonatan la completa)
      INSERT INTO public.factura_obras (factura_id, obra_id, rubro_id, periodo, porcentaje, importe)
      VALUES (v_id, c.obra_id, c.rubro_id, c.periodo, 100, c.importe);
    END IF;

    INSERT INTO public.factura_pagos (factura_id, forma, importe, fecha_pago)
    VALUES (v_id, c.forma, c.importe, c.fecha_cashflow);

    UPDATE _carga SET resultado = 'CARGADA' WHERE n = c.n;
  END LOOP;
END $$;

-- ── Resultado: lo que no se carga (o se cargó) primero, y al final el resumen ──────────────────

SELECT n AS fila, resultado, proveedor, nro AS numero, importe, estado_jonatan AS estado, tipo,
       obra_codigo AS obra, CASE WHEN obra_asumida THEN 'asumida' END AS nota_obra,
       to_char(periodo, 'YYYY-MM') AS periodo, fecha_cashflow AS pago
FROM _carga
ORDER BY (resultado IN ('nueva', 'CARGADA')), resultado, n;
