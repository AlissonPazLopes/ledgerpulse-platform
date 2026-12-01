import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { accountsService } from '../services/accountsService';
import { payoutsService } from '../services/payoutsService';
import { transfersService } from '../services/transfersService';
import type { Account } from '../types/api';
import { AccountsPage } from './AccountsPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/accountsService', () => ({
  accountsService: {
    listAccounts: vi.fn(),
    getAccountById: vi.fn(),
    createAccount: vi.fn(),
    updateAccountStatus: vi.fn(),
    downloadAccountStatementCsv: vi.fn(),
  },
}));

vi.mock('../services/payoutsService', () => ({
  payoutsService: {
    listPayouts: vi.fn(),
    createPayout: vi.fn(),
  },
}));

vi.mock('../services/transfersService', () => ({
  transfersService: {
    listTransfers: vi.fn(),
    getTransferById: vi.fn(),
    createTransfer: vi.fn(),
  },
}));

const MERCHANT_ACC: Account = {
  id: '7b92c3e0-1f42-4876-a1e2-901283471234',
  merchantId: '7b92c3e0-1f42-4876-a1e2-901283471234',
  accountType: 'MERCHANT',
  holderName: 'Acme Fintech Store Main',
  currency: 'BRL',
  availableBalanceCents: 15000,
  pendingBalanceCents: 0,
  status: 'ACTIVE',
  version: 2,
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

const RECIPIENT_ACC: Account = {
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

const SYSTEM_ESCROW_ACC: Account = {
  id: '00000000-0000-4000-8000-000000000001',
  merchantId: null,
  accountType: 'ESCROW',
  holderName: 'LedgerPulse System Escrow',
  currency: 'BRL',
  availableBalanceCents: -10000,
  pendingBalanceCents: 0,
  status: 'ACTIVE',
  version: 3,
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

describe('AccountsPage', () => {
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

    vi.mocked(accountsService.listAccounts).mockResolvedValue({
      items: [MERCHANT_ACC, RECIPIENT_ACC],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });

    vi.mocked(payoutsService.listPayouts).mockResolvedValue({
      items: [],
      page: 0,
      size: 10,
      totalElements: 0,
      totalPages: 0,
    });
  });

  it('downloads per-account statement CSV and submits internal transfer via modal', async () => {
    const user = userEvent.setup();

    vi.mocked(accountsService.downloadAccountStatementCsv).mockResolvedValue(
      new Blob(['entryId,transactionId\n'], { type: 'text/csv' }),
    );
    vi.mocked(transfersService.createTransfer).mockResolvedValue({
      transfer: {
        id: 'd1e2f3a4-7777-4888-8999-001122334455',
        sourceAccountId: MERCHANT_ACC.id,
        sourceAccountType: 'MERCHANT',
        sourceHolderName: MERCHANT_ACC.holderName,
        destinationAccountId: RECIPIENT_ACC.id,
        destinationAccountType: 'RECIPIENT',
        destinationHolderName: RECIPIENT_ACC.holderName,
        ledgerTransactionId: 'e2f3a4b5-8888-4999-8000-112233445566',
        amountCents: 3000,
        sourceBalanceAfterCents: 12000,
        destinationBalanceAfterCents: 5000,
        currency: 'BRL',
        description: 'Acerto interno',
        initiatedBy: '11111111-1111-4111-8111-111111111111',
        idempotencyKey: 'key-1',
        correlationId: 'corr-1',
        createdAt: '2026-11-30T19:15:00Z',
      },
      status: 201,
      idempotentReplay: false,
      correlationId: 'corr-1',
    });

    render(<AccountsPage />);

    // Download CSV statement
    await user.click(
      await screen.findByRole('button', { name: /Extrato CSV de Acme Fintech Store Main/i }),
    );
    await waitFor(() => {
      expect(accountsService.downloadAccountStatementCsv).toHaveBeenCalledWith(MERCHANT_ACC.id);
    });
    expect(
      await screen.findByText(`account-statement-${MERCHANT_ACC.id}.csv`),
    ).toBeInTheDocument();

    // Open internal transfer modal & submit
    await user.click(screen.getByRole('button', { name: /Transferência Interna/i }));
    const modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Valor da Transferência \(BRL\)/i), '30,00');
    await user.click(modal.getByRole('button', { name: /Confirmar Transferência/i }));

    await waitFor(() => {
      expect(transfersService.createTransfer).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceAccountId: MERCHANT_ACC.id,
          destinationAccountId: RECIPIENT_ACC.id,
          amountCents: 3000,
          currency: 'BRL',
        }),
        expect.any(String),
      );
    });

    expect(await screen.findByText(/Transferência interna de/i)).toBeInTheDocument();
  });

  it('freezes and unfreezes MERCHANT/RECIPIENT accounts for ADMIN and hides action on systemic accounts', async () => {
    const user = userEvent.setup();

    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: '99999999-1111-4111-8111-111111111111',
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

    vi.mocked(accountsService.listAccounts).mockResolvedValue({
      items: [MERCHANT_ACC, RECIPIENT_ACC, SYSTEM_ESCROW_ACC],
      page: 0,
      size: 20,
      totalElements: 3,
      totalPages: 1,
    });

    vi.mocked(accountsService.updateAccountStatus)
      .mockResolvedValueOnce({
        ...MERCHANT_ACC,
        status: 'BLOCKED',
        version: 3,
      })
      .mockResolvedValueOnce({
        ...MERCHANT_ACC,
        status: 'ACTIVE',
        version: 4,
      });

    render(<AccountsPage />);

    expect(await screen.findByText('LedgerPulse System Escrow')).toBeInTheDocument();

    // Systemic ESCROW account must not expose freeze/unfreeze button
    expect(
      screen.queryByRole('button', { name: /Bloquear conta LedgerPulse System Escrow/i }),
    ).not.toBeInTheDocument();

    // Block MERCHANT account
    await user.click(
      screen.getByRole('button', { name: /Bloquear conta Acme Fintech Store Main/i }),
    );
    await waitFor(() => {
      expect(accountsService.updateAccountStatus).toHaveBeenNthCalledWith(1, MERCHANT_ACC.id, {
        status: 'BLOCKED',
        reason: 'Bloqueio administrativo via console',
      });
    });
    expect((await screen.findAllByText('BLOCKED')).length).toBeGreaterThanOrEqual(1);

    // Reactivate MERCHANT account
    await user.click(
      screen.getByRole('button', { name: /Reativar conta Acme Fintech Store Main/i }),
    );
    await waitFor(() => {
      expect(accountsService.updateAccountStatus).toHaveBeenNthCalledWith(2, MERCHANT_ACC.id, {
        status: 'ACTIVE',
        reason: 'Reativação administrativa via console',
      });
    });
  });
});
