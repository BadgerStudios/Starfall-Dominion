# Store and live operations: design for phases 6 and 7

Status: design, not built. Written 28 November 2026.

## Owner decisions this follows

- Ultra ships are store only, bound to the buyer, never buildable, never a
  wreck, never in a random draw.
- Paid currency is bound to the buyer. One tradable single-use **service
  token** bridges payers and free players.
- Blueprint research replaced the ship gacha. Skin gacha and grid crates
  stay, for verified adults only, account-bound, with odds shown.
- Login rewards are cumulative; no streak resets.

## Pieces

### 1. Paid currency: "scrip"

- A new ledger account `scrip` in every campaign, integer, bound. Granted
  only by the server (`scrip_in`, never accepted from a client) after a
  verified payment, or by an admin route for support and testing.
- Spent through ordinary commands the client may send: `store_buy`
  (ultra hull, skin crate, grid crate, service token, cosmetic). Each spends
  `scrip` through the ledger and grants the item in the same dispatch, so
  conservation holds.

### 2. Catalogue

`src/content/store.ts`: items with id, price in scrip, kind, and the
rarity colour for ultra. Server and client share it, like all content.

| kind | notes |
| --- | --- |
| ultra hull | one of each; bound; never listed or traded |
| service token | tradable on the market; single use: skips one timed job (build, refine, reclaim stage) or buys one extra drone slot for 24 h |
| skin crate | adults only; odds shown on the card and in a public odds page; pity after 20 |
| grid crate | adults only; same rules; drops modules at Refined or better, never Sovereign or Relic |
| cosmetics | hull paint schemes, name plates, portrait frames: direct purchase, no randomness |

### 3. Payments

- Provider: Stripe Checkout (cards, Apple Pay, Google Pay; handles tax and
  receipts). The game server never sees card data.
- Flow: client asks `POST /api/store/checkout {pack}` → server creates a
  Checkout session with the account id in metadata → player pays on
  Stripe's page → Stripe calls `POST /api/store/webhook` (signature
  verified with the webhook secret) → server grants scrip with `scrip_in`
  and records the payment id so a replayed webhook grants nothing twice.
- Refunds: a `charge.refunded` webhook deducts scrip; if the balance goes
  negative, the account is flagged for support, never auto-banned.
- Secrets (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) come from the
  environment, never from a file in the repository; `host\start-*.bat` reads
  them from `data\secrets.env` if present.
- Android: Google Play Billing is mandatory for in-app purchases in Play
  Store builds. The Capacitor build will use the Play Billing plugin and a
  server-side purchase verification route; the web build uses Stripe.

### 4. Age verification for crates

- Crates are hidden until the account is marked adult. The first release
  uses self-declared date of birth plus a payment-method check (a card in
  the player's name); stricter verification is a per-market decision.

### 5. Login rewards and live operations

- `login_rewards`: day counter per account, cumulative, no resets; a 28-day
  table in content. Claimed through a server-only grant on the first sync of
  a calendar day (UTC).
- Events: content-defined windows (`src/content/events.ts`) that change
  incursion rates, salvage multipliers or add a limited contract. Switched
  on by date, so no deploy is needed; the server's clock decides.
- Admin: `/admin/grant` (scrip, items), `/admin/events`, and a daily report
  of revenue, active players and economy totals from the ledger.

### 6. Soft launch

- Open the account cap, add a region flag to accounts, pick two first
  markets (still open in the plan), and ship the store with cosmetics and
  the service token only. Ultra hulls and crates come after the first
  month's economy report.

## Build order and cost

1. Scrip ledger account, catalogue, `store_buy` for cosmetics and the
   service token, store screen. About two days.
2. Stripe checkout and webhook with tests using Stripe's test clock. One day,
   plus the owner's Stripe account.
3. Login rewards. Half a day.
4. Age gate and crates with public odds. Two days.
5. Play Billing for Android. Two days, after the Android build exists.
