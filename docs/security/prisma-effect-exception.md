# Excepción temporal: Prisma / Effect

- **Fecha:** 2026-12-17
- **Advisory:** GHSA-7589-6fvf-x4pw (Effect ReDoS en `Schema.TemplateLiteral`).
- **Cadena afectada:** `prisma@7.10.1` → `@prisma/config@7.10.1` → `effect@3.20.0`.
- **Alcance:** CLI/configuración de Prisma; no se usa `effect` desde el código de negocio de FORSETI.
- **Mitigación aplicada:** Prisma 7 con adaptador MariaDB explícito, URL fuera del schema en `prisma.config.ts`, dependencia `cross-spawn` transitiva fijada a 8.0.0 y sin exponer herramientas Prisma al usuario final.
- **No aceptado:** `overrides.effect=4.2.1`. Reproduciblemente rompe `prisma generate` al cargar la configuración (`TypeError: Cannot read properties of undefined (reading 'right')`).
- **Condición de retirada:** actualizar a una release estable de Prisma que resuelva la cadena sin override incompatible; repetir instalación limpia, `prisma generate`, TypeScript, tests, build y auditoría antes de retirar esta excepción.
- **Puerta de producción:** backup verificable y comparación PRE/POST de conteos e IDs de datos; prohibidas migraciones destructivas.
