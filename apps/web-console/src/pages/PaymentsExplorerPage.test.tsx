import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { paymentsService } from '../services/paymentsService';
import type { Payment, RefundResponse } from '../types/api';
import { PaymentsExplorerPage } from './PaymentsExplorerPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/paymentsService', () => ({
  paymentsService: {
    listPayments: vi.fn(),
    listRefunds: vi.fn(),
    createRefund: vi.fn(),
  },
}));

const SETTLED_PAYMENT: Payment = {
  id: 'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  payerId: 'payer-98765',
  amountCents: 15000,
  platformFeeCents: 375,
  netMerchantCents: 11625,
  currency: 'BRL',
  paymentMethod: 'CARD',
  description: 'Pedido #4021',
  status: 'SETTLED',
  riskScore: 14,
  riskDecision: 'APPROVE',
  reasonCodes: [],
  ledgerTransactionId: 'f9e8d7c6-5b4a-4321-8765-112233445566',
  idempotencyKey: 'pay-key-001',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  splits: [
    {
      recipientAccountId: '22222222-2222-4222-8222-222222222222',
      splitType: 'PERCENTAGE',
      percentageBps: 2000,
      amountCents: 3000,
    },
  ],
  createdAt: '2026-11-24T14:30:00Z',
  updatedAt: '2026-11-24T14:30:00Z',
};

const EXISTING_REFUND: RefundResponse = {
  refundId: 'b1c2d3e4-1111-4222-8333-555566667777',
  paymentId: SETTLED_PAYMENT.id,
  ledgerTransactionId: 'a9b8c7d6-5e4f-4321-8765-998877665544',
  amountCents: 5000,
  platformFeeReversedCents: 125,
  netMerchantReversedCents: 3875,
  recipientReversals: [
    {
      recipientAccountId: '22222222-2222-4222-8222-222222222222',
      amountCents: 1000,
    },
  ],
  paymentStatus: 'PARTIALLY_REFUNDED',
  totalRefundedCents: 5000,
  remainingRefundableCents: 10000,
  reason: 'Estorno parcial anterior',
  idempotencyKey: 'refund-key-000',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  createdAt: '2026-11-24T14:35:00Z',
};

describe('PaymentsExplorerPage', () => {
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
  });

  it('lists payments, shows details & refunds history, and submits a partial refund in integer cents', async () => {
    const user = userEvent.setup();

    vi.mocked(paymentsService.listPayments).mockResolvedValue({
      items: [SETTLED_PAYMENT],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(paymentsService.listRefunds).mockResolvedValue({
      items: [EXISTING_REFUND],
    });

    vi.mocked(paymentsService.createRefund).mockResolvedValue({
      refund: {
        ...EXISTING_REFUND,
        refundId: 'c1c2d3e4-1111-4222-8333-555566668888',
        amountCents: 5000,
        totalRefundedCents: 10000,
        remainingRefundableCents: 5000,
        reason: 'Estorno parcial solicitado pelo comprador',
      },
      status: 201,
      idempotentReplay: true,
      correlationId: SETTLED_PAYMENT.correlationId,
    });

    render(<PaymentsExplorerPage />);

    expect(await screen.findByText('Pedido #4021')).toBeInTheDocument();
    expect(screen.getByText('R$ 150,00')).toBeInTheDocument();

    // Open details panel to inspect splits and refund history
    await user.click(
      screen.getByRole('button', { name: `Detalhes do pagamento ${SETTLED_PAYMENT.id}` }),
    );

    await waitFor(() => {
      expect(paymentsService.listRefunds).toHaveBeenCalledWith(SETTLED_PAYMENT.id);
    });

    expect(await screen.findByText('Estorno parcial anterior')).toBeInTheDocument();
    expect(screen.getByText('22222222-2222-4222-8222-222222222222')).toBeInTheDocument();

    // Click Estornar to open RefundPaymentModal
    const refundButtons = screen.getAllByRole('button', { name: /^estornar$/i });
    await user.click(refundButtons[0]);

    expect(await screen.findByRole('dialog', { name: /estornar pagamento/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /estorno parcial/i }));
    await user.type(screen.getByLabelText(/valor do estorno parcial/i), '50,00');
    await user.type(
      screen.getByLabelText(/motivo do estorno/i),
      'Estorno parcial solicitado pelo comprador',
    );

    await user.click(screen.getByRole('button', { name: /confirmar estorno/i }));

    await waitFor(() => {
      expect(paymentsService.createRefund).toHaveBeenCalledWith(
        SETTLED_PAYMENT.id,
        {
          amountCents: 5000,
          reason: 'Estorno parcial solicitado pelo comprador',
        },
        expect.any(String),
      );
    });

    expect(await screen.findByText('X-Idempotent-Replay: true')).toBeInTheDocument();
    expect(paymentsService.listPayments).toHaveBeenCalledTimes(2);
  });
});
