import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { payoutsService } from '../services/payoutsService';
import type { Account, PayoutResponse } from '../types/api';
import { CreatePayoutModal } from './CreatePayoutModal';

vi.mock('../services/payoutsService', () => ({
  payoutsService: {
    createPayout: vi.fn(),
  },
}));

const MERCHANT_ACCOUNT: Account = {
  id: '7b92c3e0-1f42-4876-a1e2-901283471234',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  accountType: 'MERCHANT',
  holderName: 'Acme Fintech Store Main',
  currency: 'BRL',
  availableBalanceCents: 10000,
  pendingBalanceCents: 0,
  status: 'ACTIVE',
  version: 1,
  createdAt: '2026-11-20T22:30:00Z',
  updatedAt: '2026-11-28T18:00:00Z',
};

const CREATED_PAYOUT: PayoutResponse = {
  id: 'd4e5f6a7-1111-4222-8333-444455556666',
  merchantId: MERCHANT_ACCOUNT.id,
  accountId: MERCHANT_ACCOUNT.id,
  accountType: 'MERCHANT',
  holderName: MERCHANT_ACCOUNT.holderName,
  ledgerTransactionId: 'c8d9e0f1-2222-4333-8444-555566667777',
  amountCents: 5000,
  payoutFeeCents: 150,
  netPayoutCents: 4850,
  accountBalanceAfterCents: 5000,
  currency: 'BRL',
  payoutMethod: 'BANK_TRANSFER',
  destinationKey: 'banco:001/ag:1234/cc:56789-0',
  description: 'Transferência semanal',
  status: 'SETTLED',
  idempotencyKey: 'payout-key-001',
  correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
  createdAt: '2026-11-28T18:10:00Z',
};

describe('CreatePayoutModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes PIX zero fee vs BANK_TRANSFER R$ 1,50 fee, blocks insufficient balance, and submits payout', async () => {
    const user = userEvent.setup();
    const onPayoutCreated = vi.fn();

    vi.mocked(payoutsService.createPayout).mockResolvedValue({
      payout: CREATED_PAYOUT,
      status: 201,
      idempotentReplay: false,
      correlationId: CREATED_PAYOUT.correlationId,
    });

    render(
      <CreatePayoutModal
        account={MERCHANT_ACCOUNT}
        isOpen={true}
        onClose={vi.fn()}
        onPayoutCreated={onPayoutCreated}
      />,
    );

    const amountInput = screen.getByLabelText(/valor do saque/i);
    const destinationInput = screen.getByLabelText(/chave de destino/i);

    // PIX with 50,00 -> fee R$ 0,00, net R$ 50,00
    await user.type(amountInput, '50,00');
    expect(screen.getByText('R$ 0,00')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 50,00').length).toBeGreaterThanOrEqual(2);

    // Switch to BANK_TRANSFER (TED) -> fee R$ 1,50, net R$ 48,50
    await user.click(screen.getByRole('button', { name: /bank_transfer \(ted\)/i }));
    expect(screen.getByText('R$ 1,50')).toBeInTheDocument();
    expect(screen.getByText('R$ 48,50')).toBeInTheDocument();

    // Insufficient balance check (150,00 > 100,00 available)
    await user.clear(amountInput);
    await user.type(amountInput, '150,00');
    await user.type(destinationInput, 'banco:001/ag:1234/cc:56789-0');
    await user.click(screen.getByRole('button', { name: /confirmar saque/i }));

    expect(screen.getByText(/saldo disponível insuficiente/i)).toBeInTheDocument();
    expect(payoutsService.createPayout).not.toHaveBeenCalled();

    // Minimum amount validation for TED (<= 1,50 rejected)
    await user.clear(amountInput);
    await user.type(amountInput, '1,50');
    await user.click(screen.getByRole('button', { name: /confirmar saque/i }));

    expect(
      screen.getByText(/o valor do saque deve ser maior que r\$ 1,50/i),
    ).toBeInTheDocument();
    expect(payoutsService.createPayout).not.toHaveBeenCalled();

    // Valid TED payout (50,00 = 5000 cents)
    await user.clear(amountInput);
    await user.type(amountInput, '50,00');
    await user.type(screen.getByLabelText(/descrição/i), 'Transferência semanal');
    await user.click(screen.getByRole('button', { name: /confirmar saque/i }));

    await waitFor(() => {
      expect(payoutsService.createPayout).toHaveBeenCalledWith(
        {
          accountId: MERCHANT_ACCOUNT.id,
          amountCents: 5000,
          currency: 'BRL',
          payoutMethod: 'BANK_TRANSFER',
          destinationKey: 'banco:001/ag:1234/cc:56789-0',
          description: 'Transferência semanal',
        },
        expect.any(String),
      );
    });

    expect(onPayoutCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        payout: CREATED_PAYOUT,
        status: 201,
      }),
    );
  });
});
