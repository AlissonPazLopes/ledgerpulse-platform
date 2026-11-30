import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transfersService } from '../services/transfersService';
import type { Account } from '../types/api';
import { CreateTransferModal } from './CreateTransferModal';

vi.mock('../services/transfersService', () => ({
  transfersService: {
    listTransfers: vi.fn(),
    getTransferById: vi.fn(),
    createTransfer: vi.fn(),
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
  version: 2,
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

const RECIPIENT_ACCOUNT: Account = {
  id: '22222222-2222-4222-8222-222222222222',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  accountType: 'RECIPIENT',
  holderName: 'Partner Seller Alpha',
  currency: 'BRL',
  availableBalanceCents: 2000,
  pendingBalanceCents: 0,
  status: 'ACTIVE',
  version: 1,
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

const SYSTEM_ESCROW_ACCOUNT: Account = {
  id: '00000000-0000-4000-8000-000000000001',
  merchantId: null,
  accountType: 'ESCROW',
  holderName: 'LedgerPulse System Escrow',
  currency: 'BRL',
  availableBalanceCents: 500000,
  pendingBalanceCents: 0,
  status: 'ACTIVE',
  version: 5,
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

describe('CreateTransferModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters eligible accounts, prevents same-account or over-balance transfers, and submits in integer cents', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onTransferCreated = vi.fn();

    vi.mocked(transfersService.createTransfer).mockResolvedValue({
      transfer: {
        id: 'd1e2f3a4-7777-4888-8999-001122334455',
        sourceAccountId: MERCHANT_ACCOUNT.id,
        sourceAccountType: 'MERCHANT',
        sourceHolderName: MERCHANT_ACCOUNT.holderName,
        destinationAccountId: RECIPIENT_ACCOUNT.id,
        destinationAccountType: 'RECIPIENT',
        destinationHolderName: RECIPIENT_ACCOUNT.holderName,
        ledgerTransactionId: 'e2f3a4b5-8888-4999-8000-112233445566',
        amountCents: 2550,
        sourceBalanceAfterCents: 7450,
        destinationBalanceAfterCents: 4550,
        currency: 'BRL',
        description: 'Repasse interno operacional',
        initiatedBy: '11111111-1111-4111-8111-111111111111',
        idempotencyKey: 'transfer-key-001',
        correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
        createdAt: '2026-11-30T19:15:00Z',
      },
      status: 201,
      idempotentReplay: true,
      correlationId: '4f3c9f62-8b9a-4f3b-9d1a-0192837465ab',
    });

    render(
      <CreateTransferModal
        accounts={[MERCHANT_ACCOUNT, RECIPIENT_ACCOUNT, SYSTEM_ESCROW_ACCOUNT]}
        isOpen
        onClose={onClose}
        onTransferCreated={onTransferCreated}
      />,
    );

    const sourceSelect = screen.getByLabelText(/Conta de Origem/i);
    const destSelect = screen.getByLabelText(/Conta de Destino/i);

    // Systemic ESCROW account must not be selectable
    expect(screen.queryByText(/LedgerPulse System Escrow/i)).not.toBeInTheDocument();

    // Same account validation
    await user.selectOptions(destSelect, MERCHANT_ACCOUNT.id);
    await user.type(screen.getByLabelText(/Valor da Transferência \(BRL\)/i), '25,50');
    await user.click(screen.getByRole('button', { name: /Confirmar Transferência/i }));
    expect(
      await screen.findByText(/A conta de destino deve ser diferente da conta de origem/i),
    ).toBeInTheDocument();
    expect(transfersService.createTransfer).not.toHaveBeenCalled();

    // Insufficient balance validation (origin has R$ 100,00 -> try R$ 150,00)
    await user.selectOptions(sourceSelect, MERCHANT_ACCOUNT.id);
    await user.selectOptions(destSelect, RECIPIENT_ACCOUNT.id);
    const amountInput = screen.getByLabelText(/Valor da Transferência \(BRL\)/i);
    await user.clear(amountInput);
    await user.type(amountInput, '150,00');
    await user.click(screen.getByRole('button', { name: /Confirmar Transferência/i }));
    expect(await screen.findByText(/Saldo disponível insuficiente na origem/i)).toBeInTheDocument();
    expect(transfersService.createTransfer).not.toHaveBeenCalled();

    // Valid submission: R$ 25,50 -> 2550 integer cents
    await user.clear(amountInput);
    await user.type(amountInput, '25,50');
    await user.type(screen.getByLabelText(/Descrição/i), 'Repasse interno operacional');
    await user.click(screen.getByRole('button', { name: /Confirmar Transferência/i }));

    await waitFor(() => {
      expect(transfersService.createTransfer).toHaveBeenCalledWith(
        {
          sourceAccountId: MERCHANT_ACCOUNT.id,
          destinationAccountId: RECIPIENT_ACCOUNT.id,
          amountCents: 2550,
          currency: 'BRL',
          description: 'Repasse interno operacional',
        },
        expect.any(String),
      );
    });

    expect(onTransferCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotentReplay: true,
        transfer: expect.objectContaining({ amountCents: 2550 }),
      }),
    );
  });
});
