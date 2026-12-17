# Slice Stack

Tercer juego de Ronda 32. TypeScript web, canvas, sin motor (DEC-059), con el mismo molde que Orbit Hop. Mini App de Telegram que sale de @ronda32games_bot.

- Juego: `https://ronda-32-games.github.io/slice-stack/` (cuando se publique)
- Reglas: las del build de Godot (`SS_Web`), leídas de sus scripts. Parámetros en `src/rules/config.json`.

## Cómo se juega

Un bloque va y viene arriba de la torre. Un toque lo suelta. Lo que sobresale se corta y cae; el bloque que sigue sale con el ancho que quedó. Si no apoya nada, se cae y termina la partida. Puntaje = pisos apilados.

- Perfecto (a 10 px o menos): no se corta nada. Desde el 3.er perfecto seguido, cada perfecto agranda el bloque 14 px (nunca más que la base de 420 px).
- La velocidad sube 11 px/s por piso: de 420 a 950 px/s. Un piso dorado cada 10.
- La semilla cambia los colores, el lado del primer bloque y ±8 % de velocidad por piso: cada Daily es otra torre. En Godot no había semilla.
- Ranking: pisos; desempatan los perfectos; después, quién llegó primero.
- Una partida dura como mucho 60 minutos (así el servidor puede rehacerla siempre).

Del build de Godot quedaron afuera las monedas, el revivir con anuncio, el doble de monedas con anuncio y los anuncios entre partidas: Orbit Hop no los tiene y revivir haría injusto el Daily. La monetización sigue el plan de Telegram Stars.

## Cómo está armado

```
src/rules/    reglas compartidas: las corre el teléfono y las rehace el servidor
src/client/   juego en el navegador (canvas, HUD, Telegram, modo de prueba)
src/server/   servidor en Cloudflare Workers: semilla del Daily y validador
test/         pruebas (node:test)
tools/        build, bot de pruebas y partidas de referencia
```

**La regla de oro:** una partida es `(semilla, ticks de los toques)`. El juego corre a pasos fijos de 1/60 s; cada toque se anota con el número de tick. El servidor rehace la partida con el mismo `src/rules` y solo acepta el puntaje si da igual. `src/rules` solo usa sumas, restas, multiplicaciones y divisiones, que dan igual en Android, iPhone y el servidor; una prueba revisa que no use `Math.sin` y compañía.

## Comandos

```
npm install
npm test            # reglas, validador, trampas y servidor
npm run typecheck
npm run dev         # http://localhost:8033
npm run build       # dist/ para GitHub Pages
npm run golden      # regenerar partidas de referencia (solo si cambian las reglas)
```

## Modo de prueba (mismo criterio que Sum 32, DEC-038)

| En la dirección | Desde Telegram | Qué hace |
| --- | --- | --- |
| `?test` | `startapp=test` | panel ms (fps, tick, toques, velocidad, ancho, huella) |
| `?seed=32` | `startapp=test_seed32` | torre fija, sin récord |
| `?tutorial` | `startapp=tutorial` | muestra el tutorial aunque ya se haya visto |
| `?selftest` | `startapp=selftest` | rehace 6 partidas de referencia en el motor del teléfono y dice PASS o FAIL |

## Servidor (Daily y tracking)

Cloudflare Worker `slice-stack-api` + D1 `slice-stack` (`src/server`, `migrations/`). Mismas rutas que Orbit Hop:

| Ruta | Qué hace |
| --- | --- |
| `GET /api/health` | ¿está vivo? |
| `POST /api/session` | al abrir: guarda al jugador, cuenta el día activo y devuelve los intentos del Daily |
| `POST /api/start` | gasta un intento del Daily (3 por día, DEC-052) y da semilla + token |
| `POST /api/finish` | rehace la partida, la cierra (token de un solo uso, vence a los 70 min) y guarda el mejor del día |
| `POST /api/practice` | cada Practice terminada: el servidor la rehace y la guarda (marca `clean`) |
| `POST /api/event` | lo que avisa el juego cada 60 s: segundos visibles, Practice empezadas, pausas |
| `POST /api/boards` | rankings del Daily de hoy: Friends y World (50 primeros) |
| `POST /api/share` | arma la tarjeta del desafío con `savePreparedInlineMessage` |
| `POST /api/alerts` | prende o apaga el aviso "te pasaron" y anota el permiso del bot |
| `POST /api/me/delete` | borra todo lo de quien pide |
| `GET /api/stats/<informe>.csv\|.json` | informes sin nombres, con `Authorization: Bearer STATS_TOKEN` |

Informes: `overview`, `retention`, `funnel`, `floors` (hasta qué piso llegan), `design` (perfectos, rachas, crecimientos, px cortados, duración), `sources`, `runs`, `players`. Tablero: `stats.html`. Privacidad: `privacy.html`.

## Desafío del Daily

Igual que Orbit Hop: **Challenge friends** manda una tarjeta con foto y ▶ Play a `startapp=c_<código>`; quien la abre queda amigo; los del mismo grupo también cuentan. Cuando alguien mejora su Daily, el bot avisa a cada amigo que quedó atrás (máximo 40). Imágenes: `src/client/pages/share-card.jpg` (640×360) y `share-story.jpg` (1080×1920).

## Para publicarlo (falta, nada de esto está hecho)

1. Crear el repo `Ronda-32-Games/slice-stack` en GitHub y subir esta rama; activar Pages con GitHub Actions.
2. En BotFather, crear el Mini App de @ronda32games_bot con short name **`slicestack`** y la dirección de Pages. Si se elige otro nombre, cambiar `GAME_LINK` en `src/client/challenge.ts` y `src/server/bot.ts`.
3. Crear la base D1 `slice-stack`, aplicar `migrations/`, publicar el Worker y cargar los secretos `BOT_TOKEN`, `TOKEN_SECRET`, `DAILY_SECRET` y `STATS_TOKEN` (como se hizo con Orbit Hop desde la PC, o con el secreto `CLOUDFLARE_API_TOKEN` en el repo para que lo haga el workflow).

## Sonido

Efectos y música sintetizados con Web Audio (`src/client/audio.ts`), sin archivos. Qué suena con cada evento está en `src/client/cues.ts`: corte, apoyo, perfecto (la nota sube con la racha), crecimiento, dorado y caída. Desde el piso 40 la música queda en la parte intensa. El botón "Sound" del menú la apaga.
