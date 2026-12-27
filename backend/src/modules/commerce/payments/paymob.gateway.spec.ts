import { BadGatewayException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError, AxiosResponse } from 'axios';
import { Order } from '../entities/order.entity';
import { PaymobGateway } from './paymob.gateway';

const config = new ConfigService({
  PAYMOB_BASE_URL: 'https://accept.paymob.com/',
  PAYMOB_SECRET_KEY: 'sk_test_123',
});
const order = {
  id: 'order-1',
  total: 500,
  providerTransactionId: '192837',
} as Order;

describe('PaymobGateway.refund', () => {
  const gateway = new PaymobGateway(config);
  let post: jest.SpyInstance;

  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  beforeEach(() => {
    post = jest.spyOn(axios, 'post');
  });
  afterEach(() => post.mockRestore());

  const reply = (data: unknown) =>
    post.mockResolvedValueOnce({ data } as AxiosResponse);

  it('refunds the paying transaction with the secret key', async () => {
    reply({ id: 555, success: true, pending: false });
    await expect(gateway.refund(order)).resolves.toEqual({
      transactionId: '555',
      pending: false,
    });
    expect(post).toHaveBeenCalledWith(
      'https://accept.paymob.com/api/acceptance/void_refund/refund',
      { transaction_id: 192837, amount_cents: 50000 },
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Token sk_test_123',
        }) as unknown,
      }),
    );
  });

  it('reports a refund still being processed', async () => {
    reply({ id: 556, success: false, pending: true });
    await expect(gateway.refund(order)).resolves.toEqual({
      transactionId: '556',
      pending: true,
    });
  });

  it("surfaces Paymob's reason when the refund is declined", async () => {
    reply({
      id: 557,
      success: false,
      pending: false,
      data: { message: 'Insufficient balance' },
    });
    await expect(gateway.refund(order)).rejects.toThrow(
      new BadGatewayException('The refund was refused: Insufficient balance'),
    );
  });

  it('handles HTTP errors', async () => {
    const error = new AxiosError('Request failed with status code 400');
    error.response = {
      data: { detail: 'Transaction not found' },
    } as AxiosResponse;
    post.mockRejectedValueOnce(error);
    await expect(gateway.refund(order)).rejects.toThrow(
      'The refund was refused: Transaction not found',
    );
  });

  it('needs the paying transaction', async () => {
    await expect(
      gateway.refund({ ...order, providerTransactionId: null } as Order),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('PaymobGateway.fetchTransaction', () => {
  let post: jest.SpyInstance;
  let get: jest.SpyInstance;

  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  beforeEach(() => {
    post = jest.spyOn(axios, 'post');
    get = jest.spyOn(axios, 'get');
  });
  afterEach(() => {
    post.mockRestore();
    get.mockRestore();
  });

  it('is unavailable without the legacy API key', async () => {
    await expect(
      new PaymobGateway(config).fetchTransaction('1'),
    ).resolves.toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('reads the refunded amount with a cached auth token', async () => {
    const gateway = new PaymobGateway(
      new ConfigService({
        PAYMOB_BASE_URL: 'https://accept.paymob.com',
        PAYMOB_API_KEY: 'legacy-key',
      }),
    );
    post.mockResolvedValue({ data: { token: 'tok-1' } } as AxiosResponse);
    get.mockResolvedValue({
      data: {
        id: 192837,
        amount_cents: 50000,
        refunded_amount_cents: 20000,
        is_voided: false,
      },
    } as AxiosResponse);

    await expect(gateway.fetchTransaction('192837')).resolves.toEqual({
      amountMinor: 50000,
      refundedMinor: 20000,
      voided: false,
    });
    await gateway.fetchTransaction('192837');

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      'https://accept.paymob.com/api/auth/tokens',
      { api_key: 'legacy-key' },
      expect.anything(),
    );
    expect(get).toHaveBeenCalledWith(
      'https://accept.paymob.com/api/acceptance/transactions/192837',
      expect.objectContaining({
        headers: { Authorization: 'Bearer tok-1' },
      }),
    );
  });

  it('fails loudly (the webhook is retried) when Paymob is unreachable', async () => {
    const gateway = new PaymobGateway(
      new ConfigService({ PAYMOB_API_KEY: 'legacy-key' }),
    );
    post.mockRejectedValue(new Error('ECONNRESET'));
    await expect(gateway.fetchTransaction('1')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
