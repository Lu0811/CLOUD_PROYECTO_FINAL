# Conexión de un ZKTeco real — procedimiento pendiente de hardware

La recepción técnica cloud está habilitada. El ensayo usa dos marcaciones ficticias,
HTTP hacia AdmsDevice dentro de Docker y RDS real; no valida un modelo ZKTeco.
No se calculan asistencias ni se identifican trabajadores automáticamente.

1. Identificar modelo/firmware, SN, IP fija y zona IANA. Usar identidad nueva por
   nodo/dispositivo; no convertir una identidad sintética ni reutilizar la temporal.
2. Con el mecanismo de provisión existente, generar token fuera de Git (directorio
   0700); añadir solamente la entrada nueva a `FOG_NODE_AUTH` en `fog_auth` y al
   JSON del registro backend. Declarar `origin: physical`, SN y timezone. Conservar
   todas las entradas previas. El backend carga su registro al arrancar: planificar
   un refresco in-place mediante Terraform, con plan revisado/autorizado.
3. Configurar `compose.physical.yaml` como proyecto independiente: identidad propia,
   volumen SQLite propio, `FOG_ADMS_SERIAL`, IP permitida del reloj y binding a la
   interfaz LAN. Montar token read-only mediante override privado. Configurar
   `FOG_SYNC_URL` del API Gateway y `FOG_TELEMETRY_URL` del CloudFront existentes.
4. Comprobar los flags cloud y disponibilidad del consumer antes de habilitar
   `FOG_SYNC_ENABLED=true` y `FOG_PHYSICAL_SYNC_ENABLED=true`. El ensayo temporal
   terminó con ambos switches locales false y contenedor detenido.
5. En el reloj, configurar servidor ADMS con IP LAN/puerto del Fog (no la URL RDS).
   Verificar SN y reloj/zona. Enviar una marcación de prueba con PIN ficticio.
6. Consultar `docker logs <nodo>`, `docker exec <nodo> node src/cli.js status` y
   `docker exec <nodo> node src/cli.js held`. ACK ADMS prueba persistencia local;
   accepted/outbox prueba aceptación SQS, no procesamiento RDS.
7. Mediante acceso autorizado de lectura a RDS, buscar por `node_id`/`event_id` en
   `fog_ingested_events`, sus aliases en `fog_event_identifiers` y resultado en
   `fog_processing_results`. Exigir `physical-receipt-v1`, processed y
   attendance/pairing not_evaluated. Conservar desconocidos para revisión.
8. Si no hay contacto, revisar IP/puerto, firewall/VLAN y origen observado por
   Docker; no ampliar indiscriminadamente la allowlist. Un 403 indica SN/IP;
   400 indica tabla/formato; 409 conflicto; 503 persistencia. Para outbox bloqueado,
   corregir causa antes de `resume --event-id ID`. Nunca borrar volumen ni purgar.

Dependen del firmware: ADMS soportado, `table=ATTLOG`, status/verify/workCode,
columnas reservadas, ACK `OK: N`, stamps/históricos, reenvíos y conservación local,
precisión/ambigüedad DST y sentido de entrada/salida. No inferir dirección sin
pruebas. No solicitar ni guardar fotos, huellas, rostros o plantillas.

Rollback: conservar imágenes y configuración anteriores; deshabilitar ingestión/
procesamiento con un nuevo plan Terraform autorizado si corresponde. Para retirar
un cliente, detenerlo y revocar únicamente su token/entrada, respetando las cachés
(ingestion 30 s, consumer 60 s) y el registro backend inyectado. No restaurar un
secreto completo desde un backup antiguo: podría eliminar identidades posteriores.
