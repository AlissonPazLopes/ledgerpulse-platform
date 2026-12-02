import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { useAuth } from '../context/AuthContext';
import { OPERATOR_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import { operatorsAdminService } from '../services/operatorsAdminService';
import type {
  OperatorUser,
  PageResponse,
  ProblemDetail,
  UserRole,
  UserStatus,
} from '../types/api';

interface CreateOperatorFormErrors {
  name?: string;
  email?: string;
  password?: string;
}

const ROLE_OPTIONS: Array<{ value: UserRole | ''; label: string }> = [
  { value: '', label: 'Todas as roles' },
  { value: 'ADMIN', label: 'ADMIN' },
  { value: 'ANALYST', label: 'ANALYST' },
  { value: 'VIEWER', label: 'VIEWER' },
];

const STATUS_OPTIONS: Array<{ value: UserStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'ACTIVE', label: 'ACTIVE' },
  { value: 'INACTIVE', label: 'INACTIVE' },
];

const ASSIGNABLE_ROLES: UserRole[] = ['ADMIN', 'ANALYST', 'VIEWER'];

export function OperatorsAdminPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | ''>('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<PageResponse<OperatorUser> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);

  // Create modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('ANALYST');
  const [createErrors, setCreateErrors] = useState<CreateOperatorFormErrors>({});
  const [createProblem, setCreateProblem] = useState<ProblemDetail | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Row mutations & feedback
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) {
      setData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setProblem(null);

    try {
      const response = await operatorsAdminService.listUsers({
        page,
        size,
        role: roleFilter,
        status: statusFilter,
      });
      setData(response);
    } catch (error) {
      setData(null);
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar operadores',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/admin/users.',
          instance: '/api/v1/admin/users',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, page, size, roleFilter, statusFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!isCreateModalOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmittingCreate) {
        setIsCreateModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isCreateModalOpen, isSubmittingCreate]);

  const handleOpenCreateModal = () => {
    if (!isAdmin) return;
    setName('');
    setEmail('');
    setPassword('');
    setRole('ANALYST');
    setCreateErrors({});
    setCreateProblem(null);
    setIsCreateModalOpen(true);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;

    setCreateProblem(null);
    const errors: CreateOperatorFormErrors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 3 || trimmedName.length > 120) {
      errors.name = 'O nome deve ter entre 3 e 120 caracteres.';
    }

    if (!trimmedEmail || trimmedEmail.length > 160 || !trimmedEmail.includes('@')) {
      errors.email = 'Informe um email válido (máx. 160 caracteres).';
    }

    if (password.length < 8 || password.length > 100) {
      errors.password = 'A senha deve possuir entre 8 e 100 caracteres.';
    }

    if (Object.keys(errors).length > 0) {
      setCreateErrors(errors);
      return;
    }

    setCreateErrors({});
    setIsSubmittingCreate(true);

    try {
      const created = await operatorsAdminService.createUser({
        name: trimmedName,
        email: trimmedEmail,
        password,
        role,
      });

      setIsCreateModalOpen(false);
      setActionBanner(
        `Operador "${created.name}" (${created.email}) criado com role ${created.role}.`,
      );
      if (page !== 0) {
        setPage(0);
      } else {
        await loadUsers();
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setCreateProblem(error.problem);
        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: CreateOperatorFormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'name') mapped.name = err.message;
            if (err.field === 'email') mapped.email = err.message;
            if (err.field === 'password') mapped.password = err.message;
          }
          setCreateErrors(mapped);
        }
      } else {
        setCreateProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao criar operador',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/admin/users.',
          instance: '/api/v1/admin/users',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleChangeRole = async (operator: OperatorUser, nextRole: UserRole) => {
    if (!isAdmin || operator.id === user?.id || operator.role === nextRole) {
      return;
    }

    setUpdatingRoleId(operator.id);
    setProblem(null);
    setActionBanner(null);

    try {
      const updated = await operatorsAdminService.updateUserRole(operator.id, nextRole);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev,
      );
      setActionBanner(`Role de ${updated.email} atualizada para ${updated.role}.`);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao alterar role do operador',
          status: 500,
          detail: `Falha ao atualizar role de ${operator.email}.`,
          instance: `/api/v1/admin/users/${operator.id}/role`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleToggleStatus = async (operator: OperatorUser) => {
    if (!isAdmin || operator.id === user?.id) {
      return;
    }

    const nextStatus: UserStatus = operator.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setUpdatingStatusId(operator.id);
    setProblem(null);
    setActionBanner(null);

    try {
      const updated = await operatorsAdminService.updateUserStatus(operator.id, nextStatus);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev,
      );
      setActionBanner(`Status de ${updated.email} alterado para ${updated.status}.`);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao alterar status do operador',
          status: 500,
          detail: `Falha ao atualizar status de ${operator.email}.`,
          instance: `/api/v1/admin/users/${operator.id}/status`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const operators = data?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <Users className="h-3.5 w-3.5" />
            <span>Admin Users · RBAC & Credenciais BCrypt</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Operadores & RBAC</h2>
          <p className="mt-1 text-sm text-slate-400">
            Provisione contas internas (<code className="text-emerald-300">ADMIN</code>,{' '}
            <code className="text-sky-300">ANALYST</code>,{' '}
            <code className="text-slate-300">VIEWER</code>), gerencie roles e ative/inative
            acessos ao console.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={!isAdmin || isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            disabled={!isAdmin}
            onClick={handleOpenCreateModal}
            title={
              isAdmin
                ? 'Cadastrar novo operador do console'
                : 'Gestão de operadores restrita exclusivamente ao perfil ADMIN'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Novo Operador</span>
          </button>
        </div>
      </section>

      {/* Strict ADMIN-only RBAC Gate */}
      {!isAdmin ? (
        <section
          role="status"
          className="flex flex-col items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/10 px-6 py-12 text-center"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-amber-200">
            Acesso exclusivo ao perfil ADMIN (Seu perfil: {user?.role ?? 'VIEWER'})
          </h3>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-amber-100/85">
            Os endpoints administrativos <code className="font-mono">/api/v1/admin/users*</code>{' '}
            exigem exclusivamente role <code className="font-mono">ADMIN</code> para listar
            operadores, criar credenciais, alterar roles ou inativar contas.
          </p>
        </section>
      ) : (
        <>
          {actionBanner && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{actionBanner}</span>
              </div>
              <button
                type="button"
                aria-label="Fechar aviso de operador"
                onClick={() => setActionBanner(null)}
                className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Filter Bar */}
          <section className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
            <div className="grid w-full gap-3 sm:max-w-lg sm:grid-cols-2">
              <div>
                <label
                  htmlFor="operators-filter-role"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Perfil (`role`)
                </label>
                <select
                  id="operators-filter-role"
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value as UserRole | '');
                    setPage(0);
                  }}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="operators-filter-status"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Status
                </label>
                <select
                  id="operators-filter-status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as UserStatus | '');
                    setPage(0);
                  }}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {data && (
              <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-[11px] text-slate-300">
                {data.totalElements} operador(es)
              </span>
            )}
          </section>

          {problem && <ProblemDetailAlert problem={problem} onRetry={() => void loadUsers()} />}

          {/* Table */}
          <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60">
            {isLoading && (
              <div className="space-y-3 p-6">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-14 animate-pulse rounded-xl border border-slate-800/80 bg-slate-950/60"
                  />
                ))}
              </div>
            )}

            {!isLoading && !problem && operators.length === 0 && (
              <div className="px-6 py-12 text-center text-xs text-slate-400">
                Nenhum operador encontrado para os filtros selecionados.
              </div>
            )}

            {!isLoading && !problem && operators.length > 0 && (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                    <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Operador / Email
                        </th>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Role (RBAC)
                        </th>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Status
                        </th>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Atualizado em
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                          Ações
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {operators.map((op) => {
                        const statusBadge = OPERATOR_STATUS_BADGE_MAP[op.status];
                        const isSelf = op.id === user?.id;
                        const updatedParts = formatDateTimeParts(op.updatedAt);

                        return (
                          <tr key={op.id} className="hover:bg-slate-800/35">
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-white">{op.name}</span>
                                {isSelf && (
                                  <span className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                                    Você
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 font-mono text-[11px] text-slate-300">
                                {op.email}
                              </p>
                              <p
                                title={op.id}
                                className="mt-0.5 font-mono text-[11px] text-slate-500"
                              >
                                {truncateId(op.id)}
                              </p>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5">
                              <select
                                aria-label={`Role de ${op.email}`}
                                value={op.role}
                                disabled={isSelf || updatingRoleId === op.id}
                                title={
                                  isSelf
                                    ? 'Não é permitido alterar a própria role'
                                    : 'Alterar role RBAC do operador'
                                }
                                onChange={(e) =>
                                  void handleChangeRole(op, e.target.value as UserRole)
                                }
                                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-100 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {ASSIGNABLE_ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.badgeClass}`}
                              >
                                {statusBadge.label}
                              </span>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5">
                              <p className="text-slate-200">{updatedParts.local}</p>
                              <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                                {updatedParts.utc}
                              </p>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5 text-right">
                              <button
                                type="button"
                                disabled={isSelf || updatingStatusId === op.id}
                                onClick={() => void handleToggleStatus(op)}
                                aria-label={
                                  op.status === 'ACTIVE'
                                    ? `Inativar operador ${op.email}`
                                    : `Ativar operador ${op.email}`
                                }
                                title={
                                  isSelf
                                    ? 'Não é permitido inativar a própria conta'
                                    : op.status === 'ACTIVE'
                                      ? 'Inativar acesso do operador'
                                      : 'Reativar acesso do operador'
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-800 disabled:text-slate-500 ${
                                  op.status === 'ACTIVE'
                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                                }`}
                              >
                                {op.status === 'ACTIVE' ? (
                                  <>
                                    <UserMinus className="h-3.5 w-3.5" />
                                    <span>
                                      {updatingStatusId === op.id ? 'Inativando...' : 'Inativar'}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    <span>
                                      {updatingStatusId === op.id ? 'Ativando...' : 'Ativar'}
                                    </span>
                                  </>
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {data && (
                  <PaginationControls
                    page={data.page}
                    size={data.size}
                    totalElements={data.totalElements}
                    totalPages={data.totalPages}
                    isLoading={isLoading}
                    onPageChange={(nextPage) => setPage(nextPage)}
                    onSizeChange={(nextSize) => {
                      setSize(nextSize);
                      setPage(0);
                    }}
                  />
                )}
              </>
            )}
          </section>
        </>
      )}

      {/* Create Operator Modal */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-operator-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => !isSubmittingCreate && setIsCreateModalOpen(false)}
          />

          <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="create-operator-modal-title" className="text-base font-semibold text-white">
                    Novo Operador
                  </h3>
                  <p className="text-xs text-slate-400">
                    Senha protegida via BCrypt com auditoria <code className="text-emerald-300">USER_CREATED</code>.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                disabled={isSubmittingCreate}
                aria-label="Fechar modal de criação de operador"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              {createProblem && <ProblemDetailAlert problem={createProblem} />}

              <div>
                <label
                  htmlFor="create-operator-name"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Nome Completo (3–120 chars)
                </label>
                <input
                  id="create-operator-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ex: Auditor Compliance Jr"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {createErrors.name && (
                  <p className="mt-1 text-xs text-rose-400">{createErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="create-operator-email"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Email Corporativo
                </label>
                <input
                  id="create-operator-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ex: compliance@ledgerpulse.dev"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {createErrors.email && (
                  <p className="mt-1 text-xs text-rose-400">{createErrors.email}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="create-operator-password"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Senha Inicial (mín. 8 chars)
                  </label>
                  <input
                    id="create-operator-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="********"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {createErrors.password && (
                    <p className="mt-1 text-xs text-rose-400">{createErrors.password}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="create-operator-role"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Role RBAC
                  </label>
                  <select
                    id="create-operator-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  disabled={isSubmittingCreate}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCreate}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>{isSubmittingCreate ? 'Criando...' : 'Criar Operador'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
