import React, { useState } from 'react';
import { Fingerprint, Lock, Trash2, X } from 'lucide-react';
import type { BetSlipItem, CurrencyCode, OddsFormat } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatMoney, formatOdds } from '../utils/odds';

interface BetSlipProps {
  items: BetSlipItem[];
  oddsFormat: OddsFormat;
  currency?: CurrencyCode;
  balance: number;
  isSignedIn: boolean;
  biometricEnabled: boolean;
  placing: boolean;
  onRemoveItem: (selectionId: string) => void;
  onClearAll: () => void;
  onPlaceBet: (mode: 'single' | 'parlay', stake: number) => Promise<void>;
  onRequireSignIn: () => void;
  t: TranslationBundle;
}

export const BetSlip: React.FC<BetSlipProps> = ({
  items,
  oddsFormat,
  currency = 'NGN',
  balance,
  isSignedIn,
  biometricEnabled,
  placing,
  onRemoveItem,
  onClearAll,
  onPlaceBet,
  onRequireSignIn,
  t,
}) => {
  const [mode, setMode] = useState<'single' | 'parlay'>('single');
  const [stakeInput, setStakeInput] = useState<string>('2000');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const numericStake = Math.max(0, Number(stakeInput) || 0);
  const combinedOdds =
    items.length === 0
      ? 1
      : mode === 'parlay'
      ? items.reduce((acc, item) => acc * item.odds, 1)
      : items[0].odds;

  const totalStake =
    mode === 'parlay' ? numericStake : numericStake * items.length;

  const potentialPayout =
    items.length === 0
      ? 0
      : mode === 'parlay'
      ? numericStake * combinedOdds
      : items.reduce((sum, item) => sum + numericStake * item.odds, 0);

  const handleConfirm = async (): Promise<void> => {
    setErrorMsg(null);
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (numericStake < 100) {
      setErrorMsg('Minimum stake is ₦100.00.');
      return;
    }
    if (totalStake > balance) {
      setErrorMsg('Insufficient balance. Deposit funds in Wallet.');
      return;
    }
    try {
      await onPlaceBet(mode === 'parlay' && items.length > 1 ? 'parlay' : 'single', numericStake);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to place wager.');
    }
  };

  return (
    <aside className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl flex flex-col">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {t.betSlip}
          </h2>
          {items.length > 0 && (
            <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
              {items.length}
            </span>
          )}
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      {items.length > 1 && (
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-[#0B101B] rounded-lg">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'single'
                  ? 'bg-white dark:bg-[#192235] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.single}
            </button>
            <button
              type="button"
              onClick={() => setMode('parlay')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'parlay'
                  ? 'bg-white dark:bg-[#192235] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.parlay} ({formatOdds(items.reduce((a, i) => a * i.odds, 1), oddsFormat)})
            </button>
          </div>
        </div>
      )}

      {/* Selections */}
      <div className="p-4 space-y-3 flex-1">
        {items.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-[220px] mx-auto">
              {t.emptySlip}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.selectionId}
                className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.selectionLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.marketName}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatOdds(item.odds, oddsFormat)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.selectionId)}
                      aria-label={`Remove ${item.selectionLabel}`}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {item.matchTitle}
                </div>
              </div>
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-slate-800/80">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <label htmlFor="slip-stake-input">{t.stake} (NGN)</label>
                <span className="font-mono tabular-nums">
                  Bal: {formatMoney(balance, currency)}
                </span>
              </div>
              <input
                id="slip-stake-input"
                type="number"
                min={100}
                max={10000000}
                value={stakeInput}
                onChange={(e) => setStakeInput(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[500, 2000, 5000, 25000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setStakeInput(String(preset))}
                    className="py-1.5 text-xs font-mono font-medium rounded-md bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/60 transition-colors"
                  >
                    ₦{preset >= 1000 ? `${preset / 1000}k` : preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Total Risk</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(totalStake, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                <span>{t.potentialPayout}</span>
                <span className="font-mono text-sm tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatMoney(potentialPayout, currency)}
                </span>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-500 font-medium">{errorMsg}</p>
            )}

            <button
              type="button"
              disabled={placing}
              onClick={() => void handleConfirm()}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {!isSignedIn ? (
                <>
                  <Lock className="w-4 h-4" />
                  {t.signInToBet}
                </>
              ) : biometricEnabled ? (
                <>
                  <Fingerprint className="w-4 h-4" />
                  {placing ? 'Verifying...' : t.biometricConfirm}
                </>
              ) : placing ? (
                'Submitting...'
              ) : (
                t.placeBet
              )}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
