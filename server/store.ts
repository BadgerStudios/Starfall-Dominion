/**
 * The store on the server: the catalogue, Stripe Checkout, the payment
 * webhook, refunds, and admin grants.
 *
 * Money never touches the rules directly. A verified payment becomes a
 * server-issued `grant_purchase` on the buyer's campaign; a refund becomes
 * `revoke_purchase`. Each payment id is recorded, so a webhook Stripe sends
 * twice grants once.
 *
 * Secrets come only from the environment (STRIPE_SECRET_KEY,
 * STRIPE_WEBHOOK_SECRET, PUBLIC_URL); without them checkout answers that
 * payments are not connected, and everything else still works.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { LOGIN_CALENDAR, OFFERS, OFFER_BY_ID, SCRIP_PACKS, SCRIP_PACK_BY_ID, SCRIP_PER_USD, STORE_ITEMS } from '../src/content';
import type { Clock, Result, World } from './world';

export interface PaymentRow {
  ref: string;
  accountId: number;
  product: string;
  intent: string;
  at: number;
  status: 'paid' | 'refunded';
}

export interface PaymentStore {
  paymentByRef(ref: string): PaymentRow | undefined;
  paymentByIntent(intent: string): PaymentRow | undefined;
  paymentInsert(row: PaymentRow): void;
  paymentUpdate(row: PaymentRow): void;
  paymentsRecent(limit: number): PaymentRow[];
}

export interface StoreEnv {
  stripeKey: string;
  webhookSecret: string;
  publicUrl: string;
  /** For tests: replaces the call to Stripe's API. */
  fetcher?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json: unknown }>;
}

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

/** Stripe's webhook signature: `t=<unix>,v1=<hex hmac of "t.payload">`, within five minutes. */
export function verifyStripeSignature(payload: string, header: string, secret: string, nowSeconds: number, toleranceSeconds = 300): boolean {
  if (!secret || !header) return false;
  const parts = new Map<string, string[]>();
  for (const kv of header.split(',')) {
    const [k, v] = kv.split('=', 2);
    if (!k || v === undefined) continue;
    parts.set(k.trim(), [...(parts.get(k.trim()) ?? []), v.trim()]);
  }
  const t = Number(parts.get('t')?.[0]);
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const want = createHmac('sha256', secret).update(`${t}.${payload}`).digest();
  return (parts.get('v1') ?? []).some((sig) => {
    const got = Buffer.from(sig, 'hex');
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

export class StoreService {
  constructor(
    private readonly payments: PaymentStore,
    private readonly world: World,
    private readonly clock: Clock,
    private readonly env: StoreEnv,
  ) {}

  enabled(): boolean {
    return this.env.stripeKey !== '' && this.env.webhookSecret !== '';
  }

  /** What is for sale, and whether money can actually be taken right now. */
  catalogue(): { packs: typeof SCRIP_PACKS; offers: typeof OFFERS; items: typeof STORE_ITEMS; calendar: typeof LOGIN_CALENDAR; scripPerUsd: number; payments: boolean } {
    return { packs: SCRIP_PACKS, offers: OFFERS, items: STORE_ITEMS, calendar: LOGIN_CALENDAR, scripPerUsd: SCRIP_PER_USD, payments: this.enabled() };
  }

  /** Open a Stripe Checkout page for one product, and hand back its address. */
  async checkout(token: unknown, productId: unknown): Promise<Result<{ url: string }>> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    if (typeof productId !== 'string') return fail(400, 'Which product?');
    const pack = SCRIP_PACK_BY_ID[productId];
    const offer = OFFER_BY_ID[productId];
    const product = pack ?? offer;
    if (!product) return fail(404, 'No such product.');
    if (offer && this.world.peek(auth.value.id)?.offers.includes(offer.id)) return fail(409, 'You already bought that offer.');
    if (!this.enabled()) return fail(503, 'Payments are not connected yet. Badger Studios is setting up the payment account; nothing has been charged.');
    const body = new URLSearchParams({
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(product.cents),
      'line_items[0][price_data][product_data][name]': `Starfall: Dominion · ${product.name}`,
      client_reference_id: String(auth.value.id),
      'metadata[account]': String(auth.value.id),
      'metadata[product]': product.id,
      'payment_intent_data[metadata][account]': String(auth.value.id),
      'payment_intent_data[metadata][product]': product.id,
      success_url: `${this.env.publicUrl}?store=thanks`,
      cancel_url: `${this.env.publicUrl}?store=cancelled`,
    }).toString();
    const call =
      this.env.fetcher ??
      (async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
        const r = await fetch(url, init);
        return { status: r.status, json: (await r.json()) as unknown };
      });
    const r = await call('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.env.stripeKey}`, 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const url = (r.json as { url?: unknown }).url;
    if (r.status !== 200 || typeof url !== 'string') return fail(502, 'The payment page could not be opened. Try again in a minute.');
    return { ok: true, value: { url } };
  }

  /**
   * Stripe's webhook. Paid checkouts grant the product once; refunds take it
   * back as far as it is still held. Anything else is acknowledged and ignored.
   */
  webhook(payload: string, signature: string): Result<{ handled: string }> {
    if (!verifyStripeSignature(payload, signature, this.env.webhookSecret, Math.floor(this.clock() / 1000))) return fail(400, 'Bad signature.');
    let event: { type?: string; data?: { object?: Record<string, unknown> } };
    try {
      event = JSON.parse(payload) as typeof event;
    } catch {
      return fail(400, 'Bad payload.');
    }
    const obj = event.data?.object ?? {};
    if (event.type === 'checkout.session.completed') {
      if (obj['payment_status'] !== 'paid') return { ok: true, value: { handled: 'unpaid' } };
      const ref = String(obj['id'] ?? '');
      const meta = (obj['metadata'] ?? {}) as Record<string, unknown>;
      const accountId = Number(meta['account']);
      const product = String(meta['product'] ?? '');
      if (!ref || !Number.isInteger(accountId)) return fail(400, 'Missing session details.');
      if (this.payments.paymentByRef(ref)) return { ok: true, value: { handled: 'duplicate' } };
      const granted = this.world.serverCommand(accountId, { type: 'grant_purchase', productId: product, ref });
      this.payments.paymentInsert({ ref, accountId, product, intent: String(obj['payment_intent'] ?? ''), at: this.clock(), status: 'paid' });
      return granted.ok ? { ok: true, value: { handled: 'granted' } } : { ok: true, value: { handled: `recorded, not granted: ${granted.error}` } };
    }
    if (event.type === 'charge.refunded') {
      const intent = String(obj['payment_intent'] ?? '');
      const paid = intent ? this.payments.paymentByIntent(intent) : undefined;
      if (!paid || paid.status === 'refunded') return { ok: true, value: { handled: 'nothing to refund' } };
      this.world.serverCommand(paid.accountId, { type: 'revoke_purchase', productId: paid.product, ref: paid.ref });
      this.payments.paymentUpdate({ ...paid, status: 'refunded' });
      return { ok: true, value: { handled: 'refunded' } };
    }
    return { ok: true, value: { handled: 'ignored' } };
  }

  /** Support and testing: grant a product to a player by name, recorded like a payment. */
  adminGrant(accountId: number, productId: string, note: string): Result<{ ref: string }> {
    if (!SCRIP_PACK_BY_ID[productId] && !OFFER_BY_ID[productId]) return fail(404, 'No such product.');
    const ref = `admin:${this.clock()}:${note.slice(0, 40)}`;
    const r = this.world.serverCommand(accountId, { type: 'grant_purchase', productId, ref });
    if (!r.ok) return r;
    this.payments.paymentInsert({ ref, accountId, product: productId, intent: '', at: this.clock(), status: 'paid' });
    return { ok: true, value: { ref } };
  }

  recent(limit = 50): PaymentRow[] {
    return this.payments.paymentsRecent(Math.max(1, Math.min(500, limit)));
  }
}
