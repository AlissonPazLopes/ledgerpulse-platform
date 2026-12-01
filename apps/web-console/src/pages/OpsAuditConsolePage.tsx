import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Filter,
  Lock,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ServerCrash,
  X,
} from 'lucide-react';
import { PaginationControls } from '../components/PaginationControls';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { useAuth } from '../context/AuthContext';
import { OUTBOX_EVENT_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import { opsAuditService } from '../services/opsAuditService';
import type {
  OperatorAuditLog,
  OutboxBatchRequeueResponse,
  OutboxEventItem,
  OutboxEventStatus,
  OutboxSummary,
  PageResponse,
  ProblemDetail,
} from '../types/api';

type ConsoleTab = 'audit' | 'outbox';

interface AuditFiltersState {
  action: string;
  resourceType: string;
  actorEmail: string;
}

interface OutboxFiltersState {
  status: OutboxEventStatus | '';
  eventType: string;
  aggregateType: string;
}

const INITIAL_AUDIT_FILTERS: AuditFiltersState = {
  action: '',
  resourceType: '',
  actorEmail: '',
};

const INITIAL_OUTBOX_FILTERS: OutboxFiltersState = {
  status: '',
  eventType: '',
  aggregateType: '',
};

const OUTBOX_STATUS_OPTIONS: Array<{ value: OutboxEventStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'FAILED', label: 'FAILED' },
  { value: 'PENDING', label: 'PENDING' },
  { value: 'PUBLISHED', label: 'PUBLISHED' },
];

export function OpsAuditConsolePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const canReadOpsAudit = user?.role === 'ADMIN' || user?.role === 'ANALYST';

  const [activeTab, setActiveTab] = useState<ConsoleTab>('audit');

  // Audit Logs state
  const [draftAuditFilters, setDraftAuditFilters] =
    useState<AuditFiltersState>(INITIAL_AUDIT_FILTERS);
  const [appliedAuditFilters, setAppliedAuditFilters] =
    useState<AuditFiltersState>(INITIAL_AUDIT_FILTERS);
  const [auditPage, setAuditPage] = useState(0);
  const [auditSize, setAuditSize] = useState(20);
  const [auditData, setAuditData] = useState<PageResponse<OperatorAuditLog> | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditProblem, setAuditProblem] = useState<ProblemDetail | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [csvExportBanner, setCsvExportBanner] = useState<string | null>(null);

  // Outbox state
  const [summary, setSummary] = useState<OutboxSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [draftOutboxFilters, setDraftOutboxFilters] =
    useState<OutboxFiltersState>(INITIAL_OUTBOX_FILTERS);
  const [appliedOutboxFilters, setAppliedOutboxFilters] =
    useState<OutboxFiltersState>(INITIAL_OUTBOX_FILTERS);
  const [outboxPage, setOutboxPage] = useState(0);
  const [outboxSize, setOutboxSize] = useState(20);
  const [outboxData, setOutboxData] = useState<PageResponse<OutboxEventItem> | null>(null);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [outboxProblem, setOutboxProblem] = useState<ProblemDetail | null>(null);
  const [requeueingId, setRequeueingId] = useState<string | null>(null);
  const [batchRequeueing, setBatchRequeueing] = useState(false);
  const [singleRequeueBanner, setSingleRequeueBanner] = useState<OutboxEventItem | null>(null);
  const [batchRequeueBanner, setBatchRequeueBanner] =
    useState<OutboxBatchRequeueResponse | null>(null);

  const loadAuditLogs = useCallback(async () => {
    if (!canReadOpsAudit) {
      setAuditData(null);
      setAuditLoading(false);
      return;
    }

    setAuditLoading(true);
    setAuditProblem(null);

    try {
      const response = await opsAuditService.listAuditLogs({
        page: auditPage,
        size: auditSize,
        action: appliedAuditFilters.action,
        resourceType: appliedAuditFilters.resourceType,
        actorEmail: appliedAuditFilters.actorEmail,
      });
      setAuditData(response);
    } catch (error) {
      setAuditData(null);
      if (error instanceof ApiError) {
        setAuditProblem(error.problem);
      } else {
        setAuditProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar auditoria de operadores',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/admin/audit-logs.',
          instance: '/api/v1/admin/audit-logs',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setAuditLoading(false);
    }
  }, [canReadOpsAudit, auditPage, auditSize, appliedAuditFilters]);

  const loadOutboxSummary = useCallback(async () => {
    if (!canReadOpsAudit) {
      setSummary(null);
      setSummaryLoading(false);
      return;
    }

    setSummaryLoading(true);

    try {
      const response = await opsAuditService.getOutboxSummary();
      setSummary(response);
    } catch {
      setSummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, [canReadOpsAudit]);

  const loadOutboxEvents = useCallback(async () => {
    if (!canReadOpsAudit) {
      setOutboxData(null);
      setOutboxLoading(false);
      return;
    }

    setOutboxLoading(true);
    setOutboxProblem(null);

    try {
      const response = await opsAuditService.listOutboxEvents({
        page: outboxPage,
        size: outboxSize,
        status: appliedOutboxFilters.status,
        eventType: appliedOutboxFilters.eventType,
        aggregateType: appliedOutboxFilters.aggregateType,
      });
      setOutboxData(response);
    } catch (error) {
      setOutboxData(null);
      if (error instanceof ApiError) {
        setOutboxProblem(error.problem);
      } else {
        setOutboxProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar eventos Outbox',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/admin/outbox/events.',
          instance: '/api/v1/admin/outbox/events',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setOutboxLoading(false);
    }
  }, [canReadOpsAudit, outboxPage, outboxSize, appliedOutboxFilters]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  useEffect(() => {
    void loadOutboxSummary();
    void loadOutboxEvents();
  }, [loadOutboxSummary, loadOutboxEvents]);

  const handleApplyAuditFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuditPage(0);
    setAppliedAuditFilters({ ...draftAuditFilters });
  };

  const handleClearAuditFilters = () => {
    setDraftAuditFilters(INITIAL_AUDIT_FILTERS);
    setAppliedAuditFilters(INITIAL_AUDIT_FILTERS);
    setAuditPage(0);
  };

  const handleExportAuditCsv = async () => {
    if (!canReadOpsAudit) return;

    setExportingCsv(true);
    setAuditProblem(null);
    setCsvExportBanner(null);

    try {
      await opsAuditService.downloadAuditLogsCsv({
        action: appliedAuditFilters.action,
        resourceType: appliedAuditFilters.resourceType,
        actorEmail: appliedAuditFilters.actorEmail,
      });
      setCsvExportBanner('ledgerpulse-operator-audit-logs.csv');
    } catch (error) {
      if (error instanceof ApiError) {
        setAuditProblem(error.problem);
      } else {
        setAuditProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao exportar auditoria CSV',
          status: 500,
          detail: 'Falha ao baixar /api/v1/admin/audit-logs/export.csv.',
          instance: '/api/v1/admin/audit-logs/export.csv',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setExportingCsv(false);
    }
  };

  const handleApplyOutboxFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOutboxPage(0);
    setAppliedOutboxFilters({ ...draftOutboxFilters });
  };

  const handleClearOutboxFilters = () => {
    setDraftOutboxFilters(INITIAL_OUTBOX_FILTERS);
    setAppliedOutboxFilters(INITIAL_OUTBOX_FILTERS);
    setOutboxPage(0);
  };

  const handleRequeueEvent = async (eventId: string) => {
    if (!isAdmin) return;

    setRequeueingId(eventId);
    setOutboxProblem(null);
    setSingleRequeueBanner(null);
    setBatchRequeueBanner(null);

    try {
      const updated = await opsAuditService.requeueOutboxEvent(eventId);
      setSingleRequeueBanner(updated);
      await Promise.all([loadOutboxSummary(), loadOutboxEvents(), loadAuditLogs()]);
    } catch (error) {
      if (error instanceof ApiError) {
        setOutboxProblem(error.problem);
      } else {
        setOutboxProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao reenfileirar evento Outbox',
          status: 500,
          detail: `Falha ao reenfileirar evento ${eventId}.`,
          instance: `/api/v1/admin/outbox/events/${eventId}/requeue`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setRequeueingId(null);
    }
  };

  const handleRequeueAllFailed = async () => {
    if (!isAdmin) return;

    setBatchRequeueing(true);
    setOutboxProblem(null);
    setSingleRequeueBanner(null);
    setBatchRequeueBanner(null);

    try {
      const result = await opsAuditService.requeueFailedOutbox();
      setBatchRequeueBanner(result);
      await Promise.all([loadOutboxSummary(), loadOutboxEvents(), loadAuditLogs()]);
    } catch (error) {
      if (error instanceof ApiError) {
        setOutboxProblem(error.problem);
      } else {
        setOutboxProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao reenfileirar eventos FAILED em lote',
          status: 500,
          detail: 'Falha ao executar POST /api/v1/admin/outbox/requeue-failed.',
          instance: '/api/v1/admin/outbox/requeue-failed',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setBatchRequeueing(false);
    }
  };

  const auditLogs = auditData?.items ?? [];
  const outboxEvents = outboxData?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ClipboardList className="h-3.5 w-3.5" />
            <span>Governança Operacional · Audit Trail & Transactional Outbox</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Auditoria & Outbox</h2>
          <p className="mt-1 text-sm text-slate-400">
            Inspecione a trilha imutável de ações de operadores, exporte CSV e execute replay de
            eventos <code className="text-rose-300">FAILED</code> do Outbox Transacional.
          </p>
        </div>

        <button
          type="button"
          disabled={!canReadOpsAudit || auditLoading || outboxLoading}
          onClick={() => {
            void loadAuditLogs();
            void loadOutboxSummary();
            void loadOutboxEvents();
          }}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50 sm:self-center"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${auditLoading || outboxLoading ? 'animate-spin' : ''}`}
          />
          <span>Atualizar Tudo</span>
        </button>
      </section>

      {/* RBAC Gate for VIEWER */}
      {!canReadOpsAudit ? (
        <section
          role="status"
          className="flex flex-col items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/10 px-6 py-12 text-center"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-amber-200">
            Acesso restrito a ADMIN e ANALYST (Seu perfil: {user?.role ?? 'VIEWER'})
          </h3>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-amber-100/85">
            Os endpoints administrativos{' '}
            <code className="font-mono">/api/v1/admin/audit-logs*</code> e{' '}
            <code className="font-mono">/api/v1/admin/outbox*</code> não estão disponíveis para
            usuários <code className="font-mono">VIEWER</code>.
          </p>
        </section>
      ) : (
        <>
          {/* Tab Switcher */}
          <div
            role="tablist"
            aria-label="Seções de Auditoria e Outbox"
            className="inline-flex flex-wrap gap-2 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'audit'}
              onClick={() => setActiveTab('audit')}
              className={[
                'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors',
                activeTab === 'audit'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white',
              ].join(' ')}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>Auditoria de Operadores</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'outbox'}
              onClick={() => setActiveTab('outbox')}
              className={[
                'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors',
                activeTab === 'outbox'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white',
              ].join(' ')}
            >
              <ServerCrash className="h-3.5 w-3.5" />
              <span>Outbox Transacional</span>
              {summary && summary.failedCount > 0 && (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  {summary.failedCount}
                </span>
              )}
            </button>
          </div>

          {/* TAB 1: Operator Audit Trail */}
          {activeTab === 'audit' && (
            <div className="space-y-4">
              {csvExportBanner && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
                >
                  <div className="flex items-center gap-2.5">
                    <Download className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Trilha de auditoria exportada: <code className="font-mono">{csvExportBanner}</code>
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar aviso de exportação de auditoria"
                    onClick={() => setCsvExportBanner(null)}
                    className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Trilha Imutável de Operadores (`operator_audit_logs`)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Registros append-only ordenados do mais recente ao mais antigo.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exportingCsv}
                    onClick={() => void handleExportAuditCsv()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{exportingCsv ? 'Exportando...' : 'Exportar CSV'}</span>
                  </button>
                </div>

                <form onSubmit={handleApplyAuditFilters} className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="audit-filter-action"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Ação (`action`)
                    </label>
                    <input
                      id="audit-filter-action"
                      type="text"
                      value={draftAuditFilters.action}
                      onChange={(e) =>
                        setDraftAuditFilters((prev) => ({ ...prev, action: e.target.value }))
                      }
                      placeholder="ex: ACCOUNT_STATUS_CHANGED"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="audit-filter-resource"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Recurso (`resourceType`)
                    </label>
                    <input
                      id="audit-filter-resource"
                      type="text"
                      value={draftAuditFilters.resourceType}
                      onChange={(e) =>
                        setDraftAuditFilters((prev) => ({
                          ...prev,
                          resourceType: e.target.value,
                        }))
                      }
                      placeholder="ex: ACCOUNT, OUTBOX_EVENT"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="audit-filter-actor"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Operador (`actorEmail`)
                    </label>
                    <input
                      id="audit-filter-actor"
                      type="text"
                      value={draftAuditFilters.actorEmail}
                      onChange={(e) =>
                        setDraftAuditFilters((prev) => ({
                          ...prev,
                          actorEmail: e.target.value,
                        }))
                      }
                      placeholder="ex: admin@ledgerpulse.dev"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={handleClearAuditFilters}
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
              </section>

              {auditProblem && (
                <ProblemDetailAlert problem={auditProblem} onRetry={() => void loadAuditLogs()} />
              )}

              <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60">
                {auditLoading && (
                  <div className="space-y-3 p-6">
                    {[1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="h-14 animate-pulse rounded-xl border border-slate-800/80 bg-slate-950/60"
                      />
                    ))}
                  </div>
                )}

                {!auditLoading && !auditProblem && auditLogs.length === 0 && (
                  <div className="px-6 py-12 text-center text-xs text-slate-400">
                    Nenhum registro de auditoria encontrado para os filtros atuais.
                  </div>
                )}

                {!auditLoading && !auditProblem && auditLogs.length > 0 && (
                  <>
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                        <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                          <tr>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Operador / Data
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Ação
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Recurso
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Detalhes JSON
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Correlação
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {auditLogs.map((log) => {
                            const createdParts = formatDateTimeParts(log.createdAt);
                            return (
                              <tr key={log.id} className="hover:bg-slate-800/35">
                                <td className="px-4 py-3.5">
                                  <p className="font-semibold text-white">{log.actorEmail}</p>
                                  <p className="mt-0.5 font-mono text-[11px] text-emerald-300">
                                    {log.actorRole}
                                  </p>
                                  <p
                                    title={createdParts.utc}
                                    className="mt-0.5 text-[11px] text-slate-500"
                                  >
                                    {createdParts.local}
                                  </p>
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5">
                                  <span className="inline-flex rounded-md border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-200">
                                    {log.action}
                                  </span>
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5 font-mono">
                                  <p className="text-slate-200">{log.resourceType}</p>
                                  {log.resourceId && (
                                    <p
                                      title={log.resourceId}
                                      className="mt-0.5 text-[11px] text-slate-400"
                                    >
                                      {truncateId(log.resourceId)}
                                    </p>
                                  )}
                                </td>

                                <td className="max-w-sm px-4 py-3.5">
                                  <code
                                    title={log.detailsJson}
                                    className="block truncate rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-300"
                                  >
                                    {log.detailsJson}
                                  </code>
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-slate-400">
                                  <span title={log.correlationId}>
                                    {truncateId(log.correlationId)}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {auditData && (
                      <PaginationControls
                        page={auditData.page}
                        size={auditData.size}
                        totalElements={auditData.totalElements}
                        totalPages={auditData.totalPages}
                        isLoading={auditLoading}
                        onPageChange={(nextPage) => setAuditPage(nextPage)}
                        onSizeChange={(nextSize) => {
                          setAuditSize(nextSize);
                          setAuditPage(0);
                        }}
                      />
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: Transactional Outbox */}
          {activeTab === 'outbox' && (
            <div className="space-y-4">
              {!isAdmin && (
                <div
                  role="status"
                  className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <p>
                    <strong>Permissão ANALYST:</strong> você pode inspecionar métricas e eventos do
                    Outbox Transacional, porém o replay individual e em lote exige perfil{' '}
                    <code className="font-mono text-amber-100">ADMIN</code>.
                  </p>
                </div>
              )}

              {/* Outbox KPI Strip */}
              {(summaryLoading || summary) && (
                <section
                  aria-label="Resumo do Outbox Transacional"
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                >
                  {summaryLoading && !summary ? (
                    [1, 2, 3, 4].map((skeleton) => (
                      <div
                        key={skeleton}
                        className="h-20 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
                      />
                    ))
                  ) : summary ? (
                    <>
                      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                          Total de Eventos
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-white">
                          {summary.totalEvents}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-amber-300">
                          Pendentes (`PENDING`)
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-amber-300">
                          {summary.pendingCount}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">
                          Publicados (`PUBLISHED`)
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-emerald-300">
                          {summary.publishedCount}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-rose-300">
                          Com Falha (`FAILED`)
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-rose-300">
                          {summary.failedCount}
                        </p>
                      </div>
                    </>
                  ) : null}
                </section>
              )}

              {singleRequeueBanner && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
                >
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Evento{' '}
                      <code className="font-mono">{truncateId(singleRequeueBanner.id)}</code> (
                      <code className="font-mono">{singleRequeueBanner.eventType}</code>)
                      reenfileirado para{' '}
                      <strong className="font-mono">{singleRequeueBanner.status}</strong>.
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar aviso de reenfileiramento"
                    onClick={() => setSingleRequeueBanner(null)}
                    className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {batchRequeueBanner && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
                >
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Reenfileiramento em lote concluído:{' '}
                      <strong className="font-mono">
                        requeuedCount: {batchRequeueBanner.requeuedCount}
                      </strong>{' '}
                      evento(s) devolvido(s) para <code className="font-mono">PENDING</code>.
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar aviso de reenfileiramento em lote"
                    onClick={() => setBatchRequeueBanner(null)}
                    className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Outbox Filters + Batch Requeue */}
              <section className="space-y-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Eventos do Outbox</h3>
                    <p className="text-xs text-slate-400">
                      Inspecione tentativas de publicação no RabbitMQ e execute replay de eventos{' '}
                      <code className="text-rose-300">FAILED</code>.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!isAdmin || batchRequeueing}
                    onClick={() => void handleRequeueAllFailed()}
                    title={
                      isAdmin
                        ? 'Reenfileirar em lote todos os eventos atualmente em FAILED'
                        : 'Replay em lote restrito ao perfil ADMIN'
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    <RotateCw
                      className={`h-3.5 w-3.5 ${batchRequeueing ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {batchRequeueing ? 'Reenfileirando...' : 'Reenfileirar Todos FAILED'}
                    </span>
                  </button>
                </div>

                <form onSubmit={handleApplyOutboxFilters} className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="outbox-filter-status"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Status
                    </label>
                    <select
                      id="outbox-filter-status"
                      value={draftOutboxFilters.status}
                      onChange={(e) =>
                        setDraftOutboxFilters((prev) => ({
                          ...prev,
                          status: e.target.value as OutboxEventStatus | '',
                        }))
                      }
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {OUTBOX_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.label} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="outbox-filter-event-type"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Event Type
                    </label>
                    <input
                      id="outbox-filter-event-type"
                      type="text"
                      value={draftOutboxFilters.eventType}
                      onChange={(e) =>
                        setDraftOutboxFilters((prev) => ({
                          ...prev,
                          eventType: e.target.value,
                        }))
                      }
                      placeholder="ex: payment.settled"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="outbox-filter-aggregate-type"
                      className="mb-1 block text-[11px] font-medium text-slate-400"
                    >
                      Aggregate Type
                    </label>
                    <input
                      id="outbox-filter-aggregate-type"
                      type="text"
                      value={draftOutboxFilters.aggregateType}
                      onChange={(e) =>
                        setDraftOutboxFilters((prev) => ({
                          ...prev,
                          aggregateType: e.target.value,
                        }))
                      }
                      placeholder="ex: PAYMENT, ACCOUNT"
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={handleClearOutboxFilters}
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
              </section>

              {outboxProblem && (
                <ProblemDetailAlert
                  problem={outboxProblem}
                  onRetry={() => void loadOutboxEvents()}
                />
              )}

              <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60">
                {outboxLoading && (
                  <div className="space-y-3 p-6">
                    {[1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="h-14 animate-pulse rounded-xl border border-slate-800/80 bg-slate-950/60"
                      />
                    ))}
                  </div>
                )}

                {!outboxLoading && !outboxProblem && outboxEvents.length === 0 && (
                  <div className="px-6 py-12 text-center text-xs text-slate-400">
                    Nenhum evento Outbox encontrado para os filtros atuais.
                  </div>
                )}

                {!outboxLoading && !outboxProblem && outboxEvents.length > 0 && (
                  <>
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                        <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                          <tr>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Evento / ID
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Agregado
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Status
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Tentativas / Último Erro
                            </th>
                            <th scope="col" className="px-4 py-3.5 font-semibold">
                              Datas
                            </th>
                            <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                              Ações
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {outboxEvents.map((ev) => {
                            const statusBadge = OUTBOX_EVENT_STATUS_BADGE_MAP[ev.status];
                            const createdParts = formatDateTimeParts(ev.createdAt);

                            return (
                              <tr key={ev.id} className="hover:bg-slate-800/35">
                                <td className="px-4 py-3.5">
                                  <p className="font-mono font-semibold text-white">
                                    {ev.eventType}
                                  </p>
                                  <p
                                    title={ev.id}
                                    className="mt-0.5 font-mono text-[11px] text-slate-400"
                                  >
                                    id: {truncateId(ev.id)}
                                  </p>
                                </td>

                                <td className="px-4 py-3.5 font-mono">
                                  <p className="text-slate-200">{ev.aggregateType}</p>
                                  <p
                                    title={ev.aggregateId}
                                    className="mt-0.5 text-[11px] text-slate-400"
                                  >
                                    {truncateId(ev.aggregateId)}
                                  </p>
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5">
                                  <span
                                    className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.badgeClass}`}
                                  >
                                    {statusBadge.label}
                                  </span>
                                </td>

                                <td className="max-w-xs px-4 py-3.5">
                                  <p className="font-mono text-slate-200">
                                    {ev.attempts} tentativa(s)
                                  </p>
                                  {ev.lastError && (
                                    <p
                                      title={ev.lastError}
                                      className="mt-0.5 truncate text-[11px] text-rose-300"
                                    >
                                      {ev.lastError}
                                    </p>
                                  )}
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5">
                                  <p title={createdParts.utc} className="text-slate-200">
                                    {createdParts.local}
                                  </p>
                                  {ev.publishedAt && (
                                    <p className="mt-0.5 font-mono text-[11px] text-emerald-300">
                                      pub: {formatDateTimeParts(ev.publishedAt).local}
                                    </p>
                                  )}
                                </td>

                                <td className="whitespace-nowrap px-4 py-3.5 text-right">
                                  {ev.status === 'FAILED' ? (
                                    <button
                                      type="button"
                                      disabled={!isAdmin || requeueingId === ev.id}
                                      onClick={() => void handleRequeueEvent(ev.id)}
                                      aria-label={`Reenfileirar evento ${ev.id}`}
                                      title={
                                        isAdmin
                                          ? 'Reenfileirar evento FAILED para PENDING'
                                          : 'Reenfileiramento restrito ao perfil ADMIN'
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                                    >
                                      <RotateCw
                                        className={`h-3.5 w-3.5 ${
                                          requeueingId === ev.id ? 'animate-spin' : ''
                                        }`}
                                      />
                                      <span>
                                        {requeueingId === ev.id
                                          ? 'Reenfileirando...'
                                          : 'Reenfileirar'}
                                      </span>
                                    </button>
                                  ) : (
                                    <span className="font-mono text-[11px] text-slate-500">
                                      —
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {outboxData && (
                      <PaginationControls
                        page={outboxData.page}
                        size={outboxData.size}
                        totalElements={outboxData.totalElements}
                        totalPages={outboxData.totalPages}
                        isLoading={outboxLoading}
                        onPageChange={(nextPage) => setOutboxPage(nextPage)}
                        onSizeChange={(nextSize) => {
                          setOutboxSize(nextSize);
                          setOutboxPage(0);
                        }}
                      />
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
