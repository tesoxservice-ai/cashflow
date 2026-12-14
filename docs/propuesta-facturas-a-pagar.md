# Módulo «Facturas a Pagar» — análisis y propuesta (etapa de diseño)

Fecha: 9/12/2026 · Estado: borrador para discutir · No se programó nada, no se tocó la planilla.

> Cómo leer esto: la sección 0 es el resumen. Las secciones 1–3 son lo que encontré (auditoría, circuito, problemas).
> De la 4 en adelante es la propuesta. Al final (sección 12) están las decisiones que necesito de vos antes de programar.

---

## 0. Resumen

1. **El problema de fondo no es la planilla, es que la factura no existe como cosa propia en el sistema.** Hoy una factura es una fila de Excel
   y, cuando vos la importás, pasa a ser un movimiento del Cash Flow sin ninguna referencia a la fila de origen. Por eso no hay trazabilidad,
   los cambios de fecha no llegan, y se duplica.
2. **La propuesta:** crear la **factura como documento** (tabla propia, con sus obras, notas y pagos) y que el **movimiento del Cash Flow
   sea una consecuencia generada al aprobarla**, siempre vinculado a la factura (`factura_id`). Jonatan trabaja sobre la factura; Finanzas aprueba;
   el Cash Flow se actualiza solo y de forma atómica.
3. **Regla de oro:** una vez que Finanzas aprobó una factura, Jonatan **no puede cambiarla directamente**. Cualquier cambio importante (fecha, importe,
   obra, período, forma de pago, NC/ND) se convierte en una **solicitud de cambio** que llega a tu bandeja con «antes → después» y el impacto en el Cash Flow.
   Lo que no es financiero (una observación) pasa sin aprobación.
4. **Lo que ya tenemos y se reutiliza:** el importador actual (`importarFacturas.js`) ya resuelve detección de duplicados, comparación de proveedores
   escritos distinto, número de factura tipo «7-3909» que Excel convierte en fecha, y cambio de fecha. Esa lógica pasa a ser el motor de control del
   módulo nuevo. También se reutilizan `historial` (auditoría), la tabla `notas`, los estilos de Finanzas y el patrón de permisos.
5. **Hallazgo importante antes de construir:** hoy las notas de crédito/débito **no están integradas** (la tabla `notas` está vacía, la usan los cálculos de caja, y el gasto real que
   descuenta del presupuesto usa el importe bruto). Si no se resuelve primero, una NC dejaría el Cash Flow bien pero el presupuesto mal. Está en la etapa 1.
6. **Plan:** 7 etapas chicas, cada una probada en localhost y validada por vos antes de seguir. La pantalla «Importar facturas» actual **deja de usarse y la reemplaza la bandeja nueva** (decidido por Santiago el 9/12); mientras no esté lista (hasta la etapa 3) sigue en el menú para no frenar el trabajo diario.

---

## 1. Auditoría de la planilla

**Qué miré y qué no.** Leí los valores de la hoja en modo lectura (nada modificado) y vi la pantalla. **No pude ver** fórmulas internas, validaciones de datos
(los desplegables), comentarios en celdas ni columnas ocultas con contenido: si Jonatan usa alguna de esas cosas hay que revisarlo con él (ver sección 12).

**Estructura.** Archivo «PROYECCION DE PAGOS», una sola pestaña: **«Facturas a pagar»**. La hoja tiene más de 2.600 filas acumuladas desde 2025 y trabaja con un filtro
que muestra hoy unas 146 filas (las vigentes). Todas las filas las carga una sola persona (columna «Ingresó FC» = Jonatan).

| Col | Nombre en la hoja | Qué es en realidad | Cómo se llena hoy | Observaciones |
|---|---|---|---|---|
| A | FACTURA | Proveedor (**más notas libres**) | Texto libre | Se usa para meter instrucciones: «(PAGO DEL 50%)», «(LA FC VA CONTRA LA NC 3-556 – YA SE IMPUTÓ)», «(50% 670 – 50% 671 PARA EL CASH FLOW)», «(Hacer la imputación cte-proveedor) sin recibo», «10/12». De las 25 facturas del pago del 10/12, **6 traen una instrucción escondida en el nombre**. |
| B | Ingresó FC | Quién la cargó | Siempre «Jonatan» | Columna oculta en la vista. |
| C | NRO FC | Punto de venta-número | Texto libre | Excel convierte «7-3909» en fecha «jul-09» (el importador ya lo corrige). Hay facturas sin número (órdenes de pago directas). |
| D | RUBRO | Rubro de gasto | Texto: Gastos operativos, Subcontrato, Materiales, Vehículos, EPP, ALQ SEG HYS OTROS GASTOS | Nombres distintos a los del sistema → el importador los traduce con un mapa (`MAPA_RUBROS`). |
| E | Periodo Facturado | Mes del gasto | Nombre de mes en texto («NOVIEMBRE») | **Sin año.** Es el campo que más errores provoca: define contra qué presupuesto se descuenta. |
| F | FF | Fecha de la factura | Fecha | No siempre coincide con el período (factura de noviembre por trabajo de octubre es normal). |
| G | Importe | Total a pagar | Moneda | En la hoja es el bruto; no hay columna de retenciones ni de NC. |
| H | DÍAS COMPROMISO | Plazo de pago pactado | 7 / 10 / 15 / 30 / «PARI PASSU» | «Pari passu» (entiendo que es «se paga cuando se cobra al cliente», a confirmar): no es un número. |
| I | ESTADO PAGO | Pagada o no | PENDIENTE / OK | Las pagadas siguen en la hoja (el importador las ignora). |
| J | Forma de pago | Cómo se paga | TRF / E CHEQ / (débito automático) | Un solo valor por fila: no admite cuotas ni cheques múltiples. |
| K | Estado | Aprobación | En la vista actual: Aprobada / Pendiente / Pre Aprobada / OP DIRECTA. En versiones anteriores de la hoja (y en el importador) también aparecen SIN OBRA / DESAPROBADA / SIN CARGAR | Mezcla dos cosas distintas: *el estado de aprobación* y *el tipo de comprobante* («OP DIRECTA» no es una factura, es una orden de pago). |
| L | F.COMP | Fecha comprometida | Fecha (agrupa por día de pago) | Es la fecha «política» (miércoles de pago). |
| M | cash flow | Fecha real de pago para el Cash Flow | Fecha, resaltada en magenta | **Es la que pasa a Finanzas.** No siempre coincide con F.COMP (p. ej. 9/12 → 10/12; o un e-cheque con F.COMP 1/1/27 y cash flow 10/12). |
| N | OBRA | Código de obra | Texto: «678», «2026-2», «648/2026», «varias» | **Una sola celda por factura**: si es de varias obras, se escribe en texto y se resuelve a mano. |
| O | APROBADOR | Quién aprueba | FURINI / ENRIQUE / PERALTA | A quién le pide Jonatan que apruebe la factura (Furini, Enrique, Peralta). **Dato de ayuda para Jonatan, sin relación con el Cash Flow** (decidido por Santiago el 9/12); la aprobación que cuenta es la de Santiago. |

**Fotografía de lo vigente hoy (146 filas):** Estado = Aprobada 71 · Pendiente 28 · OP DIRECTA 18 · Pre Aprobada 3 · en blanco 26 (filas vacías).
Forma de pago = TRF 114 · E CHEQ 6. Aprobador = Furini 78 · Peralta 18 · Enrique 9. Plazo = 30 días en 64 filas, el resto 7/10/15/«pari passu».
Fechas de pago concentradas: 10/12 (37), 16/12 (31), 23/12 (13), 30/12 (13), más cheques a 6/1, 3/2 y hasta 12/4.

**Cómo se relaciona con el resto**
- *Obra:* por código de texto (el importador lo convierte a id; si el código está repetido o inactivo no se puede asignar).
- *Proveedor:* **no hay tabla de proveedores**; es texto. El mismo proveedor aparece escrito de varias formas (hay tolerancia en el importador, pero es un parche).
- *Gasto proyectado (Operaciones):* se descuenta por la tupla **obra + rubro + período** (`gastoPorClave` en `proyeccionPresupuesto.js`), sumando el importe bruto de
  cada factura. Si el período no coincide, no descuenta.
- *Retenciones, banco:* viven en otros módulos; la planilla no los conoce.

---

## 2. El circuito actual, de punta a punta

```
Proveedor ─► Jonatan recibe la FC ─► la carga en la hoja (proveedor, nº, rubro, período, obra, importe, forma, plazo, fechas)
                                          │
         (Jonatan le pide la aprobación a Furini/Enrique/Peralta, fuera del sistema) y la marca Pre Aprobada → Aprobada
                                          │
                  (cuando está lista) Santiago copia las filas y las pega en «Importar facturas»
                                          │
              el importador clasifica: nueva / ya cargada / fecha cambiada / revisar / no aplica / error
                                          │
                       al confirmar se crea un movimiento (egreso, categoría factura, proyectado)
                                          │
        el Cash Flow descuenta ese importe del gasto proyectado de la obra+rubro+período  (si el período es correcto)
                                          │
                 el día de pago: se concilia con el banco → pasa a ejecutado (monto neto real)
```

**Dónde se corta la información (lo que hoy se pierde):**
1. **Ida sin vuelta:** el movimiento no guarda de qué fila de la hoja salió. Si la fila cambia después, el sistema no se entera. (Hoy el importador detecta «cambio de fecha»
   comparando proveedor+número+obra+importe, y solo si alguien vuelve a pegar la fila.)
2. **Datos que existen solo como texto:** prorrateos, pagos en mitades, NC aplicadas, «hacer imputación» — viven en el nombre del proveedor y se interpretan a mano.
3. **Un solo valor por fila:** una factura = una obra, una forma de pago, una fecha. La realidad tiene prorrateos, cuotas y cheques múltiples.

**Datos reales del Cash Flow hoy** (movimientos categoría factura, egreso, desde agosto): 663 facturas (522 ejecutadas · 141 proyectadas).
- **95 sin número de factura** (14%), 63 sin forma de pago, 10 sin obra.
- **0 vinculadas a un presupuesto** (`presupuesto_id` vacío en todas): el vínculo con lo proyectado es solo por la clave obra+rubro+período.
- **18 mencionan una NC en texto libre**, la tabla `notas` tiene **0 registros**.
- **6 prorrateadas** a mano (mismo número de factura repartido en varias obras, cargadas como filas separadas sin relación entre ellas).
- 136 con forma de pago e-cheque, sin guardar número de cheque ni fecha de emisión vs. débito.

---

## 3. Problemas detectados y qué los causa

| # | Problema (lo que contás) | Causa raíz | Cómo lo evita el módulo nuevo |
|---|---|---|---|
| 1 | Se cargan dos veces facturas ya incorporadas | Dos copias de la verdad (hoja y Cash Flow) y se compara por texto | Una sola factura con **clave única** (proveedor normalizado + número). Control de duplicados al cargar (también detecta proveedor escrito distinto, nº e importe iguales) y restricción en la base contra la duplicación exacta. |
| 2 | Se cambian fechas en la hoja y no llegan | No hay vínculo entre fila y movimiento | La factura **es** la fuente: un cambio de fecha genera una solicitud de cambio en tu bandeja. |
| 3 | Me olvido de importar alguna | Depende de que yo recuerde pegar | Toda factura que pasa a Pre Aprobada, Aprobada u OP DIRECTA llega sola a tu bandeja, con contador y alerta por antigüedad. |
| 4 | Períodos mal asignados → no descuenta el proyectado | Período como texto sin año, sin validar | Período como selector con año, **sugerido** a partir de la fecha/obra/rubro y **validado contra los presupuestos** de esa obra y rubro (avisa si no hay proyectado que descontar o si lo excede). |
| 5 | Pérdida de trazabilidad | El movimiento no guarda su origen | `factura_id` en cada movimiento + log de eventos inmutable. |
| 6 | Diferencias entre Jonatan y Finanzas | Dos datos distintos | Un solo dato. Pantalla de «diferencias» deja de ser necesaria. |
| 7 | NC/ND mal relacionadas | Texto libre, tabla `notas` sin uso, presupuesto usa bruto | Notas ligadas a la factura, con regla única de «importe efectivo» usada por Cash Flow, caja **y** presupuesto. |
| 8 | Varias obras = tratamiento manual | Una celda de obra por fila | Prorrateo nativo: la factura tiene N líneas de obra; al aprobar se generan N movimientos. |

Problemas **adicionales** que veo y que no mencionaste:
- **Proveedores sin maestro** (mismo proveedor escrito distinto): decidido mantenerlo como texto; se compensa con sugerencias al escribir y comparación tolerante de nombres.
- **«OP DIRECTA» y «SIN OBRA» no son facturas**: son órdenes de pago o gastos sin imputar. Hoy comparten columna de estado con la aprobación.
- **Plazo «pari passu»** y **fecha comprometida vs. fecha de pago** (dos fechas por fila, sin regla escrita sobre cómo se pasa de una a otra).
- **Cheques:** hoy se pierde fecha de emisión vs. fecha de débito y el número de cheque (eso complica conciliar con el banco; es lo que vengo haciendo a mano).
- **Facturas pagadas parcialmente** («PAGO DEL 50%»): se resuelve con dos filas y un texto; si una cambia, la otra no se entera.
- **Conciliación bancaria sin vínculo con la factura:** al cruzar el extracto no hay forma de marcar «esta factura ya salió» desde la factura; se hace movimiento por movimiento.
- **La hoja crece sin tope** (2.600+ filas) y se filtra a mano para ver «lo vigente».

---

## 4. Propuesta del módulo «Facturas a Pagar»

### 4.1 Modelo de datos (conceptual)

Todo en la misma base Supabase, con las mismas convenciones que hoy (RLS por rol, auditoría en `historial`).

| Tabla | Para qué sirve | Campos clave |
|---|---|---|
| `facturas` | El documento (las columnas de la planilla de Jonatan + lo nuevo) | id, **proveedor (texto, como hoy)**, tipo (FC / **NC** / **ND** / OP directa), nº de factura, rubro, período, fecha de la factura (FF), importe total, plazo (días / «a cobro»), **fecha comprometida y fecha de cash flow (libres)**, **aprobador de obra (dato informativo)**, estado de aprobación, estado de pago, ingresó (Jonatan), `factura_original_id` (para NC/ND) |
| `factura_obras` | Prorrateo | factura_id, obra_id, rubro_id, período, % o importe (el importe manda; el % se calcula) |
| `factura_pagos` | Instrumentos y cuotas de pago | factura_id, forma (transferencia / efectivo / e-cheque / cheque diferido / débito), importe, fecha pago o débito, fecha emisión (cheque), nº cheque, banco, estado (programado / pagado) |
| `factura_eventos` | Línea de tiempo inmutable | factura_id, quién, cuándo, qué (creó, editó, envió, aprobó, devolvió, anuló…), valor anterior y nuevo |
| `solicitudes_cambio` | Cambios propuestos sobre algo ya aprobado | factura_id, qué campos, **antes**, **después**, motivo, estado (pendiente / aceptada / rechazada), resuelta_por |
| `movimientos` (existente) | El Cash Flow | **+ `factura_id`, + `factura_obra_id`, + `factura_pago_id`** (columnas nuevas, opcionales: lo viejo sigue funcionando) |

Las 663 facturas ya cargadas **no se migran** ni se modifican: quedan como «legado» sin `factura_id`. Solo se vinculan las que haga falta (p. ej. las proyectadas vigentes), en una etapa posterior.

### 4.2 Cómo viaja una factura (versión simple, decidida por Santiago el 9/12)

1. **Jonatan carga la factura** (llega de un proveedor) en estado **Pendiente**. En este punto **no pasa nada** en el Cash Flow ni te aparece a vos.
2. **Cuando se la aprueban** (Furini, Enrique o Peralta, como hoy), Jonatan cambia el estado a **Pre Aprobada** (o **Aprobada** / **OP DIRECTA** si corresponde).
3. **Ahí te aparece a vos**, en un módulo tipo «Importador de facturas» (una lista de facturas para aceptar). Vos la mirás y la **aceptás**.
4. **Al aceptarla, va al Cash Flow** (como movimiento proyectado, descontando del presupuesto como hoy).

Los estados de Jonatan son los mismos de su hoja: `Pendiente` · `Pre Aprobada` · `Aprobada` · `OP DIRECTA` (y los viejos: `Desaprobada`, `Sin obra`, `Sin cargar`). Los tres últimos **no generan nada**. **Cambio del 14/12/2026:** `Pendiente` también genera la solicitud (apenas Jonatan guarda la factura le llega a Santiago); ver `sql/facturas_pendiente_dispara.sql`.

**Reglas para que no se te repita nada (los 8 casos, confirmados por Santiago el 9/12):**
- Una factura **te aparece una sola vez**. Si ya la aceptaste y Jonatan la pasa de Pre Aprobada a Aprobada, **no te vuelve a aparecer** (solo queda anotado).
- Si todavía no la miraste y pasa de Pre Aprobada a Aprobada, es **la misma** en tu lista, no se duplica.
- Si ya la aceptaste y Jonatan cambia **fecha, importe, obra, período o forma de pago**, eso te llega como **pedido de cambio** («antes → después») para que lo aceptes. El estado solo no te genera nada.
- Si ya la aceptaste y Jonatan la vuelve a Pendiente o Desaprobada, el Cash Flow **no se toca**; te llega un aviso para que decidas si la anulás. *(Confirmado por Santiago el 9/12.)*
- Si vos la devolvés o rechazás, Jonatan la corrige y la vuelve a marcar → te aparece de nuevo.
- Si se anuló y quieren cargarla otra vez, el sistema avisa que es duplicada de una anulada y pide confirmación.
- La base de datos **impide crear dos veces** el movimiento de una misma factura.

**Pago:** cada factura además tiene un estado de pago (Programada → Parcialmente pagada → Pagada), que marca la conciliación con el banco o vos; reemplaza el «PENDIENTE / OK» de la hoja.

> **Decidido:** el aprobador de obra (Furini, Enrique, Peralta) es solo un dato de ayuda para Jonatan (a quién pedirle que apruebe); no es un paso del sistema. La aprobación que cuenta para el Cash Flow es la de Santiago.

---

## 5. Pantallas

**Estilo:** mismo lenguaje visual que Finanzas/Operaciones/Directorio: sidebar, tarjetas `CARD`, chips de colores (`TONOS`), tipografías y componentes de `utilsDirectorio`. Nueva entrada de rol `facturas` (o `compras`) en `usuarios`, ruta `/facturas`, con su propio `ProtectedRoute`.

### 5.1 Módulo de Jonatan (`/facturas`)

1. **Inicio / Bandeja de trabajo** — tarjetas-contador que son también filtros: *Para completar* (borradores o datos incompletos) · *Devueltas por Finanzas* · *Vencen esta semana* · *Vencidas* · *Con NC/ND pendiente* · *Con cambio esperando a Finanzas*. Debajo, una lista con búsqueda por proveedor/número.
2. **Nueva factura** (formulario guiado, 3 pasos, con vista previa lateral):
   1. *Comprobante:* proveedor (texto con **sugerencias de los ya cargados** para evitar escribirlo distinto), tipo, número, fechas, importe, aprobador (dato de ayuda). **Chequeo de duplicado en vivo** (mismo proveedor + mismo número = bloquea; mismo número/importe/obra con el proveedor escrito distinto = advierte con las coincidencias a la vista; reutiliza `importarFacturas.js`).
   2. *Imputación:* una o varias líneas de obra + rubro + período. Botón «Dividir» para prorratear (por % o por importe); el contador muestra «Asignado $X de $Y — falta $Z» y no deja avanzar si no cierra. El período se **sugiere** y muestra el estado del proyectado («Obra 673 · Subcontratos · Oct: presupuestado $10 M, facturado $6 M, quedan $4 M»).
   3. *Pago:* plazo, forma, y **instrumentos de pago**: agregar tantos como haga falta (cuotas, cheques con fecha de emisión/débito/nº/banco, combinaciones). Valida que sumen el total.
3. **Detalle de factura** — Jonatan toca una factura de su sección de trabajo y ve los datos, el prorrateo, los instrumentos de pago, las observaciones de Finanzas y una **línea de tiempo** con cada cambio. Ahí mismo tiene el botón **«Agregar nota»** (NC o ND): carga **tipo, número e importe** y la factura muestra enseguida el **neto** (factura − NC + ND), con la lista de notas debajo. *(Decidido por Santiago el 9/12: «adjuntar» la nota = cargar sus datos, no subir un archivo.)* Como la nota cambia el importe a pagar, al cargarla le llega a Santiago como pedido de cambio (si la factura ya estaba incorporada) o se incorpora junto con la factura (si todavía no).
4. **Agenda de pagos** — vista calendario/semanal de lo programado, agrupada por la fecha de cash flow que puso Jonatan (reemplaza el filtro manual de la hoja; las dos fechas siguen siendo libres).

### 5.2 Módulo de Finanzas — nueva sección «Facturas»

1. **Bandeja de entrada** (lo que querés): lista única de novedades que requieren tu acción, ordenada por antigüedad, con tipo, factura, quién y hace cuánto. Tipos:
   *Factura nueva a aprobar (Pre Aprobada / Aprobada / OP DIRECTA)* · *Cambio de fecha* · *Cambio de importe/obra/período/forma de pago* · *Cambio de prorrateo* · *NC pendiente* · *ND pendiente* · *Anulación solicitada*.
2. **Pantalla de revisión** (al abrir una novedad): a la izquierda, los datos de la factura; al centro, **«antes → después»** resaltado; a la derecha, **«Impacto en el Cash Flow»**:
   qué movimientos se crean/modifican, de qué obra/rubro/período descuenta, cuánto proyectado queda, y el saldo de caja de la fecha afectada. Botones: **Aprobar · Aprobar parcialmente (dejando observación) · Devolver con comentario · Rechazar**.
3. **Historial de facturas:** quién cambió qué, valor anterior y nuevo, cuándo, quién lo aprobó y **qué movimientos del Cash Flow se tocaron** (link directo a cada uno). Reutiliza la lógica de `historial`.
4. **Control de diferencias** (útil en el piloto): compara lo que hay en facturas vs. lo que hay en el Cash Flow y la hoja; desaparece cuando se apaga el Excel.

---

## 6. Integración Jonatan ⇄ Finanzas

**Principios**
- **Una sola fuente de verdad:** `facturas`. El Cash Flow no se carga a mano para facturas (sigue pudiendo hacerse por «Nuevo movimiento» para casos fuera de circuito).
- **Lo aprobado es inmutable por Jonatan.** Para cambiarlo crea una solicitud de cambio.
- **La aprobación ejecuta el cambio en el Cash Flow en una sola transacción de base de datos** (función en Supabase): o se hacen todos los movimientos o ninguno. Además hay una restricción de unicidad `(factura_pago_id, factura_obra_id)` sobre los movimientos: **aunque alguien apriete dos veces o haya un error de sincronización, no se pueden generar movimientos duplicados**.
- **Todo evento queda en `factura_eventos`** (quién, cuándo, antes, después) y no se puede borrar.

**Tabla de eventos**

| Evento (lo dispara Jonatan salvo aclaración) | ¿Notificación a Finanzas? | ¿Requiere tu aprobación? | Efecto al aprobar |
|---|---|---|---|
| Estado pasa a **Pre Aprobada, Aprobada u OP DIRECTA** (por primera vez) | Sí | **Sí** | Crea los movimientos (1 por obra × instrumento de pago), proyectados, y descuenta del gasto proyectado |
| Estado cambia entre Pre Aprobada ↔ Aprobada ↔ OP DIRECTA en una factura **ya incorporada** | No (solo queda en la línea de tiempo) | **No** | Sin efecto: no se vuelve a sugerir |
| Cambio de fecha de vencimiento/pago (ya aprobada) | Sí | **Sí** | Actualiza fecha del movimiento, marca «reprogramado» con la fecha original (igual que hoy) |
| Cambio de importe / obra / período / rubro | Sí | **Sí** | Recalcula movimientos y descuenta/devuelve el proyectado |
| Cambio de forma de pago o instrumentos | Sí | **Sí** | Regenera los movimientos de pago afectados |
| Cambio de prorrateo (% o importes) | Sí | **Sí** | Ajusta los movimientos por obra |
| NC / ND agregada | Sí | **Sí** | Ajusta el importe efectivo (ver sección 8) |
| Observación | Aviso | No | Sin impacto financiero |
| Anulación de factura incorporada | Sí | **Sí** | Reversión controlada: los movimientos pasan a «no cumple» (nunca se borran) y se libera el proyectado |
| Factura devuelta / rechazada (la dispara Finanzas) | Aviso a Jonatan | — | Vuelve a Jonatan con comentario |
| Pago marcado como realizado (conciliación bancaria) | Aviso | No | Movimiento a «ejecutado» con el monto neto del banco |

**Reglas del tipo «qué pasa si…»**
- Jonatan edita una factura *antes* de que la apruebes → edición libre (no hay nada en Cash Flow que proteger); queda en la línea de tiempo.
- Jonatan edita una factura *después* → los cambios se guardan como **borrador de cambio** y la factura sigue mostrando el valor vigente hasta que aceptes. Si rechazás, vuelve el valor anterior y se le explica por qué.
- Hay **varias solicitudes de cambio pendientes** sobre la misma factura → se muestran juntas en una sola revisión (no hay que aprobarlas en cierto orden).
- Finanzas modifica algo en el Cash Flow a mano (por ejemplo reprograma una fecha) → **la factura de Jonatan se actualiza sola, sin avisarle nada** (decidido por Santiago el 9/12). Jonatan simplemente ve la fecha real en su lista. El cambio queda anotado en la línea de tiempo de la factura, y se conserva la regla «reprogramado + fecha original» que hoy usa el importador.

---

## 7. Casos de uso

Cada uno con su resultado esperado.

| # | Situación | Qué hace el sistema |
|---|---|---|
| 1 | **Factura simple** a una obra por transferencia | Jonatan carga → la pasa a Pre Aprobada → llega sola a tu bandeja → aprobás → 1 movimiento proyectado; descuenta del proyectado de obra+rubro+período. |
| 1b | **Pre Aprobada que ya aprobaste y Jonatan pasa a Aprobada** | No aparece de nuevo en tu bandeja; el cambio de estado queda registrado y nada más. |
| 1c | **Aprobada u OP DIRECTA cargadas directamente** | Llegan a tu bandeja igual que una Pre Aprobada (una sola solicitud por factura). |
| 2 | **Cambia el vencimiento** de una ya incorporada (10/12 → 20/12) | Notificación «FC X modificó su fecha: 10/12 → 20/12». Aceptás → el movimiento pasa al 20/12, queda «reprogramado» con fecha original 10/12 y la línea de tiempo registra todo. Rechazás → sigue el 10/12. |
| 3 | **Cambia el importe** (corrección) | Solicitud con antes/después; el impacto muestra la diferencia en el proyectado y en la caja. |
| 4 | **Cambia el período** | Muestra que el proyectado de un período se libera y el de otro se descuenta; advierte si el nuevo período no tiene presupuesto. |
| 5 | **NC de $2 M sobre una FC de $10 M** | Notificación «NC pendiente de revisión»; al aprobar, importe efectivo $8 M en Cash Flow y presupuesto. La factura muestra «$10 M − NC $2 M = $8 M». |
| 6 | **Varias NC / varias ND** sobre la misma factura | Se listan todas con su estado; el efectivo = total + ΣND − ΣNC. |
| 7 | **NC que llega después de pagada** la factura | No toca el movimiento ejecutado (el banco ya salió). Se crea un **crédito a favor** con el proveedor (visible como saldo a aplicar en la próxima factura del mismo proveedor). |
| 8 | **NC rechazada o anulada** | Queda en el historial, sin efecto; el importe vuelve al original. |
| 9 | **Prorrateo 30/25/45 de $10 M** | Aprobada → 3 movimientos ($3 M, $2,5 M, $4,5 M), cada uno a su obra/rubro/período; los 3 muestran «parte de FC X». |
| 10 | ~~Prorrateo + NC~~ | **Descartado por Santiago el 9/12:** no va a pasar, no se desarrolla. |
| 11 | **Redondeo** (p. ej. $10.000.001 en tres partes) | Se calcula en centavos; la **diferencia de centavos se asigna a la línea de mayor importe**, de modo que la suma siempre cierra exacto. |
| 12 | **Factura parcialmente asignada** (falta repartir) | No se puede enviar: «asignado $7,5 M de $10 M». (Alternativa a discutir: permitir «sin asignar» solo hasta Preaprobada.) |
| 13 | **Cambia el prorrateo** después de aprobada | Solicitud con el antes/después por obra; al aceptar se ajustan los movimientos de cada obra. |
| 14 | **Pago en mitades** («PAGO DEL 50%») — hoy son 3 de las 25 del 10/12 (Fuster, Nuevo Horizonte, Sotil); Palazetti es otro caso: prorrateo 50% obra 670 / 50% obra 671 | Una factura, 2 instrumentos de pago (50% el 10/12, 50% el 18/12). Un solo documento, dos movimientos; si cambia uno, no «desaparece» el otro. |
| 15 | **Pago con 9 e-cheques** (caso real: P Y E REDES, 9 cheques de $6.493.116) | Un solo documento con 9 instrumentos (nº, banco, fecha de emisión y de débito). Cada cheque es un movimiento en su fecha de débito; al ver el extracto, se concilia por nº de cheque. |
| 16 | **Pago combinado** (transferencia + cheque) | Instrumentos mixtos; valida que sumen el total. |
| 17 | **Duplicado exacto** | Se bloquea: «Ya existe FC 0001-00001234 de X (cargada el 3/12 por Jonatan)». |
| 18 | **Duplicado probable** (proveedor mal escrito, mismo nº e importe; o mismo proveedor+importe+obra con nº distinto) | Se advierte con las coincidencias; Jonatan confirma o corrige. |
| 19 | **Período sin proyectado** | Aviso: «Obra 673 · Subcontratos · Nov no tiene presupuesto: la factura no descuenta nada; ¿es el período correcto?». |
| 20 | **Factura mayor al proyectado** | Aviso de sobregiro («Obra X · Rubro Y: presupuestado $10 M, facturado $12 M»). Sigue el circuito, pero queda visible. |
| 21 | **Factura anulada después de incorporada** | Reversión: los movimientos pasan a `no_cumple`, se libera el proyectado y todo queda trazado. Nunca se borra. |
| 22 | **OP directa** (sin factura) | Tipo propio, sin obra obligatoria ni rubro de obra; circuito más corto. |
| 23 | **Debe «imputarse cte-proveedor sin recibo»** (caso Link Up) | Una **etiqueta/tarea contable** en la factura («requiere imputación»), no un texto en el nombre del proveedor. |
| 24 | **Retenciones** | **Fuera del módulo** (decidido el 9/12): se siguen manejando como hoy, en Finanzas. |
| 25 | **Proveedor pari passu** | Jonatan pone «pari passu» como plazo y **elige él la fecha** que corresponda (decidido el 9/12). El sistema no calcula nada. |

---

## 8. Impacto exacto en el Cash Flow

**Regla de generación:** por cada **(línea de obra × instrumento de pago)** se crea un movimiento con:
`tipo = egreso · categoria = factura · estado = proyectado · obra_id · rubro_id · período · monto_bruto · fecha_pago · forma_pago · número_factura · proveedor · factura_id · factura_obra_id · factura_pago_id`.
Con eso el Cash Flow, el presupuesto y las proyecciones siguen funcionando **sin cambios**, porque ven exactamente el mismo tipo de movimiento que hoy.

Ejemplo: FC $10 M, 3 obras (30/25/45), pago 50% el 10/12 y 50% el 18/12 → **6 movimientos** (3 obras × 2 fechas): $1,5 M · $1,25 M · $2,25 M en cada fecha. En presupuesto, cada obra descuenta el total de su línea ($3 M · $2,5 M · $4,5 M) de su período. La suma de los 6 = $10 M.

| Operación | Movimientos | Gasto proyectado (Operaciones) | Caja / fechas |
|---|---|---|---|
| Aprobar factura | Crea los movimientos | Resta el importe de obra+rubro+período (`gastoReal`); el saldo proyectado baja (tope en 0) | Aparecen en las fechas de pago |
| Cambio de fecha | Actualiza `fecha_pago`; `estado_proyeccion = reprogramado`, guarda `fecha_pago_original` | Sin cambio | El importe se mueve de fecha |
| Cambio de importe | Actualiza `monto_bruto` | Cambia lo que se descuenta | Cambia el saldo |
| Cambio de período | Mueve `periodo` | Libera un período y descuenta el otro | Sin cambio |
| NC / ND aprobada | Ajusta el **importe efectivo** de las líneas | Se descuenta el efectivo | Cambia el saldo |
| Anulación | Movimientos a `no_cumple` | Se libera el proyectado | Se quita de la caja |
| Pago realizado | `estado = ejecutado`, `monto_neto` = lo debitado | Sin cambio | Reemplaza lo proyectado por lo real |

**Antes de construir hay que resolver una inconsistencia que ya existe:** hoy el gasto que se descuenta del presupuesto (`gastoPorClave`) suma `monto_bruto`, mientras que la tabla `notas` se usa solo para el saldo de caja. Con NC reales, caja y presupuesto dirían cosas distintas. Propongo una **única función de «importe efectivo»** (bruto + ND − NC) que usen los tres; se escribe con pruebas automáticas antes de tocar nada más (etapa 1).

**Facturas legado (ya cargadas):** siguen exactamente como están. Las facturas nuevas conviven con ellas; cuando una factura nueva coincida con una legado (mismo proveedor y número), el sistema la marca como «ya incorporada manualmente» y ofrece **vincularla** en lugar de duplicarla.

---

## 9. Seguridad y trazabilidad

- **Auditoría total:** cada cambio queda en `factura_eventos` (quién, cuándo, campo, antes, después). Sin permiso de borrar ni editar eventos. Se complementa con `historial` (triggers) para las tablas nuevas.
- **Permisos por rol y por persona** (mismo patrón que `permisos.js` + políticas RLS en SQL, como `presupuestos_solo_santiago_finanzas.sql`):
  Jonatan crea/edita facturas no aprobadas y propone cambios, **no escribe en `movimientos`**. Solo la función de aprobación (ejecutada por quien vos definas) escribe en `movimientos`. Esa restricción va en la **base de datos**, no solo en pantalla.
- **Idempotencia:** claves únicas en facturas y en los movimientos generados, y la aprobación corre en una transacción.
- **Sin borrado:** las facturas se anulan, no se borran. Los movimientos revertidos pasan a `no_cumple`.
- **Backups previos a cada etapa de migración** y despliegue a Vercel recién con la etapa validada en localhost.

---

## 10. Plan de implementación por etapas

Cada etapa: se desarrolla y prueba en localhost → la validás vos → recién entonces la siguiente. **Nada de esto modifica Finanzas, Operaciones ni Directorio** salvo agregar columnas opcionales a `movimientos` (etapa 1) y una sección nueva en el menú (etapa 3).

| Etapa | Qué incluye | Se valida cuando… |
|---|---|---|
| **0. Decisiones y datos** | Confirmar los pendientes de la sección 12; revisar con Jonatan lo que no pude ver de la hoja (fórmulas, desplegables, colores, columnas ocultas) | Reglas de la hoja escritas y confirmadas por Jonatan |
| **1. Base técnica** | Tablas nuevas + RLS + auditoría; columnas `factura_id` etc. en `movimientos`; rol `facturas`; **función única de importe efectivo** (caja + presupuesto + NC) con pruebas; función de aprobación transaccional con pruebas | Todas las pruebas pasan y el Cash Flow actual da exactamente los mismos números que hoy |
| **2. Carga de Jonatan (sin tocar el Cash Flow)** | Nueva factura, lista, detalle, detección de duplicados (reutiliza `importarFacturas.js`), validación de período contra presupuesto, prorrateo, instrumentos de pago. | Jonatan carga una semana real **en paralelo al Excel** y los totales coinciden |
| **3. Bandeja de Finanzas y aprobación** | Bandeja (**reemplaza a «Importar facturas»**, que se saca del menú), pantalla de revisión con impacto, aprobar/devolver/rechazar, creación de movimientos, historial | Una semana piloto en la que **vos aprobás desde el sistema en lugar de pegar** y el Cash Flow da lo mismo que por el importador |
| **4. Cambios después de aprobar** | Solicitudes de cambio (fecha, importe, obra, período, forma de pago, prorrateo) con aceptar/rechazar | Probado con cambios reales; el historial refleja todo |
| **5. NC / ND y prorrateo avanzado** | Notas vinculadas, NC posteriores al pago, créditos a favor | Totales de caja y de presupuesto coinciden con casos armados a mano |
| **6. Pagos múltiples, alertas y conciliación** | Cheques múltiples, cuotas, agenda de pagos, alertas de vencimiento, marcar pagada desde la conciliación bancaria (por nº de cheque) | Un extracto real concilia facturas sin tipeo |
| **7. Apagar la planilla** | Migrar el histórico que haga falta, (opcional) cruce con «Mis Comprobantes Recibidos» de ARCA para detectar facturas que llegaron y nadie cargó | Dos ciclos de pago completos sin usar Excel |

**Pruebas:** la lógica (duplicados, prorrateo y redondeo, importe efectivo, cálculo de impacto, aprobación) va en `src/lib` como funciones puras con tests, igual que el resto del proyecto (hoy 162 pasan). Se agregan al correr `npm test`.

---

## 11. Riesgos y cómo se manejan

| Riesgo | Mitigación |
|---|---|
| Que el sistema nuevo y el Excel digan cosas distintas durante el piloto | Pantalla de diferencias + etapas 2 y 3 en paralelo con el Excel |
| Romper el cálculo del proyectado/caja | La función de importe efectivo y la regla de generación de movimientos se prueban contra el Cash Flow actual antes de usarse; los movimientos creados son del mismo tipo que hoy |
| Que Jonatan no adopte la herramienta | Se diseña con él; la carga debe ser más rápida que la hoja (plantillas por proveedor, copiar de la anterior) |
| Datos viejos mal cargados | No se migran; se vinculan solo los que hagan falta |
| Bandeja saturada | Agrupar y permitir **aprobar en lote** las facturas simples y sin alertas |

---

## 12. Decisiones y datos que necesito de vos

Cada pregunta con mi recomendación entre paréntesis.

### Decididas por Santiago (9/12/2026)

1. **El único aprobador de Finanzas es Santiago Verdinelli.** Solo él aprueba y solo su aprobación escribe en el Cash Flow.
2. **«Aprobador» (Furini, Enrique, Peralta) es un dato informativo de la planilla**: a quién le pide Jonatan que apruebe la factura. No es un paso del sistema ni tiene que ver con el Cash Flow; se guarda como un campo más (texto o desplegable), sin permisos ni flujo asociados. **Se elimina el estado «En revisión de obra»** y la etapa 2b.
3. **No hay maestro de proveedores ni CUIT.** El proveedor es texto, como hoy. El control de duplicados usa lo que ya hace el importador (comparación tolerante del nombre + número de factura + importe + obra), no clave por CUIT.
4. **El módulo contiene lo que dice hoy el Excel de Jonatan**: mismas columnas y mismo criterio, más lo que se agregó en esta propuesta (prorrateo, notas, pagos múltiples, trazabilidad).
5. **Fecha comprometida y fecha de cash flow: libres para Jonatan.** Son dos campos de fecha editables sin regla ni validación cruzada. El sistema no las calcula ni las corrige.
6. **Solicitud automática:** cuando el estado de Jonatan es **Pre Aprobada, Aprobada u OP DIRECTA**, la factura va sola a la bandeja de Santiago. **Si Santiago ya la aprobó como Pre Aprobada y Jonatan la pasa a Aprobada, no se vuelve a sugerir.** Detalle en la sección 4.2.

### Resueltas por Santiago (9/12/2026)

7. **Rol de Jonatan:** rol nuevo `facturas`, solo para **jluchetti@psdata.com.ar**.
8. **Jonatan no ve el Cash Flow ni los saldos.** Solo facturas y fechas de pago.
9. **«Pari passu»:** Jonatan escribe «pari passu» y **elige él la fecha**; el sistema no genera nada.
10. **NC posterior al pago:** crédito a favor con el proveedor, sin tocar el movimiento ya ejecutado.
11. **Prorrateo de una NC:** **descartado** («no va a pasar nunca»); no se desarrolla.
12. **Moneda:** siempre pesos.
13. **Retenciones:** fuera del módulo; se siguen manejando como hoy.
14. **Hoja de Jonatan:** **no tiene fórmulas**. Quedan por mirar solo desplegables, colores y columnas ocultas (no cambian el diseño).
15. **Sin adjuntos.**

### Pendiente (asumo esto si no decís otra cosa)

16. **La pantalla «Importar facturas» actual se reemplaza por el módulo nuevo** (decidido por Santiago el 9/12). Se la saca del menú cuando la bandeja de la etapa 3 esté validada; mientras tanto queda para no frenar el trabajo. Su lógica (`importarFacturas.js`) se reutiliza dentro del módulo nuevo.

---

## Anexo A — Qué reutilizamos del código actual

- `src/lib/importarFacturas.js`: parseo de montos/fechas/períodos, mapa de rubros y formas de pago, normalización de número de factura (`normalizarNro`), comparación tolerante de proveedor (`mismoProveedor`), clasificación (nueva / cargada / cambio / revisar / omitida / error), reprogramación (`construirActualizacionFecha`). → pasa a ser el **motor de control de duplicados y de cambios**.
- `src/lib/proyeccionPresupuesto.js`: cómo una factura descuenta el proyectado (`gastoPorClave`). → no se modifica; solo se ajusta el importe efectivo.
- `src/lib/historial.js` + tabla `historial`: auditoría y textos legibles de cambios.
- `src/pages/finanzas/components/ModalNotas.jsx` + tabla `notas`: punto de partida para NC/ND (hoy sin uso).
- `src/lib/permisos.js` + SQL de políticas: patrón de permisos por persona y rol.
- `src/pages/directorio/utilsDirectorio.jsx` (`CARD`, `TONOS`, íconos) y `SidebarFinanzas`: componentes visuales.
- `ProtectedRoute` + `usuarios.rol`: se agrega el rol nuevo y su ruta.
