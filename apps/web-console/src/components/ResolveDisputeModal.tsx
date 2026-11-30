import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Gavel, ShieldAlert, X } from 'lucide-react';
import { formatCurrencyFromCents, parseSupportedCurrency } from '../lib/currency';
import { truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import { disputesService } from '../services/disputesService';
import type { Dispute, DisputeOutcome, ProblemDetail } from '../types/api';
import { ProblemDetailAlert } from './ProblemDetailAlert';

interface ResolveDisputeModalProps {
  dispute: Dispute | null;
  isOpen: boolean;
  onClose: () => void;
  onDisputeResolved: (resolved: Dispute) => void;
}

const DISPUTE_FEE_CENTS = 1500;

export function ResolveDisputeModal({
  dispute,
  isOpen,
  onClose,
  onDisputeResolved,
}: ResolveDisputeModalProps) {
  const [outcome, setOutcome] = useState<DisputeOutcome>('WON');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [applyDisputeFee, setApplyDisputeFee] = useState(false);

  const [notesError, setNotesError] = useState<string | null>(null);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !dispute) {
      return;
    }

    setOutcome('WON');
    setResolutionNotes('');
    setApplyDisputeFee(false);
    setNotesError(null);
    setProblem(null);
  }, [isOpen, dispute]);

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

  if (!isOpen || !dispute) {
    return null;
  }

  const currency = parseSupportedCurrency(dispute.currency);
  const effectiveFeeCents = outcome === 'LOST' && applyDisputeFee ? DISPUTE_FEE_CENTS : 0;

  const handleOutcomeChange = (nextOutcome: DisputeOutcome) => {
    setOutcome(nextOutcome);
    if (nextOutcome === 'WON') {
      setApplyDisputeFee(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(null);
    setNotesError(null);

    const trimmedNotes = resolutionNotes.trim();
    if (trimmedNotes.length < 3 || trimmedNotes.length > 500) {
      setNotesError('As notas de resolução devem ter entre 3 e 500 caracteres.');
      return;
    }

    setIsSubmitting(true);

    try {
      const resolved = await disputesService.resolveDispute(dispute.id, {
        outcome,
        resolutionNotes: trimmedNotes,
        applyDisputeFee: outcome === 'LOST' ? applyDisputeFee : false,
      });
      onDisputeResolved(resolved);
    } catch (error) {
      if (error instanceof ApiError) {
        setProblem(error.problem);

        const fieldErr = error.problem.errors?.find((err) => err.field === 'resolutionNotes');
        if (fieldErr) {
          setNotesError(fieldErr.message);
        }
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao resolver disputa',
          status: 500,
          detail: 'Falha inesperada ao enviar resolução de disputa.',
          instance: `/api/v1/disputes/${dispute.id}/resolve`,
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
      aria-labelledby="resolve-dispute-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="relative z-10 max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
              <Gavel className="h-5 w-5" />
            </div>
            <div>
              <h3 id="resolve-dispute-modal-title" className="text-base font-semibold text-white">
                Resolver Disputa
              </h3>
              <p className="font-mono text-xs text-slate-400">
                Disputa {truncateId(dispute.id)} · Payment {truncateId(dispute.paymentId)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de resolução de disputa"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dispute context */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Valor em Hold</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-white">
              {formatCurrencyFromCents(dispute.amountCents, currency)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Motivo</p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-amber-300">
              {dispute.reasonCode}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {problem && <ProblemDetailAlert problem={problem} />}

          {/* Outcome Selection */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-300">
              Decisão Final (`outcome`)
            </span>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Resultado da disputa">
              <button
                type="button"
                role="radio"
                aria-checked={outcome === 'WON'}
                onClick={() => handleOutcomeChange('WON')}
                className={[
                  'rounded-xl border p-3.5 text-left transition-colors',
                  outcome === 'WON'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <div className="flex items-center gap-2 font-mono text-xs font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>WON (Ganha)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Lança <code className="text-emerald-300">DISPUTE_RELEASE</code> e libera o hold ao
                  merchant.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={outcome === 'LOST'}
                onClick={() => handleOutcomeChange('LOST')}
                className={[
                  'rounded-xl border p-3.5 text-left transition-colors',
                  outcome === 'LOST'
                    ? 'border-rose-500/60 bg-rose-500/15 text-rose-100'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700',
                ].join(' ')}
              >
                <div className="flex items-center gap-2 font-mono text-xs font-bold">
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                  <span>LOST (Perdida)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Confirma chargeback com perda ao emissor e tarifa opcional.
                </p>
              </button>
            </div>
          </div>

          {outcome === 'LOST' && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={applyDisputeFee}
                  onChange={(e) => setApplyDisputeFee(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500 focus:ring-amber-500"
                />
                <span>
                  <span className="font-semibold text-amber-100">
                    Cobrar tarifa administrativa de disputa (
                    {formatCurrencyFromCents(DISPUTE_FEE_CENTS, 'BRL')})
                  </span>
                  <span className="mt-0.5 block text-[11px] text-amber-200/80">
                    Debita {formatCurrencyFromCents(DISPUTE_FEE_CENTS, 'BRL')} ({DISPUTE_FEE_CENTS}{' '}
                    centavos) via lançamento contábil <code className="font-mono">DISPUTE_FEE</code>{' '}
                    da conta do merchant.
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* Notes */}
          <div>
            <label
              htmlFor="resolve-dispute-notes"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Justificativa / Notas de Resolução (`resolutionNotes`, 3–500 caracteres)
            </label>
            <textarea
              id="resolve-dispute-notes"
              rows={3}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder={
                outcome === 'WON'
                  ? 'ex: Comprovante de entrega assinado validado junto ao emissor'
                  : 'ex: Evidência de entrega não apresentada dentro do prazo SLA'
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {notesError && <p className="mt-1 text-xs text-rose-400">{notesError}</p>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-[11px] text-slate-300">
            Tarifa prevista no Ledger:{' '}
            <strong className="font-mono text-amber-300">
              {formatCurrencyFromCents(effectiveFeeCents, currency)}
            </strong>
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
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                outcome === 'WON'
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'bg-rose-500 text-white hover:bg-rose-400'
              }`}
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>
                {isSubmitting
                  ? 'Processando...'
                  : outcome === 'WON'
                    ? 'Confirmar Vitória (WON)'
                    : 'Confirmar Perda (LOST)'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
