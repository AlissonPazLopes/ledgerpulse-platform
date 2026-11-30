import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeftRight, KeyRound, RefreshCw, X } from 'lucide-react';
import {
  formatCurrencyFromCents,
  parseBrlInputToCents,
  parseSupportedCurrency,
} from '../lib/currency';
import { ApiError, generateCorrelationId } from '../lib/httpClient';
import { transfersService, type CreateTransferResult } from '../services/transfersService';
import type { Account, ProblemDetail } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface CreateTransferModalProps {
  accounts: Account[];
  isOpen: boolean;
  onClose: () => void;
  onTransferCreated: (result: CreateTransferResult) => void;
}

interface FormErrors {
  sourceAccountId?: string;
  destinationAccountId?: string;
  amount?: string;
  description?: string;
  idempotencyKey?: string;
}

function isTransferEligibleAccount(account: Account): boolean {
  return (
    account.status === 'ACTIVE' &&
    (account.accountType === 'MERCHANT' || account.accountType === 'RECIPIENT')
  );
}

export function CreateTransferModal({
  accounts,
  isOpen,
  onClose,
  onTransferCreated,
}: CreateTransferModalProps) {
  const eligibleAccounts = useMemo(
    () => accounts.filter(isTransferEligibleAccount),
    [accounts],
  );

  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateCorrelationId());

  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const firstId = eligibleAccounts[0]?.id ?? '';
    const secondId = eligibleAccounts[1]?.id ?? '';

    setSourceAccountId(firstId);
    setDestinationAccountId(secondId);
    setAmountInput('');
    setDescription('');
    setIdempotencyKey(generateCorrelationId());
    setFormErrors({});
    setProblem(null);
  }, [isOpen, eligibleAccounts]);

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

  const sourceAccount = useMemo(
    () => eligibleAccounts.find((acc) => acc.id === sourceAccountId) ?? null,
    [eligibleAccounts, sourceAccountId],
  );

  const parsedAmountCents = useMemo(() => parseBrlInputToCents(amountInput), [amountInput]);

  if (!isOpen) {
    return null;
  }

  const validAmountCents =
    parsedAmountCents !== null && parsedAmountCents > 0 ? parsedAmountCents : 0;
  const sourceCurrency = parseSupportedCurrency(sourceAccount?.currency);
  const sourceBalanceAfterCents =
    (sourceAccount?.availableBalanceCents ?? 0) - validAmountCents;

  const validate = (): FormErrors => {
    const errors: FormErrors = {};

    if (!sourceAccountId) {
      errors.sourceAccountId = 'Selecione a conta de origem.';
    }

    if (!destinationAccountId) {
      errors.destinationAccountId = 'Selecione a conta de destino.';
    } else if (sourceAccountId && destinationAccountId === sourceAccountId) {
      errors.destinationAccountId = 'A conta de destino deve ser diferente da conta de origem.';
    }

    if (parsedAmountCents === null || parsedAmountCents <= 0) {
      errors.amount = 'Informe um valor de transferência maior que R$ 0,00.';
    } else if (
      sourceAccount &&
      parsedAmountCents > sourceAccount.availableBalanceCents
    ) {
      errors.amount = `Saldo disponível insuficiente na origem (${formatCurrencyFromCents(
        sourceAccount.availableBalanceCents,
        sourceCurrency,
      )}).`;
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
      const result = await transfersService.createTransfer(
        {
          sourceAccountId,
          destinationAccountId,
          amountCents: parsedAmountCents,
          currency: 'BRL',
          description: description.trim() ? description.trim() : null,
        },
        idempotencyKey.trim(),
      );
      onTransferCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        if (error.problem.errors && error.problem.errors.length > 0) {
          const mapped: FormErrors = {};
          for (const err of error.problem.errors) {
            if (err.field === 'sourceAccountId') mapped.sourceAccountId = err.message;
            if (err.field === 'destinationAccountId') mapped.destinationAccountId = err.message;
            if (err.field === 'amountCents') mapped.amount = err.message;
            if (err.field === 'description') mapped.description = err.message;
          }
          setFormErrors(mapped);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao executar transferência interna',
          status: 500,
          detail: 'Falha inesperada ao enviar POST /api/v1/transfers.',
          instance: '/api/v1/transfers',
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
      aria-labelledby="create-transfer-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div>
              <h3 id="create-transfer-modal-title" className="text-base font-semibold text-white">
                Transferência Interna (Partidas Dobradas)
              </h3>
              <p className="text-xs text-slate-400">
                Repasse instantâneo entre contas <code className="text-cyan-300">MERCHANT</code> e{' '}
                <code className="text-sky-300">RECIPIENT</code> ativas.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de transferência interna"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {problem && <ProblemDetailAlert problem={problem} />}

          {eligibleAccounts.length < 2 && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              São necessárias ao menos 2 contas <code className="font-mono">MERCHANT</code> ou{' '}
              <code className="font-mono">RECIPIENT</code> com status{' '}
              <code className="font-mono">ACTIVE</code> para transferir saldos.
            </div>
          )}

          <div>
            <label
              htmlFor="transfer-source-account"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Conta de Origem (`DEBIT`)
            </label>
            <select
              id="transfer-source-account"
              value={sourceAccountId}
              onChange={(e) => setSourceAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">Selecione a conta de origem</option>
              {eligibleAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.holderName} ({acc.accountType}) —{' '}
                  {formatCurrencyFromCents(
                    acc.availableBalanceCents,
                    parseSupportedCurrency(acc.currency),
                  )}
                </option>
              ))}
            </select>
            {formErrors.sourceAccountId && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.sourceAccountId}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="transfer-destination-account"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Conta de Destino (`CREDIT`)
            </label>
            <select
              id="transfer-destination-account"
              value={destinationAccountId}
              onChange={(e) => setDestinationAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">Selecione a conta de destino</option>
              {eligibleAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.holderName} ({acc.accountType}) —{' '}
                  {formatCurrencyFromCents(
                    acc.availableBalanceCents,
                    parseSupportedCurrency(acc.currency),
                  )}
                </option>
              ))}
            </select>
            {formErrors.destinationAccountId && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.destinationAccountId}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="transfer-amount-input"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Valor da Transferência (BRL)
            </label>
            <input
              id="transfer-amount-input"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="ex: 25,00"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            {sourceAccount && parsedAmountCents !== null && parsedAmountCents > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-cyan-300">
                  Valor: {formatCurrencyFromCents(parsedAmountCents, sourceCurrency)} (
                  {parsedAmountCents} centavos)
                </span>
                <span
                  className={`font-mono ${
                    sourceBalanceAfterCents < 0 ? 'text-rose-400' : 'text-slate-400'
                  }`}
                >
                  Saldo origem após: {formatCurrencyFromCents(sourceBalanceAfterCents, sourceCurrency)}
                </span>
              </div>
            )}
            {formErrors.amount && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.amount}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="transfer-description"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Descrição (opcional, máx. 255 caracteres)
            </label>
            <input
              id="transfer-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ex: Repasse interno operacional"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            {formErrors.description && (
              <p className="mt-1 text-xs text-rose-400">{formErrors.description}</p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="transfer-idempotency-key"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
              >
                <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
                <span>Idempotency-Key</span>
              </label>
              <button
                type="button"
                onClick={() => setIdempotencyKey(generateCorrelationId())}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-300 hover:text-cyan-200"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Gerar nova</span>
              </button>
            </div>
            <input
              id="transfer-idempotency-key"
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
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
              disabled={isSubmitting || eligibleAccounts.length < 2}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Transferindo...' : 'Confirmar Transferência'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
