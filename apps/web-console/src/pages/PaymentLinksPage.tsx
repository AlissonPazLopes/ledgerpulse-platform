import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  CreditCard,
  Filter,
  Link2,
  Lock,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { PaymentLinkCheckoutModal } from '../components/PaymentLinkCheckoutModal';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { useAuth } from '../context/AuthContext';
import {
  formatCurrencyFromCents,
  parseBrlInputToCents,
  parseSupportedCurrency,
} from '../lib/currency';
import { PAYMENT_LINK_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, isValidUuid, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import {
  paymentLinksService,
  type CheckoutPaymentLinkResult,
} from '../services/paymentLinksService';
import type {
  PageResponse,
  PaymentLink,
  PaymentLinkStatus,
  PaymentMethod,
  ProblemDetail,
} from '../types/api';

interface LinkFiltersState {
  status: PaymentLinkStatus | '';
  merchantId: string;
}

interface CreateLinkFormErrors {
  merchantId?: string;
  title?: string;
  description?: string;
  amount?: string;
  allowedMethods?: string;
  maxUses?: string;
  expiresInHours?: string;
}

const DEV_MERCHANT_ID = '7b92c3e0-1f42-4876-a1e2-901283471234';
const PAYMENT_METHOD_CHOICES: PaymentMethod[] = ['PIX', 'CARD', 'BOLETO'];

const INITIAL_FILTERS: LinkFiltersState = {
  status: '',
  merchantId: '',
};

const LINK_STATUS_OPTIONS: Array<{ value: PaymentLinkStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'ACTIVE', label: 'ACTIVE' },
  { value: 'DISABLED', label: 'DISABLED' },
  { value: 'EXHAUSTED', label: 'EXHAUSTED' },
  { value: 'EXPIRED', label: 'EXPIRED' },
];

export function PaymentLinksPage() {
  const { user } = useAuth();
  const canOperate = user?.role === 'ADMIN' || user?.role === 'ANALYST';

  const [draftFilters, setDraftFilters] = useState<LinkFiltersState>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<LinkFiltersState>(INITIAL_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<PageResponse<PaymentLink> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);

  // Create modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [merchantId, setMerchantId] = useState(DEV_MERCHANT_ID);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [allowedMethods, setAllowedMethods] = useState<PaymentMethod[]>(['PIX', 'CARD']);
  const [maxUsesInput, setMaxUsesInput] = useState('');
  const [expiresInHoursInput, setExpiresInHoursInput] = useState('');
  const [createErrors, setCreateErrors] = useState<CreateLinkFormErrors>({});
  const [createProblem, setCreateProblem] = useState<ProblemDetail | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Action feedback & Checkout modal
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [checkoutTargetLink, setCheckoutTargetLink] = useState<PaymentLink | null>(null);
  const [createdLinkBanner, setCreatedLinkBanner] = useState<PaymentLink | null>(null);
  const [deactivatedBanner, setDeactivatedBanner] = useState<PaymentLink | null>(null);
  const [lastCheckoutBanner, setLastCheckoutBanner] =
    useState<CheckoutPaymentLinkResult | null>(null);

  const parsedAmountCents = useMemo(() => parseBrlInputToCents(amountInput), [amountInput]);

  const loadPaymentLinks = useCallback(async () => {
    setIsLoading(true);
    setProblem(null);

    try {
      const response = await paymentLinksService.listPaymentLinks({
        page,
        size,
        status: appliedFilters.status,
        merchantId: appliedFilters.merchantId,
      });
      setData(response);
    } catch (error) {
      setData(null);
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar Payment Links',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/payment-links.',
          instance: '/api/v1/payment-links',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, size, appliedFilters]);

  useEffect(() => {
    void loadPaymentLinks();
  }, [loadPaymentLinks]);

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

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilterError(null);

    if (draftFilters.merchantId.trim() && !isValidUuid(draftFilters.merchantId)) {
      setFilterError('O filtro Merchant ID deve conter um UUID válido.');
      return;
    }

    setPage(0);
    setAppliedFilters({ ...draftFilters });
  };

  const handleClearFilters = () => {
    setFilterError(null);
    setDraftFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setPage(0);
  };

  const handleOpenCreateModal = () => {
    if (!canOperate) return;
    setMerchantId(DEV_MERCHANT_ID);
    setTitle('');
    setDescription('');
    setAmountInput('');
    setAllowedMethods(['PIX', 'CARD']);
    setMaxUsesInput('');
    setExpiresInHoursInput('');
    setCreateErrors({});
    setCreateProblem(null);
    setIsCreateModalOpen(true);
  };

  const toggleAllowedMethod = (method: PaymentMethod) => {
    setAllowedMethods((prev) =>
      prev.includes(method) ? prev.filter((item) => item !== method) : [...prev, method],
    );
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canOperate) return;

    setCreateProblem(null);
    const errors: CreateLinkFormErrors = {};

    if (!isValidUuid(merchantId)) {
      errors.merchantId = 'Informe um Merchant ID (UUID) válido.';
    }

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      errors.title = 'O título deve ter entre 3 e 120 caracteres.';
    }

    if (description.trim().length > 255) {
      errors.description = 'A descrição deve ter no máximo 255 caracteres.';
    }

    if (parsedAmountCents === null || parsedAmountCents <= 0) {
      errors.amount = 'Informe um valor maior que R$ 0,00.';
    }

    if (allowedMethods.length === 0) {
      errors.allowedMethods = 'Selecione ao menos um método de pagamento.';
    }

    const trimmedMaxUses = maxUsesInput.trim();
    let parsedMaxUses: number | null = null;
    if (trimmedMaxUses !== '') {
      parsedMaxUses = Number(trimmedMaxUses);
      if (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1) {
        errors.maxUses = 'Limite de usos deve ser um inteiro >= 1.';
      }
    }

    const trimmedExpires = expiresInHoursInput.trim();
    let parsedExpiresInHours: number | null = null;
    if (trimmedExpires !== '') {
      parsedExpiresInHours = Number(trimmedExpires);
      if (
        !Number.isInteger(parsedExpiresInHours) ||
        parsedExpiresInHours < 1 ||
        parsedExpiresInHours > 720
      ) {
        errors.expiresInHours = 'Validade em horas deve estar entre 1 e 720.';
      }
    }

    if (Object.keys(errors).length > 0 || parsedAmountCents === null) {
      setCreateErrors(errors);
      return;
    }

    setCreateErrors({});
    setIsSubmittingCreate(true);

    try {
      const created = await paymentLinksService.createPaymentLink({
        merchantId: merchantId.trim(),
        title: trimmedTitle,
        description: description.trim() ? description.trim() : null,
        amountCents: parsedAmountCents,
        currency: 'BRL',
        allowedMethods,
        maxUses: parsedMaxUses,
        expiresInHours: parsedExpiresInHours,
      });

      setIsCreateModalOpen(false);
      setCreatedLinkBanner(created);
      setDeactivatedBanner(null);
      if (page !== 0) {
        setPage(0);
      } else {
        await loadPaymentLinks();
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setCreateProblem(error.problem);
        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: CreateLinkFormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'merchantId') mapped.merchantId = err.message;
            if (err.field === 'title') mapped.title = err.message;
            if (err.field === 'amountCents') mapped.amount = err.message;
            if (err.field === 'allowedMethods') mapped.allowedMethods = err.message;
          }
          setCreateErrors(mapped);
        }
      } else {
        setCreateProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao criar Payment Link',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/payment-links.',
          instance: '/api/v1/payment-links',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleDeactivateLink = async (link: PaymentLink) => {
    if (!canOperate || link.status !== 'ACTIVE') return;

    setDeactivatingId(link.id);
    setProblem(null);
    setDeactivatedBanner(null);

    try {
      const updated = await paymentLinksService.deactivatePaymentLink(link.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev,
      );
      setDeactivatedBanner(updated);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao desativar Payment Link',
          status: 500,
          detail: `Falha ao desativar o link ${link.code}.`,
          instance: `/api/v1/payment-links/${link.id}/deactivate`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setDeactivatingId(null);
    }
  };

  const handleCheckoutSuccess = (result: CheckoutPaymentLinkResult) => {
    setLastCheckoutBanner(result);
    void loadPaymentLinks();
  };

  const links = data?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <Link2 className="h-3.5 w-3.5" />
            <span>Hosted Payment Links · Checkout Idempotente</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Payment Links</h2>
          <p className="mt-1 text-sm text-slate-400">
            Crie links reutilizáveis com valor fixo em centavos, métodos permitidos e execute
            checkout direto com controle de usos e <code className="text-emerald-300">Idempotency-Key</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => void loadPaymentLinks()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            disabled={!canOperate}
            onClick={handleOpenCreateModal}
            title={
              canOperate
                ? 'Criar novo Payment Link'
                : 'Criação de Payment Links restrita a ADMIN e ANALYST'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Novo Payment Link</span>
          </button>
        </div>
      </section>

      {!canOperate && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <strong>Modo somente leitura (Perfil {user?.role ?? 'VIEWER'}):</strong> criação,
            checkout e desativação de Payment Links são restritos a{' '}
            <code className="font-mono">ADMIN</code> e <code className="font-mono">ANALYST</code>.
          </p>
        </div>
      )}

      {createdLinkBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Payment Link <strong>{createdLinkBanner.title}</strong> criado (código:{' '}
              <code className="font-mono text-emerald-200">{createdLinkBanner.code}</code> ·{' '}
              {formatCurrencyFromCents(
                createdLinkBanner.amountCents,
                parseSupportedCurrency(createdLinkBanner.currency),
              )}
              ).
            </span>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso de criação de link"
            onClick={() => setCreatedLinkBanner(null)}
            className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {deactivatedBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-xs text-sky-100"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-400" />
            <span>
              Payment Link <code className="font-mono">{deactivatedBanner.code}</code> desativado (
              <strong className="font-mono">{deactivatedBanner.status}</strong>).
            </span>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso de desativação"
            onClick={() => setDeactivatedBanner(null)}
            className="rounded p-1 text-sky-300 hover:bg-sky-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {lastCheckoutBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Checkout concluído: pagamento{' '}
              <code className="font-mono">{truncateId(lastCheckoutBanner.payment.id)}</code> →{' '}
              <strong className="font-mono">{lastCheckoutBanner.payment.status}</strong> (
              {formatCurrencyFromCents(
                lastCheckoutBanner.payment.amountCents,
                parseSupportedCurrency(lastCheckoutBanner.payment.currency),
              )}
              ).
            </span>
            {lastCheckoutBanner.idempotentReplay && (
              <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                X-Idempotent-Replay: true
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Fechar aviso de checkout"
            onClick={() => setLastCheckoutBanner(null)}
            className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filters */}
      <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
        <form onSubmit={handleApplyFilters} className="grid gap-3 sm:grid-cols-4">
          <div>
            <label
              htmlFor="links-filter-status"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Status
            </label>
            <select
              id="links-filter-status"
              value={draftFilters.status}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  status: e.target.value as PaymentLinkStatus | '',
                }))
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {LINK_STATUS_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="links-filter-merchant"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Merchant ID (`UUID`)
            </label>
            <input
              id="links-filter-merchant"
              type="text"
              value={draftFilters.merchantId}
              onChange={(e) =>
                setDraftFilters((prev) => ({ ...prev, merchantId: e.target.value }))
              }
              placeholder="ex: 7b92c3e0-1f42-4876-a1e2-901283471234"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filtrar</span>
            </button>
          </div>
        </form>

        {filterError && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-rose-400">
            {filterError}
          </p>
        )}
      </section>

      {problem && <ProblemDetailAlert problem={problem} onRetry={() => void loadPaymentLinks()} />}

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

        {!isLoading && !problem && links.length === 0 && (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-400">
              <Link2 className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-white">
              Nenhum Payment Link encontrado
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Crie um novo link de pagamento ou ajuste os filtros selecionados.
            </p>
          </div>
        )}

        {!isLoading && !problem && links.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Link / Código
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                      Valor
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Métodos
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Usos / Expiração
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {links.map((link) => {
                    const statusBadge = PAYMENT_LINK_STATUS_BADGE_MAP[link.status];
                    const currency = parseSupportedCurrency(link.currency);
                    const isActive = link.status === 'ACTIVE';

                    return (
                      <tr key={link.id} className="hover:bg-slate-800/35">
                        <td className="max-w-xs px-4 py-3.5">
                          <p className="font-semibold text-white">{link.title}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-emerald-300">
                            {link.code}
                          </p>
                          {link.description && (
                            <p
                              title={link.description}
                              className="mt-0.5 truncate text-[11px] text-slate-400"
                            >
                              {link.description}
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono font-bold text-white">
                          {formatCurrencyFromCents(link.amountCents, currency)}
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1">
                            {link.allowedMethods.map((method) => (
                              <span
                                key={method}
                                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-200"
                              >
                                {method}
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 font-mono">
                          <p className="text-slate-200">
                            {link.currentUses} / {link.maxUses ?? '∞'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {link.expiresAt
                              ? `exp: ${formatDateTimeParts(link.expiresAt).local}`
                              : 'Sem expiração'}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.badgeClass}`}
                          >
                            {statusBadge.label}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!canOperate || !isActive}
                              onClick={() => setCheckoutTargetLink(link)}
                              aria-label={`Checkout do link ${link.code}`}
                              title={
                                !canOperate
                                  ? 'Checkout restrito a ADMIN e ANALYST'
                                  : isActive
                                    ? 'Executar checkout usando este link'
                                    : 'Link indisponível para checkout'
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                            >
                              <CreditCard className="h-3 w-3" />
                              <span>Checkout</span>
                            </button>

                            {isActive && (
                              <button
                                type="button"
                                disabled={!canOperate || deactivatingId === link.id}
                                onClick={() => void handleDeactivateLink(link)}
                                aria-label={`Desativar link ${link.code}`}
                                title={
                                  canOperate
                                    ? 'Desativar este Payment Link'
                                    : 'Desativação restrita a ADMIN e ANALYST'
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-800 disabled:text-slate-500"
                              >
                                <Ban className="h-3 w-3" />
                                <span>
                                  {deactivatingId === link.id ? 'Desativando...' : 'Desativar'}
                                </span>
                              </button>
                            )}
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

      {/* Create Payment Link Modal */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-link-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => !isSubmittingCreate && setIsCreateModalOpen(false)}
          />

          <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
                  <Link2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="create-link-modal-title" className="text-base font-semibold text-white">
                    Novo Payment Link
                  </h3>
                  <p className="text-xs text-slate-400">
                    Link de cobrança hospedada com valor fixo em centavos e métodos permitidos.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                disabled={isSubmittingCreate}
                aria-label="Fechar modal de criação de link"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              {createProblem && <ProblemDetailAlert problem={createProblem} />}

              <div>
                <label
                  htmlFor="create-link-merchant-id"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Merchant ID (`UUID`)
                </label>
                <input
                  id="create-link-merchant-id"
                  type="text"
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                {createErrors.merchantId && (
                  <p className="mt-1 text-xs text-rose-400">{createErrors.merchantId}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="create-link-title"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Título do Link (3–120 chars)
                  </label>
                  <input
                    id="create-link-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="ex: Plano Pro Mensal"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {createErrors.title && (
                    <p className="mt-1 text-xs text-rose-400">{createErrors.title}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="create-link-amount"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Valor Fixo (BRL)
                  </label>
                  <input
                    id="create-link-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="ex: 199,00"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {parsedAmountCents !== null && parsedAmountCents > 0 && (
                    <p className="mt-1 font-mono text-[11px] text-emerald-300">
                      {formatCurrencyFromCents(parsedAmountCents, 'BRL')} ({parsedAmountCents}{' '}
                      centavos)
                    </p>
                  )}
                  {createErrors.amount && (
                    <p className="mt-1 text-xs text-rose-400">{createErrors.amount}</p>
                  )}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-300">
                  Métodos Permitidos (`allowedMethods`)
                </span>
                <div className="flex flex-wrap gap-3">
                  {PAYMENT_METHOD_CHOICES.map((method) => {
                    const checked = allowedMethods.includes(method);
                    return (
                      <label
                        key={method}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 font-mono text-xs transition-colors ${
                          checked
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-slate-800 bg-slate-950 text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAllowedMethod(method)}
                          className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-emerald-500"
                        />
                        <span>{method}</span>
                      </label>
                    );
                  })}
                </div>
                {createErrors.allowedMethods && (
                  <p className="mt-1 text-xs text-rose-400">{createErrors.allowedMethods}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="create-link-max-uses"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Máx. de Usos (opcional)
                  </label>
                  <input
                    id="create-link-max-uses"
                    type="number"
                    min={1}
                    value={maxUsesInput}
                    onChange={(e) => setMaxUsesInput(e.target.value)}
                    placeholder="ex: 50"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {createErrors.maxUses && (
                    <p className="mt-1 text-xs text-rose-400">{createErrors.maxUses}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="create-link-expires-hours"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Expira em Horas (1–720, opcional)
                  </label>
                  <input
                    id="create-link-expires-hours"
                    type="number"
                    min={1}
                    max={720}
                    value={expiresInHoursInput}
                    onChange={(e) => setExpiresInHoursInput(e.target.value)}
                    placeholder="ex: 72"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {createErrors.expiresInHours && (
                    <p className="mt-1 text-xs text-rose-400">{createErrors.expiresInHours}</p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="create-link-description"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Descrição (opcional, máx. 255 chars)
                </label>
                <input
                  id="create-link-description"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="ex: Assinatura mensal gateway enterprise"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {createErrors.description && (
                  <p className="mt-1 text-xs text-rose-400">{createErrors.description}</p>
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
                  <span>{isSubmittingCreate ? 'Criando...' : 'Criar Payment Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PaymentLinkCheckoutModal
        link={checkoutTargetLink}
        isOpen={Boolean(checkoutTargetLink)}
        onClose={() => setCheckoutTargetLink(null)}
        onCheckoutSuccess={handleCheckoutSuccess}
      />
    </div>
  );
}
