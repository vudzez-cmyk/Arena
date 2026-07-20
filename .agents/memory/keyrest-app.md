---
name: TOBDO — mining + Standoff 2 arena hybrid
description: Telegram mini-app: idle mining (Голда) PLUS TOBDO ARENA tournaments; key invariants for money, brackets, bots, and deploy.
---

# TOBDO (frontend artifacts/keyrest, backend artifacts/api-server)

## Product shape (final, July 2026)
- The frontend is ARENA-ONLY styled after the OFFICIAL standoff2.com site (user's explicit request): deep violet/indigo dark bg, bold orange CTAs, chunky uppercase sticker headings (reference: attached_assets/standoff2-official.png). Nav: Арена (/), Пропуск (/pass), Профиль. Currency «монеты»/M. Home hero = player stats (К/Д self-reported via /arena/stats + players.kd, победы, игры, винрейт), balance only as header chip. Profile has a «Магазин» section (галочка/премиум), avatar change, К/Д edit; referral UI removed (backend referral routes remain).
- TOBDO ARENA: Standoff 2 tournaments 1v1×16/32, 5v5×8 teams, арена-пропуск tasks, галочка 500, смена ника 200, пропуск 1000. Profile keeps referrals + promo codes (they feed coins/tasks).
- Currency: coins == players.gold_balance. Mining backend routes/tables still exist (unmounted from UI only); passive accrual still runs server-side for legacy miners.

## Money & concurrency invariants
- All paid actions go through `purchase()` in api-server lib/arena.ts: one tx, player row FOR UPDATE, re-check entitlement in-tx, deduct, apply, write arena_purchases ledger. Never precheck-then-charge outside a tx (double-charge race).
- Gold accrues lazily (goldBalance + lastAccrualAt, settle in FOR UPDATE tx); never round2 producedGold at persist.
- setMatchWinner does ALL side effects (winner propagation, wins++, pass-task bumps) inside one tx; Telegram notifications fire only after commit. Match results are recorded ONLY via the admin bot's Турниры judging view.
- Tournament auto-start: when full, maybeStartTournament builds the whole bracket in-tx, bumps participations for all players, opens a fresh tournament of the same type, then notifies.
- Team tournament entries: only the captain may join/leave a 5v5 tournament for the team.

## Bots / deploy gotchas
- Bots long-poll inside api-server; start only in production (REPLIT_DEPLOYMENT) unless DEV_BOTS=1 (avoids dev/prod 409 conflicts). grammy must stay external in build.mjs.
- Player notifications go through lib/notify.ts (registerPlayerNotifier wired in bots/index.ts).
- DDL applied via psql directly (drizzle-kit push unusable); keep lib/db schema files in sync manually and `tsc -b` after schema changes.
- Prod URL https://keyvibe.app; MINI_APP_URL env var set in production. Autoscale deployment is questionable for polling bots — Reserved VM recommended. User must republish after backend changes.
- Dev auth falls back to seeded demo player (telegramId=""); demo data includes 15 fake players and a live 16-player bracket (tournament 1) for testing.
- Orval codegen: inline requestBody schemas collide in lib/api-zod exports — always $ref named component schemas in lib/api-spec/openapi.yaml.

## Match room / anticheat / AI results (July 2026 expansion)
- Nav is now 4 tabs: Арена, Топ (/top leaderboards: players by rating, teams), Пасс (renamed to Battle Pass everywhere), Профиль. Global shop modal via "+" near balance chip (Battle Pass 1000, галочка 500 — items array, easy to extend). Fonts: Chakra Petch (headings) + Inter.
- Match room /match/:id: anticheat (each player uploads SS+MS data-URL screenshots ≤1.5MB into match_checks, unique match_id+player_id), private chat (match_messages, playerId NULL = admin), call-admin (2-min in-memory cooldown per match), result screenshot.
- Result flow: gated on anticheat readiness of BOTH sides; 1v1 → Gemini vision (lib/vision.ts, gemini-2.5-flash via @workspace/integrations-gemini-ai; @google/genai must be a direct api-server dep or esbuild build fails) parses score/nicknames; if confident → setMatchWinner with `extra(tx)` callback saving match_stats + SQL-increment player kills/deaths/assists ALL IN ONE TX (onConflictDoNothing on match_stats guards double-count). Not confident or 5v5 → manual admin review notification.
- Rating: ELO-lite in setMatchWinner — winners +25/wins++, losers −15 (floor 0)/losses++; team rating/wins/played updated too.
- Admin bot: `/m <matchId> текст` replies into match chat, `/t <ticketId> текст` answers support ticket (status→answered), `/tclose <id>` closes. Support tickets: support_tickets/support_messages, RU categories hardcoded in routes/support.ts.
- /me returns rating/kills/deaths/assists/losses/favoriteGame; kd computed from tracked kills/deaths when present, else self-reported.
- Currency is RUBLES (₽) everywhere in UI and bot texts — never «монеты»/«M»/«G» (user demand, июль 2026). Toasts auto-dismiss in 3s (ToastProvider duration + TOAST_REMOVE_DELAY). Chat page is fullscreen Telegram-style (no card wrapper).
- Global platform chat: nav tab «Чат» replaced «Пасс» (Battle Pass reachable only via home card; /pass route still exists). global_messages table (playerId NULL = admin, pinned flag). GET/POST /chat, in-memory anti-spam (3s cooldown + duplicate-text reject). Admin bot: /c текст, /cpin текст (pinned), /unpin id.
- No-show watch (lib/matchWatch.ts, started in index.ts): timers from matches.seeded_at (set for round1 at bracket gen, later rounds when both entries known); remind at 10min (matches.reminded flag), tech win at 15min only when exactly one side anticheat-ready.
- Paid tournaments: tournaments.entry_fee/prize_pool; fee charged in join tx (FOR UPDATE), refunded on leave; pool=floor(entries*fee*0.8) at start; payout split among champions inside setMatchWinner tx. Admin bot /fee id взнос — only open tournaments with 0 entries (tx-locked).
- Daily reward: UTC-calendar-day claim (lib/dailyReward.ts), streak 20..50 M; fields in /me (dailyAvailable/dailyStreak/dailyReward), POST /daily/claim (FOR UPDATE tx).
- Anticheat screenshots AI-validated on upload (validateCheckScreenshot, fail-open when Gemini unsure/down).
- Public profile GET /players/:id + frontend /player/:id; rank badges (lib/rank.tsx: Бронза<1100/Серебро<1300/Золото<1600/Легенда) in top/chat/profiles. Chat messages expose playerId+rating.
- Channel announcements: champions posted via postToChannel when TELEGRAM_CHANNEL_ID env set (main bot must be member/admin of channel).
- Dispute flow: POST /matches/:id/dispute (match must be done) → support ticket category «Проблема с матчем» with stats+chat context, admins notified; unique partial index support_tickets(player_id,match_id) WHERE match_id IS NOT NULL + tx guards double-dispute. matches.created_at added (frontend match timer).
