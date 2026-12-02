import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../context/AuthContext';
import { operatorsAdminService } from '../services/operatorsAdminService';
import type { OperatorUser } from '../types/api';
import { OperatorsAdminPage } from './OperatorsAdminPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/operatorsAdminService', () => ({
  operatorsAdminService: {
    listUsers: vi.fn(),
    createUser: vi.fn(),
    updateUserRole: vi.fn(),
    updateUserStatus: vi.fn(),
  },
}));

const SELF_ADMIN: OperatorUser = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'LedgerPulse Admin',
  email: 'admin@ledgerpulse.dev',
  role: 'ADMIN',
  status: 'ACTIVE',
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-20T22:00:00Z',
};

const ANALYST_USER: OperatorUser = {
  id: '11111111-1111-4111-8111-111111111112',
  name: 'LedgerPulse Analyst',
  email: 'analyst@ledgerpulse.dev',
  role: 'ANALYST',
  status: 'ACTIVE',
  createdAt: '2026-11-20T22:00:00Z',
  updatedAt: '2026-11-20T22:00:00Z',
};

describe('OperatorsAdminPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: SELF_ADMIN.id,
        name: SELF_ADMIN.name,
        email: SELF_ADMIN.email,
        role: 'ADMIN',
      },
      token: 'mock-jwt',
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
    });
  });

  it('creates an operator, updates role and status, and protects self-demotion/deactivation', async () => {
    const user = userEvent.setup();

    vi.mocked(operatorsAdminService.listUsers).mockResolvedValue({
      items: [SELF_ADMIN, ANALYST_USER],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });

    vi.mocked(operatorsAdminService.createUser).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111113',
      name: 'Auditor Compliance Jr',
      email: 'compliance@ledgerpulse.dev',
      role: 'ANALYST',
      status: 'ACTIVE',
      createdAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    });

    vi.mocked(operatorsAdminService.updateUserRole).mockResolvedValue({
      ...ANALYST_USER,
      role: 'VIEWER',
    });

    vi.mocked(operatorsAdminService.updateUserStatus).mockResolvedValue({
      ...ANALYST_USER,
      role: 'VIEWER',
      status: 'INACTIVE',
    });

    render(<OperatorsAdminPage />);

    expect(await screen.findByText('analyst@ledgerpulse.dev')).toBeInTheDocument();

    // Self-protection: current ADMIN cannot alter own role or status
    expect(screen.getByLabelText(`Role de ${SELF_ADMIN.email}`)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: `Inativar operador ${SELF_ADMIN.email}` }),
    ).toBeDisabled();

    // 1. Create new operator
    await user.click(screen.getByRole('button', { name: /Novo Operador/i }));
    const modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByLabelText(/Nome Completo/i), 'Auditor Compliance Jr');
    await user.type(modal.getByLabelText(/Email Corporativo/i), 'compliance@ledgerpulse.dev');
    await user.type(modal.getByLabelText(/Senha Inicial/i), 'StrongPass@2026');
    await user.selectOptions(modal.getByLabelText(/Role RBAC/i), 'ANALYST');
    await user.click(modal.getByRole('button', { name: /Criar Operador/i }));

    await waitFor(() => {
      expect(operatorsAdminService.createUser).toHaveBeenCalledWith({
        name: 'Auditor Compliance Jr',
        email: 'compliance@ledgerpulse.dev',
        password: 'StrongPass@2026',
        role: 'ANALYST',
      });
    });
    expect(await screen.findByText(/compliance@ledgerpulse.dev/i)).toBeInTheDocument();

    // 2. Change role of ANALYST_USER to VIEWER
    await user.selectOptions(screen.getByLabelText(`Role de ${ANALYST_USER.email}`), 'VIEWER');
    await waitFor(() => {
      expect(operatorsAdminService.updateUserRole).toHaveBeenCalledWith(
        ANALYST_USER.id,
        'VIEWER',
      );
    });

    // 3. Inactivate ANALYST_USER
    await user.click(
      screen.getByRole('button', { name: `Inativar operador ${ANALYST_USER.email}` }),
    );
    await waitFor(() => {
      expect(operatorsAdminService.updateUserStatus).toHaveBeenCalledWith(
        ANALYST_USER.id,
        'INACTIVE',
      );
    });
    expect((await screen.findAllByText('INACTIVE')).length).toBeGreaterThanOrEqual(1);
  });

  it('blocks access for non-ADMIN roles without calling admin API', async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: ANALYST_USER.id,
        name: ANALYST_USER.name,
        email: ANALYST_USER.email,
        role: 'ANALYST',
      },
      token: 'mock-jwt',
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    render(<OperatorsAdminPage />);

    expect(
      await screen.findByText(/Acesso exclusivo ao perfil ADMIN \(Seu perfil: ANALYST\)/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Novo Operador/i })).toBeDisabled();
    expect(operatorsAdminService.listUsers).not.toHaveBeenCalled();
  });
});
