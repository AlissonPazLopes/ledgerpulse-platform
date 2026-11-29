import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, RotateCcw, X } from 'lucide-react';
import {
  formatCurrencyFromCents,
  parseBrlInputToCents,
  parseSupportedCurrency,
} from '../lib/currency';
import { generateCorrelationId } from '../lib/httpClient';
import { ApiError } from '../lib/httpClient';
import { paymentsService, type CreateRefundResult } from '../services/paymentsService';
import type { Payment, ProblemDetail, RefundResponse } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface RefundPaymentModalProps {
  payment: Payment | null;
  existingRefunds: RefundResponse[];
  isOpen: boolean;
  onClose: () => void;
  onRefundCreated: (result: CreateRefundResult) => void;
}

type RefundMode = 'FULL' | 'PARTIAL';

interface FormErrors {
  amount?: string;
  reason?: string;
  idempotencyKey?: string;
}

const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 255;

export function RefundPaymentModal({
  payment,
  existingRefunds,
  isOpen,
  onClose,
  onRefundCreated,
}: RefundPaymentModalProps) {
  const [mode, setMode] = useState<RefundMode>('FULL');
  const [amountInput, setAmountInput] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateCorrelationId());

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [replayNotice, setReplayNotice] = useState<CreateRefundResult | null>(null);

  const totalRefundedSoFar = useMemo(() => {
    if (existingRefunds.length > 0) {
      return existingRefunds[0].totalRefundedCents;
    }
    return 0;
  }, [existingRefunds]);

  const remainingRefundableCents = useMemo(() => {
    if (!payment) return 0;
    if (existingRefunds.length > 0) {
      return existingRefunds[0].remainingRefundableCents;
    }
    return Math.max(0, payment.amountCents - totalRefundedSoFar);
  }, [payment, existingRefunds, totalRefundedSoFar]);

  useEffect(() => {
    if (!isOpen || !payment) {
      return;
    }

    setMode('FULL');
    setAmountInput('');
    setReason('');
    setIdempotencyKey(generateCorrelationId());
    setFormErrors({});
    setProblem(null);
    setReplayNotice(null);
  }, [isOpen, payment]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !payment) {
    return null;
  }

  const currency = parseSupportedCurrency(payment.currency);
  const parsedPartialCents = mode === 'PARTIAL' ? parseBrlInputToCents(amountInput) : null;
  const effectiveRefundCents =
    mode === 'FULL' ? remainingRefundableCents : (parsedPartialCents ?? 0);

  const validate = (): FormErrors => {
    const errors: FormErrors = {};

    if (mode === 'PARTIAL') {
      if (parsedPartialCents === null || parsedPartialCents <= 0) {
        errors.amount = 'Informe um valor de estorno parcial maior que R$ 0,00.';
      } else if (parsedPartialCents > remainingRefundableCents) {
        errors.amount = `O valor excede o saldo estornável (${formatCurrencyFromCents(
          remainingRefundableCents,
          currency,
        )}).`;
      }
    } else if (remainingRefundableCents <= 0) {
      errors.amount = 'Não há saldo disponível para estorno neste pagamento.';
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length < MIN_REASON_LENGTH || trimmedReason.length > MAX_REASON_LENGTH) {
      errors.reason = `O motivo deve ter entre ${MIN_REASON_LENGTH} e ${MAX_REASON_LENGTH} caracteres.`;
    }

    if (!idempotencyKey.trim() || idempotencyKey.trim().length > 128) {
      errors.idempotencyKey = 'Idempotency-Key deve ter entre 1 e 128 caracteres.';
    }

    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(null);
    setReplayNotice(null);

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      return;
    }

    setFormErrors({});
    setIsSubmitting(true);

    try {
      const result = await paymentsService.createRefund(
        payment.id,
        {
          amountCents: mode === 'FULL' ? null : parsedPartialCents,
          reason: reason.trim(),
        },
        idempotencyKey.trim(),
      );

      if (result.idempotentReplay) {
        setReplayNotice(result);
      }
      onRefundCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: FormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'amountCents') mapped.amount = err.message;
            if (err.field === 'reason') mapped.reason = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao registrar estorno',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/payments/{id}/refunds.',
          instance: `/api/v1/payments/${payment.id}/refunds`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Estornar pagamento"
    >
      <button
        type="button"
        aria-label="Fechar modal"
        onClick={onClose}
        disabled={isSubmitting}
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm"
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
              <RotateCcw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Estornar Pagamento</h2>
              <p className="font-mono text-xs text-slate-400">paymentId: {payment.id}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de estorno"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6">
          {problem && <ProblemDetailAlert problem={problem} />}

          {replayNotice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-sky-500/45 bg-sky-500/15 px-4 py-3 text-xs text-sky-100"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-300" />
              <span>
                <strong>X-Idempotent-Replay: true</strong> — estorno já processado anteriormente
                com esta <code>Idempotency-Key</code>.
              </span>
            </div>
          )}

          {/* Summary */}
          <dl className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-950/75 p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-slate-400">Valor Original</dt>
              <dd className="mt-0.5 font-mono font-bold text-white">
                {formatCurrencyFromCents(payment.amountCents, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Já Estornado</dt>
              <dd className="mt-0.5 font-mono font-semibold text-violet-300">
                {formatCurrencyFromCents(totalRefundedSoFar, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Saldo Estornável</dt>
              <dd className="mt-0.5 font-mono font-bold text-emerald-300">
                {formatCurrencyFromCents(remainingRefundableCents, currency)}
              </dd>
            </div>
          </dl>

          {/* Refund Mode Selector */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-300">Modalidade do Estorno</legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setMode('FULL');
                  setFormErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-pressed={mode === 'FULL'}
                className={[
                  'rounded-xl border p-3 text-left text-xs transition-colors',
                  mode === 'FULL'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <p className="font-semibold">Estorno Integral</p>
                <p className="mt-0.5 font-mono text-[11px] text-emerald-300">
                  {formatCurrencyFromCents(remainingRefundableCents, currency)}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('PARTIAL');
                  setFormErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-pressed={mode === 'PARTIAL'}
                className={[
                  'rounded-xl border p-3 text-left text-xs transition-colors',
                  mode === 'PARTIAL'
                    ? 'border-violet-500/60 bg-violet-500/15 text-violet-100'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <p className="font-semibold">Estorno Parcial</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Reversão proporcional dos splits
                </p>
              </button>
            </div>
          </fieldset>

          {mode === 'PARTIAL' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="refund-amount-input"
                  className="text-xs font-medium text-slate-300"
                >
                  Valor do Estorno Parcial (BRL)
                </label>
                <span className="font-mono text-[11px] text-violet-300">
                  {parsedPartialCents !== null ? `${parsedPartialCents} cents` : 'Valor inválido'}
                </span>
              </div>
              <input
                id="refund-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (formErrors.amount) {
                    setFormErrors((prev) => ({ ...prev, amount: undefined }));
                  }
                }}
                placeholder="50,00"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm font-bold text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
              />
              {formErrors.amount && (
                <p className="mt-1 text-xs text-rose-400">{formErrors.amount}</p>
              )}
            </div>
          )}

          {mode === 'FULL' && formErrors.amount && (
            <p className="text-xs text-rose-400">{formErrors.amount}</p>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="refund-reason" className="text-xs font-medium text-slate-300">
                Motivo do Estorno (3 a 255 caracteres)
              </label>
              <span className="font-mono text-[11px] text-slate-400">
                {reason.trim().length} / {MAX_REASON_LENGTH}
              </span>
            </div>
            <textarea
              id="refund-reason"
              rows={2}
              maxLength={MAX_REASON_LENGTH}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (formErrors.reason) {
                  setFormErrors((prev) => ({ ...prev, reason: undefined }));
                }
              }}
              placeholder="Ex.: Estorno parcial solicitado pelo comprador"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
            />
            {formErrors.reason && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.reason}</p>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="refund-idempotency-key"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                <span>Idempotency-Key</span>
              </label>
              <button
                type="button"
                onClick={() => setIdempotencyKey(generateCorrelationId())}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Nova Chave</span>
              </button>
            </div>
            <input
              id="refund-idempotency-key"
              type="text"
              value={idempotencyKey}
              onChange={(e) => {
                setIdempotencyKey(e.target.value);
                if (formErrors.idempotencyKey) {
                  setFormErrors((prev) => ({ ...prev, idempotencyKey: undefined }));
                }
              }}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs text-emerald-200 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.idempotencyKey && (
              <p className="text-xs text-rose-400">{formErrors.idempotencyKey}</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 px-4 py-3 text-xs text-slate-300">
            Lançamentos compensatórios imutáveis (<code>PAYMENT_REFUND</code>) serão gerados para{' '}
            <strong className="font-mono text-white">
              {formatCurrencyFromCents(effectiveRefundCents, currency)}
            </strong>
            .
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-400 disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Processando estorno...' : 'Confirmar Estorno'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
