import { httpClient } from '../lib/httpClient';
import type {
  CreateMerchantRequest,
  CreateMerchantResponse,
  MerchantAdmin,
  MerchantStatus,
  PageResponse,
  RotateMerchantApiKeyResponse,
  UpdateMerchantStatusRequest,
} from '../types/api';

export interface ListAdminMerchantsParams {
  page?: number;
  size?: number;
  status?: MerchantStatus | '';
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const merchantsAdminService = {
  listMerchants(
    params: ListAdminMerchantsParams = {},
  ): Promise<PageResponse<MerchantAdmin>> {
    return httpClient.get<PageResponse<MerchantAdmin>>('/api/v1/admin/merchants', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        status: cleanOptionalParam(params.status),
      },
    });
  },

  createMerchant(payload: CreateMerchantRequest): Promise<CreateMerchantResponse> {
    return httpClient.post<CreateMerchantResponse>('/api/v1/admin/merchants', payload, {
      service: 'core',
    });
  },

  updateMerchantStatus(
    merchantId: string,
    status: MerchantStatus,
  ): Promise<MerchantAdmin> {
    const payload: UpdateMerchantStatusRequest = { status };
    return httpClient.patch<MerchantAdmin>(
      `/api/v1/admin/merchants/${encodeURIComponent(merchantId)}/status`,
      payload,
      {
        service: 'core',
      },
    );
  },

  rotateMerchantApiKey(merchantId: string): Promise<RotateMerchantApiKeyResponse> {
    return httpClient.post<RotateMerchantApiKeyResponse>(
      `/api/v1/admin/merchants/${encodeURIComponent(merchantId)}/rotate-api-key`,
      undefined,
      {
        service: 'core',
      },
    );
  },
};
