import { httpClient } from '../lib/httpClient';
import type {
  CreateDisputeRequest,
  Dispute,
  DisputeReasonCode,
  DisputeStatus,
  PageResponse,
  ResolveDisputeRequest,
} from '../types/api';

export interface ListDisputesParams {
  page?: number;
  size?: number;
  status?: DisputeStatus | '';
  paymentId?: string;
  reasonCode?: DisputeReasonCode | '';
}

export interface CreateDisputeResult {
  dispute: Dispute;
  status: number;
  idempotentReplay: boolean;
  correlationId: string;
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const disputesService = {
  listDisputes(params: ListDisputesParams = {}): Promise<PageResponse<Dispute>> {
    return httpClient.get<PageResponse<Dispute>>('/api/v1/disputes', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        status: cleanOptionalParam(params.status),
        paymentId: cleanOptionalParam(params.paymentId),
        reasonCode: cleanOptionalParam(params.reasonCode),
      },
    });
  },

  getDisputeById(disputeId: string): Promise<Dispute> {
    return httpClient.get<Dispute>(`/api/v1/disputes/${encodeURIComponent(disputeId)}`, {
      service: 'core',
    });
  },

  async createDispute(
    payload: CreateDisputeRequest,
    idempotencyKey: string,
  ): Promise<CreateDisputeResult> {
    const response = await httpClient.postWithMeta<Dispute>('/api/v1/disputes', payload, {
      service: 'core',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    });

    return {
      dispute: response.data,
      status: response.status,
      idempotentReplay:
        response.headers.get('x-idempotent-replay')?.toLowerCase() === 'true',
      correlationId: response.correlationId,
    };
  },

  resolveDispute(disputeId: string, payload: ResolveDisputeRequest): Promise<Dispute> {
    return httpClient.post<Dispute>(
      `/api/v1/disputes/${encodeURIComponent(disputeId)}/resolve`,
      payload,
      {
        service: 'core',
      },
    );
  },
};
