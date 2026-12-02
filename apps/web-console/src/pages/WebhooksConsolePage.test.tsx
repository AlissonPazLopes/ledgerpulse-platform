import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { webhooksService } from '../services/webhooksService';
import type { WebhookDelivery, WebhookEndpoint } from '../types/api';
import { WebhooksConsolePage } from './WebhooksConsolePage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/webhooksService', () => ({
  webhooksService: {
    listWebhookEndpoints: vi.fn(),
    createWebhookEndpoint: vi.fn(),
    updateEndpointStatus: vi.fn(),
    rotateEndpointSecret: vi.fn(),
    listWebhookDeliveries: vi.fn(),
    replayDlqDelivery: vi.fn(),
    replayDlqBatch: vi.fn(),
    getSinkMode: vi.fn(),
    updateSinkMode: vi.fn(),
    testPingEndpoint: vi.fn(),
    getWebhookSummary: vi.fn(),
    getEndpointStats: vi.fn(),
    downloadDeliveriesCsv: vi.fn(),
    updateEndpointSubscriptions: vi.fn(),
    getDeliveryById: vi.fn(),
  },
}));

const SAMPLE_ENDPOINT: WebhookEndpoint = {
  id: '33333333-3333-4333-8333-333333333333',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  targetUrl: 'http://localhost:8082/api/v1/sink/test',
  secretPreview: 'whsec_****2026',
  description: 'Merchant Webhook Sink Local',
  status: 'ACTIVE',
  createdAt: '2026-11-23T12:00:00Z',
  updatedAt: '2026-11-23T12:00:00Z',
};

const DLQ_DELIVERY: WebhookDelivery = {
  id: '44444444-4444-4444-8444-444444444444',
  eventId: 'c7a615f1-82b3-4e11-9c2a-5d2d1b63e701',
  eventType: 'payment.settled',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  endpointId: SAMPLE_ENDPOINT.id,
  targetUrl: SAMPLE_ENDPOINT.targetUrl,
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  status: 'DLQ',
  attemptCount: 4,
  maxAttempts: 4,
  lastHttpStatus: 500,
  lastLatencyMs: 18,
  lastError: 'HTTP 500 Internal Server Error',
  signatureHeader: 't=1763900400,v1=3b8f6e1c2a9d4e7f',
  createdAt: '2026-11-23T12:00:00Z',
  updatedAt: '2026-11-23T12:02:35Z',
  deliveredAt: null,
  attempts: [
    {
      attemptNumber: 1,
      httpStatus: 500,
      latencyMs: 14,
      signatureHeader: 't=1763900245,v1=1a2b3c4d5e6f',
      errorMessage: 'HTTP 500 Internal Server Error',
      attemptedAt: '2026-11-23T12:00:00Z',
    },
  ],
};

describe('WebhooksConsolePage', () => {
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

    vi.mocked(webhooksService.listWebhookEndpoints).mockResolvedValue({
      items: [SAMPLE_ENDPOINT],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(webhooksService.getSinkMode).mockResolvedValue({
      mode: 'FAIL_500',
      timeoutDelayMs: 2500,
      updatedAt: '2026-11-23T12:00:00Z',
    });

    vi.mocked(webhooksService.listWebhookDeliveries).mockResolvedValue({
      items: [DLQ_DELIVERY],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(webhooksService.getWebhookSummary).mockResolvedValue({
      totalEndpoints: 3,
      activeEndpoints: 2,
      pausedEndpoints: 1,
      totalDeliveries: 42,
      deliveredCount: 38,
      pendingCount: 0,
      retryingCount: 1,
      dlqCount: 3,
      averageLatencyMs: 16.4,
    });
  });

  it('lists DLQ deliveries, switches Sink Mode, and triggers 1-click DLQ Replay', async () => {
    const user = userEvent.setup();
    vi.mocked(webhooksService.updateSinkMode).mockResolvedValue({
      mode: 'OK_200',
      timeoutDelayMs: 2500,
      updatedAt: '2026-11-23T12:04:00Z',
    });
    vi.mocked(webhooksService.replayDlqDelivery).mockResolvedValue({
      deliveryId: DLQ_DELIVERY.id,
      eventId: DLQ_DELIVERY.eventId,
      status: 'DELIVERED',
      replayedAt: '2026-11-23T12:05:00Z',
      httpStatus: 200,
      latencyMs: 11,
      errorMessage: null,
    });

    render(<WebhooksConsolePage />);

    expect(await screen.findByText('whsec_****2026')).toBeInTheDocument();
    expect(await screen.findByText('payment.settled')).toBeInTheDocument();

    // Expand attempts history
    await user.click(screen.getByRole('button', { name: /tentativas \(1\)/i }));
    expect(
      screen.getByText(/t=1763900245,v1=1a2b3c4d5e6f/i),
    ).toBeInTheDocument();

    // Switch Sink Mode to OK_200
    await user.click(screen.getByRole('button', { name: /ok_200/i }));
    await waitFor(() => {
      expect(webhooksService.updateSinkMode).toHaveBeenCalledWith('OK_200');
    });

    // Trigger DLQ Replay
    await user.click(screen.getByRole('button', { name: /^replay dlq$/i }));
    await waitFor(() => {
      expect(webhooksService.replayDlqDelivery).toHaveBeenCalledWith(DLQ_DELIVERY.id);
    });

    expect(await screen.findByText(/replay dlq executado para/i)).toBeInTheDocument();
    expect(webhooksService.listWebhookDeliveries).toHaveBeenCalledTimes(2);
  });

  it('pauses/reactivates endpoints, rotates HMAC secret with one-time reveal, and triggers batch DLQ replay', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    vi.mocked(webhooksService.updateEndpointStatus)
      .mockResolvedValueOnce({
        ...SAMPLE_ENDPOINT,
        status: 'PAUSED',
      })
      .mockResolvedValueOnce({
        ...SAMPLE_ENDPOINT,
        status: 'ACTIVE',
      });

    const rotatedSecret =
      'whsec_9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c5b4a3210';

    vi.mocked(webhooksService.rotateEndpointSecret).mockResolvedValue({
      endpointId: SAMPLE_ENDPOINT.id,
      merchantId: SAMPLE_ENDPOINT.merchantId,
      signingSecret: rotatedSecret,
      secretPreview: 'whsec_****3210',
      rotatedAt: '2026-11-30T10:45:00Z',
    });

    vi.mocked(webhooksService.replayDlqBatch).mockResolvedValue({
      requestedLimit: 25,
      replayedCount: 3,
      deliveredCount: 2,
      failedCount: 1,
      results: [],
    });

    render(<WebhooksConsolePage />);

    expect(await screen.findByText('whsec_****2026')).toBeInTheDocument();

    // Pause endpoint
    await user.click(screen.getByRole('button', { name: /Pausar endpoint/i }));
    await waitFor(() => {
      expect(webhooksService.updateEndpointStatus).toHaveBeenCalledWith(
        SAMPLE_ENDPOINT.id,
        'PAUSED',
      );
    });
    expect((await screen.findAllByText('PAUSED')).length).toBeGreaterThanOrEqual(1);

    // Reactivate endpoint
    await user.click(screen.getByRole('button', { name: /Reativar endpoint/i }));
    await waitFor(() => {
      expect(webhooksService.updateEndpointStatus).toHaveBeenCalledWith(
        SAMPLE_ENDPOINT.id,
        'ACTIVE',
      );
    });

    // Rotate HMAC secret -> one-time reveal + copy
    await user.click(screen.getByRole('button', { name: /Rotacionar secret/i }));
    await waitFor(() => {
      expect(webhooksService.rotateEndpointSecret).toHaveBeenCalledWith(SAMPLE_ENDPOINT.id);
    });

    expect(await screen.findByText(rotatedSecret)).toBeInTheDocument();
    expect(screen.getAllByText('whsec_****3210').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: /Copiar Secret/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(rotatedSecret);
    });
    expect(await screen.findByRole('button', { name: /Copiado!/i })).toBeInTheDocument();

    // Batch DLQ Replay
    await user.click(screen.getByRole('button', { name: /Replay DLQ em Lote/i }));
    await waitFor(() => {
      expect(webhooksService.replayDlqBatch).toHaveBeenCalledWith({
        merchantId: undefined,
        eventType: undefined,
        limit: 25,
      });
    });

    expect(
      await screen.findByText(/replayedCount: 3 · deliveredCount: 2 · failedCount: 1/i),
    ).toBeInTheDocument();
  });

  it('displays operational KPI summary strip and executes Test Ping on endpoint', async () => {
    const user = userEvent.setup();

    vi.mocked(webhooksService.testPingEndpoint).mockResolvedValue({
      endpointId: SAMPLE_ENDPOINT.id,
      targetUrl: SAMPLE_ENDPOINT.targetUrl,
      delivered: true,
      httpStatus: 200,
      latencyMs: 14,
      signatureHeader: 't=1764529200,v1=3b8f6e1c2a9d4e7f',
      errorMessage: null,
      testedAt: '2026-11-30T19:00:00Z',
    });

    render(<WebhooksConsolePage />);

    // Summary KPI strip values
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('38')).toBeInTheDocument();
    expect(screen.getByText('2 ativos')).toBeInTheDocument();
    expect(screen.getByText('1 pausados')).toBeInTheDocument();
    expect(screen.getByText('16.4 ms')).toBeInTheDocument();

    // Trigger Test Ping
    await user.click(screen.getByRole('button', { name: /Testar Ping/i }));
    await waitFor(() => {
      expect(webhooksService.testPingEndpoint).toHaveBeenCalledWith(SAMPLE_ENDPOINT.id);
    });

    expect(await screen.findByText(/Ping entregue · HTTP 200/i)).toBeInTheDocument();
    expect(screen.getByText('14 ms')).toBeInTheDocument();
  });

  it('exports filtered deliveries CSV and loads per-endpoint delivery statistics', async () => {
    const user = userEvent.setup();

    vi.mocked(webhooksService.downloadDeliveriesCsv).mockResolvedValue(
      new Blob(['deliveryId,eventId\n'], { type: 'text/csv' }),
    );

    vi.mocked(webhooksService.getEndpointStats).mockResolvedValue({
      endpointId: SAMPLE_ENDPOINT.id,
      merchantId: SAMPLE_ENDPOINT.merchantId,
      status: 'ACTIVE',
      totalDeliveries: 20,
      deliveredCount: 19,
      pendingCount: 0,
      retryingCount: 0,
      dlqCount: 1,
      successRatePercent: 95.0,
      averageLatencyMs: 14.2,
      lastDeliveredAt: '2026-12-01T11:30:00Z',
    });

    render(<WebhooksConsolePage />);

    expect(await screen.findByText('whsec_****2026')).toBeInTheDocument();

    // Select DLQ tab and export CSV with active filters
    await user.click(screen.getByRole('tab', { name: 'DLQ' }));
    await user.click(screen.getByRole('button', { name: /Exportar Entregas CSV/i }));

    await waitFor(() => {
      expect(webhooksService.downloadDeliveriesCsv).toHaveBeenCalledWith({
        status: 'DLQ',
        merchantId: '',
        eventType: '',
      });
    });
    expect(
      await screen.findByText('ledgerpulse-webhook-deliveries.csv'),
    ).toBeInTheDocument();

    // Load endpoint stats
    await user.click(screen.getByRole('button', { name: /Ver Stats/i }));
    await waitFor(() => {
      expect(webhooksService.getEndpointStats).toHaveBeenCalledWith(SAMPLE_ENDPOINT.id);
    });

    const statsHeading = await screen.findByText('Estatísticas do Endpoint');
    const statsPanel = statsHeading.closest('div')?.parentElement;
    expect(statsPanel).not.toBeNull();
    const stats = within(statsPanel!);
    expect(stats.getByText('20')).toBeInTheDocument();
    expect(stats.getByText('95.0%')).toBeInTheDocument();
    expect(stats.getByText('1')).toBeInTheDocument();
    expect(stats.getByText('14.2 ms')).toBeInTheDocument();
  });

  it('edits endpoint subscribedEvents and inspects full delivery detail by ID', async () => {
    const user = userEvent.setup();

    vi.mocked(webhooksService.updateEndpointSubscriptions).mockResolvedValue({
      ...SAMPLE_ENDPOINT,
      subscribedEvents: ['payment.settled', 'dispute.opened'],
    });

    vi.mocked(webhooksService.getDeliveryById).mockResolvedValue({
      ...DLQ_DELIVERY,
      attempts: [
        {
          attemptNumber: 1,
          httpStatus: 500,
          latencyMs: 19,
          signatureHeader: 't=1763900999,v1=deadbeef01234567',
          errorMessage: 'HTTP 500 Sink Timeout',
          attemptedAt: '2026-11-23T12:00:00Z',
        },
      ],
    });

    render(<WebhooksConsolePage />);

    // Default wildcard badge
    expect(await screen.findByText('Todos eventos (*)')).toBeInTheDocument();

    // Open subscriptions editor modal
    await user.click(screen.getByRole('button', { name: /Assinaturas de/i }));
    const subModal = within(screen.getByRole('dialog'));
    await user.click(subModal.getByRole('checkbox', { name: 'payment.settled' }));
    await user.click(subModal.getByRole('checkbox', { name: 'dispute.opened' }));
    await user.click(subModal.getByRole('button', { name: /Salvar Assinaturas/i }));

    await waitFor(() => {
      expect(webhooksService.updateEndpointSubscriptions).toHaveBeenCalledWith(
        SAMPLE_ENDPOINT.id,
        ['payment.settled', 'dispute.opened'],
      );
    });
    expect(await screen.findByText('dispute.opened')).toBeInTheDocument();

    // Inspect individual delivery details
    await user.click(
      screen.getByRole('button', { name: `Detalhes da entrega ${DLQ_DELIVERY.id}` }),
    );
    await waitFor(() => {
      expect(webhooksService.getDeliveryById).toHaveBeenCalledWith(DLQ_DELIVERY.id);
    });

    const detailModal = within(screen.getByRole('dialog'));
    expect(await detailModal.findByText('Detalhes da Entrega Webhook')).toBeInTheDocument();
    expect(detailModal.getByText('t=1763900999,v1=deadbeef01234567')).toBeInTheDocument();
    expect(detailModal.getByText('HTTP 500 Sink Timeout')).toBeInTheDocument();
    expect(detailModal.getByText('19 ms')).toBeInTheDocument();
  });
});
