import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, CreditCard, KeyRound, RefreshCw, X } from 'lucide-react';
import { formatCurrencyFromCents, parseSupportedCurrency } from '../lib/currency';
import { PAYMENT_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { truncateId } from '../lib/formatters';
import { ApiError, generateCorrelationId } from '../lib/httpClient';
import {
  paymentLinksService,
  type CheckoutPaymentLinkResult,
} from '../services/paymentLinksService';
import type { PaymentLink, PaymentMethod, ProblemDetail } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface PaymentLinkCheckoutModalProps {
  link: PaymentLink | null;
  isOpen: boolean;
  onClose: () => void;
  onCheckoutSuccess: (result: CheckoutPaymentLinkResult) => void;
}

interface FormErrors {
  payerId?: string;
  paymentMethod?: string;
  idempotencyKey?: string;
}

export function PaymentLinkCheckoutModal({
  link,
  isOpen,
  onClose,
  onCheckoutSuccess,
}: PaymentLinkCheckoutModalProps) {
  const [payerId, setPayerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PIX');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateCorrelationId());

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutResult, setCheckoutResult] = useState<CheckoutPaymentLinkResult | null>(null);

  useEffect(() => {
    if (!isOpen || !link) {
      return;
    }

    setPayerId('');
    setPaymentMethod(link.allowedMethods[0] ?? 'PIX');
    setIdempotencyKey(generateCorrelationId());
    setFormErrors({});
    setProblem(null);
    setCheckoutResult(null);
  }, [isOpen, link]);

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

  if (!isOpen || !link) {
    return null;
  }

  const currency = parseSupportedCurrency(link.currency);

  const validate = (): FormErrors => {
    const errors: FormErrors = {};
    const trimmedPayer = payerId.trim();

    if (!trimmedPayer || trimmedPayer.length > 120) {
      errors.payerId = 'Informe um Payer ID entre 1 e 120 caracteres.';
    }

    if (!link.allowedMethods.includes(paymentMethod)) {
      errors.paymentMethod = 'Selecione um método permitido por este link.';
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

    setFormErrors({});
    setIsSubmitting(true);

    try {
      const result = await paymentLinksService.checkoutPaymentLink(
        link.code,
        {
          payerId: payerId.trim(),
          paymentMethod,
        },
        idempotencyKey.trim(),
      );
      setCheckoutResult(result);
      onCheckoutSuccess(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: FormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'payerId') mapped.payerId = err.message;
            if (err.field === 'paymentMethod') mapped.paymentMethod = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro no checkout do Payment Link',
          status: 500,
          detail: `Falha inesperada ao processar checkout para ${link.code}.`,
          instance: `/api/v1/payment-links/${link.code}/checkout`,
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
      aria-labelledby="payment-link-checkout-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h3 id="payment-link-checkout-title" className="text-base font-semibold text-white">
                Checkout do Payment Link
              </h3>
              <p className="font-mono text-xs text-slate-400">
                {link.title} · <code className="text-emerald-300">{link.code}</code>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de checkout do link"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Link Summary */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Valor Fixo</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
              {formatCurrencyFromCents(link.amountCents, currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Usos do Link</p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-slate-200">
              {link.currentUses} / {link.maxUses ?? '∞'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {problem && <ProblemDetailAlert problem={problem} />}

          <div>
            <label
              htmlFor="checkout-link-payer-id"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Payer ID (`payerId`)
            </label>
            <input
              id="checkout-link-payer-id"
              type="text"
              value={payerId}
              onChange={(e) => setPayerId(e.target.value)}
              placeholder="ex: customer-link-001"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.payerId && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.payerId}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="checkout-link-method"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Método de Pagamento Permitido
            </label>
            <select
              id="checkout-link-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {link.allowedMethods.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
            {formErrors.paymentMethod && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.paymentMethod}</p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="checkout-link-idempotency-key"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                <span>Idempotency-Key</span>
              </label>
              <button
                type="button"
                onClick={() => setIdempotencyKey(generateCorrelationId())}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 hover:text-emerald-200"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Gerar nova</span>
              </button>
            </div>
            <input
              id="checkout-link-idempotency-key"
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.idempotencyKey && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.idempotencyKey}</p>
            )}
          </div>

          {checkoutResult && (
            <div
              role="status"
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="font-semibold text-emerald-200">
                    Pagamento {truncateId(checkoutResult.payment.id)} processado
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      PAYMENT_STATUS_BADGE_MAP[checkoutResult.payment.status].badgeClass
                    }`}
                  >
                    {checkoutResult.payment.status}
                  </span>
                  {checkoutResult.idempotentReplay && (
                    <span className="rounded-md border border-sky-500/40 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-200">
                      X-Idempotent-Replay: true
                    </span>
                  )}
                </div>
              </div>

              <dl className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] text-emerald-100/90">
                <div>
                  <dt className="text-emerald-300/70">Valor Cobrado</dt>
                  <dd className="font-bold text-white">
                    {formatCurrencyFromCents(
                      checkoutResult.payment.amountCents,
                      parseSupportedCurrency(checkoutResult.payment.currency),
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-emerald-300/70">Líquido Merchant</dt>
                  <dd className="font-bold text-emerald-300">
                    {formatCurrencyFromCents(
                      checkoutResult.payment.netMerchantCents,
                      parseSupportedCurrency(checkoutResult.payment.currency),
                    )}
                  </dd>
                </div>
                {checkoutResult.payment.ledgerTransactionId && (
                  <div className="col-span-2">
                    <dt className="text-emerald-300/70">Ledger Transaction</dt>
                    <dd>{truncateId(checkoutResult.payment.ledgerTransactionId)}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
            >
              {checkoutResult ? 'Fechar' : 'Cancelar'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Processando...' : 'Pagar via Link'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
