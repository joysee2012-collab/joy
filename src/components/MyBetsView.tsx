import React, { useMemo, useState } from 'react';
import { Receipt } from 'lucide-react';
import type { LiveMatch, OddsFormat, PlacedBet } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatMoney, formatOdds } from '../utils/odds';

interface MyBetsViewProps {
  bets: PlacedBet[];
  matches: LiveMatch[];
  oddsFormat: OddsFormat;
  isSignedIn: boolean;
  onCashOut: (bet: PlacedBet, cashoutValue: number) => Promise<void>;
  onRequireSignIn: () => void;
  t: TranslationBundle;
}

export const MyBetsView: React.FC<MyBetsViewProps> = ({
  bets,
  matches,
  oddsFormat,
  isSignedIn,
  onCashOut,
  onRequireSignIn,
  t,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'settled'>('all');
  const [cashingId, setCashingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === 'active') return bets.filter((b) => b.status === 'active');
    if (filter === 'settled') return bets.filter((b) => b.status !== 'active');
    return bets;
  }, [bets, filter]);

  const computeCashoutValue = (bet: PlacedBet): number => {
    const liveMatch = matches.find((m) => m.id === bet.matchId);
    if (!liveMatch) return Math.round(bet.stake * 0.92 * 100) / 100;
    const allOpts = liveMatch.markets.flatMap((mk) => mk.options);
    const liveOpt = allOpts.find((o) => o.label === bet.selectionLabel);
    if (!liveOpt) return Math.round(bet.stake * 0.94 * 100) / 100;
    const impliedRatio = bet.odds / liveOpt.odds;
    const fairCashout = bet.stake * impliedRatio * 0.95;
    return Math.max(1, Math.min(bet.potentialPayout * 0.96, Math.round(fairCashout * 100) / 100));
  };

  if (!isSignedIn) {
    return (
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl p-10 text-center space-y-3">
        <Receipt className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Cloud-Synced Bet History
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
          Sign in with Google to synchronize active tickets, cash-out offers, and settlement receipts across your desktop and mobile devices.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
        >
          {t.signIn}
        </button>
      </section>
    );
  }

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          {t.navBets}
        </h2>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B101B] rounded-lg">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'active', label: t.activeBets },
              { key: 'settled', label: t.settledBets },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === item.key
                  ? 'bg-white dark:bg-[#192235] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No wagers in this view yet. Select odds from Live Markets to place a ticket.
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
          {filtered.map((bet) => {
            const cashoutVal = computeCashoutValue(bet);
            return (
              <div
                key={bet.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="capitalize font-semibold text-emerald-600 dark:text-emerald-400">
                      {bet.status.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{bet.sport}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{bet.betType}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {bet.selectionLabel}{' '}
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      @ {formatOdds(bet.odds, oddsFormat)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {bet.matchTitle} · {bet.marketName}
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Stake {formatMoney(bet.stake, 'NGN')}
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      {bet.status === 'cashed_out' && bet.cashoutAmount
                        ? `Settled ${formatMoney(bet.cashoutAmount, 'NGN')}`
                        : `Est. ${formatMoney(bet.potentialPayout, 'NGN')}`}
                    </div>
                  </div>

                  {bet.status === 'active' && (
                    <button
                      type="button"
                      disabled={cashingId === bet.id}
                      onClick={async () => {
                        setCashingId(bet.id);
                        try {
                          await onCashOut(bet, cashoutVal);
                        } finally {
                          setCashingId(null);
                        }
                      }}
                      className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-60 font-mono tabular-nums whitespace-nowrap"
                    >
                      {cashingId === bet.id
                        ? 'Settling...'
                        : `${t.cashOut} ${formatMoney(cashoutVal, 'NGN')}`}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
