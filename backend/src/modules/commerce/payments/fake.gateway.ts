import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentProvider } from '../commerce.enums';
import { Order } from '../entities/order.entity';
import {
  CheckoutSession,
  PaymentGateway,
  RefundResult,
} from './payment-gateway';

/**
 * Development-only gateway (refused in production by env validation):
 * the "checkout page" is a local link that completes the payment, so the
 * whole purchase flow can be exercised without a Paymob account.
 */
@Injectable()
export class FakeGateway implements PaymentGateway {
  readonly provider = PaymentProvider.FAKE;
  readonly requiresPhone = false;

  constructor(private readonly config: ConfigService) {}

  createCheckout(order: Order): Promise<CheckoutSession> {
    const apiBase = `${this.config.get<string>('APP_URL')}/${this.config.get('API_PREFIX', 'api/v1')}`;
    return Promise.resolve({
      checkoutUrl: `${apiBase}/payments/fake/${order.id}/complete?result=success`,
      providerOrderId: `fake-${order.id}`,
    });
  }

  refund(order: Order): Promise<RefundResult> {
    return Promise.resolve({
      transactionId: `fake-refund-${order.id}`,
      pending: false,
    });
  }
}
