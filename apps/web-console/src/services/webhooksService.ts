import { getStoredAccessToken } from '../lib/authStorage';
import {
  ApiError,
  generateCorrelationId,
  getServiceBaseUrl,
  httpClient,
  toApiErrorFromResponse,
} from '../lib/httpClient';
import type {
  BatchDlqReplayRequest,
  BatchDlqReplayResponse,
  CreateWebhookEndpointRequest,
  DlqReplayResponse,
  PageResponse,
  RotateWebhookSecretResponse,
  SinkMode,
  SinkModeResponse,
  UpdateWebhookEndpointStatusRequest,
  UpdateWebhookSubscriptionsRequest,
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookEndpoint,
  WebhookEndpointStats,
  WebhookEndpointStatus,
  WebhookSummaryResponse,
  WebhookTestPingResponse,
} from '../types/api';

export interface ListWebhookEndpointsParams {
  page?: number;
  size?: number;
  merchantId?: string;
  status?: WebhookEndpointStatus | '';
}

export interface ListWebhookDeliveriesParams {
  page?: number;
  size?: number;
  status?: WebhookDeliveryStatus | '';
  merchantId?: string;
  eventType?: string;
  eventId?: string;
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const webhooksService = {
  listWebhookEndpoints(
    params: ListWebhookEndpointsParams = {},
  ): Promise<PageResponse<WebhookEndpoint>> {
    return httpClient.get<PageResponse<WebhookEndpoint>>('/api/v1/webhooks/endpoints', {
      service: 'webhook',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        merchantId: cleanOptionalParam(params.merchantId),
        status: cleanOptionalParam(params.status),
      },
    });
  },

  createWebhookEndpoint(payload: CreateWebhookEndpointRequest): Promise<WebhookEndpoint> {
    return httpClient.post<WebhookEndpoint>('/api/v1/webhooks/endpoints', payload, {
      service: 'webhook',
    });
  },

  listWebhookDeliveries(
    params: ListWebhookDeliveriesParams = {},
  ): Promise<PageResponse<WebhookDelivery>> {
    return httpClient.get<PageResponse<WebhookDelivery>>('/api/v1/webhooks/deliveries', {
      service: 'webhook',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        status: cleanOptionalParam(params.status),
        merchantId: cleanOptionalParam(params.merchantId),
        eventType: cleanOptionalParam(params.eventType),
        eventId: cleanOptionalParam(params.eventId),
      },
    });
  },

  replayDlqDelivery(deliveryId: string): Promise<DlqReplayResponse> {
    return httpClient.post<DlqReplayResponse>(
      `/api/v1/webhooks/dlq/${encodeURIComponent(deliveryId)}/replay`,
      undefined,
      {
        service: 'webhook',
      },
    );
  },

  updateEndpointStatus(
    endpointId: string,
    status: WebhookEndpointStatus,
  ): Promise<WebhookEndpoint> {
    const payload: UpdateWebhookEndpointStatusRequest = { status };
    return httpClient.patch<WebhookEndpoint>(
      `/api/v1/webhooks/endpoints/${encodeURIComponent(endpointId)}/status`,
      payload,
      {
        service: 'webhook',
      },
    );
  },

  rotateEndpointSecret(endpointId: string): Promise<RotateWebhookSecretResponse> {
    return httpClient.post<RotateWebhookSecretResponse>(
      `/api/v1/webhooks/endpoints/${encodeURIComponent(endpointId)}/rotate-secret`,
      undefined,
      {
        service: 'webhook',
      },
    );
  },

  replayDlqBatch(payload: BatchDlqReplayRequest = {}): Promise<BatchDlqReplayResponse> {
    const cleanMerchantId = cleanOptionalParam(payload.merchantId ?? undefined);
    const cleanEventType = cleanOptionalParam(payload.eventType ?? undefined);
    const cleanPayload: BatchDlqReplayRequest = {
      ...(cleanMerchantId ? { merchantId: cleanMerchantId } : {}),
      ...(cleanEventType ? { eventType: cleanEventType } : {}),
      ...(payload.limit !== undefined && payload.limit !== null ? { limit: payload.limit } : {}),
    };

    return httpClient.post<BatchDlqReplayResponse>(
      '/api/v1/webhooks/dlq/replay-batch',
      cleanPayload,
      {
        service: 'webhook',
      },
    );
  },

  getSinkMode(): Promise<SinkModeResponse> {
    return httpClient.get<SinkModeResponse>('/api/v1/sink/mode', {
      service: 'webhook',
    });
  },

  updateSinkMode(mode: SinkMode): Promise<SinkModeResponse> {
    return httpClient.put<SinkModeResponse>(
      '/api/v1/sink/mode',
      { mode },
      {
        service: 'webhook',
      },
    );
  },

  testPingEndpoint(endpointId: string): Promise<WebhookTestPingResponse> {
    return httpClient.post<WebhookTestPingResponse>(
      `/api/v1/webhooks/endpoints/${encodeURIComponent(endpointId)}/test-ping`,
      undefined,
      {
        service: 'webhook',
      },
    );
  },

  getWebhookSummary(): Promise<WebhookSummaryResponse> {
    return httpClient.get<WebhookSummaryResponse>('/api/v1/webhooks/summary', {
      service: 'webhook',
    });
  },

  getEndpointStats(endpointId: string): Promise<WebhookEndpointStats> {
    return httpClient.get<WebhookEndpointStats>(
      `/api/v1/webhooks/endpoints/${encodeURIComponent(endpointId)}/stats`,
      {
        service: 'webhook',
      },
    );
  },

  updateEndpointSubscriptions(
    endpointId: string,
    subscribedEvents: string[],
  ): Promise<WebhookEndpoint> {
    const payload: UpdateWebhookSubscriptionsRequest = { subscribedEvents };
    return httpClient.put<WebhookEndpoint>(
      `/api/v1/webhooks/endpoints/${encodeURIComponent(endpointId)}/subscriptions`,
      payload,
      {
        service: 'webhook',
      },
    );
  },

  getDeliveryById(deliveryId: string): Promise<WebhookDelivery> {
    return httpClient.get<WebhookDelivery>(
      `/api/v1/webhooks/deliveries/${encodeURIComponent(deliveryId)}`,
      {
        service: 'webhook',
      },
    );
  },

  async downloadDeliveriesCsv(
    params: Pick<ListWebhookDeliveriesParams, 'status' | 'merchantId' | 'eventType'> = {},
  ): Promise<Blob> {
    const searchParams = new URLSearchParams();
    const status = cleanOptionalParam(params.status);
    const merchantId = cleanOptionalParam(params.merchantId);
    const eventType = cleanOptionalParam(params.eventType);

    if (status) searchParams.set('status', status);
    if (merchantId) searchParams.set('merchantId', merchantId);
    if (eventType) searchParams.set('eventType', eventType);

    const queryString = searchParams.toString();
    const path = queryString
      ? `/api/v1/webhooks/deliveries/export.csv?${queryString}`
      : '/api/v1/webhooks/deliveries/export.csv';
    const url = `${getServiceBaseUrl('webhook')}${path}`;
    const correlationId = generateCorrelationId();
    const token = getStoredAccessToken();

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
          'Não foi possível conectar ao webhook-dispatcher para exportar entregas CSV.',
        instance: '/api/v1/webhooks/deliveries/export.csv',
        correlationId,
        timestamp: new Date().toISOString(),
      });
    }

    if (!response.ok) {
      throw await toApiErrorFromResponse(
        response,
        '/api/v1/webhooks/deliveries/export.csv',
        correlationId,
      );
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
        anchor.download = 'ledgerpulse-webhook-deliveries.csv';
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
