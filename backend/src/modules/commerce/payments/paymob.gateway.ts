import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { PaymentProvider } from '../commerce.enums';
import { Order } from '../entities/order.entity';
import { toMinor } from '../pricing.service';
import {
  CheckoutSession,
  Customer,
  PaymentGateway,
  RefundResult,
  TransactionState,
} from './payment-gateway';

interface IntentionResponse {
  id: string | number;
  intention_order_id: string | number;
  client_secret: string;
}

interface TransactionResponse {
  id: number | string;
  amount_cents: number;
  refunded_amount_cents?: number;
  is_voided?: boolean;
  is_refunded?: boolean;
}

interface RefundResponse {
  id?: string | number;
  success?: boolean;
  pending?: boolean;
  data?: { message?: string };
  message?: string;
  detail?: string;
}

/**
 * Paymob "Intention" API + Unified Checkout.
 *  1. POST {base}/v1/intention/ (Authorization: Token <secret key>)
 *  2. Send the buyer to {base}/unifiedcheckout/?publicKey=..&clientSecret=..
 *  3. Paymob calls our webhook (HMAC-signed) with the transaction result.
 * The order id is sent as `special_reference` and comes back as
 * `order.merchant_order_id` in the webhook.
 *
 * Refunds: POST {base}/api/acceptance/void_refund/refund with the id of the
 * paying transaction. Paymob then sends a callback for that transaction with
 * `is_refunded: true`.
 *
 * Transaction inquiry (to confirm refunds reported by callbacks): needs the
 * legacy API key (PAYMOB_API_KEY) -> POST /api/auth/tokens -> bearer token ->
 * GET /api/acceptance/transactions/{id}.
 */
@Injectable()
export class PaymobGateway implements PaymentGateway {
  readonly provider = PaymentProvider.PAYMOB;
  readonly requiresPhone = true;
  private readonly logger = new Logger(PaymobGateway.name);

  constructor(private readonly config: ConfigService) {}

  async createCheckout(
    order: Order,
    customer: Customer,
  ): Promise<CheckoutSession> {
    const base = this.baseUrl();
    const apiBase = `${this.config.get<string>('APP_URL')}/${this.config.get('API_PREFIX', 'api/v1')}`;

    const amount = toMinor(order.total);
    const items = order.items
      .filter((i) => i.finalPrice > 0)
      .map((i) => ({
        name: i.courseTitle.slice(0, 50),
        amount: toMinor(i.finalPrice),
        description: 'Online course',
        quantity: 1,
      }));
    // Item amounts must add up to the intention amount.
    const drift = amount - items.reduce((s, i) => s + i.amount, 0);
    if (items.length && drift) items[items.length - 1].amount += drift;

    const [firstName, ...rest] = customer.name.trim().split(/\s+/);
    const body = {
      amount,
      currency: order.currency,
      payment_methods: this.config
        .getOrThrow<string>('PAYMOB_INTEGRATION_IDS')
        .split(',')
        .map(Number),
      items,
      billing_data: {
        first_name: firstName || 'Student',
        last_name: rest.join(' ') || 'NA',
        email: customer.email,
        phone_number: customer.phone ?? 'NA',
        apartment: 'NA',
        floor: 'NA',
        building: 'NA',
        street: 'NA',
        city: 'NA',
        state: 'NA',
        country: 'EGY',
      },
      special_reference: order.id,
      notification_url: `${apiBase}/payments/paymob/webhook`,
      redirection_url: `${this.config.get<string>('FRONTEND_URL')}/checkout/result?orderId=${order.id}`,
      expiration: 3600,
      extras: { orderId: order.id },
    };

    try {
      const { data } = await axios.post<IntentionResponse>(
        `${base}/v1/intention/`,
        body,
        {
          headers: {
            Authorization: `Token ${this.config.getOrThrow<string>('PAYMOB_SECRET_KEY')}`,
            'Content-Type': 'application/json',
          },
          timeout: 15_000,
        },
      );
      return {
        providerIntentionId: String(data.id),
        providerOrderId: String(data.intention_order_id),
        checkoutUrl: `${base}/unifiedcheckout/?publicKey=${encodeURIComponent(
          this.config.getOrThrow<string>('PAYMOB_PUBLIC_KEY'),
        )}&clientSecret=${encodeURIComponent(data.client_secret)}`,
      };
    } catch (error) {
      const detail =
        (error as AxiosError).response?.data ?? (error as Error).message;
      this.logger.error(
        { detail, orderId: order.id },
        'Paymob intention failed',
      );
      throw new BadGatewayException(
        'The payment provider is unavailable, please try again',
      );
    }
  }

  async refund(order: Order): Promise<RefundResult> {
    if (!order.providerTransactionId) {
      throw new BadGatewayException('The order has no payment transaction');
    }
    try {
      const { data } = await axios.post<RefundResponse>(
        `${this.baseUrl()}/api/acceptance/void_refund/refund`,
        {
          transaction_id: Number(order.providerTransactionId),
          amount_cents: toMinor(order.total),
        },
        {
          headers: {
            Authorization: `Token ${this.config.getOrThrow<string>('PAYMOB_SECRET_KEY')}`,
            'Content-Type': 'application/json',
          },
          timeout: 20_000,
        },
      );
      if (!data.success && !data.pending) {
        throw new Error(data.data?.message || 'Refund declined');
      }
      return { transactionId: String(data.id ?? ''), pending: !data.success };
    } catch (error) {
      const response = (error as AxiosError<RefundResponse>).response?.data;
      const reason =
        response?.data?.message ||
        response?.message ||
        response?.detail ||
        (error as Error).message;
      this.logger.error({ orderId: order.id, reason }, 'Paymob refund failed');
      throw new BadGatewayException(`The refund was refused: ${reason}`);
    }
  }

  private authToken?: { value: string; expiresAt: number };

  async fetchTransaction(
    transactionId: string,
  ): Promise<TransactionState | null> {
    const apiKey = this.config.get<string>('PAYMOB_API_KEY');
    if (!apiKey) return null;
    try {
      const { data } = await axios.get<TransactionResponse>(
        `${this.baseUrl()}/api/acceptance/transactions/${encodeURIComponent(transactionId)}`,
        {
          headers: { Authorization: `Bearer ${await this.token(apiKey)}` },
          timeout: 15_000,
        },
      );
      return {
        amountMinor: Number(data.amount_cents),
        refundedMinor: Number(data.refunded_amount_cents ?? 0),
        voided: data.is_voided === true,
      };
    } catch (error) {
      const response = (error as AxiosError).response;
      if (response?.status === 401) this.authToken = undefined; // get a new one next time
      const detail = response?.data ?? (error as Error).message;
      this.logger.error(
        { detail, transactionId },
        'Paymob transaction inquiry failed',
      );
      throw new BadGatewayException('Could not check the transaction');
    }
  }

  /** Auth tokens last one hour; reused for 50 minutes. */
  private async token(apiKey: string) {
    if (this.authToken && this.authToken.expiresAt > Date.now()) {
      return this.authToken.value;
    }
    const { data } = await axios.post<{ token: string }>(
      `${this.baseUrl()}/api/auth/tokens`,
      { api_key: apiKey },
      { timeout: 15_000 },
    );
    this.authToken = { value: data.token, expiresAt: Date.now() + 50 * 60_000 };
    return data.token;
  }

  private baseUrl() {
    return this.config
      .get<string>('PAYMOB_BASE_URL', 'https://accept.paymob.com')
      .replace(/\/$/, '');
  }
}
