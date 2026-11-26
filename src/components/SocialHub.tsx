import React, { useState } from 'react';
import { Swords, Users, ArrowRight } from 'lucide-react';
import type { BetSlipItem, FriendChallenge, LiveMatch, OddsFormat, SocialPick } from '../types';
import type { TranslationBundle } from '../i18n/translations';
import { formatMoney, formatOdds } from '../utils/odds';

interface SocialHubProps {
  matches: LiveMatch[];
  challenges: FriendChallenge[];
  socialPicks: SocialPick[];
  currentUid: string | null;
  oddsFormat: OddsFormat;
  isSignedIn: boolean;
  onCreateChallenge: (payload: {
    matchId: string;
    matchTitle: string;
    creatorPick: string;
    stake: number;
  }) => Promise<void>;
  onAcceptChallenge: (challenge: FriendChallenge, opponentPick: string) => Promise<void>;
  onCancelChallenge: (challengeId: string) => Promise<void>;
  onSettleChallenge: (challenge: FriendChallenge, winnerUid: string) => Promise<void>;
  onPublishPick: (payload: {
    matchId: string;
    matchTitle: string;
    selectionLabel: string;
    odds: number;
    confidence: number;
    note: string;
  }) => Promise<void>;
  onTailPick: (pick: SocialPick, slipItem: BetSlipItem) => Promise<void>;
  onRequireSignIn: () => void;
  t: TranslationBundle;
}

export const SocialHub: React.FC<SocialHubProps> = ({
  matches,
  challenges,
  socialPicks,
  currentUid,
  oddsFormat,
  isSignedIn,
  onCreateChallenge,
  onAcceptChallenge,
  onCancelChallenge,
  onSettleChallenge,
  onPublishPick,
  onTailPick,
  onRequireSignIn,
  t,
}) => {
  const [selectedMatchId, setSelectedMatchId] = useState<string>(matches[0]?.id || '');
  const [creatorPick, setCreatorPick] = useState<string>('');
  const [stake, setStake] = useState<string>('5000');
  const [pickNote, setPickNote] = useState<string>('');
  const [confidence, setConfidence] = useState<string>('78');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeMatch = matches.find((m) => m.id === selectedMatchId) || matches[0];
  const primaryOptions = activeMatch?.markets[0]?.options || [];

  const handleIssueChallenge = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMsg(null);
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!activeMatch) return;
    const chosenPick = creatorPick || primaryOptions[0]?.label || activeMatch.homeTeam;
    const numericStake = Math.max(1, Number(stake) || 25);
    setSubmitting(true);
    try {
      await onCreateChallenge({
        matchId: activeMatch.id,
        matchTitle: `${activeMatch.homeTeam} vs ${activeMatch.awayTeam}`,
        creatorPick: chosenPick,
        stake: numericStake,
      });
      setCreatorPick('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create challenge.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSharePick = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMsg(null);
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!activeMatch) return;
    const option =
      primaryOptions.find((o) => o.label === creatorPick) || primaryOptions[0];
    if (!option) return;
    const trimmedNote = pickNote.trim();
    if (!trimmedNote) {
      setErrorMsg('Add a short rationale for your community pick.');
      return;
    }
    setSubmitting(true);
    try {
      await onPublishPick({
        matchId: activeMatch.id,
        matchTitle: `${activeMatch.homeTeam} vs ${activeMatch.awayTeam}`,
        selectionLabel: option.label,
        odds: option.odds,
        confidence: Math.max(1, Math.min(100, Math.round(Number(confidence) || 75))),
        note: trimmedNote.slice(0, 280),
      });
      setPickNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to share pick.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Friend Challenges */}
      <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t.socialChallenges}
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {challenges.length} Active / Open
          </span>
        </div>

        {/* Create Head-to-Head Challenge Form */}
        <form
          onSubmit={(e) => void handleIssueChallenge(e)}
          className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={activeMatch?.id || ''}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setCreatorPick('');
              }}
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-900 dark:text-white"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.homeTeam} vs {m.awayTeam} ({m.league})
                </option>
              ))}
            </select>
            <select
              value={creatorPick || primaryOptions[0]?.label || ''}
              onChange={(e) => setCreatorPick(e.target.value)}
              className="px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-900 dark:text-white"
            >
              {primaryOptions.map((opt) => (
                <option key={opt.id} value={opt.label}>
                  {opt.label} ({formatOdds(opt.odds, oddsFormat)})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="challenge-stake" className="text-xs text-slate-500 dark:text-slate-400">
                {t.stake} (₦):
              </label>
              <input
                id="challenge-stake"
                type="number"
                min={100}
                max={10000000}
                value={stake}
                onChange={(e) => setStake(e.target.value)}
                className="w-28 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="ml-auto px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {t.createChallenge}
            </button>
          </div>
        </form>

        {errorMsg && <p className="text-xs text-rose-500 font-medium">{errorMsg}</p>}

        {/* Challenges List */}
        <div className="space-y-3">
          {challenges.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              {isSignedIn
                ? 'No open friend challenges yet. Issue the first head-to-head challenge above.'
                : 'Sign in with Google to view and join live peer challenges.'}
            </p>
          ) : (
            challenges.map((ch) => {
              const isCreator = ch.creatorUid === currentUid;
              const isParticipant = isCreator || ch.opponentUid === currentUid;
              const matchObj = matches.find((m) => m.id === ch.matchId);
              const counterPick =
                matchObj?.markets[0]?.options.find((o) => o.label !== ch.creatorPick)?.label ||
                'Opponent Side';

              return (
                <div
                  key={ch.id}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 capitalize">
                        {ch.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{ch.matchTitle}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {ch.creatorName}: <span className="text-emerald-600 dark:text-emerald-400">{ch.creatorPick}</span>
                      {ch.opponentName ? (
                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                          {' '}vs {ch.opponentName} ({ch.opponentPick})
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                          {' '}· Awaiting Challenger
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatMoney(ch.stake, 'NGN')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pot {formatMoney(ch.stake * 2, 'NGN')}
                      </div>
                    </div>

                    {ch.status === 'open' && !isCreator && (
                      <button
                        type="button"
                        onClick={() => void onAcceptChallenge(ch, counterPick)}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        {t.acceptChallenge} ({counterPick})
                      </button>
                    )}

                    {ch.status === 'open' && isCreator && (
                      <button
                        type="button"
                        onClick={() => void onCancelChallenge(ch.id)}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    )}

                    {ch.status === 'accepted' && isParticipant && (
                      <button
                        type="button"
                        onClick={() => void onSettleChallenge(ch, currentUid || ch.creatorUid)}
                        className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Claim Settlement
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Right: Community Picks Feed */}
      <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t.communityPicks}
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            One-tap Tail
          </span>
        </div>

        {/* Share a Pick */}
        <form
          onSubmit={(e) => void handleSharePick(e)}
          className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 space-y-2.5"
        >
          <textarea
            rows={2}
            maxLength={240}
            value={pickNote}
            onChange={(e) => setPickNote(e.target.value)}
            placeholder={
              activeMatch
                ? `Share thesis on ${activeMatch.homeTeam} vs ${activeMatch.awayTeam}...`
                : 'Share match analysis...'
            }
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Confidence:</span>
              <input
                type="number"
                min={10}
                max={99}
                value={confidence}
                onChange={(e) => setConfidence(e.target.value)}
                className="w-14 px-2 py-1 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 font-mono text-xs tabular-nums text-slate-900 dark:text-white"
              />
              <span>%</span>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
            >
              Publish Pick
            </button>
          </div>
        </form>

        {/* Picks Stream */}
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {socialPicks.map((pick) => {
            const matchObj = matches.find((m) => m.id === pick.matchId) || matches[0];
            const marketObj = matchObj?.markets[0];
            const optObj = marketObj?.options.find((o) => o.label === pick.selectionLabel);

            return (
              <div
                key={pick.id}
                className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pick.authorAvatar ? (
                      <img
                        src={pick.authorAvatar}
                        alt={pick.authorName}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                        {pick.authorName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {pick.authorName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {pick.matchTitle}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono text-xs tabular-nums">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatOdds(pick.odds, oddsFormat)}
                    </span>
                    <span className="text-slate-400"> · {pick.confidence}%</span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {pick.note}
                </p>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {pick.selectionLabel} · {pick.tailCount} tailed
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void onTailPick(pick, {
                        selectionId: optObj?.id || `tail_${pick.id}`,
                        matchId: pick.matchId,
                        matchTitle: pick.matchTitle,
                        sport: matchObj?.sport || 'Football',
                        marketName: marketObj?.name || 'Match Winner',
                        selectionLabel: pick.selectionLabel,
                        odds: optObj?.odds || pick.odds,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-600 dark:text-emerald-400 text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors"
                  >
                    {t.tailPick}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
