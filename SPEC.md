# Ficha de desarrollo – Heatmap de CDs de healers (Warcraft Logs)

Dec 4, 2026 · @Miquel

> Guía para arrancar y conducir el desarrollo en una sesión de Claude Code. Pensada para guardarse en el repo como `SPEC.md` y referenciarse desde `CLAUDE.md`. Avanza hito a hito: cada uno tiene criterio de aceptación.

## 1. Objetivo y alcance

App que, a partir de la API v2 de Warcraft Logs (WCL), muestra **dónde usan sus cooldowns los healers** en los mejores kills de cada boss, para planificar la rotación de CDs del roster propio.

**Qué debe permitir (v1):**

- Elegir **raid → boss → dificultad** (Heroico / Mítico por separado).
- **Cargar cada boss bajo demanda** con su propio botón: al abrir la app no se descarga nada.
- Al pulsarlo, traer el **top 25 kills** (configurable) **que cumplan la composición de healers elegida**, filtrando ya en la propia consulta a Warcraft Logs.
- Métrica de ranking **Speed por defecto**, con *Execution* como alternativa.
- **Ordenar los kills cargados** por posición en el ranking (por defecto) o **por fecha** (más antiguos primero), para acercarse a cómo se mató el boss durante el progress.
- Ver un **heatmap**: eje X = tiempo del combate, eje Y = cada CD (agrupado por spec), color = % de kills en que ese CD se usó en esa ventana.
- Ver sobre el mismo eje de tiempo una **línea temporal del boss**: bandas de fase y marcas de sus habilidades, para saber a qué mecánica responde cada CD.
- Cambiar la **normalización del tiempo**: segundos absolutos, % del combate, o relativo a cada fase.

**Fuera de alcance en v1 (ver hito 11):** superponer la curva de daño recibido, comparar contra los logs de tu guild, exportar a nota de MRT/plan de CDs.

## 2. Decisiones técnicas (stack recomendado)

La idea central: **cada boss se carga cuando lo pides, y lo que ya se descargó no se vuelve a pedir nunca**. Todo es **un único proyecto TypeScript** desplegado en Cloudflare Pages: la web estática y unas pocas **Pages Functions** (`/api/...`) viven en el mismo repo y salen en el mismo deploy. Las funciones son lo único que habla con Warcraft Logs y lo único que conoce el `client_secret`; también guardan la caché compartida para todos los healers de la guild.

| Pieza | Tecnología | Por qué |
| --- | --- | --- |
| Lenguaje | **TypeScript en todo**, un solo `package.json` con **pnpm** | Un lenguaje, un tooling, y los tipos de la respuesta de la API se comparten entre funciones y web. |
| Acceso a WCL | **Cloudflare Pages Functions** con `fetch` nativo y **`zod`** para validar | Se ejecutan solo cuando pulsas "Cargar"; guardan el secreto como variable de entorno cifrada. |
| Caché compartida | **Cloudflare D1** (SQLite) | Datos por kill (no cambian nunca) y rankings con caducidad; consultas por boss y borrado por temporada con una sentencia SQL. |
| Caché del navegador | **IndexedDB** (con `try/catch`) | Recordar lo ya cargado por boss y mostrar "cargado hace 2 h · Actualizar". |
| Web | **React + Vite**, **Apache ECharts** (heatmap y pistas de timeline con zoom sincronizado) | ECharts permite varias rejillas con el mismo eje X, ideal para apilar fases, habilidades del boss y CDs. |
| Scripts de apoyo | `tsx` en local (`pnpm tools ...`) | Medir coste de consultas, generar catálogos de CDs y de habilidades del boss. |
| Desarrollo local | **`wrangler pages dev`** con D1 local | Mismo entorno que producción en tu máquina. |
| Hosting | **Cloudflare Pages + Functions + D1** | Un solo deploy; para una guild deberían bastar los planes gratuitos (comprobarlo al montarlo). |
| Tests | **Vitest**, con fixtures de respuestas reales | Las fixtures permiten testear sin gastar puntos. |

**¿Penaliza centrarlo todo en una tecnología?** No de forma apreciable en este proyecto. Lo único que se pierde es la comodidad de pandas/polars para explorar datos, pero aquí el volumen es pequeño (25 kills por boss) y la agregación se hace en el navegador, que es TypeScript de todos modos. A cambio se gana mucho: la lógica de binning y de fases se escribe una sola vez, si cambia el formato de la respuesta el compilador avisa en ambos lados, y Claude Code trabaja con un solo conjunto de comandos y tests.

**Por qué no consultar la API directamente desde el navegador:** el flujo de credenciales de cliente exige guardar el secreto en un servidor, y sin caché compartida cada healer gastaría puntos por su cuenta. La función hace de intermediario fino: comprueba la caché, pide a WCL solo lo que falta y devuelve el resultado.

## 3. API de Warcraft Logs: lo que hay que saber

- **Endpoint público:** `https://www.warcraftlogs.com/api/v2/client` (GraphQL).
- **Auth:** OAuth2 *client credentials*. Se crea un cliente en la página de gestión de clientes de WCL y se pide el token con `POST https://www.warcraftlogs.com/oauth/token` (`grant_type=client_credentials`, basic auth con `client_id:client_secret`). Solo da acceso a datos públicos, que es lo que necesitamos (los kills rankeados son públicos).
- **Rate limit por puntos**, que se reinician cada hora: 3.600 puntos/hora sin suscripción, 9.000 con Gold y 18.000 con Platinum. El coste de cada consulta **no está documentado**: hay que medirlo (hito 0). Consultar siempre `rateLimitData { limitPerHour pointsSpentThisHour pointsResetIn }` y, si quedan pocos puntos, devolver un resultado parcial con aviso en vez de fallar.
- **Uso comercial** (anuncios, suscripciones, venta de datos) requiere aprobación previa de WCL. Para uso interno de la guild no aplica.
- Varios campos (`fightRankings`, `playerDetails`, `events.data`, `table`) devuelven **JSON sin tipar**: hay que inspeccionar respuestas reales, guardarlas como fixtures y escribir esquemas `zod` a partir de ellas.
- **Esquema navegable:** usar Altair o el explorador de la propia web para comprobar nombres de campos y valores de enums antes de codificar; no fiarse de ejemplos antiguos.

### Consultas clave

**a) Descubrir raids, bosses y dificultades** (no hardcodear IDs: cambian cada temporada)

```graphql
query Zones {
  worldData {
    expansions { id name zones { id name
      difficulties { id name }
      encounters { id name } } }
  }
}
```

**b) Top kills de un boss, ya filtrados por composición**

```graphql
query Rankings($enc: Int!, $diff: Int!, $metric: FightRankingMetricType!, $page: Int!, $filter: String) {
  worldData { encounter(id: $enc) {
    name
    fightRankings(difficulty: $diff, metric: $metric, page: $page, filter: $filter)
  } }
  rateLimitData { pointsSpentThisHour limitPerHour pointsResetIn }
}
```

De cada entrada interesa: código de report, `fightID`, guild, duración y fecha. Dificultades habituales: 3 Normal, 4 Heroico, 5 Mítico (confirmarlo con la consulta a). Otros argumentos útiles: `serverRegion` (p. ej. solo EU) y `partition` (por defecto la más reciente).

**Formato del filtro de composición.** El argumento `filter` usa la misma sintaxis que la búsqueda avanzada de la web (en la URL aparece como `search=`). Ejemplos reales sobre la zona 53, boss 3470:

| Qué se marcó en la web | Parámetro en la URL | Cadena para `filter` |
| --- | --- | --- |
| Un Holy Paladin (cualquier número) | `search=6.1.-1` | `6.1.-1` |
| Dos Holy Paladin | `search=6.1.2` | `6.1.2` |
| Holy Priest + Mistweaver + Preservation | `search=5.2.-1%2C7.2.-1%2C13.2.-1` | `5.2.-1,7.2.-1,13.2.-1` |

Cada término es `<classId>.<specId>.<cantidad>` y los términos se separan con comas (`%2C` en la URL):

- `classId` / `specId`: IDs de clase y de spec de WCL. Confirmados por los ejemplos: Monk 5 (Mistweaver 2), Paladin 6 (Holy 1), Priest 7 (Holy 2), Evoker 13 (Preservation 2). El resto **no se hardcodea**: se obtiene de `gameData { classes { id name slug specs { id name slug } } }` y se valida con un test que reproduzca estos tres ejemplos.
- `cantidad`: `-1` = al menos uno; un número = esa cantidad. **Pendiente de comprobar** si `2` significa "exactamente 2" o "al menos 2": comparar los resultados de `6.1.2` con los de la web.
- **Pendiente de comprobar** que `filter` en la API se comporta igual que `search=` en la web (mismo número de resultados para la misma cadena). Es parte del hito 2.

**Métrica de orden.** Las opciones de la web se dividen en dos grupos:

- *Guild* (Progress, **Speed**, **Execution**, Feats of Strength): una entrada por kill, en `fightRankings`. En la práctica **solo Speed y Execution sirven**: *Progress* no devuelve nada al combinarla con el filtro de composición (probablemente porque clasifica guilds por fecha de kill y no logs concretos), y *Feats of Strength* no aplica.
- *Character* (Speed, Damage, Healing, Damage To Bosses): una entrada por jugador, así que el mismo kill aparece repetido. Corresponden a `characterRankings` y **no sirven** para esta app. Por eso el ranking por defecto de la web (Damage) no es el que queremos.

Decisión: **Speed por defecto**; **Execution** como alternativa (kills limpios, donde el plan de CDs suele estar más pulido). Ojo: estas clasificaciones suelen mostrar **el mejor kill de cada guild**, no todos sus kills. Para acercarse al progress, la web ofrece **ordenar por fecha** los kills descargados (más antiguos primero); es una reordenación en el navegador, sin coste de API. El resultado es "el mejor kill de cada guild ordenado por fecha", no "los primeros kills del mundo", y la UI debe decirlo así. Comprobar en el esquema el nombre exacto de cada valor del enum `FightRankingMetricType` antes de usarlo.

**c) Detalle del combate + composición**

```graphql
query Fight($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    fights(fightIDs: [$fid]) {
      id encounterID difficulty kill startTime endTime
      phaseTransitions { id startTime }
    }
    playerDetails(fightIDs: [$fid])
    masterData { actors(type: "Player") { id name server subType } }
  } }
}
```

`playerDetails` separa tanks / healers / dps con sus specs: de ahí sale la **firma de composición**.

**d) Casts de CDs** (solo los hechizos del catálogo, para ahorrar puntos)

```graphql
query Casts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String!) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, startTime: $start, endTime: $end,
           filterExpression: $filter, limit: 10000) {
      data
      nextPageTimestamp
    }
  } }
}
```

Con `$filter = "ability.id IN (740, 115310, ...)"`. Paginar mientras `nextPageTimestamp` no sea nulo (usándolo como nuevo `startTime`). Quedarse con eventos `type == "cast"` (descartar `begincast`) y cruzar `sourceID` con los healers del combate. Guardar también `targetID` (útil para externos).

**e) Fases** — `reportData.report.phases` da los nombres de fase por encounter; combinarlo con `phaseTransitions` del combate.

**f) Habilidades del boss** (mismo `events`, pero del lado enemigo)

```graphql
query BossCasts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, hostilityType: Enemies,
           startTime: $start, endTime: $end, filterExpression: $filter, limit: 10000) {
      data
      nextPageTimestamp
    }
    masterData { abilities { gameID name icon } }
  } }
}
```

Para mecánicas que no son un cast (debuffs sobre la raid, p. ej. un DoT), usar `dataType: Debuffs` con `hostilityType: Enemies`. Para saber **qué habilidades importan para los healers**, `table(fightIDs: [...], dataType: DamageTaken)` da el daño recibido por habilidad: las que más daño hacen a la raid son las candidatas a aparecer en la timeline.

## 4. Flujo de datos (pipeline)

1. **Arranque de la web** → solo se pide `/api/zones` (raids, bosses y dificultades de la temporada; caché 24 h). No se carga ningún boss.
2. **Botón "Cargar" de un boss** → `GET /api/boss?encounter=…&difficulty=…&metric=…&comp=…&top=25`.
3. **Ranking** → la función busca en D1 el ranking de esa combinación. Si no existe o ha caducado, pide a WCL la primera página de `fightRankings` con el `filter` de composición (y más páginas solo si faltan kills para llegar a 25).
4. **Kills que faltan** → para cada kill del ranking que no esté ya en D1, pide detalle + composición, casts de CDs de los healers y eventos del boss (en paralelo, con un máximo de 3–4 peticiones a la vez) y lo guarda.
5. **Verificación de composición** → con `playerDetails` se confirma en local que el kill cumple la composición (exacta o "incluye", según el modo). Los que no encajan se marcan y se descartan.
6. **Respuesta** → la función devuelve los 25 kills ya compactados. Si se acabaron los puntos a mitad, devuelve los que tenga con un aviso.
7. **Web** → guarda la respuesta en IndexedDB, calcula heatmap y timeline en el navegador y muestra la fecha del dato.

Cada paso es **idempotente**: si una carga se corta (rate limit, error de red), al volver a pulsar se reutiliza lo que ya se guardó y solo se pide lo que falta.

### Carga bajo demanda y caché

Tres niveles, cada uno con su forma de caducar, para que nada crezca sin límite:

| Nivel | Qué guarda | Caducidad | Por qué no crece sin control |
| --- | --- | --- | --- |
| **Kill** (D1, tabla `kills` y relacionadas) | Por kill: composición, casts de CDs de los healers y eventos del boss del catálogo. Datos ya procesados y compactos (pocos KB), nunca la respuesta cruda. | Nunca cambia. Se borra al cambiar de temporada. | Cada fila lleva `zone_id`. Al detectar una zona nueva, un `DELETE ... WHERE zone_id <> ?` limpia el tier anterior. |
| **Ranking** (D1, tabla `rankings`) | Por boss + dificultad + métrica + cadena de filtro: solo la lista ordenada de los ≤ 25 IDs de kill y la fecha de consulta. | 1–3 h durante el progress (salen kills nuevos cada día); 24 h en farm. Configurable. | Una fila por combinación realmente usada; se sobrescribe al refrescar. |
| **Navegador** (IndexedDB) | La última respuesta de cada boss que hayas cargado. | Se muestra la antigüedad; el usuario decide cuándo pulsar "Actualizar". | Una entrada por combinación; se puede vaciar desde la UI. |

Detalles:

- **Refresco incremental:** "Actualizar" vuelve a pedir solo el ranking (barato) y descarga únicamente los kills nuevos que hayan entrado en el top 25.
- **Una sola carga a la vez por combinación:** una fila de bloqueo en D1 con caducidad (p. ej. 2 min). Si dos healers pulsan el mismo botón a la vez, el segundo espera el resultado del primero en vez de gastar puntos por duplicado.
- **Tamaño esperado:** unos 8 bosses × 2 dificultades × 25 kills × pocas composiciones = unos cientos de kills por temporada, del orden de pocos MB.
- **Coste esperado por carga:** 1–2 consultas de ranking + 3 consultas por kill nuevo (detalle, casts de healers, eventos del boss), más paginación ocasional. Hay que medir los puntos reales en el hito 0, pero un boss nuevo debería estar muy por debajo del límite horario.

## 5. Modelo de datos (D1) y respuesta de la API

```sql
-- Nivel "kill": no cambia nunca; se purga por zona al cambiar de temporada
CREATE TABLE kills (
  report_code TEXT, fight_id INT,
  zone_id INT, encounter_id INT, difficulty INT,
  guild TEXT, region TEXT,
  kill_date INTEGER, duration_ms INTEGER,
  comp_signature TEXT,          -- p.ej. "DiscPriest|HolyPaladin|RestoDruid|RestoShaman"
  phases_json TEXT,             -- [{id, start_ms}]
  status TEXT,                  -- details_ok | casts_ok | boss_ok
  fetched_at INTEGER,
  PRIMARY KEY (report_code, fight_id)
);
CREATE TABLE kill_healers (report_code TEXT, fight_id INT, actor_id INT, class_id INT, spec_id INT, name TEXT);
CREATE TABLE casts        (report_code TEXT, fight_id INT, actor_id INT, spell_id INT, t_ms INTEGER, target_id INT);
CREATE TABLE boss_events  (report_code TEXT, fight_id INT, ability_id INT, t_ms INTEGER, kind TEXT); -- cast | debuff

-- Nivel "ranking": caduca
CREATE TABLE rankings (
  encounter_id INT, difficulty INT, metric TEXT, filter TEXT,
  kill_ids_json TEXT,           -- [[report_code, fight_id], ...] (≤ 25, en orden)
  fetched_at INTEGER,
  PRIMARY KEY (encounter_id, difficulty, metric, filter)
);

-- Bloqueo para no repetir la misma carga en paralelo
CREATE TABLE locks (key TEXT PRIMARY KEY, expires_at INTEGER);

-- Metadatos de juego (caché 24 h)
CREATE TABLE game_meta (key TEXT PRIMARY KEY, json TEXT, fetched_at INTEGER); -- zonas, clases/specs
```

**Respuesta de `/api/boss`** (compacta, con índices en lugar de strings repetidos):

```json
{
  "encounter": {"id": 0, "name": "…", "difficulty": 5},
  "generatedAt": "2026-12-04T10:00:00Z",
  "phases": [{"id": 1, "name": "Fase 1", "intermission": false}],
  "spells": [{"id": 740, "name": "Tranquility", "spec": "RestoDruid", "kind": "raid_cd"}],
  "specs": ["DiscPriest", "HolyPaladin", "RestoDruid"],
  "bossAbilities": [{"id": 0, "name": "…", "kind": "raid_damage", "icon": "…"}],
  "kills": [{"code": "aBc…", "fid": 12, "guild": "…", "date": 0, "dur": 312000,
             "healers": [0, 1, 2, 2], "phases": [[1, 0], [2, 95000]]}],
  "casts": [[0, 3, 0, 45210]],
  "bossEvents": [[0, 0, 44800]]
}
```

`casts` = `[killIdx, healerSlotIdx, spellIdx, t_ms]`; `bossEvents` = `[killIdx, abilityIdx, t_ms]`. Añadir también `meta: {metric, filter, fetchedAt, partial, pointsLeft}`. El esquema vive en `src/shared/schema.ts` (zod) y lo importan tanto las funciones como la web.

## 6. Catálogo de CDs

Archivo `config/cds.yaml`, versionado, editable a mano. Ejemplo de forma (**los IDs deben verificarse** contra `masterData.abilities` de un log actual o Wowhead: los talentos y hechizos cambian entre parches y expansiones):

```yaml
RestoDruid:
  - {id: 740,    name: Tranquility,        cd: 180, kind: raid_cd}
Mistweaver:
  - {id: 115310, name: Revival,            cd: 180, kind: raid_cd}
RestoShaman:
  - {id: 98008,  name: Spirit Link Totem,  cd: 180, kind: raid_cd}
  - {id: 108280, name: Healing Tide Totem, cd: 180, kind: raid_cd}
HolyPaladin:
  - {id: 31821,  name: Aura Mastery,       cd: 180, kind: raid_cd}
HolyPriest:
  - {id: 64843,  name: Divine Hymn,        cd: 180, kind: raid_cd}
DiscPriest:
  - {id: 62618,  name: Power Word Barrier, cd: 180, kind: raid_cd}
Preservation:
  - {id: 363534, name: Rewind,             cd: 240, kind: raid_cd}
```

**Herramienta de apoyo (recomendada):** un comando `discover-cds` que, para unos pocos kills, pide *todos* los casts de los healers, agrupa por hechizo y propone candidatos (pocos usos por combate, intervalo mínimo entre usos ≥ 60 s). Tú revisas la lista y la pasas al YAML. Así el catálogo se mantiene al día cada parche sin ir de memoria.

## 7. Filtro por composición

- **Selector en la UI:** eliges specs de healer y cantidad (p. ej. Disc ×1, Holy Pala ×1, Resto Druida ×2). Preset guardado en IndexedDB con la composición de tu guild.
- **Generador de filtro** (`src/shared/compFilter.ts`, función pura con tests): convierte la selección en la cadena de WCL, p. ej. `7.1.1,6.1.1,2.4.2`, usando los IDs de `gameData.classes`. Los tres ejemplos reales de §3 son los tests de referencia.
- **Dos modos:**
  - *Incluye*: cantidades `-1` (al menos uno de cada spec elegido). Útil si tu quinto healer es flexible.
  - *Exacta*: cantidades concretas + verificación local con la **firma de composición** (lista ordenada de specs de los healers del kill), para descartar kills con healers adicionales.
- **Mostrar siempre n** (*"25 kills · composición exacta"*). Si la búsqueda devuelve menos de 25, avisar y ofrecer pasar a *Incluye*. Con menos de 10 kills, advertir de que el heatmap es poco representativo.

## 8. Visualización

**Heatmap principal**

- **X:** tiempo en bins (por defecto 5 s; selector 2/5/10/15 s).
- **Y:** un CD por fila, agrupado por spec. Si en la comp hay dos healers del mismo spec, opción de separar "Druida 1 / Druida 2" o sumarlos.
- **Color:** % de kills filtrados con ese CD lanzado en ese bin (no recuento bruto, para poder comparar comps con distinto n).
- **Tooltip:** CD, ventana, % y n, y lista de los kills que lo usaron con enlace directo al log en WCL.

**Modos de tiempo**

1. *Absoluto* (s desde el pull): ideal para bosses con timers fijos.
2. *% del combate*: compara kills de distinta duración.
3. *Relativo a fase*: cada fase tiene su propio eje (columnas separadas). Es el más útil en Mítico, donde los empujes de fase desplazan los timers.

**Vistas secundarias**

- *Strip plot por kill*: una fila por kill y puntos en los casts, para ver patrones reales ("Tranq siempre justo después de X") que el promedio esconde.
- *Panel de metadatos*: duración media, distribución de comps del top, fecha del dato.

Paleta secuencial de un solo tono y accesible (para daltónicos); leyenda con escala 0–100 %.

### Línea temporal del boss (fases y habilidades)

Encima del heatmap, compartiendo eje X y zoom, se apilan dos pistas (en ECharts: varias rejillas con `dataZoom` y `axisPointer` enlazados):

1. **Bandas de fase.** Fondos de color por fase e intermisión. En modo absoluto se dibuja la **mediana** de cada cambio de fase con una sombra del rango intercuartílico (p25–p75), porque cada kill empuja fases en momentos distintos. En modo *relativo a fase* las bandas son exactas.
2. **Pista de habilidades.** Una fila por habilidad visible (activable/desactivable), con una marca por cada uso: *1.ª, 2.ª, 3.ª…* en su mediana, con barra de dispersión p25–p75 e icono de la habilidad. Así se lee de un vistazo "segundo Raid Wipe ≈ 1:42".

**Interacción**

- Línea vertical sincronizada: al pasar el ratón por el heatmap se resalta la habilidad del boss más cercana.
- El tooltip de cada celda del heatmap indica qué habilidades del boss caen en esa ventana (± 5 s).
- **Tabla de asociación CD ↔ mecánica**: para cada CD, qué habilidad del boss la precede con más frecuencia y con qué desfase. Ejemplo de lectura: *"Tranquility: 78 % de los usos entre 0 y 4 s después de la 2.ª \<habilidad X>"*. Es la vista más directa para montar el plan de CDs.

**Catálogo de habilidades por boss** (`config/bosses/<encounterId>.yaml`). Se genera con una herramienta `discover-boss-abilities` que analiza unos 10 kills, cruza los casts enemigos con el daño recibido por habilidad y propone las que se repiten en todos los kills y hacen daño a la raid. Tú revisas, renombras si quieres y marcas cuáles se muestran:

```yaml
encounter: 0000          # ID real desde `pnpm ingest discover`
difficulty: 5            # en Mítico algunas habilidades usan otros spell IDs
abilities:
  - {id: 000000, name: "<daño a raid>",   kind: raid_damage, source: cast,   show: true}
  - {id: 000000, name: "<DoT a raid>",    kind: raid_damage, source: debuff, show: true}
  - {id: 000000, name: "<spawn de adds>", kind: adds,        source: cast,   show: true}
  - {id: 000000, name: "<tank buster>",   kind: tank,        source: cast,   show: false}
```

## 9. Estructura del repo

```text
wcl-cd-heatmap/
├── CLAUDE.md                 # contexto y reglas para Claude Code
├── SPEC.md                   # esta ficha
├── .dev.vars.example         # WCL_CLIENT_ID, WCL_CLIENT_SECRET (local)
├── wrangler.toml             # Pages + binding de D1
├── package.json              # un solo paquete: dev, build, test, tools
├── migrations/               # SQL de D1
├── functions/api/            # Pages Functions (servidor, nunca llega al navegador)
│   ├── zones.ts
│   └── boss.ts               # orquesta: ranking → kills que faltan → respuesta
├── src/
│   ├── shared/               # lo usan funciones y web
│   │   ├── schema.ts         # zod: respuesta de /api/boss
│   │   ├── compFilter.ts     # selección de comp → cadena `filter` de WCL
│   │   └── timeline.ts       # binning, normalización por fase, medianas (puro, testeado)
│   ├── server/               # lógica usada por functions/
│   │   ├── wcl/  auth.ts  client.ts  queries/*.graphql
│   │   ├── steps/ rankings.ts fight.ts casts.ts bossEvents.ts
│   │   ├── cache.ts          # lecturas/escrituras D1, TTL, locks, purga por zona
│   │   └── budget.ts         # control de rateLimitData
│   ├── tools/                # scripts locales (tsx)
│   │   ├── ping.ts  measureCost.ts  discoverCds.ts  discoverBossAbilities.ts
│   └── web/
│       ├── main.tsx  App.tsx  store/ (IndexedDB)
│       └── components/ BossList.tsx Heatmap.tsx PhaseBands.tsx BossTrack.tsx
│                       CdAssociation.tsx CompositionPicker.tsx KillStrip.tsx
├── config/  cds.yaml  bosses/<encounterId>.yaml
└── tests/fixtures/
```

## 10. Hitos de desarrollo (orden para Claude Code)

| # | Hito | Criterio de aceptación |
| --- | --- | --- |
| 0 | Repo TS, pnpm, wrangler, auth, medición | `pnpm tools ping` imprime token OK y `rateLimitData`; `pnpm tools measure-cost` muestra los puntos de cada tipo de consulta (ranking, detalle, casts, eventos del boss). |
| 1 | Zonas y metadatos | `/api/zones` devuelve raids/bosses/dificultades y clases/specs desde D1 (caché 24 h). |
| 2 | Filtro de composición + ranking | `compFilter.ts` reproduce los tres ejemplos reales; la consulta con `filter` devuelve los mismos kills que la web; resuelto si la cantidad es exacta o mínima. |
| 3 | Detalle de kill + verificación de comp | Cada kill guardado en D1 con duración, fases y firma de composición; test con fixture. |
| 4 | Casts de healers | Casts de CDs por kill con tiempo relativo; paginación testeada. |
| 5 | Catálogo de CDs | `discover-cds` propone candidatos; `cds.yaml` revisado para todos los specs healer. |
| 6 | Habilidades del boss | `discover-boss-abilities` genera el YAML del boss; `boss_events` poblada. |
| 7 | Endpoint `/api/boss` | Caché de 3 niveles, refresco incremental, bloqueo, respuesta parcial si faltan puntos; una segunda carga idéntica gasta 0 puntos. |
| 8 | Web v1 | Lista de bosses con botón "Cargar" y antigüedad del dato, selector de comp, métrica (Speed/Execution) y orden (ranking/fecha), heatmap + bandas de fase + pista de habilidades con zoom sincronizado. |
| 9 | Modos de tiempo y análisis | % del combate, relativo a fase, tabla CD ↔ mecánica, strip plot por kill, enlaces a WCL. |
| 10 | Deploy | Cloudflare Pages + D1 en producción, secretos configurados, purga automática al cambiar de zona; README con la URL. |
| 11 | Extras | Curva de daño recibido medio por bin; comparar con los logs de tu guild; exportar borrador de plan de CDs (texto para nota de MRT). |

Recomendación: un hito por sesión o por commit, pidiéndole a Claude Code que **lea `SPEC.md`, proponga el plan del hito, lo implemente con tests y se pare** antes del siguiente.

## 11. Riesgos y cómo mitigarlos

- **Coste en puntos:** filtrar el ranking por composición en la propia consulta, filtrar eventos por `ability.id` (también los del boss), no volver a pedir nunca un kill ya guardado, y devolver resultado parcial al acercarse al límite.
- **Formato del filtro no documentado:** se deduce de la web; si WCL lo cambia, el test de `compFilter.ts` con los ejemplos reales lo detectará. Mantener los ejemplos actualizados.
- **JSON sin tipar / cambios de esquema:** esquemas `zod` permisivos y fixtures reales.
- **IDs de hechizos que cambian por parche o dificultad:** catálogos en YAML (`cds.yaml`, `bosses/*.yaml`) + herramientas de descubrimiento; nunca hardcodear en el código.
- **Ruido en las habilidades del boss:** adds y NPCs secundarios lanzan muchas cosas; la timeline solo muestra lo marcado `show: true`.
- **Sesgo temporal:** los nerfs y hotfixes cambian el combate a lo largo de la temporada. *El orden por fecha* ayuda en progress; mostrar siempre la fecha de cada kill.
- **Pocos kills con tu composición al principio del tier:** mostrar n siempre y permitir pasar a modo *Incluye*.
- **Variación por fases:** en Mítico el modo *relativo a fase* suele ser más fiel que el absoluto.
- **Términos de uso de WCL:** respetar los límites, identificar la app y enlazar a los logs originales.

## 12. Texto sugerido para `CLAUDE.md`

```markdown
# Proyecto: wcl-cd-heatmap
App que muestra heatmaps de uso de CDs de healers y la timeline del boss (fases y habilidades) en el top 25
de kills de cada boss con una composición de healers concreta, usando Warcraft Logs API v2.
La especificación completa está en SPEC.md: léela antes de cada hito.

## Reglas
- Todo en TypeScript, un solo package.json (pnpm), desplegado en Cloudflare Pages + Functions + D1.
- Solo functions/ y src/server hablan con WCL; el secreto nunca llega al navegador. src/web no importa src/server.
- Lo común va en src/shared (esquema zod, compFilter, lógica de timeline).
- Nada se carga al arrancar la web: cada boss se carga con su botón vía /api/boss.
- Un kill guardado en D1 no se vuelve a pedir nunca. Los rankings caducan (TTL configurable).
- Nunca hardcodear IDs de encounters, zonas, clases, specs, hechizos ni habilidades del boss: vienen de la API o de config/*.yaml.
- Toda llamada a WCL pasa por src/server/wcl/client.ts (control de puntos). Nunca imprimir el secreto.
- Antes de modelar un campo JSON de WCL, guarda una respuesta real en tests/fixtures y modela a partir de ella.
- Lógica de agregación y del filtro de composición en funciones puras con tests (Vitest).
- Trabaja hito a hito (SPEC.md §10): propone plan, implementa, ejecuta tests, resume y para.

## Comandos
- pnpm dev            # wrangler pages dev + Vite, D1 local
- pnpm test
- pnpm tools ping | measure-cost | discover-cds | discover-boss-abilities
- pnpm db:migrate     # aplica migrations/ a D1 local o remoto
```

## 13. Prompt de arranque para la primera sesión

> Lee `SPEC.md` y `CLAUDE.md`. Implementa el hito 0 y el hito 1: proyecto TypeScript único con pnpm, Cloudflare Pages + Functions + D1 con `wrangler` (Vite + React se añadirán en el hito 8), autenticación OAuth client credentials contra Warcraft Logs, cliente GraphQL con control de `rateLimitData`, los scripts `pnpm tools ping` y `pnpm tools measure-cost`, y el endpoint `/api/zones` con caché en D1. Usa las credenciales de `.dev.vars`. Antes de escribir esquemas, guarda respuestas reales como fixtures. Al acabar, ejecuta los tests, enséñame la salida de ambos scripts y una respuesta de `/api/zones`, y para.
