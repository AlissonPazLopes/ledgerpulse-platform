import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { formatCurrencyFromCents, parseBrlInputToCents } from '../lib/currency';
import { isValidUuid } from '../lib/formatters';
import { ApiError, generateCorrelationId } from '../lib/httpClient';
import { disputesService, type CreateDisputeResult } from '../services/disputesService';
import type { DisputeReasonCode, ProblemDetail } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface OpenDisputeModalProps {
  isOpen: boolean;
  initialPaymentId?: string | null;
  initialAmountCents?: number | null;
  onClose: () => void;
  onDisputeCreated: (result: CreateDisputeResult) => void;
}

interface FormErrors {
  paymentId?: string;
  amount?: string;
  reasonDescription?: string;
  idempotencyKey?: string;
}

const REASON_OPTIONS: Array<{ value: DisputeReasonCode; label: string }> = [
  { value: 'FRAUDULENT', label: 'FRAUDULENT — Compra fraudulenta / não autorizada' },
  { value: 'DUPLICATE', label: 'DUPLICATE — Cobrança em duplicidade' },
  { value: 'PRODUCT_NOT_RECEIVED', label: 'PRODUCT_NOT_RECEIVED — Produto não entregue' },
  { value: 'UNRECOGNIZED', label: 'UNRECOGNIZED — Compra não reconhecida na fatura' },
  { value: 'CREDIT_NOT_PROCESSED', label: 'CREDIT_NOT_PROCESSED — Crédito não processado' },
];

function formatCentsToBrlInput(cents?: number | null): string {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents <= 0) {
    return '';
  }

  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole},${fraction}`;
}

export function OpenDisputeModal({
  isOpen,
  initialPaymentId,
  initialAmountCents,
  onClose,
  onDisputeCreated,
}: OpenDisputeModalProps) {
  const [paymentId, setPaymentId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [reasonCode, setReasonCode] = useState<DisputeReasonCode>('FRAUDULENT');
  const [reasonDescription, setReasonDescription] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateCorrelationId());

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setPaymentId(initialPaymentId ?? '');
    setAmountInput(formatCentsToBrlInput(initialAmountCents));
    setReasonCode('FRAUDULENT');
    setReasonDescription('');
    setIdempotencyKey(generateCorrelationId());
    setFormErrors({});
    setProblem(null);
  }, [isOpen, initialPaymentId, initialAmountCents]);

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

  const parsedAmountCents = useMemo(() => parseBrlInputToCents(amountInput), [amountInput]);

  if (!isOpen) {
    return null;
  }

  const validate = (): FormErrors => {
    const errors: FormErrors = {};

    if (!isValidUuid(paymentId)) {
      errors.paymentId = 'Informe um Payment ID (UUID) válido.';
    }

    if (parsedAmountCents === null || parsedAmountCents <= 0) {
      errors.amount = 'Informe um valor contestado maior que R$ 0,00.';
    }

    if (reasonDescription.trim().length > 255) {
      errors.reasonDescription = 'A descrição do motivo deve ter no máximo 255 caracteres.';
    }

    if (!idempotencyKey.trim() || idempotencyKey.trim().length > 128) {
      errors.idempotencyKey = 'Idempotency-Key deve ter entre 1 e 128 caracteres.';
    }

    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(null);

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      return;
    }

    if (parsedAmountCents === null) {
      return;
    }

    setFormErrors({});
    setIsSubmitting(true);

    try {
      const result = await disputesService.createDispute(
        {
          paymentId: paymentId.trim(),
          amountCents: parsedAmountCents,
          reasonCode,
          reasonDescription: reasonDescription.trim() ? reasonDescription.trim() : null,
        },
        idempotencyKey.trim(),
      );
      onDisputeCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: FormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'paymentId') mapped.paymentId = err.message;
            if (err.field === 'amountCents') mapped.amount = err.message;
            if (err.field === 'reasonDescription') mapped.reasonDescription = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao abrir disputa',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/disputes.',
          instance: '/api/v1/disputes',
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
      aria-labelledby="open-dispute-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 id="open-dispute-modal-title" className="text-base font-semibold text-white">
                Abrir Disputa / Chargeback
              </h3>
              <p className="text-xs text-slate-400">
                Retenção contábil imediata (<code className="text-rose-300">DISPUTE_HOLD</code>) e
                evento Outbox <code className="text-amber-300">dispute.opened</code>.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de abertura de disputa"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {problem && <ProblemDetailAlert problem={problem} />}

          <div>
            <label
              htmlFor="dispute-payment-id"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Payment ID (`UUID`)
            </label>
            <input
              id="dispute-payment-id"
              type="text"
              value={paymentId}
              onChange={(e) => setPaymentId(e.target.value)}
              placeholder="ex: 4d12a7e0-9f12-4321-81a2-990123456789"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            {formErrors.paymentId && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.paymentId}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="dispute-amount-input"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Valor Contestado (BRL)
              </label>
              <input
                id="dispute-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="ex: 50,00"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              {parsedAmountCents !== null && parsedAmountCents > 0 && (
                <p className="mt-1 font-mono text-[11px] text-amber-300">
                  Hold contábil: {formatCurrencyFromCents(parsedAmountCents, 'BRL')} (
                  {parsedAmountCents} centavos)
                </p>
              )}
              {formErrors.amount && (
                <p className="mt-1 text-xs text-rose-400">{formErrors.amount}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="dispute-reason-code"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Motivo (`reasonCode`)
              </label>
              <select
                id="dispute-reason-code"
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value as DisputeReasonCode)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                {REASON_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="dispute-reason-description"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Descrição da Contestação (opcional, máx. 255 caracteres)
            </label>
            <textarea
              id="dispute-reason-description"
              rows={2}
              value={reasonDescription}
              onChange={(e) => setReasonDescription(e.target.value)}
              placeholder="ex: Portador contestou compra via aplicativo do emissor"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            {formErrors.reasonDescription && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.reasonDescription}</p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="dispute-idempotency-key"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                <span>Idempotency-Key</span>
              </label>
              <button
                type="button"
                onClick={() => setIdempotencyKey(generateCorrelationId())}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Gerar nova</span>
              </button>
            </div>
            <input
              id="dispute-idempotency-key"
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            />
            {formErrors.idempotencyKey && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.idempotencyKey}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Registrando...' : 'Abrir Disputa'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
