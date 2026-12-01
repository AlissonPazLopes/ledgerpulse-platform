import { getStoredAccessToken } from '../lib/authStorage';
import {
  ApiError,
  generateCorrelationId,
  getServiceBaseUrl,
  httpClient,
  toApiErrorFromResponse,
} from '../lib/httpClient';
import type {
  OperatorAuditLog,
  OutboxBatchRequeueResponse,
  OutboxEventItem,
  OutboxEventStatus,
  OutboxSummary,
  PageResponse,
} from '../types/api';

export interface ListAuditLogsParams {
  page?: number;
  size?: number;
  action?: string;
  resourceType?: string;
  actorEmail?: string;
}

export interface ExportAuditLogsParams {
  action?: string;
  resourceType?: string;
  actorEmail?: string;
}

export interface ListOutboxEventsParams {
  page?: number;
  size?: number;
  status?: OutboxEventStatus | '';
  eventType?: string;
  aggregateType?: string;
}

const AUDIT_LOGS_EXPORT_FILENAME = 'ledgerpulse-operator-audit-logs.csv';

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const opsAuditService = {
  listAuditLogs(
    params: ListAuditLogsParams = {},
  ): Promise<PageResponse<OperatorAuditLog>> {
    return httpClient.get<PageResponse<OperatorAuditLog>>('/api/v1/admin/audit-logs', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        action: cleanOptionalParam(params.action),
        resourceType: cleanOptionalParam(params.resourceType),
        actorEmail: cleanOptionalParam(params.actorEmail),
      },
    });
  },

  async downloadAuditLogsCsv(params: ExportAuditLogsParams = {}): Promise<Blob> {
    const searchParams = new URLSearchParams();
    const action = cleanOptionalParam(params.action);
    const resourceType = cleanOptionalParam(params.resourceType);
    const actorEmail = cleanOptionalParam(params.actorEmail);

    if (action) searchParams.set('action', action);
    if (resourceType) searchParams.set('resourceType', resourceType);
    if (actorEmail) searchParams.set('actorEmail', actorEmail);

    const queryString = searchParams.toString();
    const path = queryString
      ? `/api/v1/admin/audit-logs/export.csv?${queryString}`
      : '/api/v1/admin/audit-logs/export.csv';
    const url = `${getServiceBaseUrl('core')}${path}`;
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
          'Não foi possível conectar ao ledger-core-api para exportar os logs de auditoria CSV.',
        instance: '/api/v1/admin/audit-logs/export.csv',
        correlationId,
        timestamp: new Date().toISOString(),
      });
    }

    if (!response.ok) {
      throw await toApiErrorFromResponse(
        response,
        '/api/v1/admin/audit-logs/export.csv',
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
        anchor.download = AUDIT_LOGS_EXPORT_FILENAME;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    return csvBlob;
  },

  getOutboxSummary(): Promise<OutboxSummary> {
    return httpClient.get<OutboxSummary>('/api/v1/admin/outbox/summary', {
      service: 'core',
    });
  },

  listOutboxEvents(
    params: ListOutboxEventsParams = {},
  ): Promise<PageResponse<OutboxEventItem>> {
    return httpClient.get<PageResponse<OutboxEventItem>>('/api/v1/admin/outbox/events', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        status: cleanOptionalParam(params.status),
        eventType: cleanOptionalParam(params.eventType),
        aggregateType: cleanOptionalParam(params.aggregateType),
      },
    });
  },

  requeueOutboxEvent(eventId: string): Promise<OutboxEventItem> {
    return httpClient.post<OutboxEventItem>(
      `/api/v1/admin/outbox/events/${encodeURIComponent(eventId)}/requeue`,
      undefined,
      {
        service: 'core',
      },
    );
  },

  requeueFailedOutbox(): Promise<OutboxBatchRequeueResponse> {
    return httpClient.post<OutboxBatchRequeueResponse>(
      '/api/v1/admin/outbox/requeue-failed',
      undefined,
      {
        service: 'core',
      },
    );
  },
};
