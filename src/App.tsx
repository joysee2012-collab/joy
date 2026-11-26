import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronRight,
  Fingerprint,
  Globe,
  Moon,
  Search,
  Settings,
  Sun,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { TRANSLATIONS } from './i18n/translations';
import type {
  BetSlipItem,
  CurrencyCode,
  FriendChallenge,
  LanguageCode,
  LeaderboardEntry,
  LiveMatch,
  LiveNotification,
  OddsFormat,
  PaymentMethod,
  PlacedBet,
  SocialPick,
  SportType,
  ThemeMode,
  UserProfile,
  WalletTransaction,
} from './types';
import { formatMoney, formatOdds } from './utils/odds';
import { enrollBiometricPasskey, verifyBiometricAssertion } from './utils/biometric';
import { dispatchNativeNotification, requestBrowserPushPermission } from './utils/pushNotifications';
import { LiveMatchTracker } from './components/LiveMatchTracker';
import { BetSlip } from './components/BetSlip';
import { WalletModal } from './components/WalletModal';
import { SocialHub } from './components/SocialHub';
import { LeaderboardView } from './components/LeaderboardView';
import { MyBetsView } from './components/MyBetsView';
import { ProfileSecurityModal } from './components/ProfileSecurityModal';

type ActiveTab = 'live' | 'bets' | 'social' | 'leaderboard' | 'wallet';

const HERO_STADIUM_SRC = '/src/assets/images/hero_stadium_night_1795710215512.jpg';

const FEATURED_TRADERS: LeaderboardEntry[] = [
  {
    uid: 'trader_henrik',
    displayName: 'Henrik Lindqvist',
    avatarUrl: '/src/assets/images/avatar_user_one_1795710214819.jpg',
    language: 'en',
    netProfit: 4850000,
    winRate: 64.2,
    totalWagered: 24200000,
    streak: 7,
    rankTier: 'Diamond',
    isPublic: true,
  },
  {
    uid: 'trader_elena',
    displayName: 'Elena Vance',
    avatarUrl: '/src/assets/images/avatar_user_two_1795710216062.jpg',
    language: 'es',
    netProfit: 3120000,
    winRate: 61.8,
    totalWagered: 16400000,
    streak: 5,
    rankTier: 'Diamond',
    isPublic: true,
  },
  {
    uid: 'trader_lucas',
    displayName: 'Lucas Moreau',
    avatarUrl: '/src/assets/images/avatar_user_three_1795710216159.jpg',
    language: 'fr',
    netProfit: 1890000,
    winRate: 58.4,
    totalWagered: 9850000,
    streak: 4,
    rankTier: 'Gold',
    isPublic: true,
  },
];

const INITIAL_COMMUNITY_PICKS: SocialPick[] = [
  {
    id: 'seed_pick_1',
    uid: 'trader_henrik',
    authorName: 'Henrik Lindqvist',
    authorAvatar: '/src/assets/images/avatar_user_one_1795710214819.jpg',
    matchId: 'epl_ars_mci_2026',
    matchTitle: 'Arsenal vs Manchester City',
    selectionLabel: 'Arsenal',
    odds: 1.72,
    confidence: 82,
    note: 'Arsenal pressing metrics and high-zone ball recoveries point to holding the 2-1 advantage through 90.',
    tailCount: 41,
    isPublic: true,
    createdAtMs: Date.now() - 1800_000,
  },
  {
    id: 'seed_pick_2',
    uid: 'trader_elena',
    authorName: 'Elena Vance',
    authorAvatar: '/src/assets/images/avatar_user_two_1795710216062.jpg',
    matchId: 'nba_bos_lal_2026',
    matchTitle: 'Boston Celtics vs Los Angeles Lakers',
    selectionLabel: 'Celtics',
    odds: 1.54,
    confidence: 79,
    note: 'Boston perimeter spacing and transition efficiency creating clean catch-and-shoot looks in Q3.',
    tailCount: 28,
    isPublic: true,
    createdAtMs: Date.now() - 3200_000,
  },
];

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [sportFilter, setSportFilter] = useState<SportType>('All');
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LIVE' | 'UPCOMING'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [matches, setMatches] = useState<LiveMatch[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [loadingMatches, setLoadingMatches] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  const [betSlip, setBetSlip] = useState<BetSlipItem[]>([]);
  const [mobileSlipOpen, setMobileSlipOpen] = useState<boolean>(false);
  const [placingBet, setPlacingBet] = useState<boolean>(false);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [challenges, setChallenges] = useState<FriendChallenge[]>([]);
  const [firestorePicks, setFirestorePicks] = useState<SocialPick[]>([]);
  const [firestoreLeaderboard, setFirestoreLeaderboard] = useState<LeaderboardEntry[]>([]);

  const [language, setLanguage] = useState<LanguageCode>('en');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [oddsFormat, setOddsFormat] = useState<OddsFormat>('decimal');
  const [pushEnabled, setPushEnabled] = useState<boolean>(false);
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(false);

  const [walletOpen, setWalletOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<LiveNotification[]>([]);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);

  const pushEnabledRef = useRef(pushEnabled);
  pushEnabledRef.current = pushEnabled;
  const betsRef = useRef(bets);
  betsRef.current = bets;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const authUserRef = useRef(authUser);
  authUserRef.current = authUser;

  const t = TRANSLATIONS[language];

  // Apply dark/light theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const enqueueNotification = useCallback((alert: { title: string; body: string; matchId?: string }) => {
    const item: LiveNotification = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: alert.title,
      body: alert.body,
      matchId: alert.matchId,
      timestamp: Date.now(),
    };
    setNotifications((prev) => [item, ...prev].slice(0, 3));
    if (pushEnabledRef.current) {
      dispatchNativeNotification(alert.title, alert.body);
    }
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== item.id));
    }, 5500);
  }, []);

  // Fetch initial REST matches and connect WebSocket real-time odds stream
  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    async function loadInitial(): Promise<void> {
      try {
        const res = await fetch('/api/matches');
        if (res.ok) {
          const data = (await res.json()) as { matches: LiveMatch[] };
          if (active && Array.isArray(data.matches) && data.matches.length > 0) {
            setMatches(data.matches);
            setSelectedMatchId((curr) => curr || data.matches[0].id);
            setLoadingMatches(false);
          }
        }
      } catch {
        // WebSocket init will populate if REST fails briefly
      }
    }

    function connectWs(): void {
      if (!active) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws`;
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        if (active) setWsConnected(true);
      };

      socket.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            matches?: LiveMatch[];
            updates?: Array<{
              matchId: string;
              clock: string;
              homeScore: number;
              awayScore: number;
              markets: LiveMatch['markets'];
              telemetry: LiveMatch['telemetry'];
              newEvent?: LiveMatch['events'][number];
            }>;
            alert?: { title: string; body: string; matchId?: string };
            settlement?: {
              oldMatchId: string;
              newMatchId: string;
              matchTitle: string;
              homeScore: number;
              awayScore: number;
              winningLabels: string[];
            };
            settlements?: Array<{
              oldMatchId: string;
              newMatchId: string;
              matchTitle: string;
              homeScore: number;
              awayScore: number;
              winningLabels: string[];
            }>;
          };

          if (msg.type === 'matches:init' && msg.matches) {
            setMatches(msg.matches);
            setSelectedMatchId((curr) => curr || msg.matches![0]?.id || '');
            setLoadingMatches(false);
          } else if (msg.type === 'virtual:settled' && msg.matches) {
            const list =
              msg.settlements && msg.settlements.length > 0
                ? msg.settlements
                : msg.settlement
                ? [msg.settlement]
                : [];
            if (list.length === 0) return;

            const settledMap = new Map(list.map((s) => [s.oldMatchId, s]));
            setMatches(msg.matches);
            setSelectedMatchId((curr) => {
              const matched = settledMap.get(curr);
              return matched ? matched.newMatchId : curr;
            });
            setBetSlip((prevSlip) => prevSlip.filter((item) => !settledMap.has(item.matchId)));

            const first = list[0];
            enqueueNotification({
              title: 'Virtual Matchday Full-Time',
              body:
                list.length > 1
                  ? `${list.length} virtual fixtures settled (${first.matchTitle} ${first.homeScore}-${first.awayScore}). Next round live.`
                  : `${first.matchTitle} finished ${first.homeScore} - ${first.awayScore}. Next virtual kick-off live.`,
              matchId: first.newMatchId,
            });

            // Auto-settle active virtual wagers for the signed-in user
            const activeVirtualBets = betsRef.current.filter(
              (b) => settledMap.has(b.matchId) && b.status === 'active'
            );
            const currentUid = authUserRef.current?.uid;
            const currentBal = profileRef.current?.balance ?? 0;
            if (currentUid && activeVirtualBets.length > 0) {
              void (async () => {
                try {
                  const batch = writeBatch(db);
                  let totalCredit = 0;
                  for (const bet of activeVirtualBets) {
                    const s = settledMap.get(bet.matchId);
                    if (!s) continue;
                    const won = s.winningLabels.includes(bet.selectionLabel);
                    batch.update(doc(db, 'bets', bet.id), {
                      status: won ? 'won' : 'lost',
                      cashoutAmount: won ? bet.potentialPayout : 0,
                      updatedAt: serverTimestamp(),
                    });
                    if (won) {
                      totalCredit += bet.potentialPayout;
                      const txId = sanitizeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
                      batch.set(doc(db, 'transactions', txId), {
                        uid: currentUid,
                        type: 'payout',
                        amount: bet.potentialPayout,
                        currency: 'NGN',
                        method: 'wallet',
                        reference: `VRT-${bet.id.slice(-6).toUpperCase()}`,
                        status: 'completed',
                        createdAt: serverTimestamp(),
                      });
                    }
                  }
                  if (totalCredit > 0) {
                    batch.update(doc(db, 'users', currentUid), {
                      balance: Math.round((currentBal + totalCredit) * 100) / 100,
                      updatedAt: serverTimestamp(),
                    });
                  }
                  await batch.commit();
                  if (totalCredit > 0) {
                    enqueueNotification({
                      title: 'Virtual Payout Credited',
                      body: `${formatMoney(totalCredit, 'NGN')} won from virtual fixtures.`,
                    });
                  }
                } catch {
                  // Ignore transient settlement sync error
                }
              })();
            }
          } else if (msg.type === 'odds:tick' && msg.updates) {
            const updateMap = new Map(msg.updates.map((u) => [u.matchId, u]));
            setMatches((prev) =>
              prev.map((m) => {
                const u = updateMap.get(m.id);
                if (!u) return m;
                return {
                  ...m,
                  clock: u.clock,
                  homeScore: u.homeScore,
                  awayScore: u.awayScore,
                  markets: u.markets,
                  telemetry: u.telemetry,
                  events: u.newEvent ? [u.newEvent, ...m.events].slice(0, 12) : m.events,
                };
              })
            );
            // Keep Bet Slip odds synchronized in real time
            setBetSlip((prevSlip) =>
              prevSlip.map((item) => {
                const u = updateMap.get(item.matchId);
                if (!u) return item;
                const latestOpt = u.markets
                  .flatMap((mk) => mk.options)
                  .find((o) => o.id === item.selectionId);
                if (!latestOpt || latestOpt.odds === item.odds) return item;
                return {
                  ...item,
                  prevOdds: item.odds,
                  odds: latestOpt.odds,
                };
              })
            );
          } else if (msg.type === 'push:alert' && msg.alert) {
            enqueueNotification(msg.alert);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connectWs, 3000);
      };
    }

    void loadInitial();
    connectWs();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (socket && socket.readyState === WebSocket.OPEN) socket.close();
    };
  }, [enqueueNotification]);

  // Firebase Auth listener & automatic profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);

      if (!user) {
        setProfile(null);
        setBets([]);
        setTransactions([]);
        setChallenges([]);
        return;
      }

      const userRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const initialName = (user.displayName || user.email?.split('@')[0] || 'Trader').slice(0, 60);
          const newProfileData = {
            uid: user.uid,
            email: (user.email || `${user.uid}@vanguard.local`).slice(0, 200),
            displayName: initialName,
            avatarUrl: user.photoURL ? user.photoURL.slice(0, 500) : '',
            balance: 250000,
            language: 'en' as LanguageCode,
            theme: 'dark' as ThemeMode,
            oddsFormat: 'decimal' as OddsFormat,
            pushEnabled: false,
            biometricEnabled: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfileData);

          const lbRef = doc(db, 'leaderboard', user.uid);
          await setDoc(lbRef, {
            uid: user.uid,
            displayName: initialName,
            avatarUrl: user.photoURL ? user.photoURL.slice(0, 500) : '',
            language: 'en',
            netProfit: 0,
            winRate: 0,
            totalWagered: 0,
            streak: 0,
            rankTier: 'Bronze',
            isPublic: true,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    });

    return () => unsub();
  }, []);

  // Firestore Real-time Cloud Sync listeners (strictly gated on authReady && authUser)
  useEffect(() => {
    if (!authReady || !authUser) return;

    const uid = authUser.uid;
    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const nextProfile: UserProfile = {
          uid: String(d.uid || uid),
          email: String(d.email || ''),
          displayName: String(d.displayName || 'Trader'),
          avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
          balance: Number(d.balance ?? 0),
          language: (d.language as LanguageCode) || 'en',
          theme: (d.theme as ThemeMode) || 'dark',
          oddsFormat: (d.oddsFormat as OddsFormat) || 'decimal',
          pushEnabled: Boolean(d.pushEnabled),
          biometricEnabled: Boolean(d.biometricEnabled),
          biometricCredentialId:
            typeof d.biometricCredentialId === 'string' ? d.biometricCredentialId : undefined,
        };
        setProfile(nextProfile);
        setLanguage(nextProfile.language);
        setTheme(nextProfile.theme);
        setOddsFormat(nextProfile.oddsFormat);
        setPushEnabled(nextProfile.pushEnabled);
        setBiometricEnabled(nextProfile.biometricEnabled);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const betsQuery = query(
      collection(db, 'bets'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsubBets = onSnapshot(
      betsQuery,
      (snap) => {
        const list: PlacedBet[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const ts = d.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: docSnap.id,
            uid: String(d.uid),
            matchId: String(d.matchId),
            matchTitle: String(d.matchTitle),
            sport: String(d.sport),
            marketName: String(d.marketName),
            selectionLabel: String(d.selectionLabel),
            odds: Number(d.odds),
            stake: Number(d.stake),
            potentialPayout: Number(d.potentialPayout),
            status: d.status as PlacedBet['status'],
            cashoutAmount: typeof d.cashoutAmount === 'number' ? d.cashoutAmount : undefined,
            betType: (d.betType as PlacedBet['betType']) || 'single',
            createdAtMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });
        setBets(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bets')
    );

    const txQuery = query(
      collection(db, 'transactions'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        const list: WalletTransaction[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const ts = d.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: docSnap.id,
            uid: String(d.uid),
            type: d.type as WalletTransaction['type'],
            amount: Number(d.amount),
            currency: (d.currency as CurrencyCode) || 'NGN',
            method: (d.method as WalletTransaction['method']) || 'card',
            reference: String(d.reference),
            status: (d.status as WalletTransaction['status']) || 'completed',
            createdAtMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });
        setTransactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    const chQuery = query(
      collection(db, 'challenges'),
      where('isOpenPool', '==', true),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsubChallenges = onSnapshot(
      chQuery,
      (snap) => {
        const list: FriendChallenge[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const ts = d.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: docSnap.id,
            creatorUid: String(d.creatorUid),
            creatorName: String(d.creatorName),
            opponentUid: typeof d.opponentUid === 'string' ? d.opponentUid : undefined,
            opponentName: typeof d.opponentName === 'string' ? d.opponentName : undefined,
            matchId: String(d.matchId),
            matchTitle: String(d.matchTitle),
            creatorPick: String(d.creatorPick),
            opponentPick: typeof d.opponentPick === 'string' ? d.opponentPick : undefined,
            stake: Number(d.stake),
            status: d.status as FriendChallenge['status'],
            winnerUid: typeof d.winnerUid === 'string' ? d.winnerUid : undefined,
            isOpenPool: Boolean(d.isOpenPool),
            createdAtMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });
        setChallenges(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'challenges')
    );

    const picksQuery = query(
      collection(db, 'socialPicks'),
      where('isPublic', '==', true),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const unsubPicks = onSnapshot(
      picksQuery,
      (snap) => {
        const list: SocialPick[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const ts = d.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: docSnap.id,
            uid: String(d.uid),
            authorName: String(d.authorName),
            authorAvatar: typeof d.authorAvatar === 'string' ? d.authorAvatar : undefined,
            matchId: String(d.matchId),
            matchTitle: String(d.matchTitle),
            selectionLabel: String(d.selectionLabel),
            odds: Number(d.odds),
            confidence: Number(d.confidence),
            note: String(d.note),
            tailCount: Number(d.tailCount || 0),
            isPublic: Boolean(d.isPublic),
            createdAtMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });
        setFirestorePicks(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'socialPicks')
    );

    const lbQuery = query(
      collection(db, 'leaderboard'),
      where('isPublic', '==', true),
      limit(50)
    );
    const unsubLb = onSnapshot(
      lbQuery,
      (snap) => {
        const list: LeaderboardEntry[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          return {
            uid: String(d.uid),
            displayName: String(d.displayName),
            avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
            language: (d.language as LanguageCode) || 'en',
            netProfit: Number(d.netProfit || 0),
            winRate: Number(d.winRate || 0),
            totalWagered: Number(d.totalWagered || 0),
            streak: Number(d.streak || 0),
            rankTier: (d.rankTier as LeaderboardEntry['rankTier']) || 'Bronze',
            isPublic: Boolean(d.isPublic),
          };
        });
        setFirestoreLeaderboard(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'leaderboard')
    );

    return () => {
      unsubUser();
      unsubBets();
      unsubTx();
      unsubChallenges();
      unsubPicks();
      unsubLb();
    };
  }, [authReady, authUser]);

  const handleSignIn = async (): Promise<void> => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      enqueueNotification({
        title: 'Sign-In Cancelled',
        body: err instanceof Error ? err.message : 'Unable to complete Google sign-in.',
      });
    }
  };

  const handleSignOut = async (): Promise<void> => {
    await signOut(auth);
    setSettingsOpen(false);
  };

  const updateUserPref = async (patch: Partial<UserProfile>): Promise<void> => {
    if (!authUser) return;
    try {
      await updateDoc(doc(db, 'users', authUser.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${authUser.uid}`);
    }
  };

  const handleChangeLanguage = async (lang: LanguageCode): Promise<void> => {
    setLanguage(lang);
    await updateUserPref({ language: lang });
  };

  const handleChangeTheme = async (nextTheme: ThemeMode): Promise<void> => {
    setTheme(nextTheme);
    await updateUserPref({ theme: nextTheme });
  };

  const handleChangeOddsFormat = async (fmt: OddsFormat): Promise<void> => {
    setOddsFormat(fmt);
    await updateUserPref({ oddsFormat: fmt });
  };

  const handleToggleBiometric = async (): Promise<void> => {
    if (!authUser || !profile) {
      await handleSignIn();
      return;
    }
    if (!biometricEnabled) {
      const res = await enrollBiometricPasskey(authUser.uid, profile.displayName);
      if (res.ok && res.credentialId) {
        setBiometricEnabled(true);
        await updateUserPref({
          biometricEnabled: true,
          biometricCredentialId: res.credentialId.slice(0, 256),
        });
        enqueueNotification({
          title: 'Biometric Lock Active',
          body: 'Passkey verification is now enforced for wagers and withdrawals.',
        });
      }
    } else {
      setBiometricEnabled(false);
      await updateUserPref({ biometricEnabled: false });
    }
  };

  const handleTogglePush = async (): Promise<void> => {
    const nextState = !pushEnabled;
    if (nextState) {
      await requestBrowserPushPermission();
    }
    setPushEnabled(nextState);
    if (authUser) {
      await updateUserPref({ pushEnabled: nextState });
    }
  };

  const handleSendTestPush = async (): Promise<void> => {
    await requestBrowserPushPermission();
    const targetMatch = matches[0];
    await fetch('/api/alerts/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: targetMatch ? `Odds Movement · ${targetMatch.league}` : 'Live Exchange Alert',
        body: targetMatch
          ? `${targetMatch.homeTeam} ${targetMatch.homeScore}-${targetMatch.awayScore} ${targetMatch.awayTeam} (${targetMatch.clock})`
          : 'Real-time WebSocket push alerts active.',
        matchId: targetMatch?.id,
      }),
    });
  };

  const toggleSlipItem = (item: BetSlipItem): void => {
    setBetSlip((prev) => {
      const exists = prev.some((p) => p.selectionId === item.selectionId);
      if (exists) {
        return prev.filter((p) => p.selectionId !== item.selectionId);
      }
      return [...prev, item];
    });
  };

  const handlePlaceBet = async (mode: 'single' | 'parlay', stake: number): Promise<void> => {
    if (!authUser || !profile) {
      await handleSignIn();
      return;
    }
    if (betSlip.length === 0) return;

    if (biometricEnabled) {
      const bio = await verifyBiometricAssertion(authUser.uid, profile.biometricCredentialId);
      if (!bio.ok) {
        throw new Error('Biometric confirmation failed.');
      }
    }

    const totalCost = mode === 'parlay' ? stake : stake * betSlip.length;
    if (totalCost > profile.balance) {
      throw new Error('Insufficient balance.');
    }

    setPlacingBet(true);
    try {
      const batch = writeBatch(db);
      const nextBalance = Math.round((profile.balance - totalCost) * 100) / 100;

      batch.update(doc(db, 'users', authUser.uid), {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      if (mode === 'parlay' && betSlip.length > 1) {
        const combinedOdds =
          Math.round(betSlip.reduce((acc, i) => acc * i.odds, 1) * 100) / 100;
        const betId = sanitizeId(`bet_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
        batch.set(doc(db, 'bets', betId), {
          uid: authUser.uid,
          matchId: sanitizeId(betSlip[0].matchId),
          matchTitle: `${betSlip.length}-Leg Parlay`,
          sport: betSlip[0].sport.slice(0, 40),
          marketName: 'Multi-Market Parlay',
          selectionLabel: betSlip
            .map((i) => i.selectionLabel)
            .join(' + ')
            .slice(0, 80),
          odds: combinedOdds,
          stake,
          potentialPayout: Math.round(stake * combinedOdds * 100) / 100,
          status: 'active',
          betType: 'parlay',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        for (const item of betSlip) {
          const betId = sanitizeId(`bet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
          batch.set(doc(db, 'bets', betId), {
            uid: authUser.uid,
            matchId: sanitizeId(item.matchId),
            matchTitle: item.matchTitle.slice(0, 120),
            sport: item.sport.slice(0, 40),
            marketName: item.marketName.slice(0, 60),
            selectionLabel: item.selectionLabel.slice(0, 80),
            odds: item.odds,
            stake,
            potentialPayout: Math.round(stake * item.odds * 100) / 100,
            status: 'active',
            betType: 'single',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const txId = sanitizeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'transactions', txId), {
        uid: authUser.uid,
        type: 'wager',
        amount: totalCost,
        currency: 'NGN',
        method: 'wallet',
        reference: `WGR-${Date.now().toString(36).toUpperCase()}`,
        status: 'completed',
        createdAt: serverTimestamp(),
      });

      const currentLb = firestoreLeaderboard.find((l) => l.uid === authUser.uid);
      const nextWagered = (currentLb?.totalWagered || 0) + totalCost;
      batch.update(doc(db, 'leaderboard', authUser.uid), {
        totalWagered: nextWagered,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setBetSlip([]);
      setMobileSlipOpen(false);
      enqueueNotification({
        title: 'Wager Confirmed',
        body: `${formatMoney(totalCost, 'NGN')} synced to your cloud ledger.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'bets');
    } finally {
      setPlacingBet(false);
    }
  };

  const handleCashOut = async (bet: PlacedBet, cashoutValue: number): Promise<void> => {
    if (!authUser || !profile) return;
    try {
      const batch = writeBatch(db);
      const nextBalance = Math.round((profile.balance + cashoutValue) * 100) / 100;
      const profitDelta = Math.round((cashoutValue - bet.stake) * 100) / 100;

      batch.update(doc(db, 'bets', bet.id), {
        status: 'cashed_out',
        cashoutAmount: cashoutValue,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', authUser.uid), {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      const txId = sanitizeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'transactions', txId), {
        uid: authUser.uid,
        type: 'cashout',
        amount: cashoutValue,
        currency: 'NGN',
        method: 'wallet',
        reference: `CSH-${bet.id.slice(-6).toUpperCase()}`,
        status: 'completed',
        createdAt: serverTimestamp(),
      });

      const currentLb = firestoreLeaderboard.find((l) => l.uid === authUser.uid);
      const nextNetProfit = Math.round(((currentLb?.netProfit || 0) + profitDelta) * 100) / 100;
      const nextStreak = profitDelta >= 0 ? (currentLb?.streak || 0) + 1 : 0;
      const nextTier =
        nextNetProfit >= 5000000
          ? 'Diamond'
          : nextNetProfit >= 1500000
          ? 'Gold'
          : nextNetProfit >= 250000
          ? 'Silver'
          : 'Bronze';

      batch.update(doc(db, 'leaderboard', authUser.uid), {
        netProfit: nextNetProfit,
        streak: nextStreak,
        winRate: profitDelta >= 0 ? Math.min(100, Math.max(52, currentLb?.winRate || 55)) : currentLb?.winRate || 45,
        rankTier: nextTier,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      enqueueNotification({
        title: 'Cash Out Settled',
        body: `${formatMoney(cashoutValue, 'NGN')} credited to your wallet.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `bets/${bet.id}`);
    }
  };

  const handleDeposit = async (
    amount: number,
    currency: CurrencyCode,
    method: PaymentMethod
  ): Promise<void> => {
    if (!authUser || !profile) return;
    const resp = await fetch('/api/payments/intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, currency, method, uid: authUser.uid }),
    });
    const data = (await resp.json()) as {
      error?: string;
      settledNgn: number;
      reference: string;
    };
    if (!resp.ok) {
      throw new Error(data.error || 'Payment declined.');
    }

    try {
      const batch = writeBatch(db);
      const nextBalance = Math.round((profile.balance + data.settledNgn) * 100) / 100;
      batch.update(doc(db, 'users', authUser.uid), {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });
      const txId = sanitizeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'transactions', txId), {
        uid: authUser.uid,
        type: 'deposit',
        amount,
        currency,
        method,
        reference: data.reference,
        status: 'completed',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'transactions');
    }
  };

  const handleWithdraw = async (
    amount: number,
    currency: CurrencyCode,
    method: PaymentMethod
  ): Promise<void> => {
    if (!authUser || !profile) return;
    if (amount > profile.balance) {
      throw new Error('Withdrawal exceeds available NGN balance.');
    }

    let biometricToken: string | undefined;
    if (biometricEnabled) {
      const bio = await verifyBiometricAssertion(authUser.uid, profile.biometricCredentialId);
      if (!bio.ok || !bio.token) {
        throw new Error('Biometric authorization is required for withdrawals.');
      }
      biometricToken = bio.token;
    }

    const resp = await fetch('/api/payments/withdraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount,
        currency,
        method,
        uid: authUser.uid,
        requireBiometric: biometricEnabled,
        biometricToken,
      }),
    });
    const data = (await resp.json()) as { error?: string; reference: string };
    if (!resp.ok) {
      throw new Error(data.error || 'Withdrawal failed.');
    }

    try {
      const batch = writeBatch(db);
      const nextBalance = Math.round((profile.balance - amount) * 100) / 100;
      batch.update(doc(db, 'users', authUser.uid), {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });
      const txId = sanitizeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      batch.set(doc(db, 'transactions', txId), {
        uid: authUser.uid,
        type: 'withdrawal',
        amount,
        currency,
        method,
        reference: data.reference,
        status: 'completed',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'transactions');
    }
  };

  const handleCreateChallenge = async (payload: {
    matchId: string;
    matchTitle: string;
    creatorPick: string;
    stake: number;
  }): Promise<void> => {
    if (!authUser || !profile) return;
    const chId = sanitizeId(`ch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
      await setDoc(doc(db, 'challenges', chId), {
        creatorUid: authUser.uid,
        creatorName: profile.displayName.slice(0, 60),
        matchId: sanitizeId(payload.matchId),
        matchTitle: payload.matchTitle.slice(0, 120),
        creatorPick: payload.creatorPick.slice(0, 80),
        stake: payload.stake,
        status: 'open',
        isOpenPool: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `challenges/${chId}`);
    }
  };

  const handleAcceptChallenge = async (
    challenge: FriendChallenge,
    opponentPick: string
  ): Promise<void> => {
    if (!authUser || !profile) return;
    try {
      await updateDoc(doc(db, 'challenges', challenge.id), {
        opponentUid: authUser.uid,
        opponentName: profile.displayName.slice(0, 60),
        opponentPick: opponentPick.slice(0, 80),
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `challenges/${challenge.id}`);
    }
  };

  const handleCancelChallenge = async (challengeId: string): Promise<void> => {
    if (!authUser) return;
    try {
      await updateDoc(doc(db, 'challenges', challengeId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `challenges/${challengeId}`);
    }
  };

  const handleSettleChallenge = async (
    challenge: FriendChallenge,
    winnerUid: string
  ): Promise<void> => {
    if (!authUser) return;
    try {
      await updateDoc(doc(db, 'challenges', challenge.id), {
        status: 'settled',
        winnerUid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `challenges/${challenge.id}`);
    }
  };

  const handlePublishPick = async (payload: {
    matchId: string;
    matchTitle: string;
    selectionLabel: string;
    odds: number;
    confidence: number;
    note: string;
  }): Promise<void> => {
    if (!authUser || !profile) return;
    const pickId = sanitizeId(`pick_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    try {
      await setDoc(doc(db, 'socialPicks', pickId), {
        uid: authUser.uid,
        authorName: profile.displayName.slice(0, 60),
        authorAvatar: profile.avatarUrl || '',
        matchId: sanitizeId(payload.matchId),
        matchTitle: payload.matchTitle.slice(0, 120),
        selectionLabel: payload.selectionLabel.slice(0, 80),
        odds: payload.odds,
        confidence: payload.confidence,
        note: payload.note.slice(0, 280),
        tailCount: 0,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `socialPicks/${pickId}`);
    }
  };

  const handleTailPick = async (pick: SocialPick, slipItem: BetSlipItem): Promise<void> => {
    setBetSlip((prev) =>
      prev.some((p) => p.selectionId === slipItem.selectionId) ? prev : [...prev, slipItem]
    );
    if (authUser && !pick.id.startsWith('seed_')) {
      try {
        await updateDoc(doc(db, 'socialPicks', pick.id), {
          tailCount: pick.tailCount + 1,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if pick is not mutable
      }
    }
  };

  const availableLeagues = useMemo(() => {
    const set = new Set<string>();
    for (const m of matches) {
      if (sportFilter === 'All' || m.sport === sportFilter) {
        set.add(m.league);
      }
    }
    return Array.from(set);
  }, [matches, sportFilter]);

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (sportFilter !== 'All' && m.sport !== sportFilter) return false;
      if (leagueFilter !== 'ALL' && m.league !== leagueFilter) return false;
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.homeTeam.toLowerCase().includes(q) ||
          m.awayTeam.toLowerCase().includes(q) ||
          m.league.toLowerCase().includes(q) ||
          m.sport.toLowerCase().includes(q) ||
          m.homeCode.toLowerCase().includes(q) ||
          m.awayCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [matches, sportFilter, leagueFilter, statusFilter, searchQuery]);

  const activeMatch =
    filteredMatches.find((m) => m.id === selectedMatchId) ||
    filteredMatches[0] ||
    matches.find((m) => m.id === selectedMatchId) ||
    matches[0];

  const selectedIds = useMemo(
    () => new Set(betSlip.map((b) => b.selectionId)),
    [betSlip]
  );

  const combinedLeaderboard = useMemo(() => {
    const map = new Map<string, LeaderboardEntry>();
    for (const seed of FEATURED_TRADERS) {
      map.set(seed.uid, seed);
    }
    for (const lb of firestoreLeaderboard) {
      map.set(lb.uid, lb);
    }
    return Array.from(map.values());
  }, [firestoreLeaderboard]);

  const combinedPicks = useMemo(() => {
    const seen = new Set<string>();
    const merged: SocialPick[] = [];
    for (const p of [...firestorePicks, ...INITIAL_COMMUNITY_PICKS]) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        merged.push(p);
      }
    }
    return merged;
  }, [firestorePicks]);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'live', label: t.navLive },
    { id: 'bets', label: t.navBets },
    { id: 'social', label: t.navSocial },
    { id: 'leaderboard', label: t.navLeaderboard },
    { id: 'wallet', label: t.navWallet },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-20 lg:pb-10 transition-colors">
      {/* Top Bar Contract: Exactly 3 Zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#090D16]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Vanguard
          </button>

          {/* Zone 2: 5 concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const isCurrent = item.id === activeTab;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'wallet') {
                      setWalletOpen(true);
                    } else {
                      setActiveTab(item.id);
                    }
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isCurrent
                      ? 'border-emerald-500 text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {authUser ? (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                {t.deposit}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                {t.signIn}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Hero Spotlight Banner (Only on Live Markets tab) */}
        {activeTab === 'live' && (
          <section className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800/80 min-h-[190px] sm:min-h-[220px] flex items-end">
            {!heroImgFailed ? (
              <img
                src={HERO_STADIUM_SRC}
                alt="Floodlit stadium at night"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-[#0E1A2B] to-emerald-950" />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#090D16]/95 via-[#090D16]/80 to-[#090D16]/45" />

            <div className="relative z-10 w-full p-5 sm:p-7 flex flex-col md:flex-row md:items-end justify-between gap-5">
              <div className="max-w-2xl space-y-2">
                <div className="text-xs font-medium text-emerald-400">
                  {t.heroEyebrow}
                  {wsConnected ? ' · Live Stream Connected' : ''}
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                  {t.heroTitle}
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                  {t.heroSubtitle}
                </p>
              </div>

              {activeMatch && (
                <button
                  type="button"
                  onClick={() => setSelectedMatchId(activeMatch.id)}
                  className="self-start md:self-auto px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 text-left transition-colors shrink-0"
                >
                  <div className="text-[11px] text-emerald-300 font-mono">
                    {activeMatch.league} · {activeMatch.clock}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-white flex items-center gap-2 mt-0.5">
                    <span>
                      {activeMatch.homeCode} {activeMatch.homeScore} - {activeMatch.awayScore}{' '}
                      {activeMatch.awayCode}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Workspace Controls Bar (Language, Theme, Odds Format, Security, Wallet Balance) */}
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {authUser && profile ? (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="flex items-center gap-2 font-mono font-semibold tabular-nums text-slate-900 dark:text-white hover:text-emerald-500 transition-colors"
              >
                <Wallet className="w-4 h-4 text-emerald-500" />
                <span>{formatMoney(profile.balance, 'NGN')}</span>
              </button>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Real-Time Public Market Feed
              </span>
            )}
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-500" />
              <span>{language.toUpperCase()}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleChangeOddsFormat(
                  oddsFormat === 'decimal'
                    ? 'american'
                    : oddsFormat === 'american'
                    ? 'fractional'
                    : 'decimal'
                )
              }
              className="font-mono text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
            >
              {oddsFormat === 'decimal' ? 'DEC' : oddsFormat === 'american' ? 'US' : 'FRAC'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleTogglePush()}
              aria-label="Toggle live push notifications"
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                pushEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#0B101B]'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{pushEnabled ? 'Alerts On' : 'Alerts'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle dark and light theme"
              className="min-h-[36px] min-w-[36px] p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#0B101B] flex items-center justify-center"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#0B101B] flex items-center gap-1.5 whitespace-nowrap"
            >
              {biometricEnabled ? (
                <Fingerprint className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Settings className="w-3.5 h-3.5" />
              )}
              <span>{profile ? profile.displayName.split(' ')[0] : 'Preferences'}</span>
            </button>
          </div>
        </section>

        {/* Primary Tab Viewports */}
        {activeTab === 'live' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Center Live Match Tracker & Odds Board */}
            <div className="lg:col-span-8 space-y-6">
              {loadingMatches ? (
                <div className="h-72 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
              ) : (
                activeMatch && (
                  <LiveMatchTracker
                    match={activeMatch}
                    oddsFormat={oddsFormat}
                    selectedIds={selectedIds}
                    onSelectOption={toggleSlipItem}
                    t={t}
                  />
                )
              )}

              {/* Sport Filters & Search */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-lg overflow-x-auto w-full">
                  {(
                    [
                      { id: 'All', label: t.allSports },
                      { id: 'Virtual', label: t.virtual },
                      { id: 'Football', label: t.football },
                      { id: 'Basketball', label: t.basketball },
                      { id: 'Tennis', label: t.tennis },
                      { id: 'American Football', label: t.americanFootball },
                      { id: 'Cricket', label: t.cricket },
                      { id: 'Baseball', label: t.baseball },
                      { id: 'Ice Hockey', label: t.iceHockey },
                      { id: 'Rugby', label: t.rugby },
                      { id: 'Boxing & MMA', label: t.mma },
                      { id: 'Formula 1', label: t.formula1 },
                      { id: 'Esports', label: t.esports },
                      { id: 'Table Tennis', label: t.tableTennis },
                      { id: 'Volleyball', label: t.volleyball },
                    ] as const
                  ).map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        setSportFilter(sp.id);
                        setLeagueFilter('ALL');
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        sportFilter === sp.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 text-xs">
                      {(
                        [
                          { id: 'ALL', label: 'All' },
                          { id: 'LIVE', label: 'Live' },
                          { id: 'UPCOMING', label: 'Upcoming' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setStatusFilter(st.id)}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                            statusFilter === st.id
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    {availableLeagues.length > 1 && (
                      <select
                        aria-label="Filter by league"
                        value={leagueFilter}
                        onChange={(e) => setLeagueFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500 max-w-[190px]"
                      >
                        <option value="ALL">All Leagues ({availableLeagues.length})</option>
                        {availableLeagues.map((lg) => (
                          <option key={lg} value={lg}>
                            {lg}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {filteredMatches.length} {filteredMatches.length === 1 ? 'Match' : 'Matches'}
                    </span>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.searchPlaceholder}
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Live & Upcoming Fixtures Board */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/80 rounded-xl divide-y divide-slate-200 dark:divide-slate-800/80">
                {filteredMatches.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No fixtures match your filter.
                  </div>
                ) : (
                  filteredMatches.map((match) => {
                    const primaryMarket = match.markets[0];
                    const isTracked = activeMatch?.id === match.id;
                    return (
                      <div
                        key={match.id}
                        className={`p-4 sm:p-5 transition-colors ${
                          isTracked ? 'bg-slate-50/80 dark:bg-[#151E30]/70' : ''
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <button
                            type="button"
                            onClick={() => setSelectedMatchId(match.id)}
                            className="text-left flex-1 min-w-0 space-y-1.5 group"
                          >
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span
                                className={
                                  match.status === 'LIVE'
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : 'font-medium text-slate-500 dark:text-slate-400'
                                }
                              >
                                {match.status}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{match.league}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{match.clock}</span>
                            </div>

                            <div className="flex items-center justify-between gap-4 pr-2">
                              <div className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-emerald-500 transition-colors truncate">
                                {match.homeTeam} vs {match.awayTeam}
                              </div>
                              {match.status === 'LIVE' && (
                                <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                                  {match.homeScore} - {match.awayScore}
                                </span>
                              )}
                            </div>
                          </button>

                          {primaryMarket && (
                            <div className="flex items-center gap-2 shrink-0">
                              {primaryMarket.options.map((opt) => {
                                const active = selectedIds.has(opt.id);
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      toggleSlipItem({
                                        selectionId: opt.id,
                                        matchId: match.id,
                                        matchTitle: `${match.homeTeam} vs ${match.awayTeam}`,
                                        sport: match.sport,
                                        marketName: primaryMarket.name,
                                        selectionLabel: opt.label,
                                        odds: opt.odds,
                                        prevOdds: opt.prevOdds,
                                      })
                                    }
                                    className={`min-w-[82px] min-h-[44px] px-2.5 py-1.5 rounded-lg border text-center transition-colors ${
                                      active
                                        ? 'bg-emerald-600 border-emerald-500 text-white'
                                        : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                                    }`}
                                  >
                                    <div
                                      className={`text-[10px] truncate max-w-[74px] mx-auto ${
                                        active
                                          ? 'text-emerald-100'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {opt.label}
                                    </div>
                                    <div
                                      className={`font-mono text-xs font-bold tabular-nums ${
                                        active
                                          ? 'text-white'
                                          : opt.delta === 'up'
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : opt.delta === 'down'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-slate-900 dark:text-white'
                                      }`}
                                    >
                                      {formatOdds(opt.odds, oddsFormat)}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Desktop Persistent Bet Slip Rail */}
            <div className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
              <BetSlip
                items={betSlip}
                oddsFormat={oddsFormat}
                balance={profile?.balance ?? 0}
                isSignedIn={Boolean(authUser)}
                biometricEnabled={biometricEnabled}
                placing={placingBet}
                onRemoveItem={(id) =>
                  setBetSlip((prev) => prev.filter((item) => item.selectionId !== id))
                }
                onClearAll={() => setBetSlip([])}
                onPlaceBet={handlePlaceBet}
                onRequireSignIn={() => void handleSignIn()}
                t={t}
              />
            </div>
          </div>
        )}

        {activeTab === 'bets' && (
          <MyBetsView
            bets={bets}
            matches={matches}
            oddsFormat={oddsFormat}
            isSignedIn={Boolean(authUser)}
            onCashOut={handleCashOut}
            onRequireSignIn={() => void handleSignIn()}
            t={t}
          />
        )}

        {activeTab === 'social' && (
          <SocialHub
            matches={matches}
            challenges={challenges}
            socialPicks={combinedPicks}
            currentUid={authUser?.uid || null}
            oddsFormat={oddsFormat}
            isSignedIn={Boolean(authUser)}
            onCreateChallenge={handleCreateChallenge}
            onAcceptChallenge={handleAcceptChallenge}
            onCancelChallenge={handleCancelChallenge}
            onSettleChallenge={handleSettleChallenge}
            onPublishPick={handlePublishPick}
            onTailPick={handleTailPick}
            onRequireSignIn={() => void handleSignIn()}
            t={t}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            entries={combinedLeaderboard}
            currentUid={authUser?.uid || null}
            t={t}
          />
        )}
      </main>

      {/* Mobile Floating Bet Slip Button (Compact Thumb Zone) */}
      {betSlip.length > 0 && !mobileSlipOpen && (
        <button
          type="button"
          onClick={() => setMobileSlipOpen(true)}
          className="lg:hidden fixed bottom-16 right-4 z-40 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold shadow-lg flex items-center gap-2"
        >
          <span>{t.betSlip}</span>
          <span className="font-mono tabular-nums bg-emerald-700 px-1.5 py-0.5 rounded">
            {betSlip.length}
          </span>
        </button>
      )}

      {/* Mobile Bet Slip Sheet */}
      {mobileSlipOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end">
          <div className="w-full max-h-[85vh] overflow-y-auto bg-white dark:bg-[#111827] rounded-t-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{t.betSlip}</span>
              <button
                type="button"
                onClick={() => setMobileSlipOpen(false)}
                className="p-2 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <BetSlip
              items={betSlip}
              oddsFormat={oddsFormat}
              balance={profile?.balance ?? 0}
              isSignedIn={Boolean(authUser)}
              biometricEnabled={biometricEnabled}
              placing={placingBet}
              onRemoveItem={(id) =>
                setBetSlip((prev) => prev.filter((item) => item.selectionId !== id))
              }
              onClearAll={() => setBetSlip([])}
              onPlaceBet={handlePlaceBet}
              onRequireSignIn={() => void handleSignIn()}
              t={t}
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (<= 15% viewport height cap) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#090D16]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'live', label: t.navLive, icon: <TrendingUp className="w-4 h-4" /> },
            { id: 'bets', label: t.navBets, icon: <Wallet className="w-4 h-4" /> },
            { id: 'social', label: t.navSocial, icon: <Users className="w-4 h-4" /> },
            { id: 'leaderboard', label: t.navLeaderboard, icon: <Trophy className="w-4 h-4" /> },
            { id: 'wallet', label: t.navWallet, icon: <Wallet className="w-4 h-4" /> },
          ] as const
        ).map((item) => {
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'wallet') {
                  setWalletOpen(true);
                } else {
                  setActiveTab(item.id);
                }
              }}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span className="truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Live Push Notification Toasts */}
      {notifications.length > 0 && (
        <div className="fixed top-16 right-4 z-50 space-y-2 w-80 max-w-[calc(100vw-2rem)]">
          {notifications.map((n) => (
            <div
              key={n.id}
              className="p-3.5 rounded-xl bg-white dark:bg-[#111827] border border-emerald-500/40 shadow-xl flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {n.title}
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-200 mt-0.5">
                  {n.body}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setNotifications((prev) => prev.filter((item) => item.id !== n.id))
                }
                aria-label="Dismiss alert"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      <WalletModal
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        balance={profile?.balance ?? 0}
        transactions={transactions}
        biometricEnabled={biometricEnabled}
        isSignedIn={Boolean(authUser)}
        onDeposit={handleDeposit}
        onWithdraw={handleWithdraw}
        onRequireSignIn={() => void handleSignIn()}
        t={t}
      />

      <ProfileSecurityModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        language={language}
        theme={theme}
        oddsFormat={oddsFormat}
        biometricEnabled={biometricEnabled}
        pushEnabled={pushEnabled}
        onChangeLanguage={handleChangeLanguage}
        onChangeTheme={handleChangeTheme}
        onChangeOddsFormat={handleChangeOddsFormat}
        onToggleBiometric={handleToggleBiometric}
        onTogglePush={handleTogglePush}
        onSendTestPush={handleSendTestPush}
        onSignOut={handleSignOut}
        onSignIn={handleSignIn}
        t={t}
      />
    </div>
  );
}
