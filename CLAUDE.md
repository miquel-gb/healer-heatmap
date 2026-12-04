# Proyecto: wcl-cd-heatmap
App que muestra heatmaps de uso de CDs de healers y la timeline del boss (fases y habilidades) en el top 25
de kills de cada boss con una composición de healers concreta, usando Warcraft Logs API v2.
La especificación completa está en SPEC.md: léela antes de cada hito.

## Reglas
- Todo en TypeScript, un solo package.json (pnpm), desplegado en Cloudflare Pages + Functions + D1.
- Solo functions/ y src/server hablan con WCL; el secreto nunca llega al navegador. src/web no importa src/server.
- Lo común va en src/shared (esquema zod, compFilter, lógica de timeline).
- Nada se carga al arrancar la web: cada boss se carga con su botón vía /api/boss.
- Métrica de ranking por defecto: Speed (alternativa: Execution). Progress no se usa (no devuelve nada con el filtro de composición).
- Orden de los kills cargados: por ranking (defecto) o por fecha, reordenando en el navegador sin coste de API.
- Un kill guardado en D1 no se vuelve a pedir nunca. Los rankings caducan (TTL configurable).
- Nunca hardcodear IDs de encounters, zonas, clases, specs, hechizos ni habilidades del boss: vienen de la API o de config/*.yaml.
- Toda llamada a WCL pasa por src/server/wcl/client.ts (control de puntos). Nunca imprimir el secreto.
- Antes de modelar un campo JSON de WCL, guarda una respuesta real en tests/fixtures y modela a partir de ella.
- Lógica de agregación y del filtro de composición en funciones puras con tests (Vitest).
- Trabaja hito a hito (SPEC.md §10): propone plan, implementa, ejecuta tests, resume y para.

## Comandos
- pnpm app            # launcher window (Electron): build if changed + migrate + serve on http://healer.localhost:8790
                      # (port changeable in the window, saved in .launcher.json; also Stop, Clear database, tray)
                      # + open browser; closing asks tray or quit. Same as "Healer heatmap.cmd" / scripts/create-shortcut.ps1
- pnpm start          # same launcher in the console (scripts/start.mjs); both share scripts/server.mjs
- pnpm dev            # gen-catalogs + vite build + wrangler pages dev (D1 local)
- pnpm dev:web        # Vite dev server only (proxies /api to :8788)
- pnpm build          # gen-catalogs + vite build into dist/
- pnpm typecheck      # Workers + web tsconfigs
- pnpm test
- pnpm tools ping | measure-cost | rankings | kill | casts | boss-events | discover-cds | discover-boss-abilities | damage-graph
- pnpm db:migrate     # aplica migrations/ a D1 local o remoto
