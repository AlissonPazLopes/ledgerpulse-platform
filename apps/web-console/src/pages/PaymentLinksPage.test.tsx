import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { paymentLinksService } from '../services/paymentLinksService';
import type { Payment, PaymentLink } from '../types/api';
import { PaymentLinksPage } from './PaymentLinksPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/paymentLinksService', () => ({
  paymentLinksService: {
    listPaymentLinks: vi.fn(),
    getPaymentLinkByCode: vi.fn(),
    createPaymentLink: vi.fn(),
    deactivatePaymentLink: vi.fn(),
    checkoutPaymentLink: vi.fn(),
  },
}));

const ACTIVE_LINK: PaymentLink = {
  id: 'a9b8c7d6-1111-4222-8333-444455556666',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  code: 'lp_pay_9k2m7x',
  title: 'Plano Pro Mensal LedgerPulse',
  description: 'Assinatura mensal gateway enterprise',
  amountCents: 19900,
  currency: 'BRL',
  allowedMethods: ['PIX', 'CARD'],
  maxUses: 50,
  currentUses: 3,
  status: 'ACTIVE',
  expiresAt: '2026-12-05T11:30:00Z',
  createdAt: '2026-12-02T11:30:00Z',
  updatedAt: '2026-12-02T11:30:00Z',
};

const SETTLED_PAYMENT: Payment = {
  id: 'e1d2c3b4-5a6b-4c7d-8e9f-001122334455',
  merchantId: ACTIVE_LINK.merchantId,
  payerId: 'customer-link-001',
  amountCents: 19900,
  platformFeeCents: 498,
  netMerchantCents: 19402,
  currency: 'BRL',
  paymentMethod: 'PIX',
  description: ACTIVE_LINK.title,
  status: 'SETTLED',
  riskScore: 10,
  riskDecision: 'APPROVE',
  reasonCodes: [],
  ledgerTransactionId: 'f9e8d7c6-5b4a-4321-8765-112233445566',
  idempotencyKey: 'checkout-key-001',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  splits: [],
  createdAt: '2026-12-02T11:35:00Z',
  updatedAt: '2026-12-02T11:35:00Z',
};

describe('PaymentLinksPage', () => {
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

    vi.mocked(paymentLinksService.listPaymentLinks).mockResolvedValue({
      items: [ACTIVE_LINK],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });
  });

  it('creates a payment link in integer cents, executes idempotent checkout, and deactivates link', async () => {
    const user = userEvent.setup();

    vi.mocked(paymentLinksService.createPaymentLink).mockResolvedValue({
      ...ACTIVE_LINK,
      id: 'b1b2b3b4-1111-4222-8333-444455557777',
      code: 'lp_pay_new01',
      title: 'Consulta Anual API',
      amountCents: 25050,
    });

    vi.mocked(paymentLinksService.checkoutPaymentLink).mockResolvedValue({
      payment: SETTLED_PAYMENT,
      status: 201,
      idempotentReplay: true,
      correlationId: SETTLED_PAYMENT.correlationId,
    });

    vi.mocked(paymentLinksService.deactivatePaymentLink).mockResolvedValue({
      ...ACTIVE_LINK,
      status: 'DISABLED',
    });

    render(<PaymentLinksPage />);

    expect(await screen.findByText('Plano Pro Mensal LedgerPulse')).toBeInTheDocument();
    expect(screen.getByText('R$ 199,00')).toBeInTheDocument();

    // 1. Create new Payment Link
    await user.click(screen.getByRole('button', { name: /Novo Payment Link/i }));
    let modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Título do Link/i), 'Consulta Anual API');
    await user.type(modal.getByLabelText(/Valor Fixo \(BRL\)/i), '250,50');
    await user.click(modal.getByRole('button', { name: /Criar Payment Link/i }));

    await waitFor(() => {
      expect(paymentLinksService.createPaymentLink).toHaveBeenCalledWith(
        expect.objectContaining({
          merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
          title: 'Consulta Anual API',
          amountCents: 25050,
          currency: 'BRL',
          allowedMethods: ['PIX', 'CARD'],
        }),
      );
    });
    expect(await screen.findByText('lp_pay_new01')).toBeInTheDocument();

    // 2. Open Checkout Modal & Submit
    await user.click(screen.getByRole('button', { name: /Checkout do link lp_pay_9k2m7x/i }));
    modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Payer ID/i), 'customer-link-001');
    await user.selectOptions(modal.getByLabelText(/Método de Pagamento Permitido/i), 'PIX');
    await user.click(modal.getByRole('button', { name: /Pagar via Link/i }));

    await waitFor(() => {
      expect(paymentLinksService.checkoutPaymentLink).toHaveBeenCalledWith(
        ACTIVE_LINK.code,
        {
          payerId: 'customer-link-001',
          paymentMethod: 'PIX',
        },
        expect.any(String),
      );
    });
    expect(await modal.findByText('X-Idempotent-Replay: true')).toBeInTheDocument();
    await user.click(modal.getByRole('button', { name: 'Fechar' }));

    // 3. Deactivate link
    await user.click(screen.getByRole('button', { name: /Desativar link lp_pay_9k2m7x/i }));
    await waitFor(() => {
      expect(paymentLinksService.deactivatePaymentLink).toHaveBeenCalledWith(ACTIVE_LINK.id);
    });
    expect((await screen.findAllByText('DISABLED')).length).toBeGreaterThanOrEqual(1);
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

    render(<PaymentLinksPage />);

    expect(await screen.findByText(/Modo somente leitura \(Perfil VIEWER\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Novo Payment Link/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Checkout do link/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Desativar link/i })).toBeDisabled();
  });
});
