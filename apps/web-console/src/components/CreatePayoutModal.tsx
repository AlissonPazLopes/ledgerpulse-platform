import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowDownToLine, CheckCircle2, KeyRound, RefreshCw, X } from 'lucide-react';
import {
  formatCurrencyFromCents,
  parseBrlInputToCents,
  parseSupportedCurrency,
} from '../lib/currency';
import { ACCOUNT_TYPE_BADGE_MAP } from '../lib/domainBadges';
import { ApiError, generateCorrelationId } from '../lib/httpClient';
import { payoutsService, type CreatePayoutResult } from '../services/payoutsService';
import type { Account, PayoutMethod, ProblemDetail } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface CreatePayoutModalProps {
  account: Account | null;
  isOpen: boolean;
  onClose: () => void;
  onPayoutCreated: (result: CreatePayoutResult) => void;
}

interface FormErrors {
  amount?: string;
  destinationKey?: string;
  description?: string;
  idempotencyKey?: string;
}

const TED_FEE_CENTS = 150;
const PIX_FEE_CENTS = 0;

export function CreatePayoutModal({
  account,
  isOpen,
  onClose,
  onPayoutCreated,
}: CreatePayoutModalProps) {
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('PIX');
  const [amountInput, setAmountInput] = useState('');
  const [destinationKey, setDestinationKey] = useState('');
  const [description, setDescription] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateCorrelationId());

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [replayNotice, setReplayNotice] = useState<CreatePayoutResult | null>(null);

  useEffect(() => {
    if (!isOpen || !account) {
      return;
    }

    setPayoutMethod('PIX');
    setAmountInput('');
    setDestinationKey('');
    setDescription('');
    setIdempotencyKey(generateCorrelationId());
    setFormErrors({});
    setProblem(null);
    setReplayNotice(null);
  }, [isOpen, account]);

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

  const grossCents = useMemo(() => parseBrlInputToCents(amountInput), [amountInput]);
  const feeCents = payoutMethod === 'BANK_TRANSFER' ? TED_FEE_CENTS : PIX_FEE_CENTS;
  const validGrossCents = grossCents !== null && grossCents > 0 ? grossCents : 0;
  const netPayoutCents = validGrossCents - feeCents;
  const balanceAfterCents = (account?.availableBalanceCents ?? 0) - validGrossCents;

  if (!isOpen || !account) {
    return null;
  }

  const currency = parseSupportedCurrency(account.currency);
  const isEligibleAccount =
    account.status === 'ACTIVE' &&
    (account.accountType === 'MERCHANT' || account.accountType === 'RECIPIENT');

  const validate = (): FormErrors => {
    const errors: FormErrors = {};

    if (grossCents === null || grossCents <= 0) {
      errors.amount = 'Informe um valor de saque maior que R$ 0,00.';
    } else if (payoutMethod === 'BANK_TRANSFER' && grossCents <= TED_FEE_CENTS) {
      errors.amount =
        'Para transferência bancária (TED), o valor do saque deve ser maior que R$ 1,50 (150 centavos).';
    } else if (grossCents > account.availableBalanceCents) {
      errors.amount = `Saldo disponível insuficiente (${formatCurrencyFromCents(
        account.availableBalanceCents,
        currency,
      )}).`;
    }

    const trimmedDest = destinationKey.trim();
    if (trimmedDest.length < 3 || trimmedDest.length > 160) {
      errors.destinationKey = 'A chave de destino deve ter entre 3 e 160 caracteres.';
    }

    if (description.trim().length > 255) {
      errors.description = 'A descrição deve ter no máximo 255 caracteres.';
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

    if (!isEligibleAccount) {
      return;
    }

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      return;
    }

    if (grossCents === null) {
      return;
    }

    setFormErrors({});
    setIsSubmitting(true);

    try {
      const result = await payoutsService.createPayout(
        {
          accountId: account.id,
          amountCents: grossCents,
          currency: 'BRL',
          payoutMethod,
          destinationKey: destinationKey.trim(),
          description: description.trim() ? description.trim() : null,
        },
        idempotencyKey.trim(),
      );

      if (result.idempotentReplay) {
        setReplayNotice(result);
      }
      onPayoutCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: FormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'amountCents') mapped.amount = err.message;
            if (err.field === 'destinationKey') mapped.destinationKey = err.message;
            if (err.field === 'description') mapped.description = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao executar saque',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/payouts.',
          instance: '/api/v1/payouts',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const typeBadge = ACCOUNT_TYPE_BADGE_MAP[account.accountType];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Solicitar saque (Payout)"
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
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ArrowDownToLine className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Solicitar Saque (Payout)
              </h2>
              <p className="text-xs text-slate-400">POST /api/v1/payouts · MERCHANT_PAYOUT</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar janela de saque"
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
                <strong>X-Idempotent-Replay: true</strong> — saque já liquidado com esta chave.
              </span>
            </div>
          )}

          {/* Account Info */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-white">{account.holderName}</p>
                <p className="font-mono text-[11px] text-slate-400">{account.id}</p>
              </div>
              <span
                className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${typeBadge.badgeClass}`}
              >
                {typeBadge.label}
              </span>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-3">
              <span className="text-slate-400">Saldo Disponível</span>
              <span className="font-mono text-base font-bold text-emerald-300">
                {formatCurrencyFromCents(account.availableBalanceCents, currency)}
              </span>
            </div>
          </div>

          {!isEligibleAccount && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200"
            >
              Saques são permitidos apenas em contas <code>ACTIVE</code> do tipo{' '}
              <code>MERCHANT</code> ou <code>RECIPIENT</code>.
            </div>
          )}

          {/* Payout Method */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-300">Método de Liquidação</legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setPayoutMethod('PIX');
                  setFormErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-pressed={payoutMethod === 'PIX'}
                className={[
                  'rounded-xl border p-3 text-left text-xs transition-colors',
                  payoutMethod === 'PIX'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <p className="font-mono font-semibold">PIX</p>
                <p className="mt-0.5 text-[11px] text-emerald-300">
                  Tarifa {formatCurrencyFromCents(PIX_FEE_CENTS, currency)} · Liquidação imediata
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPayoutMethod('BANK_TRANSFER');
                  setFormErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-pressed={payoutMethod === 'BANK_TRANSFER'}
                className={[
                  'rounded-xl border p-3 text-left text-xs transition-colors',
                  payoutMethod === 'BANK_TRANSFER'
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <p className="font-mono font-semibold">BANK_TRANSFER (TED)</p>
                <p className="mt-0.5 text-[11px] text-sky-300">
                  Tarifa fixa {formatCurrencyFromCents(TED_FEE_CENTS, currency)} · Mín. &gt; R$ 1,50
                </p>
              </button>
            </div>
          </fieldset>

          {/* Amount */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="payout-amount" className="text-xs font-medium text-slate-300">
                Valor do Saque (BRL)
              </label>
              <span className="font-mono text-[11px] text-emerald-300">
                {grossCents !== null ? `${grossCents} cents` : 'Valor inválido'}
              </span>
            </div>
            <input
              id="payout-amount"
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
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm font-bold text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.amount && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.amount}</p>
            )}
          </div>

          {/* Pure Integer Net Preview */}
          <dl className="grid gap-2 rounded-2xl border border-slate-800 bg-slate-950/75 p-4 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-slate-400">Valor Bruto Debitado</dt>
              <dd className="font-mono font-semibold text-white">
                {formatCurrencyFromCents(validGrossCents, currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-400">Tarifa ({payoutMethod})</dt>
              <dd className="font-mono font-semibold text-amber-300">
                {formatCurrencyFromCents(feeCents, currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-800 pt-2">
              <dt className="font-semibold text-slate-200">Líquido a Transferir</dt>
              <dd
                className={[
                  'font-mono font-bold',
                  netPayoutCents > 0 ? 'text-emerald-300' : 'text-slate-400',
                ].join(' ')}
              >
                {formatCurrencyFromCents(netPayoutCents > 0 ? netPayoutCents : 0, currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-400">Saldo Estimado Pós-Saque</dt>
              <dd
                className={[
                  'font-mono font-semibold',
                  balanceAfterCents < 0 ? 'text-rose-300' : 'text-slate-200',
                ].join(' ')}
              >
                {formatCurrencyFromCents(balanceAfterCents, currency)}
              </dd>
            </div>
          </dl>

          {/* Destination Key */}
          <div>
            <label
              htmlFor="payout-destination-key"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Chave de Destino (`destinationKey`, 3 a 160 chars)
            </label>
            <input
              id="payout-destination-key"
              type="text"
              maxLength={160}
              value={destinationKey}
              onChange={(e) => {
                setDestinationKey(e.target.value);
                if (formErrors.destinationKey) {
                  setFormErrors((prev) => ({ ...prev, destinationKey: undefined }));
                }
              }}
              placeholder={
                payoutMethod === 'PIX'
                  ? 'financeiro@acmestore.com.br'
                  : 'banco:001/ag:1234/cc:56789-0'
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.destinationKey && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.destinationKey}</p>
            )}
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="payout-description"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Descrição (opcional)
            </label>
            <input
              id="payout-description"
              type="text"
              maxLength={255}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (formErrors.description) {
                  setFormErrors((prev) => ({ ...prev, description: undefined }));
                }
              }}
              placeholder="Ex.: Saque diário conta merchant"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {formErrors.description && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.description}</p>
            )}
          </div>

          {/* Idempotency-Key */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="payout-idempotency-key"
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
              id="payout-idempotency-key"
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
              disabled={isSubmitting || !isEligibleAccount}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ArrowDownToLine className="h-4 w-4" />
              <span>{isSubmitting ? 'Processando saque...' : 'Confirmar Saque'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
