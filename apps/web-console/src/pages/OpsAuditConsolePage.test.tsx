import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { opsAuditService } from '../services/opsAuditService';
import type { OperatorAuditLog, OutboxEventItem } from '../types/api';
import { OpsAuditConsolePage } from './OpsAuditConsolePage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/opsAuditService', () => ({
  opsAuditService: {
    listAuditLogs: vi.fn(),
    downloadAuditLogsCsv: vi.fn(),
    getOutboxSummary: vi.fn(),
    listOutboxEvents: vi.fn(),
    requeueOutboxEvent: vi.fn(),
    requeueFailedOutbox: vi.fn(),
  },
}));

const SAMPLE_AUDIT_LOG: OperatorAuditLog = {
  id: '550e8400-e29b-41d4-a716-446655440100',
  actorUserId: '11111111-1111-4111-8111-111111111111',
  actorEmail: 'admin@ledgerpulse.dev',
  actorRole: 'ADMIN',
  action: 'ACCOUNT_STATUS_CHANGED',
  resourceType: 'ACCOUNT',
  resourceId: '22222222-2222-4222-8222-222222222222',
  detailsJson: '{"previousStatus":"ACTIVE","newStatus":"BLOCKED"}',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  createdAt: '2026-12-01T10:15:00Z',
};

const FAILED_OUTBOX_EVENT: OutboxEventItem = {
  id: '9f8e7d6c-5b4a-3210-fedc-ba9876543210',
  aggregateType: 'PAYMENT',
  aggregateId: 'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  eventType: 'payment.settled',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  status: 'FAILED',
  attempts: 5,
  lastError: 'Broker connection refused',
  createdAt: '2026-12-01T09:50:00Z',
  publishedAt: null,
};

describe('OpsAuditConsolePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'LedgerPulse Admin',
        email: 'admin@ledgerpulse.dev',
        role: 'ADMIN',
      },
      token: 'mock-jwt',
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    vi.mocked(opsAuditService.listAuditLogs).mockResolvedValue({
      items: [SAMPLE_AUDIT_LOG],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(opsAuditService.getOutboxSummary).mockResolvedValue({
      totalEvents: 42,
      pendingCount: 1,
      publishedCount: 39,
      failedCount: 2,
    });

    vi.mocked(opsAuditService.listOutboxEvents).mockResolvedValue({
      items: [FAILED_OUTBOX_EVENT],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });
  });

  it('lists operator audit logs with filters, exports CSV, and requeues FAILED outbox events (single and batch)', async () => {
    const user = userEvent.setup();

    vi.mocked(opsAuditService.downloadAuditLogsCsv).mockResolvedValue(
      new Blob(['id,createdAt\n'], { type: 'text/csv' }),
    );
    vi.mocked(opsAuditService.requeueOutboxEvent).mockResolvedValue({
      ...FAILED_OUTBOX_EVENT,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
    });
    vi.mocked(opsAuditService.requeueFailedOutbox).mockResolvedValue({
      requeuedCount: 2,
      eventIds: [FAILED_OUTBOX_EVENT.id, '8e7d6c5b-4a32-10fe-dcba-987654321098'],
    });

    render(<OpsAuditConsolePage />);

    // Audit trail tab
    expect(await screen.findByText('ACCOUNT_STATUS_CHANGED')).toBeInTheDocument();
    expect(screen.getByText('admin@ledgerpulse.dev')).toBeInTheDocument();

    // Filter + Export CSV
    await user.type(screen.getByLabelText(/Ação/i), 'ACCOUNT_STATUS_CHANGED');
    await user.type(screen.getByLabelText(/Recurso/i), 'ACCOUNT');
    await user.click(screen.getByRole('button', { name: /Filtrar/i }));

    await waitFor(() => {
      expect(opsAuditService.listAuditLogs).toHaveBeenCalledWith({
        page: 0,
        size: 20,
        action: 'ACCOUNT_STATUS_CHANGED',
        resourceType: 'ACCOUNT',
        actorEmail: '',
      });
    });

    await user.click(screen.getByRole('button', { name: /Exportar CSV/i }));
    await waitFor(() => {
      expect(opsAuditService.downloadAuditLogsCsv).toHaveBeenCalledWith({
        action: 'ACCOUNT_STATUS_CHANGED',
        resourceType: 'ACCOUNT',
        actorEmail: '',
      });
    });
    expect(
      await screen.findByText('ledgerpulse-operator-audit-logs.csv'),
    ).toBeInTheDocument();

    // Switch to Outbox tab
    await user.click(screen.getByRole('tab', { name: /Outbox Transacional/i }));
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('39')).toBeInTheDocument();
    expect(screen.getByText('Broker connection refused')).toBeInTheDocument();

    // Single requeue
    await user.click(screen.getByRole('button', { name: /Reenfileirar evento/i }));
    await waitFor(() => {
      expect(opsAuditService.requeueOutboxEvent).toHaveBeenCalledWith(FAILED_OUTBOX_EVENT.id);
    });
    expect(await screen.findByText(/reenfileirado para/i)).toBeInTheDocument();

    // Batch requeue FAILED
    await user.click(screen.getByRole('button', { name: /Reenfileirar Todos FAILED/i }));
    await waitFor(() => {
      expect(opsAuditService.requeueFailedOutbox).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/requeuedCount: 2/i)).toBeInTheDocument();
  });

  it('allows ANALYST read-only Outbox inspection while disabling ADMIN requeue buttons', async () => {
    const user = userEvent.setup();

    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'LedgerPulse Analyst',
        email: 'analyst@ledgerpulse.dev',
        role: 'ANALYST',
      },
      token: 'mock-jwt',
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    render(<OpsAuditConsolePage />);

    expect(await screen.findByText('ACCOUNT_STATUS_CHANGED')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Outbox Transacional/i }));

    expect(await screen.findByText(/Permissão ANALYST:/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reenfileirar Todos FAILED/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Reenfileirar evento/i })).toBeDisabled();
  });

  it('blocks VIEWER access without calling admin endpoints', async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'LedgerPulse Viewer',
        email: 'viewer@ledgerpulse.dev',
        role: 'VIEWER',
      },
      token: 'mock-jwt',
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    render(<OpsAuditConsolePage />);

    expect(
      await screen.findByText(/Acesso restrito a ADMIN e ANALYST \(Seu perfil: VIEWER\)/i),
    ).toBeInTheDocument();
    expect(opsAuditService.listAuditLogs).not.toHaveBeenCalled();
    expect(opsAuditService.getOutboxSummary).not.toHaveBeenCalled();
  });
});
