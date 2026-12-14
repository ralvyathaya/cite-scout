import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,150}$/u);
const instant = z.iso.datetime({ offset: true });

const subscription = z.object({
  subscription_id: id,
  brand_id: id,
  product_id: id,
  customer: z.object({ customer_id: id }),
  metadata: z.record(z.string(), z.string()),
  status: z.enum([
    'pending',
    'active',
    'on_hold',
    'paused',
    'cancelled',
    'failed',
    'expired',
    'past_due',
  ]),
  cancel_at_next_billing_date: z.boolean(),
  created_at: instant,
  next_billing_date: instant,
  cancelled_at: instant.nullish(),
  expires_at: instant.nullish(),
  payment_frequency_interval: z.string(),
  payment_frequency_count: z.number().int().positive(),
  trial_period_days: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
});

export type DodoSubscription = z.infer<typeof subscription>;

const checkout = z.object({ session_id: id, checkout_url: z.url() });
const portal = z.object({ link: z.url() });
const product = z.object({
  product_id: id,
  brand_id: id,
  is_recurring: z.literal(true),
  price: z.object({
    type: z.literal('recurring_price'),
    currency: z.literal('USD'),
    price: z.number().int().positive(),
    payment_frequency_interval: z.string(),
    payment_frequency_count: z.number().int().positive(),
    trial_period_days: z.literal(0).optional(),
    discount_bps: z.literal(0).nullish(),
    discount: z.literal(0).optional(),
    purchasing_power_parity: z.literal(false).optional(),
  }),
});
const payment = z.object({
  payment_id: id,
  brand_id: id,
  business_id: id,
  customer: z.object({ customer_id: id }),
  subscription_id: id.nullish(),
  subscription_ids: z.array(id).nullish(),
  status: z.string(),
  charge_type: z.string().nullish(),
  total_amount: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative().nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/u),
  refund_status: z.string().nullish(),
  created_at: instant,
});

function hostedUrl(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith('.dodopayments.com')
  )
    throw new Error('INVALID_DODO_HOSTED_URL');
  return url.href;
}

export class DodoPaymentsClient {
  constructor(
    private readonly key: string,
    private readonly testMode: boolean,
  ) {}

  private async request(path: string, payload?: unknown) {
    const response = await fetch(
      `https://${this.testMode ? 'test' : 'live'}.dodopayments.com${path}`,
      {
        method: payload === undefined ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        redirect: 'manual',
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!response.ok) throw new Error(`DODO_PAYMENTS_HTTP_${String(response.status)}`);
    return response.json();
  }

  async createCheckout(input: {
    productId: string;
    email: string;
    returnUrl: string;
    metadata: Record<string, string>;
  }) {
    const result = checkout.parse(
      await this.request('/checkouts', {
        product_cart: [{ product_id: input.productId, quantity: 1 }],
        customer: { email: input.email },
        return_url: input.returnUrl,
        metadata: input.metadata,
      }),
    );
    return hostedUrl(result.checkout_url);
  }

  async getSubscription(subscriptionId: string): Promise<DodoSubscription> {
    return subscription.parse(
      await this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}`),
    );
  }

  async getProduct(productId: string) {
    return product.parse(await this.request(`/products/${encodeURIComponent(productId)}`));
  }

  async getPayment(paymentId: string) {
    return payment.parse(await this.request(`/payments/${encodeURIComponent(paymentId)}`));
  }

  async createPortal(customerId: string, returnUrl: string) {
    const query = new URLSearchParams({ return_url: returnUrl });
    const result = portal.parse(
      await this.request(
        `/customers/${encodeURIComponent(customerId)}/customer-portal/session?${query}`,
        {},
      ),
    );
    return hostedUrl(result.link);
  }
}
