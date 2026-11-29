import { httpClient } from '../lib/httpClient';
import type {
  CreatePayoutRequest,
  PageResponse,
  PayoutMethod,
  PayoutResponse,
} from '../types/api';

export interface CreatePayoutResult {
  payout: PayoutResponse;
  status: number;
  idempotentReplay: boolean;
  correlationId: string;
}

export interface ListPayoutsParams {
  page?: number;
  size?: number;
  accountId?: string;
  merchantId?: string;
  payoutMethod?: PayoutMethod | '';
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const payoutsService = {
  async createPayout(
    payload: CreatePayoutRequest,
    idempotencyKey: string,
  ): Promise<CreatePayoutResult> {
    const response = await httpClient.postWithMeta<PayoutResponse>('/api/v1/payouts', payload, {
      service: 'core',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    });

    return {
      payout: response.data,
      status: response.status,
      idempotentReplay:
        response.headers.get('x-idempotent-replay')?.toLowerCase() === 'true',
      correlationId: response.correlationId,
    };
  },

  listPayouts(params: ListPayoutsParams = {}): Promise<PageResponse<PayoutResponse>> {
    return httpClient.get<PageResponse<PayoutResponse>>('/api/v1/payouts', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        accountId: cleanOptionalParam(params.accountId),
        merchantId: cleanOptionalParam(params.merchantId),
        payoutMethod: cleanOptionalParam(params.payoutMethod),
      },
    });
  },

  getPayoutById(payoutId: string): Promise<PayoutResponse> {
    return httpClient.get<PayoutResponse>(
      `/api/v1/payouts/${encodeURIComponent(payoutId)}`,
      {
        service: 'core',
      },
    );
  },
};
