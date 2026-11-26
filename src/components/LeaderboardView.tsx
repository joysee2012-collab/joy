import React, { useMemo, useState } from 'react';
import { Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatMoney } from '../utils/odds';

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  currentUid: string | null;
  t: TranslationBundle;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  entries,
  currentUid,
  t,
}) => {
  const [sortKey, setSortKey] = useState<'netProfit' | 'winRate' | 'streak'>('netProfit');

  const sorted = useMemo(() => {
    return [...entries].sort((a, b) => b[sortKey] - a[sortKey]);
  }, [entries, sortKey]);

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {t.leaderboardTitle}
          </h2>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B101B] rounded-lg">
          {(
            [
              { key: 'netProfit', label: t.netProfit },
              { key: 'winRate', label: t.winRate },
              { key: 'streak', label: t.streak },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSortKey(item.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                sortKey === item.key
                  ? 'bg-white dark:bg-[#192235] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800/80 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-5">Rank</th>
              <th className="py-3 px-4">Trader</th>
              <th className="py-3 px-4">Tier</th>
              <th className="py-3 px-4 text-right">{t.winRate}</th>
              <th className="py-3 px-4 text-right">{t.streak}</th>
              <th className="py-3 px-5 text-right">{t.netProfit}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-sm">
            {sorted.map((entry, idx) => {
              const isSelf = currentUid && entry.uid === currentUid;
              return (
                <tr
                  key={entry.uid}
                  className={`transition-colors ${
                    isSelf
                      ? 'bg-emerald-500/5 dark:bg-emerald-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-[#161F30]'
                  }`}
                >
                  <td className="py-3.5 px-5 font-mono text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    #{idx + 1}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      {entry.avatarUrl ? (
                        <img
                          src={entry.avatarUrl}
                          alt={entry.displayName}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {entry.displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {entry.displayName}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-emerald-500">
                              (You)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-mono">
                          {entry.language} · Vol {formatMoney(entry.totalWagered, 'NGN')}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium text-slate-600 dark:text-slate-300">
                    {entry.rankTier}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                    {entry.winRate.toFixed(1)}%
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    {entry.streak}W
                  </td>
                  <td
                    className={`py-3.5 px-5 text-right font-mono text-sm font-bold tabular-nums ${
                      entry.netProfit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {entry.netProfit >= 0 ? '+' : ''}
                    {formatMoney(entry.netProfit, 'NGN')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
