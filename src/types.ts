export type SportType =
  | 'All'
  | 'Virtual'
  | 'Football'
  | 'Basketball'
  | 'Tennis'
  | 'American Football'
  | 'Cricket'
  | 'Baseball'
  | 'Ice Hockey'
  | 'Rugby'
  | 'Boxing & MMA'
  | 'Formula 1'
  | 'Esports'
  | 'Table Tennis'
  | 'Volleyball';
export type LanguageCode = 'en' | 'es' | 'fr' | 'de' | 'ja';
export type OddsFormat = 'decimal' | 'american' | 'fractional';
export type ThemeMode = 'dark' | 'light';
export type CurrencyCode = 'NGN' | 'USD' | 'EUR' | 'GBP' | 'JPY';
export type PaymentMethod = 'card' | 'bank_transfer' | 'apple_pay' | 'sepa' | 'usdc';

export interface OddsOption {
  id: string;
  label: string;
  odds: number;
  prevOdds: number;
  delta: 'up' | 'down' | 'none';
}

export interface Market {
  id: string;
  name: string;
  options: OddsOption[];
}

export interface MatchEvent {
  id: string;
  minute: string;
  type: 'goal' | 'card' | 'corner' | 'shot' | 'point' | 'momentum';
  team: 'home' | 'away';
  text: string;
}

export interface MatchTelemetry {
  possessionHome: number;
  shotsHome: number;
  shotsAway: number;
  shotsOnTargetHome: number;
  shotsOnTargetAway: number;
  cornersHome: number;
  cornersAway: number;
  dangerousAttacksHome: number;
  dangerousAttacksAway: number;
  ballX: number;
  ballY: number;
  momentum: number[];
}

export interface LiveMatch {
  id: string;
  sport: Exclude<SportType, 'All'>;
  league: string;
  venue: string;
  status: 'LIVE' | 'UPCOMING';
  clock: string;
  minuteNum: number;
  homeTeam: string;
  awayTeam: string;
  homeCode: string;
  awayCode: string;
  homeScore: number;
  awayScore: number;
  featured: boolean;
  markets: Market[];
  telemetry: MatchTelemetry;
  events: MatchEvent[];
}

export interface BetSlipItem {
  selectionId: string;
  matchId: string;
  matchTitle: string;
  sport: string;
  marketName: string;
  selectionLabel: string;
  odds: number;
  prevOdds?: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  balance: number;
  language: LanguageCode;
  theme: ThemeMode;
  oddsFormat: OddsFormat;
  pushEnabled: boolean;
  biometricEnabled: boolean;
  biometricCredentialId?: string;
}

export interface PlacedBet {
  id: string;
  uid: string;
  matchId: string;
  matchTitle: string;
  sport: string;
  marketName: string;
  selectionLabel: string;
  odds: number;
  stake: number;
  potentialPayout: number;
  status: 'active' | 'won' | 'lost' | 'cashed_out';
  cashoutAmount?: number;
  betType: 'single' | 'parlay';
  createdAtMs: number;
}

export interface WalletTransaction {
  id: string;
  uid: string;
  type: 'deposit' | 'withdrawal' | 'wager' | 'payout' | 'cashout';
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod | 'wallet';
  reference: string;
  status: 'completed' | 'pending';
  createdAtMs: number;
}

export interface FriendChallenge {
  id: string;
  creatorUid: string;
  creatorName: string;
  opponentUid?: string;
  opponentName?: string;
  matchId: string;
  matchTitle: string;
  creatorPick: string;
  opponentPick?: string;
  stake: number;
  status: 'open' | 'accepted' | 'settled' | 'cancelled';
  winnerUid?: string;
  isOpenPool: boolean;
  createdAtMs: number;
}

export interface SocialPick {
  id: string;
  uid: string;
  authorName: string;
  authorAvatar?: string;
  matchId: string;
  matchTitle: string;
  selectionLabel: string;
  odds: number;
  confidence: number;
  note: string;
  tailCount: number;
  isPublic: boolean;
  createdAtMs: number;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  language: LanguageCode;
  netProfit: number;
  winRate: number;
  totalWagered: number;
  streak: number;
  rankTier: 'Bronze' | 'Silver' | 'Gold' | 'Diamond';
  isPublic: boolean;
}

export interface LiveNotification {
  id: string;
  title: string;
  body: string;
  matchId?: string;
  timestamp: number;
}
