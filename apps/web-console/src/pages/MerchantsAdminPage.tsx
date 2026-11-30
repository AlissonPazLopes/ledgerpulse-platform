import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Pause,
  Play,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { useAuth } from '../context/AuthContext';
import { formatBpsPercent } from '../lib/currency';
import { MERCHANT_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import { merchantsAdminService } from '../services/merchantsAdminService';
import type {
  MerchantAdmin,
  MerchantStatus,
  PageResponse,
  ProblemDetail,
} from '../types/api';

interface RevealedApiKeyBanner {
  merchantId: string;
  merchantName: string;
  apiKey: string;
  apiKeyFingerprint: string;
  primaryAccountId?: string;
  timestamp: string;
  source: 'created' | 'rotated';
}

interface CreateMerchantFormErrors {
  name?: string;
  defaultFeeBps?: string;
}

const STATUS_FILTER_OPTIONS: Array<{ value: MerchantStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'ACTIVE', label: 'ACTIVE (Ativos)' },
  { value: 'SUSPENDED', label: 'SUSPENDED (Suspensos)' },
];

export function MerchantsAdminPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [statusFilter, setStatusFilter] = useState<MerchantStatus | ''>('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<PageResponse<MerchantAdmin> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);

  // Create merchant modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [merchantName, setMerchantName] = useState('');
  const [defaultFeeBpsInput, setDefaultFeeBpsInput] = useState('250');
  const [formErrors, setFormErrors] = useState<CreateMerchantFormErrors>({});
  const [createProblem, setCreateProblem] = useState<ProblemDetail | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // One-time reveal & row action states
  const [revealedKeyBanner, setRevealedKeyBanner] = useState<RevealedApiKeyBanner | null>(null);
  const [apiKeyCopied, setApiKeyCopied] = useState(false);
  const [statusBannerMerchant, setStatusBannerMerchant] = useState<MerchantAdmin | null>(null);
  const [togglingMerchantId, setTogglingMerchantId] = useState<string | null>(null);
  const [rotatingMerchantId, setRotatingMerchantId] = useState<string | null>(null);

  const loadMerchants = useCallback(async () => {
    if (!isAdmin) {
      setData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setProblem(null);

    try {
      const response = await merchantsAdminService.listMerchants({
        page,
        size,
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
          title: 'Erro ao carregar merchants',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/admin/merchants.',
          instance: '/api/v1/admin/merchants',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, page, size, statusFilter]);

  useEffect(() => {
    void loadMerchants();
  }, [loadMerchants]);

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
    setMerchantName('');
    setDefaultFeeBpsInput('250');
    setFormErrors({});
    setCreateProblem(null);
    setIsCreateModalOpen(true);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;

    setCreateProblem(null);
    const errors: CreateMerchantFormErrors = {};
    const trimmedName = merchantName.trim();
    const parsedFeeBps = Number(defaultFeeBpsInput.trim());

    if (trimmedName.length < 3 || trimmedName.length > 160) {
      errors.name = 'O nome do merchant deve ter entre 3 e 160 caracteres.';
    }

    if (
      defaultFeeBpsInput.trim() === '' ||
      !Number.isInteger(parsedFeeBps) ||
      parsedFeeBps < 0 ||
      parsedFeeBps > 10000
    ) {
      errors.defaultFeeBps = 'Informe a taxa padrão em bps inteiros entre 0 e 10000.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setIsSubmittingCreate(true);

    try {
      const created = await merchantsAdminService.createMerchant({
        name: trimmedName,
        defaultFeeBps: parsedFeeBps,
      });

      setIsCreateModalOpen(false);
      setApiKeyCopied(false);
      setStatusBannerMerchant(null);
      setRevealedKeyBanner({
        merchantId: created.id,
        merchantName: created.name,
        apiKey: created.apiKey,
        apiKeyFingerprint: created.apiKeyFingerprint,
        primaryAccountId: created.primaryAccountId,
        timestamp: created.createdAt,
        source: 'created',
      });

      if (page !== 0) {
        setPage(0);
      } else {
        await loadMerchants();
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setCreateProblem(error.problem);
        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: CreateMerchantFormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'name') mapped.name = err.message;
            if (err.field === 'defaultFeeBps') mapped.defaultFeeBps = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setCreateProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao criar merchant',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/admin/merchants.',
          instance: '/api/v1/admin/merchants',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleToggleMerchantStatus = async (merchant: MerchantAdmin) => {
    if (!isAdmin) return;
    const nextStatus: MerchantStatus = merchant.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';

    setTogglingMerchantId(merchant.id);
    setProblem(null);
    setStatusBannerMerchant(null);

    try {
      const updated = await merchantsAdminService.updateMerchantStatus(merchant.id, nextStatus);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev,
      );
      setStatusBannerMerchant(updated);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao alterar status do merchant',
          status: 500,
          detail: 'Não foi possível atualizar o status do merchant.',
          instance: `/api/v1/admin/merchants/${merchant.id}/status`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setTogglingMerchantId(null);
    }
  };

  const handleRotateApiKey = async (merchant: MerchantAdmin) => {
    if (!isAdmin) return;

    setRotatingMerchantId(merchant.id);
    setProblem(null);
    setStatusBannerMerchant(null);
    setApiKeyCopied(false);

    try {
      const rotated = await merchantsAdminService.rotateMerchantApiKey(merchant.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === rotated.merchantId
                  ? {
                      ...item,
                      apiKeyFingerprint: rotated.apiKeyFingerprint,
                      updatedAt: rotated.rotatedAt,
                    }
                  : item,
              ),
            }
          : prev,
      );
      setRevealedKeyBanner({
        merchantId: rotated.merchantId,
        merchantName: rotated.name,
        apiKey: rotated.apiKey,
        apiKeyFingerprint: rotated.apiKeyFingerprint,
        timestamp: rotated.rotatedAt,
        source: 'rotated',
      });
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao rotacionar X-API-Key',
          status: 500,
          detail: 'Não foi possível rotacionar a chave API do merchant.',
          instance: `/api/v1/admin/merchants/${merchant.id}/rotate-api-key`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setRotatingMerchantId(null);
    }
  };

  const handleCopyApiKey = async () => {
    if (!revealedKeyBanner) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(revealedKeyBanner.apiKey);
      }
      setApiKeyCopied(true);
    } catch {
      setApiKeyCopied(true);
    }
  };

  const merchants = data?.items ?? [];
  const parsedPreviewBps = Number(defaultFeeBpsInput.trim());

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <Building2 className="h-3.5 w-3.5" />
            <span>Admin Merchants · Onboarding & X-API-Key Rotation</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Gestão de Merchants</h2>
          <p className="mt-1 text-sm text-slate-400">
            Provisione merchants com conta <code className="text-emerald-300">MERCHANT</code> em
            BRL, controle status operacional e rotacione chaves{' '}
            <code className="text-amber-300">lp_live_...</code> em modo one-time reveal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => void loadMerchants()}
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
                ? 'Provisionar novo merchant e gerar X-API-Key'
                : 'Gestão de merchants restrita exclusivamente ao perfil ADMIN'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Novo Merchant</span>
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
            Os endpoints administrativos <code className="font-mono">/api/v1/admin/merchants*</code>{' '}
            exigem exclusivamente role <code className="font-mono">ADMIN</code> para listar
            merchants, provisionar contas principais, suspender credenciais ou rotacionar chaves{' '}
            <code className="font-mono">X-API-Key</code>.
          </p>
        </section>
      ) : (
        <>
          {/* One-Time Reveal Banner for apiKey */}
          {revealedKeyBanner && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 text-xs text-amber-100 shadow-lg shadow-amber-950/20"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <div>
                    <p className="font-semibold text-amber-200">
                      {revealedKeyBanner.source === 'created'
                        ? `Merchant "${revealedKeyBanner.merchantName}" criado — X-API-Key gerada (one-time reveal)`
                        : `Nova X-API-Key gerada para "${revealedKeyBanner.merchantName}" (one-time reveal)`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-100/85">
                      Copie e armazene esta chave com segurança agora. Ela não poderá ser visualizada
                      novamente após fechar este alerta (fingerprint:{' '}
                      <code className="font-mono text-amber-200">
                        {revealedKeyBanner.apiKeyFingerprint}
                      </code>
                      {revealedKeyBanner.primaryAccountId
                        ? ` · conta MERCHANT: ${truncateId(revealedKeyBanner.primaryAccountId)}`
                        : ''}
                      ).
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Fechar alerta de API Key"
                  onClick={() => setRevealedKeyBanner(null)}
                  className="rounded p-1 text-amber-300 hover:bg-amber-500/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-amber-500/35 bg-slate-950/90 p-3 sm:flex-row sm:items-center sm:justify-between">
                <code className="break-all font-mono text-xs font-semibold text-emerald-300">
                  {revealedKeyBanner.apiKey}
                </code>

                <button
                  type="button"
                  onClick={() => void handleCopyApiKey()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-amber-400"
                >
                  {apiKeyCopied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{apiKeyCopied ? 'Copiado!' : 'Copiar API Key'}</span>
                </button>
              </div>
            </div>
          )}

          {statusBannerMerchant && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-2xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-xs text-sky-100"
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-400" />
                <span>
                  Merchant <strong>{statusBannerMerchant.name}</strong> atualizado para status{' '}
                  <strong className="font-mono">{statusBannerMerchant.status}</strong>.
                </span>
              </div>
              <button
                type="button"
                aria-label="Fechar aviso de status do merchant"
                onClick={() => setStatusBannerMerchant(null)}
                className="rounded p-1 text-sky-300 hover:bg-sky-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Filter Bar */}
          <section className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
            <div className="w-full sm:w-64">
              <label
                htmlFor="merchants-filter-status"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Status do Merchant
              </label>
              <select
                id="merchants-filter-status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as MerchantStatus | '');
                  setPage(0);
                }}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {data && (
              <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-[11px] text-slate-300">
                {data.totalElements} merchant(s) cadastrado(s)
              </span>
            )}
          </section>

          {problem && <ProblemDetailAlert problem={problem} onRetry={() => void loadMerchants()} />}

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

            {!isLoading && !problem && merchants.length === 0 && (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-400">
                  <Building2 className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-sm font-semibold text-white">
                  Nenhum merchant encontrado
                </h3>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  Ajuste o filtro de status ou clique em "Novo Merchant" para provisionar um
                  parceiro com chave <code className="text-emerald-300">X-API-Key</code>.
                </p>
              </div>
            )}

            {!isLoading && !problem && merchants.length > 0 && (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                    <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Merchant / ID
                        </th>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Taxa Padrão
                        </th>
                        <th scope="col" className="px-4 py-3.5 font-semibold">
                          Fingerprint API Key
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
                      {merchants.map((merchant) => {
                        const statusBadge = MERCHANT_STATUS_BADGE_MAP[merchant.status];
                        const updatedParts = formatDateTimeParts(merchant.updatedAt);

                        return (
                          <tr key={merchant.id} className="hover:bg-slate-800/35">
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-white">{merchant.name}</p>
                              <p
                                title={merchant.id}
                                className="mt-0.5 font-mono text-[11px] text-slate-400"
                              >
                                {truncateId(merchant.id)}
                              </p>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5 font-mono text-slate-200">
                              <span>{merchant.defaultFeeBps} bps</span>
                              <span className="ml-1.5 text-[11px] text-slate-400">
                                ({formatBpsPercent(merchant.defaultFeeBps)})
                              </span>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5">
                              <span className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                                <KeyRound className="h-3 w-3" />
                                <span>{merchant.apiKeyFingerprint}</span>
                              </span>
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
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={togglingMerchantId === merchant.id}
                                  onClick={() => void handleToggleMerchantStatus(merchant)}
                                  aria-label={
                                    merchant.status === 'ACTIVE'
                                      ? `Suspender merchant ${merchant.name}`
                                      : `Reativar merchant ${merchant.name}`
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-50"
                                >
                                  {merchant.status === 'ACTIVE' ? (
                                    <>
                                      <Pause className="h-3 w-3" />
                                      <span>
                                        {togglingMerchantId === merchant.id
                                          ? 'Suspendendo...'
                                          : 'Suspender'}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="h-3 w-3" />
                                      <span>
                                        {togglingMerchantId === merchant.id
                                          ? 'Reativando...'
                                          : 'Reativar'}
                                      </span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={rotatingMerchantId === merchant.id}
                                  onClick={() => void handleRotateApiKey(merchant)}
                                  aria-label={`Rotacionar API Key de ${merchant.name}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
                                >
                                  <KeyRound className="h-3 w-3" />
                                  <span>
                                    {rotatingMerchantId === merchant.id
                                      ? 'Rotacionando...'
                                      : 'Rotacionar API Key'}
                                  </span>
                                </button>
                              </div>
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

      {/* Create Merchant Modal */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-merchant-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => !isSubmittingCreate && setIsCreateModalOpen(false)}
          />

          <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="create-merchant-modal-title" className="text-base font-semibold text-white">
                    Provisionar Novo Merchant
                  </h3>
                  <p className="text-xs text-slate-400">
                    Cria conta <code className="text-emerald-300">MERCHANT</code> BRL e gera{' '}
                    <code className="text-amber-300">X-API-Key</code> única.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                disabled={isSubmittingCreate}
                aria-label="Fechar modal de criação de merchant"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              {createProblem && <ProblemDetailAlert problem={createProblem} />}

              <div>
                <label
                  htmlFor="create-merchant-name"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Nome do Merchant (3–160 caracteres)
                </label>
                <input
                  id="create-merchant-name"
                  type="text"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="ex: Beta Marketplace Ltd"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {formErrors.name && (
                  <p className="mt-1 text-xs text-rose-400">{formErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="create-merchant-fee-bps"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Taxa Padrão da Plataforma (`defaultFeeBps`, 0–10000 bps)
                </label>
                <input
                  id="create-merchant-fee-bps"
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={defaultFeeBpsInput}
                  onChange={(e) => setDefaultFeeBpsInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
                {Number.isInteger(parsedPreviewBps) &&
                  parsedPreviewBps >= 0 &&
                  parsedPreviewBps <= 10000 && (
                    <p className="mt-1 font-mono text-[11px] text-emerald-300">
                      Equivalente a {formatBpsPercent(parsedPreviewBps)} de MDR padrão
                    </p>
                  )}
                {formErrors.defaultFeeBps && (
                  <p className="mt-1 text-xs text-rose-400">{formErrors.defaultFeeBps}</p>
                )}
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
                  <span>{isSubmittingCreate ? 'Provisionando...' : 'Criar Merchant'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
