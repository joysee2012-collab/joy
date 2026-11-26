import React from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, ShieldAlert } from 'lucide-react';
import type { BetSlipItem, LiveMatch, OddsFormat } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatOdds } from '../utils/odds';

interface LiveMatchTrackerProps {
  match: LiveMatch;
  oddsFormat: OddsFormat;
  selectedIds: Set<string>;
  onSelectOption: (item: BetSlipItem) => void;
  t: TranslationBundle;
}

export const LiveMatchTracker: React.FC<LiveMatchTrackerProps> = ({
  match,
  oddsFormat,
  selectedIds,
  onSelectOption,
  t,
}) => {
  const { telemetry } = match;
  const possessionAway = 100 - telemetry.possessionHome;

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
      {/* Match Scoreboard Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {match.status}
          </span>
          <span aria-hidden="true">·</span>
          <span>{match.sport}</span>
          <span aria-hidden="true">·</span>
          <span>{match.league}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[200px]">{match.venue}</span>
        </div>
        <div className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          {match.clock}
        </div>
      </div>

      {/* Score & Live Pitch Visualization */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800/80">
        {/* Left: Scoreboard + Markets */}
        <div className="lg:col-span-7 p-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {match.homeCode}
              </div>
              <div className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                {match.homeTeam}
              </div>
            </div>

            <div className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
              {match.homeScore} : {match.awayScore}
            </div>

            <div className="flex-1 min-w-0 text-right">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {match.awayCode}
              </div>
              <div className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                {match.awayTeam}
              </div>
            </div>
          </div>

          {/* Live Markets Grid */}
          <div className="space-y-4">
            {match.markets.map((market) => (
              <div key={market.id} className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span>{market.name}</span>
                  <span>{match.clock}</span>
                </div>
                <div
                  className={`grid gap-2 ${
                    market.options.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                  }`}
                >
                  {market.options.map((opt) => {
                    const active = selectedIds.has(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onSelectOption({
                            selectionId: opt.id,
                            matchId: match.id,
                            matchTitle: `${match.homeTeam} vs ${match.awayTeam}`,
                            sport: match.sport,
                            marketName: market.name,
                            selectionLabel: opt.label,
                            odds: opt.odds,
                            prevOdds: opt.prevOdds,
                          })
                        }
                        className={`min-h-[46px] px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-emerald-600 border-emerald-500 text-white'
                            : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <span className="text-xs font-medium truncate">
                          {opt.label}
                        </span>
                        <span className="flex items-center gap-1 font-mono text-sm font-semibold tabular-nums shrink-0">
                          {opt.delta === 'up' && !active && (
                            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />
                          )}
                          {opt.delta === 'down' && !active && (
                            <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />
                          )}
                          <span
                            className={
                              active
                                ? 'text-white'
                                : opt.delta === 'up'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : opt.delta === 'down'
                                ? 'text-rose-600 dark:text-rose-400'
                                : ''
                            }
                          >
                            {formatOdds(opt.odds, oddsFormat)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Live Pitch SVG + Momentum + Telemetry */}
        <div className="lg:col-span-5 p-5 space-y-4 bg-slate-50/50 dark:bg-[#0D1320]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              {t.liveTrackerTitle}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {match.homeCode} {telemetry.possessionHome}% · {possessionAway}% {match.awayCode}
            </span>
          </div>

          {/* Interactive SVG Pitch / Court */}
          <div className="relative w-full aspect-[16/9] rounded-lg overflow-hidden bg-[#0F291E] border border-emerald-900/60">
            <svg
              viewBox="0 0 320 180"
              className="w-full h-full"
              role="img"
              aria-label={`${match.homeTeam} vs ${match.awayTeam} live field position`}
            >
              {/* Pitch Stripes */}
              <rect x="0" y="0" width="320" height="180" fill="#0D281D" />
              <rect x="32" y="0" width="32" height="180" fill="#103023" />
              <rect x="96" y="0" width="32" height="180" fill="#103023" />
              <rect x="160" y="0" width="32" height="180" fill="#103023" />
              <rect x="224" y="0" width="32" height="180" fill="#103023" />
              <rect x="288" y="0" width="32" height="180" fill="#103023" />

              {/* Field Lines */}
              <rect
                x="12"
                y="12"
                width="296"
                height="156"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <line
                x1="160"
                y1="12"
                x2="160"
                y2="168"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <circle
                cx="160"
                cy="90"
                r="26"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <rect
                x="12"
                y="46"
                width="42"
                height="88"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <rect
                x="266"
                y="46"
                width="42"
                height="88"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />

              {/* Possession Radar Halo */}
              <circle
                cx={12 + (telemetry.ballX / 100) * 296}
                cy={12 + (telemetry.ballY / 100) * 156}
                r="18"
                fill={telemetry.ballX >= 50 ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)'}
                style={{ transition: 'cx 0.6s ease, cy 0.6s ease' }}
              />
              {/* Ball / Play Marker */}
              <circle
                cx={12 + (telemetry.ballX / 100) * 296}
                cy={12 + (telemetry.ballY / 100) * 156}
                r="5.5"
                fill="#FFFFFF"
                stroke="#0F172A"
                strokeWidth="1.5"
                style={{ transition: 'cx 0.6s ease, cy 0.6s ease' }}
              />
            </svg>

            <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-mono text-emerald-100/90">
              <span>{match.homeCode} Goal</span>
              <span>
                {telemetry.ballX > 65
                  ? `${match.homeCode} Dangerous Attack`
                  : telemetry.ballX < 35
                  ? `${match.awayCode} Dangerous Attack`
                  : 'Midfield Contention'}
              </span>
              <span>{match.awayCode} Goal</span>
            </div>
          </div>

          {/* Telemetry Stats Strip */}
          <div className="grid grid-cols-3 gap-2 pt-1 text-center">
            <div className="py-2 px-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t.shotsOnTarget}
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {telemetry.shotsOnTargetHome} - {telemetry.shotsOnTargetAway}
              </div>
            </div>
            <div className="py-2 px-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t.corners}
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {telemetry.cornersHome} - {telemetry.cornersAway}
              </div>
            </div>
            <div className="py-2 px-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t.dangerousAttacks}
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {telemetry.dangerousAttacksHome} - {telemetry.dangerousAttacksAway}
              </div>
            </div>
          </div>

          {/* Momentum Waveform */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{t.momentumLabel}</span>
              <span className="font-mono">{match.homeCode} ↑ / {match.awayCode} ↓</span>
            </div>
            <div className="h-10 flex items-center gap-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2">
              {telemetry.momentum.map((val, i) => {
                const heightPct = Math.max(12, Math.min(92, Math.abs(val) * 1.9));
                const isHome = val >= 0;
                return (
                  <div key={i} className="flex-1 h-full flex items-center justify-center">
                    <div
                      className={`w-full rounded-sm transition-all duration-300 ${
                        isHome ? 'bg-emerald-500/80' : 'bg-amber-500/80'
                      }`}
                      style={{
                        height: `${heightPct}%`,
                        transform: isHome ? 'translateY(-15%)' : 'translateY(15%)',
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Events Timeline */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.matchTimeline}
            </div>
            <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
              {match.events.slice(0, 4).map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                >
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0 w-10">
                    {ev.minute}
                  </span>
                  {ev.type === 'card' && (
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-snug">{ev.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
