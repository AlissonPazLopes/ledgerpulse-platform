import { httpClient } from '../lib/httpClient';
import type {
  CreatePaymentLinkRequest,
  PageResponse,
  Payment,
  PaymentLink,
  PaymentLinkCheckoutRequest,
  PaymentLinkStatus,
} from '../types/api';

export interface ListPaymentLinksParams {
  page?: number;
  size?: number;
  status?: PaymentLinkStatus | '';
  merchantId?: string;
}

export interface CheckoutPaymentLinkResult {
  payment: Payment;
  status: number;
  idempotentReplay: boolean;
  correlationId: string;
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const paymentLinksService = {
  listPaymentLinks(params: ListPaymentLinksParams = {}): Promise<PageResponse<PaymentLink>> {
    return httpClient.get<PageResponse<PaymentLink>>('/api/v1/payment-links', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        status: cleanOptionalParam(params.status),
        merchantId: cleanOptionalParam(params.merchantId),
      },
    });
  },

  getPaymentLinkByCode(code: string): Promise<PaymentLink> {
    return httpClient.get<PaymentLink>(
      `/api/v1/payment-links/code/${encodeURIComponent(code.trim())}`,
      {
        service: 'core',
      },
    );
  },

  createPaymentLink(payload: CreatePaymentLinkRequest): Promise<PaymentLink> {
    return httpClient.post<PaymentLink>('/api/v1/payment-links', payload, {
      service: 'core',
    });
  },

  deactivatePaymentLink(id: string): Promise<PaymentLink> {
    return httpClient.patch<PaymentLink>(
      `/api/v1/payment-links/${encodeURIComponent(id)}/deactivate`,
      undefined,
      {
        service: 'core',
      },
    );
  },

  async checkoutPaymentLink(
    code: string,
    payload: PaymentLinkCheckoutRequest,
    idempotencyKey: string,
  ): Promise<CheckoutPaymentLinkResult> {
    const response = await httpClient.postWithMeta<Payment>(
      `/api/v1/payment-links/${encodeURIComponent(code.trim())}/checkout`,
      payload,
      {
        service: 'core',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      },
    );

    return {
      payment: response.data,
      status: response.status,
      idempotentReplay:
        response.headers.get('x-idempotent-replay')?.toLowerCase() === 'true',
      correlationId: response.correlationId,
    };
  },
};
