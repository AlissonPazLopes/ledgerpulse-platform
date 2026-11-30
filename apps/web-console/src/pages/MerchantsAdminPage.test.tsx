import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { merchantsAdminService } from '../services/merchantsAdminService';
import type { MerchantAdmin } from '../types/api';
import { MerchantsAdminPage } from './MerchantsAdminPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/merchantsAdminService', () => ({
  merchantsAdminService: {
    listMerchants: vi.fn(),
    createMerchant: vi.fn(),
    updateMerchantStatus: vi.fn(),
    rotateMerchantApiKey: vi.fn(),
  },
}));

const ACTIVE_MERCHANT: MerchantAdmin = {
  id: '7b92c3e0-1f42-4876-a1e2-901283471234',
  name: 'Acme Fintech Store',
  defaultFeeBps: 250,
  status: 'ACTIVE',
  apiKeyFingerprint: 'c7c6a214...',
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-30T19:00:00Z',
};

describe('MerchantsAdminPage', () => {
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

  it('onboards a merchant with one-time apiKey reveal, toggles status, and rotates X-API-Key', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const createdApiKey = 'lp_live_0123456789abcdef0123456789abcdef0123456789abcdef';
    const rotatedApiKey = 'lp_live_fedcba9876543210fedcba9876543210fedcba9876543210';

    vi.mocked(merchantsAdminService.listMerchants).mockResolvedValue({
      items: [ACTIVE_MERCHANT],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });

    vi.mocked(merchantsAdminService.createMerchant).mockResolvedValue({
      id: '8c03d4f1-2a53-4987-b2f3-012394582345',
      name: 'Beta Marketplace Ltd',
      defaultFeeBps: 275,
      status: 'ACTIVE',
      primaryAccountId: '9d14e5a2-3b64-4a98-c3a4-123405693456',
      apiKey: createdApiKey,
      apiKeyFingerprint: '4f8a91c2...',
      createdAt: '2026-11-30T19:20:00Z',
    });

    vi.mocked(merchantsAdminService.updateMerchantStatus).mockResolvedValue({
      ...ACTIVE_MERCHANT,
      status: 'SUSPENDED',
    });

    vi.mocked(merchantsAdminService.rotateMerchantApiKey).mockResolvedValue({
      merchantId: ACTIVE_MERCHANT.id,
      name: ACTIVE_MERCHANT.name,
      apiKey: rotatedApiKey,
      apiKeyFingerprint: '9a1b2c3d...',
      rotatedAt: '2026-11-30T19:25:00Z',
    });

    render(<MerchantsAdminPage />);

    expect(await screen.findByText('Acme Fintech Store')).toBeInTheDocument();
    expect(screen.getByText('c7c6a214...')).toBeInTheDocument();

    // 1. Create merchant
    await user.click(screen.getByRole('button', { name: /Novo Merchant/i }));
    const modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nome do Merchant/i), 'Beta Marketplace Ltd');
    const bpsInput = modal.getByLabelText(/Taxa Padrão da Plataforma/i);
    await user.clear(bpsInput);
    await user.type(bpsInput, '275');
    await user.click(modal.getByRole('button', { name: /Criar Merchant/i }));

    await waitFor(() => {
      expect(merchantsAdminService.createMerchant).toHaveBeenCalledWith({
        name: 'Beta Marketplace Ltd',
        defaultFeeBps: 275,
      });
    });

    expect(await screen.findByText(createdApiKey)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Copiar API Key/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(createdApiKey);
    });
    expect(await screen.findByRole('button', { name: /Copiado!/i })).toBeInTheDocument();

    // 2. Suspend merchant
    await user.click(screen.getByRole('button', { name: /Suspender merchant Acme Fintech Store/i }));
    await waitFor(() => {
      expect(merchantsAdminService.updateMerchantStatus).toHaveBeenCalledWith(
        ACTIVE_MERCHANT.id,
        'SUSPENDED',
      );
    });
    expect((await screen.findAllByText('SUSPENDED')).length).toBeGreaterThanOrEqual(1);

    // 3. Rotate X-API-Key -> one-time reveal + updated fingerprint
    await user.click(
      screen.getByRole('button', { name: /Rotacionar API Key de Acme Fintech Store/i }),
    );
    await waitFor(() => {
      expect(merchantsAdminService.rotateMerchantApiKey).toHaveBeenCalledWith(
        ACTIVE_MERCHANT.id,
      );
    });

    expect(await screen.findByText(rotatedApiKey)).toBeInTheDocument();
    expect(screen.getAllByText('9a1b2c3d...').length).toBeGreaterThanOrEqual(1);
  });

  it('blocks access and shows ADMIN-only notice for non-ADMIN roles', async () => {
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

    render(<MerchantsAdminPage />);

    expect(
      await screen.findByText(/Acesso exclusivo ao perfil ADMIN \(Seu perfil: ANALYST\)/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Novo Merchant/i })).toBeDisabled();
    expect(merchantsAdminService.listMerchants).not.toHaveBeenCalled();
  });
});
