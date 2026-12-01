import { getStoredAccessToken } from '../lib/authStorage';
import {
  ApiError,
  generateCorrelationId,
  getServiceBaseUrl,
  httpClient,
  toApiErrorFromResponse,
} from '../lib/httpClient';
import type {
  Account,
  AccountType,
  CreateAccountRequest,
  PageResponse,
  UpdateAccountStatusRequest,
} from '../types/api';

export interface ListAccountsParams {
  page?: number;
  size?: number;
  accountType?: AccountType | '';
  merchantId?: string;
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const accountsService = {
  listAccounts(params: ListAccountsParams = {}): Promise<PageResponse<Account>> {
    return httpClient.get<PageResponse<Account>>('/api/v1/accounts', {
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        accountType: cleanOptionalParam(params.accountType),
        merchantId: cleanOptionalParam(params.merchantId),
      },
    });
  },

  getAccountById(id: string): Promise<Account> {
    return httpClient.get<Account>(`/api/v1/accounts/${encodeURIComponent(id)}`);
  },

  createAccount(payload: CreateAccountRequest): Promise<Account> {
    return httpClient.post<Account>('/api/v1/accounts', payload);
  },

  updateAccountStatus(
    accountId: string,
    payload: UpdateAccountStatusRequest,
  ): Promise<Account> {
    return httpClient.patch<Account>(
      `/api/v1/accounts/${encodeURIComponent(accountId)}/status`,
      payload,
      {
        service: 'core',
      },
    );
  },

  async downloadAccountStatementCsv(accountId: string): Promise<Blob> {
    const encodedId = encodeURIComponent(accountId);
    const path = `/api/v1/accounts/${encodedId}/statement.csv`;
    const url = `${getServiceBaseUrl('core')}${path}`;
    const correlationId = generateCorrelationId();
    const token = getStoredAccessToken();
    const filename = `account-statement-${accountId}.csv`;

    const headers: Record<string, string> = {
      Accept: 'text/csv, application/problem+json',
      'X-Correlation-Id': correlationId,
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
      });
    } catch {
      throw new ApiError({
        type: 'https://ledgerpulse.dev/errors/network-error',
        title: 'Service Unavailable',
        status: 0,
        detail:
          'Não foi possível conectar ao ledger-core-api para baixar o extrato CSV da conta.',
        instance: path,
        correlationId,
        timestamp: new Date().toISOString(),
      });
    }

    if (!response.ok) {
      throw await toApiErrorFromResponse(response, path, correlationId);
    }

    const csvBlob = await response.blob();

    if (
      typeof document !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      const objectUrl = URL.createObjectURL(csvBlob);
      try {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    return csvBlob;
  },
};
