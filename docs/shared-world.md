# Shared world: design for phases 3 to 5

Status: written 28 November 2026. Sections 1 to 4 are built and live as of 29 November (`server/social.ts`, `server/profiles.ts`, the Shelf screen in `src/ui/shelf.ts`), plus profiles, friends and a presence feed that the design did not name. Section 5 (shared incursions) and the alliance charters are not built. Differences from the text below: the market fee is destroyed into a tracked sink (`social_meta.fee_sink`), partial buys are allowed, and the schema stayed at 8 because the `transfer` contra account needs no state field.

## What exists

Every player has a solo campaign on the server (`server/world.ts`). The
campaign is a deterministic `GameState`; the client predicts locally and
adopts the server's copy. Nothing connects two players.

## What the plan asks for

Phase 3 shared world, phase 4 alliances, phase 5 chat and an auction house:
EVE-style player economy on top of Infinite Lagrange's base-and-fleet
structure. The design target is **player interaction without breaking the
solo campaign's determinism or its ledger**.

## Principle: a social layer beside the campaigns, not a merged simulation

Merging every player's fleet into one simulation would throw away the
deterministic, testable rules engine and the 20-hour bot. Instead, the
server gains a **shared layer** that player campaigns trade with through
**server-issued transfer commands**. Each campaign stays its own
deterministic world; only its inputs change.

- The sim gains two internal commands, `credit_in` and `credit_out` (and the
  same for stock, refined materials, components and modules), that post to a
  new ledger account `transfer`. They are **never accepted from a client**:
  `sanitizeCommand` does not know them. Only `server/social.ts` dispatches
  them, inside a SQLite transaction, so the conservation invariant extends
  across players: the sum of all `transfer` entries over all campaigns is
  zero.
- Everything a player sees of other players is read through new server
  routes, not through `GameState`.

## Pieces, in build order

### 1. Presence and chat (small)

- `POST /api/chat/:channel` and `GET /api/chat/:channel?since=` with
  channels `shelf` (everyone) and `alliance:<id>`. Server keeps the last 500
  lines per channel in SQLite; clients poll every 5 s while the chat panel
  is open (the client already polls state every 10 s; no WebSocket needed at
  alpha scale).
- Profanity and rate limits: 1 line per 2 s per account, 240 characters,
  `ADMIN` routes to mute.
- UI: a chat drawer on the right rail, collapsible, with unread counts.

### 2. Player directory and presence

- `GET /api/players` returns name, alliance, standing bands, ships count,
  last seen; sortable. Shows who is on the Shelf.

### 3. Alliances (medium)

- Table `alliances(id, name, tag, founder, created_at)` and
  `alliance_members(alliance_id, account_id, role)`. Roles: founder,
  officer, member. Invite by name; accept/decline; leave; kick.
- Alliance treasury: a campaign-less ledger of credits. Members donate with
  `credit_out` from their campaign; officers pay out with `credit_in`.
  Treasury totals are visible to members.
- Alliance perks are deliberately simple at first: a shared chat channel, a
  tag beside the name, and a **standing bonus** of +5 with any faction the
  alliance holds a charter with (bought from the treasury, one per faction).

### 4. Market (the auction house)

- Listings table: seller, item kind (`stock`, `refined`, `parts`, `module`),
  item id, quantity, unit price, expiry. Creating a listing escrows the
  goods out of the seller's campaign (`stock_out` to `transfer`). Buying
  moves credits out of the buyer and goods into the buyer; the seller is
  paid when the sale happens, minus a 5% Tallow fee that is destroyed (a
  credit sink). Cancelling returns escrow.
- Owner decisions respected: paid currency is bound and never listed; the
  one tradable **service token** is listed like any other item; ultra hulls
  are never listed.
- Prices are free; the standing order at Tallow stays as the floor and
  ceiling (sell 1×, buy 2.5×), so player trades settle between them.
- UI: a Market screen on the rail (the rail gets a seventh entry), with
  Buy, Sell and My listings tabs, following the screen pattern in
  `src/ui/drawers.ts`.

### 5. Shared incursions (first shared gameplay)

- Once incursions exist (0.11 balance work), the server can seed the same
  incursion in every member's campaign of an alliance at the same wall-clock
  moment, and pool the clearing: each member's engagement rounds post
  damage to a shared `incursion_hp` row; the force in each campaign is set
  from that row on each sync. Clearing pays every participant. This is the
  first place two players act on one thing, and it reuses the combat rules
  unchanged.

## What it costs

- Server: `social.ts` (chat, alliances, market, transfers) ~1,200 lines,
  SQLite migrations, admin routes, tests with the memory store.
- Sim: transfer commands and the `transfer` ledger account, hash and
  schema bump, migration.
- Client: chat drawer, player list, alliance screen, market screen,
  notifications.
- Load: the 200-player load test must grow a social phase (listings and
  chat at the same rates) before this ships.

## Risks

- Real-money items entering the market: only the service token may be
  listed. Enforced server-side by item kind.
- Multi-accounting to farm the Tallow floor: sign-up limits per address exist;
  add a per-account daily listing cap and the 5% fee.
- Determinism: transfers are ordinary dispatched commands with the
  campaign's own clock, so replays stay exact.
