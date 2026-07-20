---
name: TOBDO — mining + Standoff 2 arena hybrid
description: Telegram mini-app: idle mining (Голда) PLUS TOBDO ARENA; key invariants for money, matchmaking, bots, and deploy.
---

# TOBDO (frontend artifacts/keyrest, backend artifacts/api-server)

## Product shape (final, July 2026)
- The frontend is ARENA-ONLY styled after the OFFICIAL standoff2.com site (user's explicit request): deep violet/indigo dark bg, bold orange CTAs, chunky uppercase sticker headings. Nav: Арена (/), Пропуск (/pass), Профиль. Currency «монеты»/M. Home hero = player stats (К/Д, победы, игры, винрейт), balance only as header chip.
- TOBDO ARENA: Standoff 2 FACEIT-style 1v1 matchmaking (queue-based, no tournaments). Арена-пропуск tasks, галочка 500, смена ника 200, пропуск 1000.
- Currency: coins == players.gold_balance. Mining backend routes/tables still exist (unmounted from UI only).

## Matchmaking system (FACEIT queue, NOT tournaments)
- Tournaments have been removed from router/UI. Queue-based FACEIT 1v1 replaces them.
- `queue` table: player_id (unique), rating, joined_at. One row per searching player.
- POST /api/queue/join: upserts into queue, runs tryMatch() in FOR-UPDATE tx → removes both players from queue, inserts matchesTable row with matchType='faceit', playerAId/playerBId.
- GET /api/queue: returns { inQueue, joinedAt, totalInQueue }.
- POST /api/queue/leave: deletes from queue.
- Match auto-paired (FIFO by joinedAt). Winner set via setFaceitMatchWinner() (not setMatchWinner).

## matchesTable dual-mode schema
- matchType='faceit': playerAId, playerBId set; tournamentId null; winnerPlayerId for result.
- matchType='tournament': legacy, tournamentId/entryA/entryB set (routes/tournaments.ts REMOVED from router but file still exists).
- loadMatchCtx() handles both; FACEIT path: sideA=[playerAId], sideB=[playerBId], myEntry=null.
- Match detail endpoint: FACEIT returns entryA.id=playerAId, entryB.id=playerBId, myEntry=player.id (so match.tsx comparisons work).

## OCR result parsing (replaces Gemini Vision)
- lib/ocr.ts uses tesseract.js v5 (external in build.mjs, installed in api-server/package.json).
- parseResultScreenshot(): createWorker(['rus','eng']) → recognize → extract K/D/A triples (regex) → match to expected nicknames by line proximity → winner = more kills (fewer deaths on tie).
- validateCheckScreenshot(): always returns { valid: true } — fail-open, admin reviews screenshots in match chat.
- Tesseract downloads lang data on first call (~2MB, cached); needs internet access. Lang data cached in tessdata/ dir.
- Gemini deps (@workspace/integrations-gemini-ai, @google/genai) REMOVED from api-server/package.json.

## Money & concurrency invariants
- All paid actions go through `purchase()` in api-server lib/arena.ts: one tx, player row FOR UPDATE.
- setFaceitMatchWinner: ELO-lite in one tx — winner +25/wins++, loser −15 (floor 0)/losses++, participations++, pass-tasks bumped. Tournament setMatchWinner kept for legacy bracket matches.
- setMatchWinner does ALL side effects in one tx; notifications fire after commit.

## Dev setup
- Demo player: telegramId="" in DB (must be seeded manually if DB wiped: psql INSERT INTO players (telegram_id, username, game_nickname, game_id, rating) VALUES ('', 'player', 'TestPlayer', '12345678', 1200))
- Dev auth falls back to demo player only when NODE_ENV!=production AND !REPLIT_DEPLOYMENT.
- drizzle-kit push works for additive schema changes (new cols, new tables).

## Bots / deploy gotchas
- Bots long-poll inside api-server; start only in production (REPLIT_DEPLOYMENT) unless DEV_BOTS=1. grammy must stay external in build.mjs. tesseract.js also external.
- Orval codegen: inline requestBody schemas collide — always $ref named component schemas in openapi.yaml.

## Match room / anticheat
- Anticheat: each player uploads SS+MS data-URL screenshots ≤1.5MB into match_checks, gated on both sides before result upload.
- Result flow: gated on anticheat; OCR parses score/nicknames; if confident → setFaceitMatchWinner with extra(tx) callback saving match_stats + SQL-increment kills/deaths/assists in one tx.
- Admin bot: /m <matchId> text replies into match chat, /t <ticketId> text answers support ticket.
- No-show watch (lib/matchWatch.ts): remind at 10min, tech win at 15min when exactly one side anticheat-ready.

## Daily reward, profile, leaderboard
- Daily reward: UTC-calendar-day claim, streak 20..50 ₽, POST /daily/claim (FOR UPDATE tx).
- Currency is RUBLES (₽) everywhere in UI and bot texts.
- Public profile GET /players/:id + frontend /player/:id; rank badges (Бронза<1100/Серебро<1300/Золото<1600/Легенда).
- Channel announcements via postToChannel when TELEGRAM_CHANNEL_ID env set.
- Dispute flow: POST /matches/:id/dispute → support ticket with stats+chat context.
