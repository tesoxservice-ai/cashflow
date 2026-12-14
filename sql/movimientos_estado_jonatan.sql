-- Agenda de pagos de Administración (14/12/2026): estado de Jonatan para las facturas que ya estaban en el Cash Flow
-- desde antes del módulo (no tienen factura asociada, así que el estado no se puede leer de ahí).
--   1) Agrega la columna `estado_jonatan` a movimientos (si no está).
--   2) Carga el estado (Aprobada / Pre Aprobada / Pendiente / OP DIRECTA / Sin obra) de 55 movimientos, tomado de la planilla
--      «PROYECCION DE PAGOS» de Jonatan (por proveedor + número de factura o importe).
-- Solo escribe la columna nueva y solo en movimientos SIN factura del módulo; no cambia importes, fechas ni nada del Cash Flow.
-- Se corre una sola vez en el SQL Editor de Supabase. Al final muestra cuántos quedaron por estado.

ALTER TABLE public.movimientos ADD COLUMN IF NOT EXISTS estado_jonatan text;

WITH datos(id, estado) AS (
  VALUES
('28257ee5-ce21-4f91-ae1a-2e6a81f9b39d','Pre Aprobada'),('2dbda487-f05c-4b83-85c3-9ebf440e038f','Pendiente'),('559156ef-006c-40e2-aeb7-d10c091d76b9','Aprobada'),('022beb63-9d9e-4bba-91f7-35cf04c4c84c','Aprobada'),('9a716da5-c105-413f-a3d5-be7980b3acdc','Aprobada'),('a079ce86-3ddc-42f9-b8cc-d829608cda63','Aprobada'),('b480fdd0-69ac-409e-95f5-5b471a7ba493','Aprobada'),('168081f3-c22d-4d81-9c90-35f088ab362f','Aprobada'),('2cb89d9a-46b7-436e-a654-2ff3ecdfbdfd','Aprobada'),('3459bd94-70f5-4ab5-bed9-ad8d6bd93c69','Aprobada'),('3f99a0a0-82c0-481c-b0ba-713d3f4beaa1','Aprobada'),('449c21d9-55a7-4d3a-809f-97aefde7ee58','Pendiente'),('51b78e21-76e9-4710-8aed-2a41f4d8a5e3','Aprobada'),('5546fad0-70aa-4da7-b4a7-0e6908c51cb1','Aprobada'),('58917d8d-8757-44ad-bb22-107c8ca189f0','Pre Aprobada'),('5c8d7045-d5d4-4636-8312-3785155f3449','Aprobada'),('611e3db1-6ac5-4225-a84a-cd7c6b84cd8f','Aprobada'),('6241fff8-6da1-4ce7-a8ac-db4b2e9439e0','Aprobada'),
('71255214-7c96-469e-b396-fa84f5603427','Aprobada'),('71a3268a-8370-4336-8632-8c1f1bf180ca','Aprobada'),('8e5a62d1-6ff4-4abb-835e-483c2d0715a5','Aprobada'),('98be6ff3-a0c6-43ac-b3bc-b803b44bde9d','OP DIRECTA'),('9fbfe460-3570-4350-a48c-22dee6b32d47','Aprobada'),('a8f6c951-e89c-4b91-bac1-602825053e55','Pre Aprobada'),('a95ad2ff-86b6-4c7b-9707-fdfb9c1a6b39','Pre Aprobada'),('b16c8be6-93a6-4e19-b8ec-8dc2d7294279','Aprobada'),('b1ab0f4d-4ddc-4d93-9c65-3622c68a3787','Pendiente'),('b4fe7c2e-0622-419e-ad6f-f20c0bdf99ec','Aprobada'),('bb66541a-4fc7-4e17-af7b-7f3ab04ae02d','Pendiente'),('bc96fcf3-e323-4941-bb4d-b2307175fccb','Aprobada'),('ced8c915-0568-449e-9eed-2400c5b94d3f','Pendiente'),('da95959f-edbf-462d-866b-a641c9dc6c72','Aprobada'),('dcf30d14-68b3-41f5-bb13-1d580808fecd','Pendiente'),('de44e92b-3278-4bc2-85ce-91c874085cab','Aprobada'),('eec243ae-e919-4b8d-9b91-d4996ca925f9','Aprobada'),('f7462a49-520d-4b42-82a2-d398866893f5','Aprobada'),('253bf112-4e94-489e-8119-a562b431afc9','Aprobada'),
('333cae46-3b69-468b-82bd-b8e79a159fb0','Aprobada'),('3995f510-6cbe-46e2-a757-f93cf92156e4','Aprobada'),('52078c66-7712-4644-a1ed-c17c2bff1ae8','Aprobada'),('754aa091-b809-4cc4-a243-7a7b08221d52','Aprobada'),('cb0af4f6-1484-4767-981d-03948d6aa710','Aprobada'),('d0a7428c-46fb-4698-9b39-816264c247da','Aprobada'),('d9662f3e-9f5c-4ba4-8e55-4c1d085d8d01','Aprobada'),('f7d2e3e3-1cfc-48ba-9fdc-a56a934e2505','Aprobada'),('07b2015e-54f6-4e8e-b101-527b62c9c3b0','Aprobada'),('6f91762e-a640-4e7d-8847-15b608cb9f13','Aprobada'),('4f595d87-9a19-4a82-8e04-7f661fbc0e74','Pre Aprobada'),('a8dbc802-9f03-4894-933e-e7102af628ff','Aprobada'),('0e7c2f62-6852-4915-8dcd-ddfb86fd577c','Aprobada'),('25a6fad3-8183-4487-85b9-3ae5847d0b4a','Aprobada'),('2d02368e-dd6c-42b5-b46c-560deb11ce71','Aprobada'),('7660b2aa-5830-45ae-a16b-ca3790750144','Aprobada'),('b9224fa3-b1be-4f6d-9abe-75812af84ff6','Aprobada'),('694152ef-7d88-4e04-8362-7cb93b9b38c5','Sin obra')
)
UPDATE public.movimientos m
   SET estado_jonatan = d.estado
  FROM datos d
 WHERE m.id = d.id::uuid
   AND m.factura_id IS NULL;

SELECT coalesce(estado_jonatan, '(sin estado)') AS estado_jonatan, count(*) AS movimientos
  FROM public.movimientos
 WHERE categoria = 'factura' AND tipo = 'egreso' AND estado_proyeccion IS DISTINCT FROM 'no_cumple'
   AND estado IS DISTINCT FROM 'ejecutado' AND factura_id IS NULL
 GROUP BY 1 ORDER BY 2 DESC;
