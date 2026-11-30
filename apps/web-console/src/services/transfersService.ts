import { httpClient } from '../lib/httpClient';
import type {
  CreateInternalTransferRequest,
  InternalTransfer,
  PageResponse,
} from '../types/api';

export interface ListTransfersParams {
  page?: number;
  size?: number;
  accountId?: string;
}

export interface CreateTransferResult {
  transfer: InternalTransfer;
  status: number;
  idempotentReplay: boolean;
  correlationId: string;
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const transfersService = {
  listTransfers(params: ListTransfersParams = {}): Promise<PageResponse<InternalTransfer>> {
    return httpClient.get<PageResponse<InternalTransfer>>('/api/v1/transfers', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        accountId: cleanOptionalParam(params.accountId),
      },
    });
  },

  getTransferById(transferId: string): Promise<InternalTransfer> {
    return httpClient.get<InternalTransfer>(
      `/api/v1/transfers/${encodeURIComponent(transferId)}`,
      {
        service: 'core',
      },
    );
  },

  async createTransfer(
    payload: CreateInternalTransferRequest,
    idempotencyKey: string,
  ): Promise<CreateTransferResult> {
    const response = await httpClient.postWithMeta<InternalTransfer>('/api/v1/transfers', payload, {
      service: 'core',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    });

    return {
      transfer: response.data,
      status: response.status,
      idempotentReplay:
        response.headers.get('x-idempotent-replay')?.toLowerCase() === 'true',
      correlationId: response.correlationId,
    };
  },
};
