import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { disputesService } from '../services/disputesService';
import type { Dispute } from '../types/api';
import { DisputesCenterPage } from './DisputesCenterPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/disputesService', () => ({
  disputesService: {
    listDisputes: vi.fn(),
    getDisputeById: vi.fn(),
    createDispute: vi.fn(),
    resolveDispute: vi.fn(),
  },
}));

const OPEN_DISPUTE: Dispute = {
  id: 'd1111111-1111-4111-8111-111111111111',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  paymentId: 'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
  accountId: '99999999-1111-4111-8111-111111111111',
  holdLedgerTransactionId: 'a1a1a1a1-1111-4111-8111-111111111111',
  resolutionLedgerTransactionId: null,
  amountCents: 5000,
  disputeFeeCents: 0,
  currency: 'BRL',
  reasonCode: 'FRAUDULENT',
  reasonDescription: 'Portador contestou compra via app do banco',
  resolutionNotes: null,
  status: 'OPEN',
  resolvedBy: null,
  resolvedAt: null,
  idempotencyKey: 'disp-key-001',
  correlationId: 'corr-001',
  createdAt: '2026-11-30T10:00:00Z',
  updatedAt: '2026-11-30T10:00:00Z',
};

const LOST_DISPUTE: Dispute = {
  id: 'd2222222-2222-4222-8222-222222222222',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  paymentId: 'f1d2c3b4-5a6b-4c7d-8e9f-001122334466',
  accountId: '99999999-1111-4111-8111-111111111111',
  holdLedgerTransactionId: 'b2b2b2b2-2222-4222-8222-222222222222',
  resolutionLedgerTransactionId: 'c3c3c3c3-3333-4333-8333-333333333333',
  amountCents: 12000,
  disputeFeeCents: 1500,
  currency: 'BRL',
  reasonCode: 'PRODUCT_NOT_RECEIVED',
  reasonDescription: 'Pedido não entregue',
  resolutionNotes: 'Evidência fora do prazo',
  status: 'LOST',
  resolvedBy: '11111111-1111-4111-8111-111111111111',
  resolvedAt: '2026-11-30T11:30:00Z',
  idempotencyKey: 'disp-key-002',
  correlationId: 'corr-002',
  createdAt: '2026-11-29T10:00:00Z',
  updatedAt: '2026-11-30T11:30:00Z',
};

function renderPage() {
  return render(
    <MemoryRouter>
      <DisputesCenterPage />
    </MemoryRouter>,
  );
}

describe('DisputesCenterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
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
  });

  it('lists disputes, applies filters, and opens a new dispute in integer cents', async () => {
    const user = userEvent.setup();

    vi.mocked(disputesService.listDisputes).mockResolvedValue({
      items: [OPEN_DISPUTE, LOST_DISPUTE],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });

    vi.mocked(disputesService.createDispute).mockResolvedValue({
      dispute: {
        ...OPEN_DISPUTE,
        id: 'd3333333-3333-4333-8333-333333333333',
        amountCents: 7550,
        reasonCode: 'DUPLICATE',
      },
      status: 201,
      idempotentReplay: true,
      correlationId: 'corr-003',
    });

    renderPage();

    expect(await screen.findByText('R$ 50,00')).toBeInTheDocument();
    expect(screen.getByText('R$ 120,00')).toBeInTheDocument();
    expect(screen.getByText(/taxa: R\$ 15,00/)).toBeInTheDocument();

    // Filter by status & reasonCode
    await user.selectOptions(screen.getByLabelText('Status'), 'OPEN');
    await user.selectOptions(screen.getByLabelText(/Motivo/), 'FRAUDULENT');
    await user.click(screen.getByRole('button', { name: /Filtrar/i }));

    await waitFor(() => {
      expect(disputesService.listDisputes).toHaveBeenCalledWith({
        page: 0,
        size: 20,
        status: 'OPEN',
        reasonCode: 'FRAUDULENT',
        paymentId: '',
      });
    });

    // Open dispute modal
    await user.click(screen.getByRole('button', { name: /Abrir Disputa/i }));
    const dialog = screen.getByRole('dialog');
    const modal = within(dialog);

    await user.type(
      modal.getByLabelText(/Payment ID/i),
      'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
    );
    await user.type(modal.getByLabelText(/Valor Contestado \(BRL\)/i), '75,50');
    await user.selectOptions(modal.getByLabelText(/Motivo/i), 'DUPLICATE');
    await user.type(
      modal.getByLabelText(/Descrição da Contestação/i),
      'Cobrança duplicada no checkout',
    );

    await user.click(modal.getByRole('button', { name: /Abrir Disputa/i }));

    await waitFor(() => {
      expect(disputesService.createDispute).toHaveBeenCalledWith(
        {
          paymentId: 'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
          amountCents: 7550,
          reasonCode: 'DUPLICATE',
          reasonDescription: 'Cobrança duplicada no checkout',
        },
        expect.any(String),
      );
    });

    expect(await screen.findByText('X-Idempotent-Replay: true')).toBeInTheDocument();
  });

  it('resolves an OPEN dispute as LOST with fixed R$ 15,00 fee and as WON without fee', async () => {
    const user = userEvent.setup();

    vi.mocked(disputesService.listDisputes).mockResolvedValue({
      items: [OPEN_DISPUTE],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(disputesService.resolveDispute)
      .mockResolvedValueOnce({
        ...OPEN_DISPUTE,
        status: 'LOST',
        disputeFeeCents: 1500,
        resolutionNotes: 'Prazo expirado sem comprovante',
        resolutionLedgerTransactionId: 'e5e5e5e5-5555-4555-8555-555555555555',
      })
      .mockResolvedValueOnce({
        ...OPEN_DISPUTE,
        status: 'WON',
        disputeFeeCents: 0,
        resolutionNotes: 'Comprovante de entrega assinado aceito',
        resolutionLedgerTransactionId: 'f6f6f6f6-6666-4666-8666-666666666666',
      });

    renderPage();

    // 1. Resolve as LOST + fixed R$ 15,00 fee
    await user.click(await screen.findByRole('button', { name: /Resolver/i }));
    let modal = within(screen.getByRole('dialog'));

    await user.click(modal.getByRole('radio', { name: /LOST \(Perdida\)/i }));
    await user.click(
      modal.getByRole('checkbox', {
        name: /Cobrar tarifa administrativa de disputa/i,
      }),
    );
    expect(modal.getByText(/Cobrar tarifa administrativa de disputa \(R\$ 15,00\)/i)).toBeInTheDocument();
    await user.type(
      modal.getByLabelText(/Justificativa \/ Notas de Resolução/i),
      'Prazo expirado sem comprovante',
    );
    await user.click(modal.getByRole('button', { name: /Confirmar Perda \(LOST\)/i }));

    await waitFor(() => {
      expect(disputesService.resolveDispute).toHaveBeenNthCalledWith(1, OPEN_DISPUTE.id, {
        outcome: 'LOST',
        resolutionNotes: 'Prazo expirado sem comprovante',
        applyDisputeFee: true,
      });
    });
    expect(await screen.findByText(/tarifa aplicada: R\$ 15,00/i)).toBeInTheDocument();

    // 2. Resolve as WON without fee
    await user.click(screen.getByRole('button', { name: /Resolver/i }));
    modal = within(screen.getByRole('dialog'));

    await user.click(modal.getByRole('radio', { name: /WON \(Ganha\)/i }));
    await user.type(
      modal.getByLabelText(/Justificativa \/ Notas de Resolução/i),
      'Comprovante de entrega assinado aceito',
    );
    await user.click(modal.getByRole('button', { name: /Confirmar Vitória \(WON\)/i }));

    await waitFor(() => {
      expect(disputesService.resolveDispute).toHaveBeenNthCalledWith(2, OPEN_DISPUTE.id, {
        outcome: 'WON',
        resolutionNotes: 'Comprovante de entrega assinado aceito',
        applyDisputeFee: false,
      });
    });
    expect(await screen.findByText(/tarifa aplicada: R\$ 0,00/i)).toBeInTheDocument();
  });

  it('enforces read-only RBAC for VIEWER role', async () => {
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

    vi.mocked(disputesService.listDisputes).mockResolvedValue({
      items: [OPEN_DISPUTE],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    renderPage();

    expect(await screen.findByText(/Modo somente leitura \(Perfil VIEWER\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Abrir Disputa/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Resolver/i })).toBeDisabled();
  });
});
