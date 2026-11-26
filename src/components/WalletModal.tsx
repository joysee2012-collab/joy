import React, { useState } from 'react';
import { CreditCard, Fingerprint, Landmark, ShieldCheck, Smartphone, Wallet, X } from 'lucide-react';
import type { CurrencyCode, PaymentMethod, WalletTransaction } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatMoney } from '../utils/odds';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
  balance: number;
  transactions: WalletTransaction[];
  biometricEnabled: boolean;
  isSignedIn: boolean;
  onDeposit: (amount: number, currency: CurrencyCode, method: PaymentMethod) => Promise<void>;
  onWithdraw: (amount: number, currency: CurrencyCode, method: PaymentMethod) => Promise<void>;
  onRequireSignIn: () => void;
  t: TranslationBundle;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  open,
  onClose,
  balance,
  transactions,
  biometricEnabled,
  isSignedIn,
  onDeposit,
  onWithdraw,
  onRequireSignIn,
  t,
}) => {
  const [tab, setTab] = useState<'deposit' | 'withdraw' | 'history'>('deposit');
  const [amountInput, setAmountInput] = useState<string>('10000');
  const [currency, setCurrency] = useState<CurrencyCode>('NGN');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const methods: Array<{ id: PaymentMethod; label: string; sub: string; icon: React.ReactNode }> = [
    { id: 'bank_transfer', label: 'Bank Transfer', sub: 'NIP Instant · ₦0 Fee', icon: <Landmark className="w-4 h-4" /> },
    { id: 'card', label: 'Card (3DS)', sub: 'Verve / Visa / MC', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'apple_pay', label: 'Apple Pay', sub: 'Biometric Express', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'usdc', label: 'USDC Rail', sub: 'Instant FX to NGN', icon: <Wallet className="w-4 h-4" /> },
  ];

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setFeedback(null);
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt < 100 || amt > 50000000) {
      setFeedback({ kind: 'err', text: 'Amount must be between 100 and 50,000,000.' });
      return;
    }
    setBusy(true);
    try {
      if (tab === 'deposit') {
        await onDeposit(amt, currency, method);
        setFeedback({ kind: 'ok', text: `Deposited ${formatMoney(amt, currency)} via ${method.toUpperCase()}.` });
      } else {
        await onWithdraw(amt, currency, method);
        setFeedback({ kind: 'ok', text: `Withdrawal of ${formatMoney(amt, currency)} initiated.` });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Transaction failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.walletTitle}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t.walletTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              Available Balance: {formatMoney(balance, 'NGN')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-[#0B101B] rounded-lg">
            {(['deposit', 'withdraw', 'history'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setFeedback(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === key
                    ? 'bg-white dark:bg-[#192235] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {key === 'deposit' ? t.depositTab : key === 'withdraw' ? t.withdrawTab : t.historyTab}
              </button>
            ))}
          </div>
        </div>

        {tab !== 'history' ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={`p-3 rounded-lg border text-left transition-colors flex items-start gap-2.5 ${
                    method === m.id
                      ? 'bg-emerald-500/10 border-emerald-500 text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="mt-0.5 text-emerald-500">{m.icon}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{m.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {m.sub}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <label className="text-xs text-slate-500 dark:text-slate-400">Amount</label>
                <input
                  type="number"
                  min={100}
                  max={50000000}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500 dark:text-slate-400">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="NGN">NGN (₦)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="JPY">JPY (¥)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>
                TLS encrypted settlement · Cloud-synced ledger
                {tab === 'withdraw' && biometricEnabled ? ' · Biometric check required' : ''}
              </span>
            </div>

            {feedback && (
              <p
                className={`text-xs font-medium ${
                  feedback.kind === 'ok' ? 'text-emerald-500' : 'text-rose-500'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2"
            >
              {tab === 'withdraw' && biometricEnabled && (
                <Fingerprint className="w-4 h-4" />
              )}
              {busy
                ? 'Processing...'
                : tab === 'deposit'
                ? `${t.depositTab} ${amountInput || 0} ${currency}`
                : `${t.withdrawTab} ${amountInput || 0} ${currency}`}
            </button>
          </form>
        ) : (
          <div className="p-5 max-h-80 overflow-y-auto space-y-2">
            {transactions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                No transactions recorded yet.
              </p>
            ) : (
              transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="py-2.5 px-3 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 capitalize">
                      {tx.type} · {tx.method.replace('_', ' ').toUpperCase()}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {tx.reference}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        tx.type === 'deposit' || tx.type === 'payout' || tx.type === 'cashout'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {tx.type === 'withdrawal' || tx.type === 'wager' ? '-' : '+'}
                      {formatMoney(tx.amount, tx.currency)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                      {tx.status}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
