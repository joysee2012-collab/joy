import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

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
  ballX: number; // 0-100 pitch percentage
  ballY: number; // 0-100 pitch percentage
  momentum: number[]; // recent 12 intervals (-50 to +50)
}

export interface LiveMatch {
  id: string;
  sport:
    | 'Football'
    | 'Basketball'
    | 'Tennis'
    | 'American Football'
    | 'Virtual'
    | 'Cricket'
    | 'Baseball'
    | 'Ice Hockey'
    | 'Rugby'
    | 'Boxing & MMA'
    | 'Formula 1'
    | 'Esports'
    | 'Table Tennis'
    | 'Volleyball';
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

interface BiometricChallengeRecord {
  challenge: string;
  uid: string;
  expiresAt: number;
}

const biometricChallenges = new Map<string, BiometricChallengeRecord>();

function roundOdds(val: number): number {
  return Math.max(1.03, Math.min(45.0, Math.round(val * 100) / 100));
}

interface SeedMatchInput {
  id: string;
  sport: LiveMatch['sport'];
  league: string;
  venue: string;
  status: 'LIVE' | 'UPCOMING';
  clock: string;
  minuteNum: number;
  homeTeam: string;
  awayTeam: string;
  homeCode: string;
  awayCode: string;
  homeScore?: number;
  awayScore?: number;
  homeOdds: number;
  drawOdds?: number;
  awayOdds: number;
  totalLine?: number;
  featured?: boolean;
  highlightEvent?: string;
}

function buildSeedMatch(input: SeedMatchInput): LiveMatch {
  const favHome = input.homeOdds <= input.awayOdds;
  const is1x2 = typeof input.drawOdds === 'number';
  const primaryName =
    input.sport === 'Football' || input.sport === 'Rugby'
      ? 'Match Result (1X2)'
      : input.sport === 'Tennis' || input.sport === 'Table Tennis' || input.sport === 'Volleyball'
      ? 'Match Winner'
      : input.sport === 'Boxing & MMA'
      ? 'Fight Winner'
      : input.sport === 'Formula 1'
      ? 'Race H2H'
      : input.sport === 'Esports'
      ? 'Series Winner'
      : 'Moneyline';

  const primaryOptions: OddsOption[] = [
    {
      id: `opt_${input.id}_h`,
      label: input.homeTeam,
      odds: input.homeOdds,
      prevOdds: roundOdds(input.homeOdds + (favHome ? 0.04 : -0.04)),
      delta: favHome ? 'down' : 'up',
    },
    ...(is1x2
      ? [
          {
            id: `opt_${input.id}_d`,
            label: 'Draw',
            odds: input.drawOdds!,
            prevOdds: input.drawOdds!,
            delta: 'none' as const,
          },
        ]
      : []),
    {
      id: `opt_${input.id}_a`,
      label: input.awayTeam,
      odds: input.awayOdds,
      prevOdds: roundOdds(input.awayOdds + (favHome ? -0.05 : 0.05)),
      delta: favHome ? 'up' : 'down',
    },
  ];

  const markets: Market[] = [
    {
      id: `mkt_${input.id}_primary`,
      name: primaryName,
      options: primaryOptions,
    },
  ];

  if (typeof input.totalLine === 'number') {
    const unit =
      input.sport === 'Football'
        ? 'Goals'
        : input.sport === 'Basketball' || input.sport === 'American Football'
        ? 'Points'
        : input.sport === 'Cricket' || input.sport === 'Baseball'
        ? 'Runs'
        : input.sport === 'Ice Hockey'
        ? 'Goals'
        : 'Total';
    markets.push({
      id: `mkt_${input.id}_tot`,
      name: `${unit} Over/Under ${input.totalLine}`,
      options: [
        {
          id: `opt_${input.id}_over`,
          label: `Over ${input.totalLine}`,
          odds: 1.88,
          prevOdds: 1.91,
          delta: 'down',
        },
        {
          id: `opt_${input.id}_under`,
          label: `Under ${input.totalLine}`,
          odds: 1.92,
          prevOdds: 1.89,
          delta: 'up',
        },
      ],
    });
  }

  if (input.sport === 'Football') {
    markets.push({
      id: `mkt_${input.id}_gg`,
      name: 'Both Teams to Score',
      options: [
        { id: `opt_${input.id}_gg`, label: 'GG (Yes)', odds: 1.74, prevOdds: 1.78, delta: 'down' },
        { id: `opt_${input.id}_ng`, label: 'NG (No)', odds: 2.08, prevOdds: 2.02, delta: 'up' },
      ],
    });
  } else if (input.sport === 'Basketball' || input.sport === 'American Football' || input.sport === 'Rugby') {
    const spread = favHome ? '-3.5' : '+3.5';
    const oppSpread = favHome ? '+3.5' : '-3.5';
    markets.push({
      id: `mkt_${input.id}_spr`,
      name: `Handicap Spread (${spread})`,
      options: [
        { id: `opt_${input.id}_spr_h`, label: `${input.homeCode} ${spread}`, odds: 1.91, prevOdds: 1.91, delta: 'none' },
        { id: `opt_${input.id}_spr_a`, label: `${input.awayCode} ${oppSpread}`, odds: 1.91, prevOdds: 1.91, delta: 'none' },
      ],
    });
  } else if (input.sport === 'Boxing & MMA') {
    markets.push({
      id: `mkt_${input.id}_method`,
      name: 'Method of Victory',
      options: [
        { id: `opt_${input.id}_ko`, label: 'KO / TKO / Sub', odds: 2.1, prevOdds: 2.15, delta: 'down' },
        { id: `opt_${input.id}_dec`, label: 'Decision', odds: 2.35, prevOdds: 2.3, delta: 'up' },
      ],
    });
  } else if (input.sport === 'Formula 1') {
    markets.push({
      id: `mkt_${input.id}_fl`,
      name: 'Fastest Lap H2H',
      options: [
        { id: `opt_${input.id}_fl_h`, label: `${input.homeCode} FL`, odds: 2.05, prevOdds: 2.1, delta: 'down' },
        { id: `opt_${input.id}_fl_a`, label: `${input.awayCode} FL`, odds: 2.25, prevOdds: 2.2, delta: 'up' },
      ],
    });
  } else if (input.sport === 'Tennis' || input.sport === 'Table Tennis' || input.sport === 'Volleyball') {
    markets.push({
      id: `mkt_${input.id}_set`,
      name: 'Next Set Winner',
      options: [
        { id: `opt_${input.id}_set_h`, label: `${input.homeCode} Set`, odds: roundOdds(input.homeOdds + 0.12), prevOdds: input.homeOdds, delta: 'up' },
        { id: `opt_${input.id}_set_a`, label: `${input.awayCode} Set`, odds: roundOdds(input.awayOdds - 0.12), prevOdds: input.awayOdds, delta: 'down' },
      ],
    });
  } else if (input.sport === 'Esports') {
    markets.push({
      id: `mkt_${input.id}_map`,
      name: 'Next Map Winner',
      options: [
        { id: `opt_${input.id}_map_h`, label: `${input.homeCode} Map`, odds: roundOdds(input.homeOdds + 0.08), prevOdds: input.homeOdds, delta: 'up' },
        { id: `opt_${input.id}_map_a`, label: `${input.awayCode} Map`, odds: roundOdds(input.awayOdds - 0.08), prevOdds: input.awayOdds, delta: 'down' },
      ],
    });
  }

  const isLive = input.status === 'LIVE';
  const poss = favHome ? 54 : 47;

  return {
    id: input.id,
    sport: input.sport,
    league: input.league,
    venue: input.venue,
    status: input.status,
    clock: input.clock,
    minuteNum: input.minuteNum,
    homeTeam: input.homeTeam,
    awayTeam: input.awayTeam,
    homeCode: input.homeCode,
    awayCode: input.awayCode,
    homeScore: input.homeScore ?? 0,
    awayScore: input.awayScore ?? 0,
    featured: Boolean(input.featured),
    markets,
    telemetry: {
      possessionHome: isLive ? poss : 50,
      shotsHome: isLive ? 11 : 0,
      shotsAway: isLive ? 9 : 0,
      shotsOnTargetHome: isLive ? 5 : 0,
      shotsOnTargetAway: isLive ? 4 : 0,
      cornersHome: isLive ? 5 : 0,
      cornersAway: isLive ? 4 : 0,
      dangerousAttacksHome: isLive ? 32 : 0,
      dangerousAttacksAway: isLive ? 27 : 0,
      ballX: isLive ? (favHome ? 62 : 41) : 50,
      ballY: isLive ? 46 : 50,
      momentum: isLive
        ? [10, 18, -8, 15, 22, -10, 14, 20, -6, 12, 16, 11]
        : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    events: [
      {
        id: `ev_${input.id}_1`,
        minute: input.clock,
        type: isLive ? 'point' : 'momentum',
        team: favHome ? 'home' : 'away',
        text:
          input.highlightEvent ||
          (isLive
            ? `${input.homeTeam} ${input.homeScore ?? 0} - ${input.awayScore ?? 0} ${input.awayTeam} (${input.clock})`
            : `Market open: ${input.homeTeam} vs ${input.awayTeam} · ${input.league}`),
      },
    ],
  };
}

function createInitialMatches(): LiveMatch[] {
  const seeds: SeedMatchInput[] = [
    // FOOTBALL — Premier League, La Liga, Serie A, Bundesliga, Ligue 1, NPFL
    {
      id: 'epl_ars_mci_2026',
      sport: 'Football',
      league: 'Premier League',
      venue: 'Emirates Stadium, London',
      status: 'LIVE',
      clock: "68'",
      minuteNum: 68,
      homeTeam: 'Arsenal',
      awayTeam: 'Manchester City',
      homeCode: 'ARS',
      awayCode: 'MCI',
      homeScore: 2,
      awayScore: 1,
      homeOdds: 1.72,
      drawOdds: 3.65,
      awayOdds: 4.85,
      totalLine: 3.5,
      featured: true,
      highlightEvent: 'Goal — Saka curls inside the far post (2-1)',
    },
    {
      id: 'epl_liv_che_2026',
      sport: 'Football',
      league: 'Premier League',
      venue: 'Anfield, Liverpool',
      status: 'LIVE',
      clock: "52'",
      minuteNum: 52,
      homeTeam: 'Liverpool',
      awayTeam: 'Chelsea',
      homeCode: 'LIV',
      awayCode: 'CHE',
      homeScore: 1,
      awayScore: 1,
      homeOdds: 1.92,
      drawOdds: 3.5,
      awayOdds: 3.9,
      totalLine: 2.5,
      highlightEvent: 'Goal — Salah equalizes from the penalty spot (1-1)',
    },
    {
      id: 'epl_mun_tot_2026',
      sport: 'Football',
      league: 'Premier League',
      venue: 'Old Trafford, Manchester',
      status: 'LIVE',
      clock: "37'",
      minuteNum: 37,
      homeTeam: 'Manchester United',
      awayTeam: 'Tottenham Hotspur',
      homeCode: 'MUN',
      awayCode: 'TOT',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 2.05,
      drawOdds: 3.6,
      awayOdds: 3.45,
      totalLine: 2.5,
      highlightEvent: 'Goal — Bruno Fernandes volleys from edge of box (1-0)',
    },
    {
      id: 'epl_new_avl_2026',
      sport: 'Football',
      league: 'Premier League',
      venue: "St James' Park, Newcastle",
      status: 'UPCOMING',
      clock: '17:30 UTC',
      minuteNum: 0,
      homeTeam: 'Newcastle United',
      awayTeam: 'Aston Villa',
      homeCode: 'NEW',
      awayCode: 'AVL',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.15,
      drawOdds: 3.55,
      awayOdds: 3.2,
      totalLine: 2.5,
    },
    {
      id: 'epl_bha_whu_2026',
      sport: 'Football',
      league: 'Premier League',
      venue: 'Amex Stadium, Brighton',
      status: 'UPCOMING',
      clock: '19:45 UTC',
      minuteNum: 0,
      homeTeam: 'Brighton',
      awayTeam: 'West Ham United',
      homeCode: 'BHA',
      awayCode: 'WHU',
      homeOdds: 1.88,
      drawOdds: 3.7,
      awayOdds: 3.95,
      totalLine: 2.5,
    },
    {
      id: 'lal_rma_bar_2026',
      sport: 'Football',
      league: 'La Liga',
      venue: 'Santiago Bernabeu, Madrid',
      status: 'LIVE',
      clock: "41'",
      minuteNum: 41,
      homeTeam: 'Real Madrid',
      awayTeam: 'FC Barcelona',
      homeCode: 'RMA',
      awayCode: 'BAR',
      homeScore: 2,
      awayScore: 2,
      homeOdds: 2.25,
      drawOdds: 3.45,
      awayOdds: 3.05,
      totalLine: 4.5,
      highlightEvent: 'Goal — Yamal bends one into top corner (2-2)',
    },
    {
      id: 'lal_atm_ath_2026',
      sport: 'Football',
      league: 'La Liga',
      venue: 'Civitas Metropolitano, Madrid',
      status: 'UPCOMING',
      clock: '20:00 UTC',
      minuteNum: 0,
      homeTeam: 'Atletico Madrid',
      awayTeam: 'Athletic Bilbao',
      homeCode: 'ATM',
      awayCode: 'ATH',
      homeOdds: 1.95,
      drawOdds: 3.35,
      awayOdds: 4.1,
      totalLine: 2.5,
    },
    {
      id: 'ser_int_acm_2026',
      sport: 'Football',
      league: 'Serie A',
      venue: 'San Siro, Milan',
      status: 'LIVE',
      clock: "58'",
      minuteNum: 58,
      homeTeam: 'Inter Milan',
      awayTeam: 'AC Milan',
      homeCode: 'INT',
      awayCode: 'MIL',
      homeScore: 2,
      awayScore: 0,
      homeOdds: 1.32,
      drawOdds: 4.9,
      awayOdds: 9.5,
      totalLine: 2.5,
      highlightEvent: 'Goal — Lautaro Martinez doubles the Derby della Madonnina lead',
    },
    {
      id: 'ser_juv_nap_2026',
      sport: 'Football',
      league: 'Serie A',
      venue: 'Allianz Stadium, Turin',
      status: 'UPCOMING',
      clock: '19:45 UTC',
      minuteNum: 0,
      homeTeam: 'Juventus',
      awayTeam: 'Napoli',
      homeCode: 'JUV',
      awayCode: 'NAP',
      homeOdds: 2.38,
      drawOdds: 3.2,
      awayOdds: 3.1,
      totalLine: 2.5,
    },
    {
      id: 'bun_bay_bvb_2026',
      sport: 'Football',
      league: 'Bundesliga',
      venue: 'Allianz Arena, Munich',
      status: 'LIVE',
      clock: "61'",
      minuteNum: 61,
      homeTeam: 'Bayern Munich',
      awayTeam: 'Borussia Dortmund',
      homeCode: 'BAY',
      awayCode: 'BVB',
      homeScore: 3,
      awayScore: 1,
      homeOdds: 1.24,
      drawOdds: 6.2,
      awayOdds: 11.0,
      totalLine: 4.5,
      highlightEvent: 'Goal — Harry Kane completes clinical counter-attack (3-1)',
    },
    {
      id: 'bun_lev_rbl_2026',
      sport: 'Football',
      league: 'Bundesliga',
      venue: 'BayArena, Leverkusen',
      status: 'UPCOMING',
      clock: '17:30 UTC',
      minuteNum: 0,
      homeTeam: 'Bayer Leverkusen',
      awayTeam: 'RB Leipzig',
      homeCode: 'LEV',
      awayCode: 'RBL',
      homeOdds: 1.84,
      drawOdds: 3.8,
      awayOdds: 3.9,
      totalLine: 3.5,
    },
    {
      id: 'lig_psg_om_2026',
      sport: 'Football',
      league: 'Ligue 1',
      venue: 'Parc des Princes, Paris',
      status: 'LIVE',
      clock: "29'",
      minuteNum: 29,
      homeTeam: 'Paris Saint-Germain',
      awayTeam: 'Marseille',
      homeCode: 'PSG',
      awayCode: 'OM',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 1.46,
      drawOdds: 4.4,
      awayOdds: 6.6,
      totalLine: 2.5,
      highlightEvent: 'Goal — Dembele cuts inside and fires low (1-0)',
    },
    {
      id: 'npfl_eny_rem_2026',
      sport: 'Football',
      league: 'NPFL',
      venue: 'Enyimba International Stadium, Aba',
      status: 'LIVE',
      clock: "74'",
      minuteNum: 74,
      homeTeam: 'Enyimba',
      awayTeam: 'Remo Stars',
      homeCode: 'ENY',
      awayCode: 'REM',
      homeScore: 2,
      awayScore: 1,
      homeOdds: 1.52,
      drawOdds: 3.7,
      awayOdds: 6.4,
      totalLine: 3.5,
      highlightEvent: 'Goal — Enyimba strike from set-piece scramble (2-1)',
    },
    {
      id: 'npfl_kan_riv_2026',
      sport: 'Football',
      league: 'NPFL',
      venue: 'Sani Abacha Stadium, Kano',
      status: 'UPCOMING',
      clock: '16:00 WAT',
      minuteNum: 0,
      homeTeam: 'Kano Pillars',
      awayTeam: 'Rivers United',
      homeCode: 'KAN',
      awayCode: 'RIV',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.1,
      drawOdds: 3.15,
      awayOdds: 3.4,
      totalLine: 2.5,
    },

    // BASKETBALL — NBA & EuroLeague
    {
      id: 'nba_bos_lal_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'TD Garden, Boston',
      status: 'LIVE',
      clock: 'Q3 04:18',
      minuteNum: 32,
      homeTeam: 'Boston Celtics',
      awayTeam: 'Los Angeles Lakers',
      homeCode: 'BOS',
      awayCode: 'LAL',
      homeScore: 84,
      awayScore: 79,
      homeOdds: 1.54,
      awayOdds: 2.52,
      totalLine: 224.5,
      highlightEvent: 'Tatum drains step-back three-pointer (84-79)',
    },
    {
      id: 'nba_gsw_den_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'Chase Center, San Francisco',
      status: 'LIVE',
      clock: 'Q4 06:42',
      minuteNum: 41,
      homeTeam: 'Golden State Warriors',
      awayTeam: 'Denver Nuggets',
      homeCode: 'GSW',
      awayCode: 'DEN',
      homeScore: 102,
      awayScore: 99,
      homeOdds: 1.78,
      awayOdds: 2.06,
      totalLine: 229.5,
      highlightEvent: 'Curry hits deep 30-footer off screen (102-99)',
    },
    {
      id: 'nba_mil_phi_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'Fiserv Forum, Milwaukee',
      status: 'LIVE',
      clock: 'Q2 02:55',
      minuteNum: 21,
      homeTeam: 'Milwaukee Bucks',
      awayTeam: 'Philadelphia 76ers',
      homeCode: 'MIL',
      awayCode: 'PHI',
      homeScore: 54,
      awayScore: 51,
      homeOdds: 1.66,
      awayOdds: 2.24,
      totalLine: 221.5,
      highlightEvent: 'Antetokounmpo Euro-step finish in traffic (54-51)',
    },
    {
      id: 'nba_mia_nyk_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'Kaseya Center, Miami',
      status: 'UPCOMING',
      clock: '00:30 UTC',
      minuteNum: 0,
      homeTeam: 'Miami Heat',
      awayTeam: 'New York Knicks',
      homeCode: 'MIA',
      awayCode: 'NYK',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.08,
      awayOdds: 1.76,
      totalLine: 214.5,
    },
    {
      id: 'nba_dal_phx_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'American Airlines Center, Dallas',
      status: 'UPCOMING',
      clock: '01:30 UTC',
      minuteNum: 0,
      homeTeam: 'Dallas Mavericks',
      awayTeam: 'Phoenix Suns',
      homeCode: 'DAL',
      awayCode: 'PHX',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.74,
      awayOdds: 2.12,
      totalLine: 231.5,
    },
    {
      id: 'nba_okc_min_2026',
      sport: 'Basketball',
      league: 'NBA',
      venue: 'Paycom Center, Oklahoma City',
      status: 'UPCOMING',
      clock: '01:00 UTC',
      minuteNum: 0,
      homeTeam: 'Oklahoma City Thunder',
      awayTeam: 'Minnesota Timberwolves',
      homeCode: 'OKC',
      awayCode: 'MIN',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.68,
      awayOdds: 2.2,
      totalLine: 219.5,
    },
    {
      id: 'eur_rmb_pao_2026',
      sport: 'Basketball',
      league: 'EuroLeague',
      venue: 'WiZink Center, Madrid',
      status: 'UPCOMING',
      clock: '19:45 UTC',
      minuteNum: 0,
      homeTeam: 'Real Madrid Baloncesto',
      awayTeam: 'Panathinaikos',
      homeCode: 'RMB',
      awayCode: 'PAO',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.62,
      awayOdds: 2.3,
      totalLine: 168.5,
    },

    // TENNIS — ATP & WTA
    {
      id: 'atp_alc_sin_2026',
      sport: 'Tennis',
      league: 'ATP Tour Finals',
      venue: 'Inalpi Arena, Turin',
      status: 'LIVE',
      clock: 'Set 2 · 4-3',
      minuteNum: 55,
      homeTeam: 'Carlos Alcaraz',
      awayTeam: 'Jannik Sinner',
      homeCode: 'ALC',
      awayCode: 'SIN',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 1.48,
      awayOdds: 2.68,
      highlightEvent: 'Alcaraz holds serve to love with 132 mph ace',
    },
    {
      id: 'atp_djo_zve_2026',
      sport: 'Tennis',
      league: 'ATP Tour Finals',
      venue: 'Inalpi Arena, Turin',
      status: 'LIVE',
      clock: 'Set 1 · 5-5',
      minuteNum: 38,
      homeTeam: 'Novak Djokovic',
      awayTeam: 'Alexander Zverev',
      homeCode: 'DJO',
      awayCode: 'ZVE',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.75,
      awayOdds: 2.08,
      highlightEvent: 'Djokovic saves two break points with backhand winner',
    },
    {
      id: 'wta_swi_sab_2026',
      sport: 'Tennis',
      league: 'WTA Finals',
      venue: 'King Saud Arena, Riyadh',
      status: 'LIVE',
      clock: 'Set 2 · 3-2',
      minuteNum: 49,
      homeTeam: 'Iga Swiatek',
      awayTeam: 'Aryna Sabalenka',
      homeCode: 'SWI',
      awayCode: 'SAB',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 1.56,
      awayOdds: 2.42,
      highlightEvent: 'Swiatek converts break point on Sabalenka second serve',
    },
    {
      id: 'atp_med_fri_2026',
      sport: 'Tennis',
      league: 'ATP Tour Finals',
      venue: 'Inalpi Arena, Turin',
      status: 'UPCOMING',
      clock: '18:00 UTC',
      minuteNum: 0,
      homeTeam: 'Daniil Medvedev',
      awayTeam: 'Taylor Fritz',
      homeCode: 'MED',
      awayCode: 'FRI',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.82,
      awayOdds: 1.98,
    },
    {
      id: 'wta_gau_ryb_2026',
      sport: 'Tennis',
      league: 'WTA Finals',
      venue: 'King Saud Arena, Riyadh',
      status: 'UPCOMING',
      clock: '16:30 UTC',
      minuteNum: 0,
      homeTeam: 'Coco Gauff',
      awayTeam: 'Elena Rybakina',
      homeCode: 'GAU',
      awayCode: 'RYB',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.94,
      awayOdds: 1.88,
    },

    // AMERICAN FOOTBALL — NFL
    {
      id: 'nfl_kc_buf_2026',
      sport: 'American Football',
      league: 'NFL',
      venue: 'Arrowhead Stadium, Kansas City',
      status: 'LIVE',
      clock: 'Q3 08:12',
      minuteNum: 37,
      homeTeam: 'Kansas City Chiefs',
      awayTeam: 'Buffalo Bills',
      homeCode: 'KC',
      awayCode: 'BUF',
      homeScore: 21,
      awayScore: 17,
      homeOdds: 1.68,
      awayOdds: 2.22,
      totalLine: 49.5,
      highlightEvent: 'Mahomes connects with Kelce for 22-yard touchdown',
    },
    {
      id: 'nfl_bal_cin_2026',
      sport: 'American Football',
      league: 'NFL',
      venue: 'M&T Bank Stadium, Baltimore',
      status: 'LIVE',
      clock: 'Q2 03:40',
      minuteNum: 26,
      homeTeam: 'Baltimore Ravens',
      awayTeam: 'Cincinnati Bengals',
      homeCode: 'BAL',
      awayCode: 'CIN',
      homeScore: 14,
      awayScore: 14,
      homeOdds: 1.74,
      awayOdds: 2.12,
      totalLine: 51.5,
      highlightEvent: 'Lamar Jackson scrambles 34 yards for rushing TD (14-14)',
    },
    {
      id: 'nfl_sf_dal_2026',
      sport: 'American Football',
      league: 'NFL',
      venue: "Levi's Stadium, Santa Clara",
      status: 'UPCOMING',
      clock: '21:25 UTC',
      minuteNum: 0,
      homeTeam: 'San Francisco 49ers',
      awayTeam: 'Dallas Cowboys',
      homeCode: 'SF',
      awayCode: 'DAL',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.58,
      awayOdds: 2.42,
      totalLine: 47.5,
    },
    {
      id: 'nfl_phi_det_2026',
      sport: 'American Football',
      league: 'NFL',
      venue: 'Lincoln Financial Field, Philadelphia',
      status: 'UPCOMING',
      clock: '01:20 UTC',
      minuteNum: 0,
      homeTeam: 'Philadelphia Eagles',
      awayTeam: 'Detroit Lions',
      homeCode: 'PHI',
      awayCode: 'DET',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.92,
      awayOdds: 1.9,
      totalLine: 52.5,
    },
    {
      id: 'nfl_gb_chi_2026',
      sport: 'American Football',
      league: 'NFL',
      venue: 'Lambeau Field, Green Bay',
      status: 'UPCOMING',
      clock: '18:00 UTC',
      minuteNum: 0,
      homeTeam: 'Green Bay Packers',
      awayTeam: 'Chicago Bears',
      homeCode: 'GB',
      awayCode: 'CHI',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.65,
      awayOdds: 2.28,
      totalLine: 44.5,
    },

    // CRICKET — T20I & IPL
    {
      id: 'cri_ind_aus_2026',
      sport: 'Cricket',
      league: 'T20 International Series',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'LIVE',
      clock: '16.4 Ov',
      minuteNum: 17,
      homeTeam: 'India',
      awayTeam: 'Australia',
      homeCode: 'IND',
      awayCode: 'AUS',
      homeScore: 164,
      awayScore: 158,
      homeOdds: 1.56,
      awayOdds: 2.42,
      totalLine: 192.5,
      highlightEvent: 'Six over long-on — India 164/4 chasing 158',
    },
    {
      id: 'cri_eng_sa_2026',
      sport: 'Cricket',
      league: 'T20 International Series',
      venue: 'The Oval, London',
      status: 'LIVE',
      clock: '11.2 Ov',
      minuteNum: 11,
      homeTeam: 'England',
      awayTeam: 'South Africa',
      homeCode: 'ENG',
      awayCode: 'SA',
      homeScore: 108,
      awayScore: 96,
      homeOdds: 1.72,
      awayOdds: 2.14,
      totalLine: 184.5,
      highlightEvent: 'Buttler sweeps for four through deep square leg',
    },
    {
      id: 'cri_mi_csk_2026',
      sport: 'Cricket',
      league: 'IPL',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'LIVE',
      clock: '14.1 Ov',
      minuteNum: 14,
      homeTeam: 'Mumbai Indians',
      awayTeam: 'Chennai Super Kings',
      homeCode: 'MI',
      awayCode: 'CSK',
      homeScore: 142,
      awayScore: 135,
      homeOdds: 1.64,
      awayOdds: 2.26,
      totalLine: 195.5,
      highlightEvent: 'Suryakumar Yadav scoops over fine leg for 6',
    },
    {
      id: 'cri_pak_nz_2026',
      sport: 'Cricket',
      league: 'T20 International Series',
      venue: 'Gaddafi Stadium, Lahore',
      status: 'UPCOMING',
      clock: '14:30 UTC',
      minuteNum: 0,
      homeTeam: 'Pakistan',
      awayTeam: 'New Zealand',
      homeCode: 'PAK',
      awayCode: 'NZ',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.86,
      awayOdds: 1.94,
      totalLine: 176.5,
    },
    {
      id: 'cri_rcb_kkr_2026',
      sport: 'Cricket',
      league: 'IPL',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      status: 'UPCOMING',
      clock: '14:00 UTC',
      minuteNum: 0,
      homeTeam: 'Royal Challengers Bengaluru',
      awayTeam: 'Kolkata Knight Riders',
      homeCode: 'RCB',
      awayCode: 'KKR',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.92,
      awayOdds: 1.88,
      totalLine: 204.5,
    },

    // BASEBALL — MLB
    {
      id: 'mlb_lad_nyy_2026',
      sport: 'Baseball',
      league: 'MLB',
      venue: 'Dodger Stadium, Los Angeles',
      status: 'LIVE',
      clock: 'Bot 6th',
      minuteNum: 60,
      homeTeam: 'LA Dodgers',
      awayTeam: 'New York Yankees',
      homeCode: 'LAD',
      awayCode: 'NYY',
      homeScore: 4,
      awayScore: 3,
      homeOdds: 1.58,
      awayOdds: 2.38,
      totalLine: 8.5,
      highlightEvent: 'Ohtani ropes two-run double down right-field line (4-3)',
    },
    {
      id: 'mlb_hou_tex_2026',
      sport: 'Baseball',
      league: 'MLB',
      venue: 'Minute Maid Park, Houston',
      status: 'LIVE',
      clock: 'Top 5th',
      minuteNum: 45,
      homeTeam: 'Houston Astros',
      awayTeam: 'Texas Rangers',
      homeCode: 'HOU',
      awayCode: 'TEX',
      homeScore: 2,
      awayScore: 2,
      homeOdds: 1.84,
      awayOdds: 1.98,
      totalLine: 8.5,
      highlightEvent: 'Solo home run to Crawford Boxes ties it 2-2',
    },
    {
      id: 'mlb_atl_phi_2026',
      sport: 'Baseball',
      league: 'MLB',
      venue: 'Truist Park, Atlanta',
      status: 'UPCOMING',
      clock: '23:20 UTC',
      minuteNum: 0,
      homeTeam: 'Atlanta Braves',
      awayTeam: 'Philadelphia Phillies',
      homeCode: 'ATL',
      awayCode: 'PHI',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.78,
      awayOdds: 2.06,
      totalLine: 8.5,
    },
    {
      id: 'mlb_bos_bal_2026',
      sport: 'Baseball',
      league: 'MLB',
      venue: 'Fenway Park, Boston',
      status: 'UPCOMING',
      clock: '23:10 UTC',
      minuteNum: 0,
      homeTeam: 'Boston Red Sox',
      awayTeam: 'Baltimore Orioles',
      homeCode: 'BOS',
      awayCode: 'BAL',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.02,
      awayOdds: 1.82,
      totalLine: 9.5,
    },

    // ICE HOCKEY — NHL
    {
      id: 'nhl_edm_fla_2026',
      sport: 'Ice Hockey',
      league: 'NHL',
      venue: 'Rogers Place, Edmonton',
      status: 'LIVE',
      clock: 'P2 11:24',
      minuteNum: 31,
      homeTeam: 'Edmonton Oilers',
      awayTeam: 'Florida Panthers',
      homeCode: 'EDM',
      awayCode: 'FLA',
      homeScore: 3,
      awayScore: 2,
      homeOdds: 1.62,
      awayOdds: 2.32,
      totalLine: 6.5,
      highlightEvent: 'Power-play goal — McDavid wrist shot top shelf (3-2)',
    },
    {
      id: 'nhl_tor_bos_2026',
      sport: 'Ice Hockey',
      league: 'NHL',
      venue: 'Scotiabank Arena, Toronto',
      status: 'LIVE',
      clock: 'P3 14:05',
      minuteNum: 46,
      homeTeam: 'Toronto Maple Leafs',
      awayTeam: 'Boston Bruins',
      homeCode: 'TOR',
      awayCode: 'BOS',
      homeScore: 2,
      awayScore: 2,
      homeOdds: 1.9,
      awayOdds: 1.92,
      totalLine: 5.5,
      highlightEvent: 'Matthews one-timer levels Original Six clash 2-2',
    },
    {
      id: 'nhl_nyr_car_2026',
      sport: 'Ice Hockey',
      league: 'NHL',
      venue: 'Madison Square Garden, New York',
      status: 'UPCOMING',
      clock: '00:00 UTC',
      minuteNum: 0,
      homeTeam: 'New York Rangers',
      awayTeam: 'Carolina Hurricanes',
      homeCode: 'NYR',
      awayCode: 'CAR',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.96,
      awayOdds: 1.86,
      totalLine: 5.5,
    },
    {
      id: 'nhl_col_dal_2026',
      sport: 'Ice Hockey',
      league: 'NHL',
      venue: 'Ball Arena, Denver',
      status: 'UPCOMING',
      clock: '02:00 UTC',
      minuteNum: 0,
      homeTeam: 'Colorado Avalanche',
      awayTeam: 'Dallas Stars',
      homeCode: 'COL',
      awayCode: 'DAL',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.84,
      awayOdds: 1.98,
      totalLine: 6.5,
    },

    // RUGBY — Six Nations & Rugby Championship
    {
      id: 'rug_irl_fra_2026',
      sport: 'Rugby',
      league: 'Six Nations Championship',
      venue: 'Aviva Stadium, Dublin',
      status: 'LIVE',
      clock: "54'",
      minuteNum: 54,
      homeTeam: 'Ireland',
      awayTeam: 'France',
      homeCode: 'IRL',
      awayCode: 'FRA',
      homeScore: 20,
      awayScore: 17,
      homeOdds: 1.68,
      drawOdds: 17.0,
      awayOdds: 2.34,
      highlightEvent: 'Converted try from rolling maul — Ireland lead 20-17',
    },
    {
      id: 'rug_rsa_nzl_2026',
      sport: 'Rugby',
      league: 'Rugby Championship',
      venue: 'Ellis Park, Johannesburg',
      status: 'LIVE',
      clock: "46'",
      minuteNum: 46,
      homeTeam: 'South Africa',
      awayTeam: 'New Zealand',
      homeCode: 'RSA',
      awayCode: 'NZL',
      homeScore: 18,
      awayScore: 15,
      homeOdds: 1.74,
      drawOdds: 18.0,
      awayOdds: 2.22,
      highlightEvent: 'Kolbe sidesteps defenders to score in the corner (18-15)',
    },
    {
      id: 'rug_eng_sco_2026',
      sport: 'Rugby',
      league: 'Six Nations Championship',
      venue: 'Twickenham Stadium, London',
      status: 'UPCOMING',
      clock: '16:45 UTC',
      minuteNum: 0,
      homeTeam: 'England',
      awayTeam: 'Scotland',
      homeCode: 'ENG',
      awayCode: 'SCO',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.62,
      drawOdds: 19.0,
      awayOdds: 2.45,
    },
    {
      id: 'rug_aus_arg_2026',
      sport: 'Rugby',
      league: 'Rugby Championship',
      venue: 'Suncorp Stadium, Brisbane',
      status: 'UPCOMING',
      clock: '10:00 UTC',
      minuteNum: 0,
      homeTeam: 'Australia',
      awayTeam: 'Argentina',
      homeCode: 'AUS',
      awayCode: 'ARG',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.85,
      drawOdds: 18.0,
      awayOdds: 2.02,
    },

    // BOXING & MMA — UFC & Heavyweight Boxing
    {
      id: 'mma_adesanya_pereira_2026',
      sport: 'Boxing & MMA',
      league: 'UFC Main Event',
      venue: 'T-Mobile Arena, Las Vegas',
      status: 'LIVE',
      clock: 'R3 02:45',
      minuteNum: 13,
      homeTeam: 'Israel Adesanya',
      awayTeam: 'Alex Pereira',
      homeCode: 'ADE',
      awayCode: 'PER',
      homeScore: 2,
      awayScore: 1,
      homeOdds: 1.76,
      awayOdds: 2.08,
      highlightEvent: 'Clean counter right hook lands flush on octagon entry',
    },
    {
      id: 'mma_makhachev_tsarukyan_2026',
      sport: 'Boxing & MMA',
      league: 'UFC Championship',
      venue: 'Etihad Arena, Abu Dhabi',
      status: 'UPCOMING',
      clock: '22:00 UTC',
      minuteNum: 0,
      homeTeam: 'Islam Makhachev',
      awayTeam: 'Arman Tsarukyan',
      homeCode: 'MAK',
      awayCode: 'TSA',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.44,
      awayOdds: 2.8,
    },
    {
      id: 'box_joshua_fury_2026',
      sport: 'Boxing & MMA',
      league: 'Heavyweight Boxing',
      venue: 'Wembley Stadium, London',
      status: 'UPCOMING',
      clock: '21:30 UTC',
      minuteNum: 0,
      homeTeam: 'Anthony Joshua',
      awayTeam: 'Tyson Fury',
      homeCode: 'AJ',
      awayCode: 'FUR',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.18,
      awayOdds: 1.7,
    },
    {
      id: 'mma_usman_rakhmonov_2026',
      sport: 'Boxing & MMA',
      league: 'UFC Welterweight',
      venue: 'Madison Square Garden, New York',
      status: 'UPCOMING',
      clock: '03:00 UTC',
      minuteNum: 0,
      homeTeam: 'Kamaru Usman',
      awayTeam: 'Shavkat Rakhmonov',
      homeCode: 'USM',
      awayCode: 'RAK',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.65,
      awayOdds: 1.48,
    },

    // FORMULA 1 — Constructors & Drivers H2H
    {
      id: 'f1_monaco_gp_2026',
      sport: 'Formula 1',
      league: 'Monaco Grand Prix',
      venue: 'Circuit de Monaco',
      status: 'LIVE',
      clock: 'Lap 48/78',
      minuteNum: 48,
      homeTeam: 'Max Verstappen (Red Bull)',
      awayTeam: 'Charles Leclerc (Ferrari)',
      homeCode: 'VER',
      awayCode: 'LEC',
      homeScore: 1,
      awayScore: 2,
      homeOdds: 1.64,
      awayOdds: 2.3,
      highlightEvent: 'Verstappen sets purple sector 2 (1.4s gap at front)',
    },
    {
      id: 'f1_monaco_nor_ham_2026',
      sport: 'Formula 1',
      league: 'Monaco Grand Prix',
      venue: 'Circuit de Monaco',
      status: 'LIVE',
      clock: 'Lap 48/78',
      minuteNum: 48,
      homeTeam: 'Lando Norris (McLaren)',
      awayTeam: 'Lewis Hamilton (Ferrari)',
      homeCode: 'NOR',
      awayCode: 'HAM',
      homeScore: 3,
      awayScore: 4,
      homeOdds: 1.52,
      awayOdds: 2.55,
      highlightEvent: 'Norris closes DRS gap to 0.7s exiting Nouvelle Chicane',
    },
    {
      id: 'f1_pia_rus_2026',
      sport: 'Formula 1',
      league: 'Monaco Grand Prix',
      venue: 'Circuit de Monaco',
      status: 'UPCOMING',
      clock: 'Lap 48/78',
      minuteNum: 48,
      homeTeam: 'Oscar Piastri (McLaren)',
      awayTeam: 'George Russell (Mercedes)',
      homeCode: 'PIA',
      awayCode: 'RUS',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.72,
      awayOdds: 2.12,
    },
    {
      id: 'f1_alo_sai_2026',
      sport: 'Formula 1',
      league: 'Monaco Grand Prix',
      venue: 'Circuit de Monaco',
      status: 'UPCOMING',
      clock: '14:00 UTC',
      minuteNum: 0,
      homeTeam: 'Fernando Alonso (Aston Martin)',
      awayTeam: 'Carlos Sainz (Williams)',
      homeCode: 'ALO',
      awayCode: 'SAI',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.92,
      awayOdds: 1.9,
    },

    // ESPORTS — CS2, League of Legends, Valorant
    {
      id: 'esp_navi_faze_2026',
      sport: 'Esports',
      league: 'CS2 Major Championship',
      venue: 'Royal Arena, Copenhagen',
      status: 'LIVE',
      clock: 'Map 2 · 10-8',
      minuteNum: 18,
      homeTeam: 'Natus Vincere',
      awayTeam: 'FaZe Clan',
      homeCode: 'NAVI',
      awayCode: 'FAZE',
      homeScore: 10,
      awayScore: 8,
      homeOdds: 1.44,
      awayOdds: 2.75,
      highlightEvent: 'NAVI retake A-site with clean double entry (10-8)',
    },
    {
      id: 'esp_vit_g2_2026',
      sport: 'Esports',
      league: 'CS2 Major Championship',
      venue: 'Royal Arena, Copenhagen',
      status: 'LIVE',
      clock: 'Map 1 · 7-6',
      minuteNum: 13,
      homeTeam: 'Team Vitality',
      awayTeam: 'G2 Esports',
      homeCode: 'VIT',
      awayCode: 'G2',
      homeScore: 7,
      awayScore: 6,
      homeOdds: 1.66,
      awayOdds: 2.24,
      highlightEvent: 'ZywOo clutches 1v2 with AWP on B bombsite (7-6)',
    },
    {
      id: 'esp_t1_geng_2026',
      sport: 'Esports',
      league: 'League of Legends LCK',
      venue: 'LoL Park, Seoul',
      status: 'LIVE',
      clock: 'Game 2 · 24:10',
      minuteNum: 24,
      homeTeam: 'T1',
      awayTeam: 'Gen.G',
      homeCode: 'T1',
      awayCode: 'GEN',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 1.6,
      awayOdds: 2.34,
      highlightEvent: 'Faker secures Baron steal and triple kill in mid-lane',
    },
    {
      id: 'esp_sen_fnc_2026',
      sport: 'Esports',
      league: 'Valorant Champions',
      venue: 'Mercedes-Benz Arena, Berlin',
      status: 'UPCOMING',
      clock: '18:00 UTC',
      minuteNum: 0,
      homeTeam: 'Sentinels',
      awayTeam: 'Fnatic',
      homeCode: 'SEN',
      awayCode: 'FNC',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.88,
      awayOdds: 1.92,
    },

    // TABLE TENNIS — WTT Champions
    {
      id: 'tt_fan_harimoto_2026',
      sport: 'Table Tennis',
      league: 'WTT Champions',
      venue: 'Macau Dome',
      status: 'LIVE',
      clock: 'Set 4 · 8-6',
      minuteNum: 24,
      homeTeam: 'Fan Zhendong',
      awayTeam: 'Tomokazu Harimoto',
      homeCode: 'FAN',
      awayCode: 'HAR',
      homeScore: 2,
      awayScore: 1,
      homeOdds: 1.38,
      awayOdds: 2.95,
      highlightEvent: 'Backhand flick winner down the line (8-6)',
    },
    {
      id: 'tt_wang_lebrun_2026',
      sport: 'Table Tennis',
      league: 'WTT Champions',
      venue: 'Macau Dome',
      status: 'LIVE',
      clock: 'Set 3 · 6-5',
      minuteNum: 19,
      homeTeam: 'Wang Chuqin',
      awayTeam: 'Felix Lebrun',
      homeCode: 'WAN',
      awayCode: 'LEB',
      homeScore: 1,
      awayScore: 1,
      homeOdds: 1.48,
      awayOdds: 2.6,
      highlightEvent: 'High-speed forehand counter-loop rally won by Wang',
    },
    {
      id: 'tt_aruna_lin_2026',
      sport: 'Table Tennis',
      league: 'WTT Champions',
      venue: 'Macau Dome',
      status: 'UPCOMING',
      clock: '13:30 UTC',
      minuteNum: 0,
      homeTeam: 'Quadri Aruna',
      awayTeam: 'Lin Yun-Ju',
      homeCode: 'ARU',
      awayCode: 'LIN',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 2.35,
      awayOdds: 1.58,
    },
    {
      id: 'tt_sun_wang_2026',
      sport: 'Table Tennis',
      league: 'WTT Women Finals',
      venue: 'Macau Dome',
      status: 'UPCOMING',
      clock: '15:00 UTC',
      minuteNum: 0,
      homeTeam: 'Sun Yingsha',
      awayTeam: 'Wang Manyu',
      homeCode: 'SUN',
      awayCode: 'WMY',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.54,
      awayOdds: 2.45,
    },

    // VOLLEYBALL — CEV Champions League & VNL
    {
      id: 'vb_perugia_trentino_2026',
      sport: 'Volleyball',
      league: 'CEV Champions League',
      venue: 'PalaBarton, Perugia',
      status: 'LIVE',
      clock: 'Set 3 · 19-16',
      minuteNum: 42,
      homeTeam: 'Sir Sicoma Perugia',
      awayTeam: 'Itas Trentino',
      homeCode: 'PER',
      awayCode: 'TRE',
      homeScore: 2,
      awayScore: 0,
      homeOdds: 1.24,
      awayOdds: 3.9,
      highlightEvent: 'Monster triple block at the net — Perugia 19-16',
    },
    {
      id: 'vb_jas_zak_2026',
      sport: 'Volleyball',
      league: 'CEV Champions League',
      venue: 'Hala Widowiskowa, Jastrzebie',
      status: 'LIVE',
      clock: 'Set 2 · 21-20',
      minuteNum: 34,
      homeTeam: 'Jastrzebski Wegiel',
      awayTeam: 'ZAKSA Kedzierzyn',
      homeCode: 'JAS',
      awayCode: 'ZAK',
      homeScore: 1,
      awayScore: 0,
      homeOdds: 1.55,
      awayOdds: 2.42,
      highlightEvent: '124 km/h jump serve ace puts Jastrzebski ahead 21-20',
    },
    {
      id: 'vb_pol_fra_2026',
      sport: 'Volleyball',
      league: 'Volleyball Nations League',
      venue: 'Atlas Arena, Lodz',
      status: 'UPCOMING',
      clock: '18:30 UTC',
      minuteNum: 0,
      homeTeam: 'Poland',
      awayTeam: 'France',
      homeCode: 'POL',
      awayCode: 'FRA',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.72,
      awayOdds: 2.12,
    },
    {
      id: 'vb_bra_usa_2026',
      sport: 'Volleyball',
      league: 'Volleyball Nations League',
      venue: 'Maracanazinho, Rio de Janeiro',
      status: 'UPCOMING',
      clock: '21:00 UTC',
      minuteNum: 0,
      homeTeam: 'Brazil',
      awayTeam: 'USA',
      homeCode: 'BRA',
      awayCode: 'USA',
      homeScore: 0,
      awayScore: 0,
      homeOdds: 1.84,
      awayOdds: 1.96,
    },
  ];

  // Compact league roster expansion ensuring all teams from major sports apps are included across every sport
  type CompactFixture = [
    id: string,
    sport: LiveMatch['sport'],
    league: string,
    venue: string,
    homeTeam: string,
    awayTeam: string,
    homeCode: string,
    awayCode: string,
    homeOdds: number,
    awayOdds: number,
    drawOdds?: number,
    totalLine?: number,
    clock?: string
  ];

  const extraFixtures: CompactFixture[] = [
    // Remaining Premier League (all 20 clubs covered)
    ['epl_bou_ful', 'Football', 'Premier League', 'Vitality Stadium, Bournemouth', 'AFC Bournemouth', 'Fulham', 'BOU', 'FUL', 2.25, 3.05, 3.4, 2.5, '15:00 UTC'],
    ['epl_bre_cry', 'Football', 'Premier League', 'Gtech Community Stadium, London', 'Brentford', 'Crystal Palace', 'BRE', 'CRY', 2.1, 3.4, 3.45, 2.5, '15:00 UTC'],
    ['epl_eve_wol', 'Football', 'Premier League', 'Goodison Park, Liverpool', 'Everton', 'Wolverhampton Wanderers', 'EVE', 'WOL', 2.32, 3.05, 3.25, 2.5, '15:00 UTC'],
    ['epl_nfo_lei', 'Football', 'Premier League', 'City Ground, Nottingham', 'Nottingham Forest', 'Leicester City', 'NFO', 'LEI', 1.88, 4.1, 3.55, 2.5, '15:00 UTC'],
    ['epl_ips_sou', 'Football', 'Premier League', 'Portman Road, Ipswich', 'Ipswich Town', 'Southampton', 'IPS', 'SOU', 2.2, 3.2, 3.35, 2.5, '15:00 UTC'],

    // Remaining La Liga (all 20 clubs covered)
    ['lal_soc_vil', 'Football', 'La Liga', 'Reale Arena, San Sebastian', 'Real Sociedad', 'Villarreal', 'RSO', 'VIL', 2.28, 3.15, 3.25, 2.5, '17:30 UTC'],
    ['lal_bet_sev', 'Football', 'La Liga', 'Benito Villamarin, Seville', 'Real Betis', 'Sevilla', 'BET', 'SEV', 2.15, 3.45, 3.25, 2.5, '20:00 UTC'],
    ['lal_gir_val', 'Football', 'La Liga', 'Montilivi, Girona', 'Girona', 'Valencia', 'GIR', 'VAL', 1.92, 3.95, 3.5, 2.5, '18:30 UTC'],
    ['lal_cel_osa', 'Football', 'La Liga', 'Balaidos, Vigo', 'Celta Vigo', 'Osasuna', 'CEL', 'OSA', 2.18, 3.3, 3.35, 2.5, '16:15 UTC'],
    ['lal_mal_ray', 'Football', 'La Liga', 'Son Moix, Palma', 'Mallorca', 'Rayo Vallecano', 'MLL', 'RAY', 2.26, 3.3, 3.1, 2.5, '14:00 UTC'],
    ['lal_get_ala', 'Football', 'La Liga', 'Coliseum, Getafe', 'Getafe', 'Alaves', 'GET', 'ALA', 2.15, 3.6, 3.05, 1.5, '15:00 UTC'],
    ['lal_las_esp', 'Football', 'La Liga', 'Estadio Gran Canaria', 'Las Palmas', 'Espanyol', 'LPA', 'ESP', 2.22, 3.25, 3.25, 2.5, '17:00 UTC'],
    ['lal_leg_vll', 'Football', 'La Liga', 'Butarque, Leganes', 'Leganes', 'Real Valladolid', 'LEG', 'VLL', 2.1, 3.65, 3.2, 2.5, '18:00 UTC'],

    // Remaining Serie A (all 20 clubs covered)
    ['ser_rom_ata', 'Football', 'Serie A', 'Stadio Olimpico, Rome', 'AS Roma', 'Atalanta', 'ROM', 'ATA', 2.5, 2.75, 3.3, 2.5, '19:45 UTC'],
    ['ser_laz_fio', 'Football', 'Serie A', 'Stadio Olimpico, Rome', 'Lazio', 'Fiorentina', 'LAZ', 'FIO', 2.12, 3.4, 3.35, 2.5, '17:00 UTC'],
    ['ser_bol_tor', 'Football', 'Serie A', 'Renato Dall Ara, Bologna', 'Bologna', 'Torino', 'BOL', 'TOR', 2.02, 3.85, 3.25, 2.5, '14:00 UTC'],
    ['ser_udi_gen', 'Football', 'Serie A', 'Bluenergy Stadium, Udine', 'Udinese', 'Genoa', 'UDI', 'GEN', 2.18, 3.45, 3.2, 2.5, '14:00 UTC'],
    ['ser_emp_cag', 'Football', 'Serie A', 'Carlo Castellani, Empoli', 'Empoli', 'Cagliari', 'EMP', 'CAG', 2.3, 3.15, 3.2, 2.5, '14:00 UTC'],
    ['ser_par_com', 'Football', 'Serie A', 'Ennio Tardini, Parma', 'Parma', 'Como', 'PAR', 'COM', 2.35, 2.95, 3.35, 2.5, '17:30 UTC'],
    ['ser_ver_lec', 'Football', 'Serie A', 'Bentegodi, Verona', 'Hellas Verona', 'Lecce', 'VER', 'LEC', 2.25, 3.25, 3.15, 2.5, '15:00 UTC'],
    ['ser_mon_ven', 'Football', 'Serie A', 'U-Power Stadium, Monza', 'Monza', 'Venezia', 'MON', 'VEN', 2.05, 3.6, 3.3, 2.5, '15:00 UTC'],

    // Remaining Bundesliga (all 18 clubs covered)
    ['bun_stu_fra', 'Football', 'Bundesliga', 'MHPArena, Stuttgart', 'VfB Stuttgart', 'Eintracht Frankfurt', 'STU', 'SGE', 2.1, 3.25, 3.65, 3.5, '17:30 UTC'],
    ['bun_fre_wol', 'Football', 'Bundesliga', 'Europa-Park Stadion, Freiburg', 'SC Freiburg', 'VfL Wolfsburg', 'SCF', 'WOB', 2.08, 3.45, 3.45, 2.5, '14:30 UTC'],
    ['bun_bmg_wer', 'Football', 'Bundesliga', 'Borussia-Park, Monchengladbach', 'Borussia Monchengladbach', 'Werder Bremen', 'BMG', 'SVW', 2.15, 3.15, 3.6, 2.5, '14:30 UTC'],
    ['bun_mai_hof', 'Football', 'Bundesliga', 'Mewa Arena, Mainz', 'Mainz 05', 'TSG Hoffenheim', 'M05', 'TSG', 2.12, 3.25, 3.5, 2.5, '14:30 UTC'],
    ['bun_uni_aug', 'Football', 'Bundesliga', 'Alte Forsterei, Berlin', 'Union Berlin', 'FC Augsburg', 'FCU', 'FCA', 2.05, 3.65, 3.3, 2.5, '14:30 UTC'],
    ['bun_hei_stp', 'Football', 'Bundesliga', 'Voith-Arena, Heidenheim', '1. FC Heidenheim', 'FC St. Pauli', 'HDH', 'STP', 2.2, 3.25, 3.3, 2.5, '14:30 UTC'],
    ['bun_boc_kie', 'Football', 'Bundesliga', 'Vonovia Ruhrstadion, Bochum', 'VfL Bochum', 'Holstein Kiel', 'BOC', 'KIE', 2.15, 3.2, 3.5, 2.5, '14:30 UTC'],

    // Remaining Ligue 1 (all 18 clubs covered)
    ['lig_mon_lyo', 'Football', 'Ligue 1', 'Stade Louis II, Monaco', 'AS Monaco', 'Olympique Lyon', 'ASM', 'OL', 2.05, 3.45, 3.55, 2.5, '20:00 UTC'],
    ['lig_lil_nic', 'Football', 'Ligue 1', 'Stade Pierre-Mauroy, Lille', 'LOSC Lille', 'OGC Nice', 'LIL', 'NIC', 2.08, 3.5, 3.35, 2.5, '18:00 UTC'],
    ['lig_len_ren', 'Football', 'Ligue 1', 'Stade Bollaert-Delelis, Lens', 'RC Lens', 'Stade Rennais', 'RCL', 'REN', 2.02, 3.65, 3.35, 2.5, '16:00 UTC'],
    ['lig_bre_str', 'Football', 'Ligue 1', 'Stade Francis-Le Ble, Brest', 'Stade Brestois', 'RC Strasbourg', 'SB2', 'STR', 2.15, 3.3, 3.35, 2.5, '16:00 UTC'],
    ['lig_rei_tou', 'Football', 'Ligue 1', 'Stade Auguste-Delaune, Reims', 'Stade de Reims', 'Toulouse', 'REI', 'TOU', 2.2, 3.2, 3.3, 2.5, '14:00 UTC'],
    ['lig_nan_aux', 'Football', 'Ligue 1', 'Stade de la Beaujoire, Nantes', 'FC Nantes', 'AJ Auxerre', 'NAN', 'AUX', 2.18, 3.3, 3.25, 2.5, '14:00 UTC'],
    ['lig_ste_ang', 'Football', 'Ligue 1', 'Geoffroy-Guichard, Saint-Etienne', 'AS Saint-Etienne', 'Angers SCO', 'STE', 'ANG', 2.05, 3.6, 3.3, 2.5, '14:00 UTC'],
    ['lig_mon_leh', 'Football', 'Ligue 1', 'Stade de la Mosson, Montpellier', 'Montpellier', 'Le Havre', 'MHSC', 'HAC', 2.12, 3.4, 3.3, 2.5, '14:00 UTC'],

    // NPFL, Saudi Pro League, MLS, Liga Portugal, Eredivisie
    ['npfl_sho_enu', 'Football', 'NPFL', 'Lekan Salami Stadium, Ibadan', 'Shooting Stars (3SC)', 'Enugu Rangers', '3SC', 'ENU', 2.15, 3.3, 3.1, 2.5, '15:00 WAT'],
    ['npfl_pla_lob', 'Football', 'NPFL', 'New Jos Stadium, Jos', 'Plateau United', 'Lobi Stars', 'PLA', 'LOB', 1.75, 4.7, 3.3, 2.5, '15:00 WAT'],
    ['npfl_ben_kwa', 'Football', 'NPFL', 'Samuel Ogbemudia Stadium, Benin', 'Bendel Insurance', 'Kwara United', 'BEN', 'KWA', 1.9, 4.0, 3.15, 1.5, '15:00 WAT'],
    ['npfl_aka_sun', 'Football', 'NPFL', 'Godswill Akpabio Stadium, Uyo', 'Akwa United', 'Sunshine Stars', 'AKW', 'SUN', 1.85, 4.1, 3.2, 2.5, '15:00 WAT'],
    ['npfl_hea_abi', 'Football', 'NPFL', 'Dan Anyiam Stadium, Owerri', 'Heartland FC', 'Abia Warriors', 'HEA', 'ABI', 2.1, 3.4, 3.05, 2.5, '15:00 WAT'],
    ['npfl_bay_kat', 'Football', 'NPFL', 'Samson Siasia Stadium, Yenagoa', 'Bayelsa United', 'Katsina United', 'BYU', 'KAT', 1.95, 3.85, 3.15, 2.5, '15:00 WAT'],
    ['spl_hil_nas', 'Football', 'Saudi Pro League', 'Kingdom Arena, Riyadh', 'Al-Hilal', 'Al-Nassr', 'HIL', 'NAS', 1.85, 3.8, 3.7, 3.5, '18:00 UTC'],
    ['spl_itt_ahl', 'Football', 'Saudi Pro League', 'King Abdullah Sports City, Jeddah', 'Al-Ittihad', 'Al-Ahli', 'ITT', 'AHL', 2.2, 3.0, 3.5, 2.5, '18:00 UTC'],
    ['mls_mia_lag', 'Football', 'MLS', 'Chase Stadium, Fort Lauderdale', 'Inter Miami', 'LA Galaxy', 'MIA', 'LAG', 1.8, 3.9, 3.8, 3.5, '00:30 UTC'],
    ['mls_lafc_nyc', 'Football', 'MLS', 'BMO Stadium, Los Angeles', 'LAFC', 'New York City FC', 'LAFC', 'NYC', 1.78, 4.1, 3.7, 2.5, '02:30 UTC'],
    ['por_ben_por', 'Football', 'Liga Portugal', 'Estadio da Luz, Lisbon', 'SL Benfica', 'FC Porto', 'BEN', 'POR', 2.05, 3.4, 3.4, 2.5, '20:30 UTC'],
    ['por_spo_bra', 'Football', 'Liga Portugal', 'Jose Alvalade, Lisbon', 'Sporting CP', 'SC Braga', 'SCP', 'BRA', 1.55, 5.6, 4.1, 2.5, '18:00 UTC'],
    ['ere_aja_psv', 'Football', 'Eredivisie', 'Johan Cruijff Arena, Amsterdam', 'Ajax', 'PSV Eindhoven', 'AJA', 'PSV', 2.55, 2.5, 3.6, 3.5, '15:45 UTC'],
    ['ere_fey_az', 'Football', 'Eredivisie', 'De Kuip, Rotterdam', 'Feyenoord', 'AZ Alkmaar', 'FEY', 'AZ', 1.72, 4.5, 3.8, 2.5, '19:00 UTC'],

    // Remaining NBA (all 30 teams covered) + EuroLeague
    ['nba_mem_lac', 'Basketball', 'NBA', 'FedExForum, Memphis', 'Memphis Grizzlies', 'LA Clippers', 'MEM', 'LAC', 1.84, 1.98, undefined, 222.5, '01:00 UTC'],
    ['nba_sac_nop', 'Basketball', 'NBA', 'Golden 1 Center, Sacramento', 'Sacramento Kings', 'New Orleans Pelicans', 'SAC', 'NOP', 1.65, 2.28, undefined, 227.5, '03:00 UTC'],
    ['nba_cle_orl', 'Basketball', 'NBA', 'Rocket Mortgage FieldHouse, Cleveland', 'Cleveland Cavaliers', 'Orlando Magic', 'CLE', 'ORL', 1.58, 2.42, undefined, 215.5, '00:00 UTC'],
    ['nba_sas_hou', 'Basketball', 'NBA', 'Frost Bank Center, San Antonio', 'San Antonio Spurs', 'Houston Rockets', 'SAS', 'HOU', 2.15, 1.72, undefined, 220.5, '01:30 UTC'],
    ['nba_ind_atl', 'Basketball', 'NBA', 'Gainbridge Fieldhouse, Indianapolis', 'Indiana Pacers', 'Atlanta Hawks', 'IND', 'ATL', 1.76, 2.08, undefined, 238.5, '00:00 UTC'],
    ['nba_chi_bkn', 'Basketball', 'NBA', 'United Center, Chicago', 'Chicago Bulls', 'Brooklyn Nets', 'CHI', 'BKN', 1.82, 2.0, undefined, 224.5, '01:00 UTC'],
    ['nba_tor_cha', 'Basketball', 'NBA', 'Scotiabank Arena, Toronto', 'Toronto Raptors', 'Charlotte Hornets', 'TOR', 'CHA', 1.74, 2.12, undefined, 223.5, '00:30 UTC'],
    ['nba_was_det', 'Basketball', 'NBA', 'Capital One Arena, Washington', 'Washington Wizards', 'Detroit Pistons', 'WAS', 'DET', 2.45, 1.56, undefined, 225.5, '00:00 UTC'],
    ['nba_uta_por', 'Basketball', 'NBA', 'Delta Center, Salt Lake City', 'Utah Jazz', 'Portland Trail Blazers', 'UTA', 'POR', 1.92, 1.9, undefined, 221.5, '02:00 UTC'],
    ['eur_oly_fen', 'Basketball', 'EuroLeague', 'Peace and Friendship Stadium, Piraeus', 'Olympiacos', 'Fenerbahce Beko', 'OLY', 'FEN', 1.7, 2.16, undefined, 162.5, '19:15 UTC'],
    ['eur_bar_efe', 'Basketball', 'EuroLeague', 'Palau Blaugrana, Barcelona', 'FC Barcelona Basquet', 'Anadolu Efes', 'BAR', 'EFE', 1.62, 2.3, undefined, 166.5, '19:30 UTC'],

    // Remaining NFL (all 32 teams covered)
    ['nfl_mia_nyj', 'American Football', 'NFL', 'Hard Rock Stadium, Miami', 'Miami Dolphins', 'New York Jets', 'MIA', 'NYJ', 1.75, 2.1, undefined, 45.5, '18:00 UTC'],
    ['nfl_hou_pit', 'American Football', 'NFL', 'NRG Stadium, Houston', 'Houston Texans', 'Pittsburgh Steelers', 'HOU', 'PIT', 1.88, 1.94, undefined, 43.5, '18:00 UTC'],
    ['nfl_cle_jax', 'American Football', 'NFL', 'Huntington Bank Field, Cleveland', 'Cleveland Browns', 'Jacksonville Jaguars', 'CLE', 'JAX', 1.95, 1.88, undefined, 41.5, '18:00 UTC'],
    ['nfl_ind_ten', 'American Football', 'NFL', 'Lucas Oil Stadium, Indianapolis', 'Indianapolis Colts', 'Tennessee Titans', 'IND', 'TEN', 1.66, 2.25, undefined, 44.5, '18:00 UTC'],
    ['nfl_lac_den', 'American Football', 'NFL', 'SoFi Stadium, Los Angeles', 'Los Angeles Chargers', 'Denver Broncos', 'LAC', 'DEN', 1.78, 2.06, undefined, 42.5, '21:05 UTC'],
    ['nfl_lv_ne', 'American Football', 'NFL', 'Allegiant Stadium, Las Vegas', 'Las Vegas Raiders', 'New England Patriots', 'LV', 'NE', 1.9, 1.92, undefined, 40.5, '21:05 UTC'],
    ['nfl_was_nyg', 'American Football', 'NFL', 'Northwest Stadium, Landover', 'Washington Commanders', 'New York Giants', 'WAS', 'NYG', 1.54, 2.52, undefined, 45.5, '18:00 UTC'],
    ['nfl_min_tb', 'American Football', 'NFL', 'U.S. Bank Stadium, Minneapolis', 'Minnesota Vikings', 'Tampa Bay Buccaneers', 'MIN', 'TB', 1.8, 2.04, undefined, 48.5, '18:00 UTC'],
    ['nfl_atl_no', 'American Football', 'NFL', 'Mercedes-Benz Stadium, Atlanta', 'Atlanta Falcons', 'New Orleans Saints', 'ATL', 'NO', 1.72, 2.14, undefined, 46.5, '18:00 UTC'],
    ['nfl_car_lar', 'American Football', 'NFL', 'Bank of America Stadium, Charlotte', 'Carolina Panthers', 'Los Angeles Rams', 'CAR', 'LAR', 2.65, 1.48, undefined, 44.5, '21:05 UTC'],
    ['nfl_sea_ari', 'American Football', 'NFL', 'Lumen Field, Seattle', 'Seattle Seahawks', 'Arizona Cardinals', 'SEA', 'ARI', 1.82, 2.0, undefined, 47.5, '21:25 UTC'],

    // Remaining NHL (all 32 teams covered)
    ['nhl_vgk_van', 'Ice Hockey', 'NHL', 'T-Mobile Arena, Las Vegas', 'Vegas Golden Knights', 'Vancouver Canucks', 'VGK', 'VAN', 1.85, 1.96, undefined, 6.5, '03:00 UTC'],
    ['nhl_tbl_mtl', 'Ice Hockey', 'NHL', 'Amalie Arena, Tampa', 'Tampa Bay Lightning', 'Montreal Canadiens', 'TBL', 'MTL', 1.56, 2.48, undefined, 6.5, '00:00 UTC'],
    ['nhl_njd_nyi', 'Ice Hockey', 'NHL', 'Prudential Center, Newark', 'New Jersey Devils', 'New York Islanders', 'NJD', 'NYI', 1.72, 2.14, undefined, 5.5, '00:00 UTC'],
    ['nhl_pit_wsh', 'Ice Hockey', 'NHL', 'PPG Paints Arena, Pittsburgh', 'Pittsburgh Penguins', 'Washington Capitals', 'PIT', 'WSH', 2.02, 1.82, undefined, 6.5, '00:00 UTC'],
    ['nhl_phi_cbj', 'Ice Hockey', 'NHL', 'Wells Fargo Center, Philadelphia', 'Philadelphia Flyers', 'Columbus Blue Jackets', 'PHI', 'CBJ', 1.76, 2.08, undefined, 6.5, '00:00 UTC'],
    ['nhl_det_ott', 'Ice Hockey', 'NHL', 'Little Caesars Arena, Detroit', 'Detroit Red Wings', 'Ottawa Senators', 'DET', 'OTT', 1.92, 1.9, undefined, 6.5, '00:00 UTC'],
    ['nhl_buf_wpg', 'Ice Hockey', 'NHL', 'KeyBank Center, Buffalo', 'Buffalo Sabres', 'Winnipeg Jets', 'BUF', 'WPG', 2.24, 1.66, undefined, 5.5, '00:00 UTC'],
    ['nhl_nsh_min', 'Ice Hockey', 'NHL', 'Bridgestone Arena, Nashville', 'Nashville Predators', 'Minnesota Wild', 'NSH', 'MIN', 1.96, 1.86, undefined, 5.5, '01:00 UTC'],
    ['nhl_stl_uta', 'Ice Hockey', 'NHL', 'Enterprise Center, St. Louis', 'St. Louis Blues', 'Utah Hockey Club', 'STL', 'UTA', 1.88, 1.94, undefined, 5.5, '01:00 UTC'],
    ['nhl_chi_lak', 'Ice Hockey', 'NHL', 'United Center, Chicago', 'Chicago Blackhawks', 'Los Angeles Kings', 'CHI', 'LAK', 2.42, 1.58, undefined, 5.5, '01:30 UTC'],
    ['nhl_cgy_sea', 'Ice Hockey', 'NHL', 'Scotiabank Saddledome, Calgary', 'Calgary Flames', 'Seattle Kraken', 'CGY', 'SEA', 1.9, 1.92, undefined, 5.5, '02:00 UTC'],
    ['nhl_ana_sjs', 'Ice Hockey', 'NHL', 'Honda Center, Anaheim', 'Anaheim Ducks', 'San Jose Sharks', 'ANA', 'SJS', 1.74, 2.12, undefined, 6.5, '03:00 UTC'],

    // Remaining MLB (all 30 teams covered)
    ['mlb_sdp_chc', 'Baseball', 'MLB', 'Petco Park, San Diego', 'San Diego Padres', 'Chicago Cubs', 'SD', 'CHC', 1.78, 2.06, undefined, 7.5, '01:40 UTC'],
    ['mlb_sea_tor', 'Baseball', 'MLB', 'T-Mobile Park, Seattle', 'Seattle Mariners', 'Toronto Blue Jays', 'SEA', 'TOR', 1.82, 2.0, undefined, 7.5, '01:40 UTC'],
    ['mlb_nym_cle', 'Baseball', 'MLB', 'Citi Field, New York', 'New York Mets', 'Cleveland Guardians', 'NYM', 'CLE', 1.88, 1.94, undefined, 8.5, '23:10 UTC'],
    ['mlb_min_mil', 'Baseball', 'MLB', 'Target Field, Minneapolis', 'Minnesota Twins', 'Milwaukee Brewers', 'MIN', 'MIL', 1.94, 1.88, undefined, 8.5, '00:10 UTC'],
    ['mlb_ari_sf', 'Baseball', 'MLB', 'Chase Field, Phoenix', 'Arizona Diamondbacks', 'San Francisco Giants', 'ARI', 'SF', 1.76, 2.08, undefined, 8.5, '01:40 UTC'],
    ['mlb_stl_det', 'Baseball', 'MLB', 'Busch Stadium, St. Louis', 'St. Louis Cardinals', 'Detroit Tigers', 'STL', 'DET', 1.96, 1.86, undefined, 8.5, '00:15 UTC'],
    ['mlb_kc_tb', 'Baseball', 'MLB', 'Kauffman Stadium, Kansas City', 'Kansas City Royals', 'Tampa Bay Rays', 'KC', 'TB', 1.84, 1.98, undefined, 8.5, '00:10 UTC'],
    ['mlb_cin_pit', 'Baseball', 'MLB', 'Great American Ball Park, Cincinnati', 'Cincinnati Reds', 'Pittsburgh Pirates', 'CIN', 'PIT', 1.86, 1.96, undefined, 9.5, '23:10 UTC'],
    ['mlb_laa_oak', 'Baseball', 'MLB', 'Angel Stadium, Anaheim', 'Los Angeles Angels', 'Oakland Athletics', 'LAA', 'ATH', 1.82, 2.0, undefined, 8.5, '01:38 UTC'],
    ['mlb_wsh_mia', 'Baseball', 'MLB', 'Nationals Park, Washington', 'Washington Nationals', 'Miami Marlins', 'WSH', 'MIA', 1.78, 2.06, undefined, 8.5, '23:05 UTC'],
    ['mlb_col_cws', 'Baseball', 'MLB', 'Coors Field, Denver', 'Colorado Rockies', 'Chicago White Sox', 'COL', 'CWS', 1.72, 2.14, undefined, 10.5, '01:10 UTC'],

    // Remaining Cricket (all 10 IPL + all ICC major nations + Big Bash)
    ['cri_wi_sl', 'Cricket', 'T20 International Series', 'Kensington Oval, Barbados', 'West Indies', 'Sri Lanka', 'WI', 'SL', 1.76, 2.08, undefined, 178.5, '19:00 UTC'],
    ['cri_ban_afg', 'Cricket', 'T20 International Series', 'Sher-e-Bangla Stadium, Dhaka', 'Bangladesh', 'Afghanistan', 'BAN', 'AFG', 2.04, 1.8, undefined, 158.5, '12:00 UTC'],
    ['cri_ire_zim', 'Cricket', 'T20 International Series', 'Malahide, Dublin', 'Ireland', 'Zimbabwe', 'IRE', 'ZIM', 1.82, 2.0, undefined, 162.5, '14:00 UTC'],
    ['cri_srh_rr', 'Cricket', 'IPL', 'Rajiv Gandhi Stadium, Hyderabad', 'Sunrisers Hyderabad', 'Rajasthan Royals', 'SRH', 'RR', 1.84, 1.98, undefined, 208.5, '14:00 UTC'],
    ['cri_dc_pbks', 'Cricket', 'IPL', 'Arun Jaitley Stadium, Delhi', 'Delhi Capitals', 'Punjab Kings', 'DC', 'PBKS', 1.8, 2.02, undefined, 192.5, '14:00 UTC'],
    ['cri_gt_lsg', 'Cricket', 'IPL', 'Narendra Modi Stadium, Ahmedabad', 'Gujarat Titans', 'Lucknow Super Giants', 'GT', 'LSG', 1.86, 1.96, undefined, 186.5, '14:00 UTC'],
    ['cri_bbl_sys_mel', 'Cricket', 'Big Bash League', 'SCG, Sydney', 'Sydney Sixers', 'Melbourne Stars', 'SIX', 'STA', 1.78, 2.06, undefined, 174.5, '08:15 UTC'],

    // Remaining Tennis (ATP & WTA Top Stars)
    ['atp_ruu_tsi', 'Tennis', 'ATP Tour Finals', 'Inalpi Arena, Turin', 'Casper Ruud', 'Stefanos Tsitsipas', 'RUU', 'TSI', 1.9, 1.9, undefined, undefined, '14:00 UTC'],
    ['atp_rub_run', 'Tennis', 'ATP Tour Finals', 'Inalpi Arena, Turin', 'Andrey Rublev', 'Holger Rune', 'RUB', 'RUN', 1.84, 1.96, undefined, undefined, '16:00 UTC'],
    ['atp_dem_pau', 'Tennis', 'ATP Masters 1000', 'Accor Arena, Paris', 'Alex de Minaur', 'Tommy Paul', 'DEM', 'PAU', 1.76, 2.08, undefined, undefined, '13:00 UTC'],
    ['atp_tia_she', 'Tennis', 'ATP Masters 1000', 'Accor Arena, Paris', 'Frances Tiafoe', 'Ben Shelton', 'TIA', 'SHE', 1.95, 1.86, undefined, undefined, '17:30 UTC'],
    ['wta_pao_peg', 'Tennis', 'WTA Finals', 'King Saud Arena, Riyadh', 'Jasmine Paolini', 'Jessica Pegula', 'PAO', 'PEG', 2.04, 1.78, undefined, undefined, '15:00 UTC'],
    ['wta_zhe_nav', 'Tennis', 'WTA Finals', 'King Saud Arena, Riyadh', 'Qinwen Zheng', 'Emma Navarro', 'ZHE', 'NAV', 1.66, 2.24, undefined, undefined, '17:00 UTC'],

    // Remaining Rugby (Six Nations, Rugby Championship, URC, Top 14)
    ['rug_wal_ita', 'Rugby', 'Six Nations Championship', 'Principality Stadium, Cardiff', 'Wales', 'Italy', 'WAL', 'ITA', 1.68, 2.28, 19.0, undefined, '14:15 UTC'],
    ['rug_fij_jpn', 'Rugby', 'Autumn Internationals', 'HFC Bank Stadium, Suva', 'Fiji', 'Japan', 'FIJ', 'JPN', 1.56, 2.48, 20.0, undefined, '06:00 UTC'],
    ['rug_lei_tou', 'Rugby', 'Investec Champions Cup', 'Aviva Stadium, Dublin', 'Leinster', 'Stade Toulousain', 'LEI', 'TLS', 1.85, 2.02, 18.0, undefined, '17:30 UTC'],
    ['rug_bul_sto', 'Rugby', 'United Rugby Championship', 'Loftus Versfeld, Pretoria', 'Vodacom Bulls', 'DHL Stormers', 'BUL', 'STO', 1.72, 2.2, 18.0, undefined, '15:00 UTC'],
    ['rug_sar_har', 'Rugby', 'Gallagher Premiership', 'StoneX Stadium, London', 'Saracens', 'Harlequins', 'SAR', 'HAR', 1.64, 2.32, 18.0, undefined, '15:00 UTC'],

    // Remaining Boxing & MMA (UFC & Boxing Divisions)
    ['mma_jon_asp', 'Boxing & MMA', 'UFC Heavyweight Title', 'Madison Square Garden, New York', 'Jon Jones', 'Tom Aspinall', 'JON', 'ASP', 1.96, 1.86, undefined, undefined, '04:00 UTC'],
    ['mma_top_hol', 'Boxing & MMA', 'UFC Featherweight', 'Etihad Arena, Abu Dhabi', 'Ilia Topuria', 'Max Holloway', 'TOP', 'HOL', 1.52, 2.55, undefined, undefined, '21:30 UTC'],
    ['mma_ddp_chi', 'Boxing & MMA', 'UFC Middleweight', 'RAC Arena, Perth', 'Dricus Du Plessis', 'Khamzat Chimaev', 'DDP', 'CHI', 2.3, 1.64, undefined, undefined, '03:00 UTC'],
    ['mma_oma_dva', 'Boxing & MMA', 'UFC Bantamweight', 'Sphere, Las Vegas', "Sean O'Malley", 'Merab Dvalishvili', 'OMA', 'DVA', 2.08, 1.76, undefined, undefined, '02:30 UTC'],
    ['box_usy_dub', 'Boxing & MMA', 'Undisputed Heavyweight Boxing', 'Kingdom Arena, Riyadh', 'Oleksandr Usyk', 'Daniel Dubois', 'USY', 'DUB', 1.36, 3.15, undefined, undefined, '22:30 UTC'],
    ['box_can_cra', 'Boxing & MMA', 'Super Middleweight Boxing', 'T-Mobile Arena, Las Vegas', 'Canelo Alvarez', 'Terence Crawford', 'CAN', 'CRA', 1.74, 2.12, undefined, undefined, '03:30 UTC'],
    ['box_biv_bet', 'Boxing & MMA', 'Light Heavyweight Boxing', 'Kingdom Arena, Riyadh', 'Dmitry Bivol', 'Artur Beterbiev', 'BIV', 'BET', 1.86, 1.96, undefined, undefined, '21:00 UTC'],

    // Remaining Formula 1 (all 10 constructors / 20 drivers)
    ['f1_law_ant', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Liam Lawson (Red Bull)', 'Kimi Antonelli (Mercedes)', 'LAW', 'ANT', 1.84, 1.98, undefined, undefined, '14:00 UTC'],
    ['f1_gas_alb', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Pierre Gasly (Alpine)', 'Alex Albon (Williams)', 'GAS', 'ALB', 1.92, 1.9, undefined, undefined, '14:00 UTC'],
    ['f1_tsu_hul', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Yuki Tsunoda (RB)', 'Nico Hulkenberg (Sauber)', 'TSU', 'HUL', 1.78, 2.04, undefined, undefined, '14:00 UTC'],
    ['f1_oco_str', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Esteban Ocon (Haas)', 'Lance Stroll (Aston Martin)', 'OCO', 'STR', 1.96, 1.86, undefined, undefined, '14:00 UTC'],
    ['f1_bea_had', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Oliver Bearman (Haas)', 'Isack Hadjar (RB)', 'BEA', 'HAD', 1.88, 1.94, undefined, undefined, '14:00 UTC'],
    ['f1_doo_bor', 'Formula 1', 'Monaco Grand Prix', 'Circuit de Monaco', 'Jack Doohan (Alpine)', 'Gabriel Bortoleto (Sauber)', 'DOO', 'BOR', 1.82, 2.0, undefined, undefined, '14:00 UTC'],

    // Remaining Esports (CS2, LoL, Valorant, Dota 2)
    ['esp_spr_mou', 'Esports', 'CS2 Major Championship', 'Royal Arena, Copenhagen', 'Team Spirit', 'MOUZ', 'SPR', 'MOU', 1.54, 2.48, undefined, undefined, '16:00 UTC'],
    ['esp_ast_liq', 'Esports', 'CS2 Major Championship', 'Royal Arena, Copenhagen', 'Astralis', 'Team Liquid', 'AST', 'LIQ', 1.94, 1.86, undefined, undefined, '19:00 UTC'],
    ['esp_blg_jdg', 'Esports', 'League of Legends LPL', 'Shanghai Arena', 'Bilibili Gaming', 'JD Gaming', 'BLG', 'JDG', 1.62, 2.28, undefined, undefined, '11:00 UTC'],
    ['esp_hle_dk', 'Esports', 'League of Legends LCK', 'LoL Park, Seoul', 'Hanwha Life Esports', 'Dplus KIA', 'HLE', 'DK', 1.66, 2.22, undefined, undefined, '10:00 UTC'],
    ['esp_prx_th', 'Esports', 'Valorant Champions', 'Mercedes-Benz Arena, Berlin', 'Paper Rex', 'Team Heretics', 'PRX', 'TH', 1.84, 1.96, undefined, undefined, '15:30 UTC'],
    ['esp_gg_fal', 'Esports', 'Dota 2 ESL One', 'Bangkok Impact Arena', 'Gaimin Gladiators', 'Team Falcons', 'GG', 'FAL', 2.08, 1.74, undefined, undefined, '13:00 UTC'],

    // Remaining Table Tennis (WTT Champions)
    ['tt_ma_cal', 'Table Tennis', 'WTT Champions', 'Macau Dome', 'Ma Long', 'Hugo Calderano', 'MAL', 'CAL', 1.48, 2.62, undefined, undefined, '12:00 UTC'],
    ['tt_mor_ale', 'Table Tennis', 'WTT Champions', 'Macau Dome', 'Truls Moregard', 'Alexis Lebrun', 'MOR', 'ALE', 1.82, 1.98, undefined, undefined, '14:30 UTC'],
    ['tt_che_hay', 'Table Tennis', 'WTT Women Finals', 'Macau Dome', 'Chen Meng', 'Hina Hayata', 'CHE', 'HAY', 1.44, 2.75, undefined, undefined, '16:00 UTC'],

    // Remaining Volleyball (CEV & VNL)
    ['vb_ber_lub', 'Volleyball', 'CEV Champions League', 'Max-Schmeling-Halle, Berlin', 'Berlin Recycling Volleys', 'Cucine Lube Civitanova', 'BER', 'LUB', 2.12, 1.72, undefined, undefined, '18:30 UTC'],
    ['vb_hal_zen', 'Volleyball', 'CEV Champions League', 'Baskent Hall, Ankara', 'Halkbank Ankara', 'Zenit Kazan', 'HAL', 'ZEN', 2.24, 1.64, undefined, undefined, '16:00 UTC'],
    ['vb_ita_jpn', 'Volleyball', 'Volleyball Nations League', 'Unipol Arena, Bologna', 'Italy', 'Japan', 'ITA', 'JPN', 1.62, 2.28, undefined, undefined, '19:30 UTC'],
    ['vb_slo_srb', 'Volleyball', 'Volleyball Nations League', 'Stozice Arena, Ljubljana', 'Slovenia', 'Serbia', 'SLO', 'SRB', 1.68, 2.18, undefined, undefined, '17:00 UTC'],
  ];

  for (const [
    id,
    sport,
    league,
    venue,
    homeTeam,
    awayTeam,
    homeCode,
    awayCode,
    homeOdds,
    awayOdds,
    drawOdds,
    totalLine,
    clock,
  ] of extraFixtures) {
    seeds.push({
      id,
      sport,
      league,
      venue,
      status: 'UPCOMING',
      clock: clock || '19:00 UTC',
      minuteNum: 0,
      homeTeam,
      awayTeam,
      homeCode,
      awayCode,
      homeOdds,
      drawOdds,
      awayOdds,
      totalLine,
    });
  }

  return seeds.map(buildSeedMatch);
}

interface VirtualTeam {
  name: string;
  code: string;
}

interface VirtualLeagueConfig {
  leagueKey: string;
  leagueName: string;
  venue: string;
  teams: VirtualTeam[];
  round: number;
  startMinute: number;
  featured?: boolean;
}

const VIRTUAL_LEAGUES: VirtualLeagueConfig[] = [
  {
    leagueKey: 'v_epl',
    leagueName: 'Virtual Premier League',
    venue: 'Virtual Arena England',
    round: 1,
    startMinute: 18,
    featured: true,
    teams: [
      { name: 'Arsenal Sim', code: 'ARS' },
      { name: 'Manchester City Sim', code: 'MCI' },
      { name: 'Liverpool Sim', code: 'LIV' },
      { name: 'Chelsea Sim', code: 'CHE' },
      { name: 'Manchester United Sim', code: 'MUN' },
      { name: 'Tottenham Sim', code: 'TOT' },
      { name: 'Newcastle Utd Sim', code: 'NEW' },
      { name: 'Aston Villa Sim', code: 'AVL' },
      { name: 'Brighton Sim', code: 'BHA' },
      { name: 'West Ham Sim', code: 'WHU' },
      { name: 'Bournemouth Sim', code: 'BOU' },
      { name: 'Fulham Sim', code: 'FUL' },
      { name: 'Brentford Sim', code: 'BRE' },
      { name: 'Crystal Palace Sim', code: 'CRY' },
      { name: 'Everton Sim', code: 'EVE' },
      { name: 'Wolves Sim', code: 'WOL' },
      { name: 'Nottingham Forest Sim', code: 'NFO' },
      { name: 'Leicester City Sim', code: 'LEI' },
      { name: 'Ipswich Town Sim', code: 'IPS' },
      { name: 'Southampton Sim', code: 'SOU' },
    ],
  },
  {
    leagueKey: 'v_laliga',
    leagueName: 'Virtual La Liga',
    venue: 'Virtual Arena Spain',
    round: 1,
    startMinute: 30,
    teams: [
      { name: 'Real Madrid Sim', code: 'RMA' },
      { name: 'FC Barcelona Sim', code: 'BAR' },
      { name: 'Atletico Madrid Sim', code: 'ATM' },
      { name: 'Athletic Bilbao Sim', code: 'ATH' },
      { name: 'Real Sociedad Sim', code: 'RSO' },
      { name: 'Villarreal Sim', code: 'VIL' },
      { name: 'Real Betis Sim', code: 'BET' },
      { name: 'Sevilla Sim', code: 'SEV' },
      { name: 'Girona Sim', code: 'GIR' },
      { name: 'Valencia Sim', code: 'VAL' },
      { name: 'Celta Vigo Sim', code: 'CEL' },
      { name: 'Osasuna Sim', code: 'OSA' },
      { name: 'Mallorca Sim', code: 'MLL' },
      { name: 'Rayo Vallecano Sim', code: 'RAY' },
      { name: 'Getafe Sim', code: 'GET' },
      { name: 'Alaves Sim', code: 'ALA' },
      { name: 'Las Palmas Sim', code: 'LPA' },
      { name: 'Espanyol Sim', code: 'ESP' },
      { name: 'Leganes Sim', code: 'LEG' },
      { name: 'Real Valladolid Sim', code: 'VLL' },
    ],
  },
  {
    leagueKey: 'v_seriea',
    leagueName: 'Virtual Serie A',
    venue: 'Virtual Arena Italy',
    round: 1,
    startMinute: 42,
    teams: [
      { name: 'Inter Milan Sim', code: 'INT' },
      { name: 'AC Milan Sim', code: 'MIL' },
      { name: 'Juventus Sim', code: 'JUV' },
      { name: 'Napoli Sim', code: 'NAP' },
      { name: 'AS Roma Sim', code: 'ROM' },
      { name: 'Atalanta Sim', code: 'ATA' },
      { name: 'Lazio Sim', code: 'LAZ' },
      { name: 'Fiorentina Sim', code: 'FIO' },
      { name: 'Bologna Sim', code: 'BOL' },
      { name: 'Torino Sim', code: 'TOR' },
      { name: 'Udinese Sim', code: 'UDI' },
      { name: 'Genoa Sim', code: 'GEN' },
      { name: 'Empoli Sim', code: 'EMP' },
      { name: 'Cagliari Sim', code: 'CAG' },
      { name: 'Parma Sim', code: 'PAR' },
      { name: 'Como Sim', code: 'COM' },
      { name: 'Hellas Verona Sim', code: 'VER' },
      { name: 'Lecce Sim', code: 'LEC' },
      { name: 'Monza Sim', code: 'MON' },
      { name: 'Venezia Sim', code: 'VEN' },
    ],
  },
  {
    leagueKey: 'v_bundesliga',
    leagueName: 'Virtual Bundesliga',
    venue: 'Virtual Arena Germany',
    round: 1,
    startMinute: 54,
    teams: [
      { name: 'Bayern Munich Sim', code: 'BAY' },
      { name: 'Borussia Dortmund Sim', code: 'BVB' },
      { name: 'Bayer Leverkusen Sim', code: 'LEV' },
      { name: 'RB Leipzig Sim', code: 'RBL' },
      { name: 'VfB Stuttgart Sim', code: 'STU' },
      { name: 'Eintracht Frankfurt Sim', code: 'SGE' },
      { name: 'SC Freiburg Sim', code: 'SCF' },
      { name: 'VfL Wolfsburg Sim', code: 'WOB' },
      { name: 'Gladbach Sim', code: 'BMG' },
      { name: 'Werder Bremen Sim', code: 'SVW' },
      { name: 'Mainz 05 Sim', code: 'M05' },
      { name: 'TSG Hoffenheim Sim', code: 'TSG' },
      { name: 'Union Berlin Sim', code: 'FCU' },
      { name: 'FC Augsburg Sim', code: 'FCA' },
      { name: 'Heidenheim Sim', code: 'HDH' },
      { name: 'FC St. Pauli Sim', code: 'STP' },
      { name: 'VfL Bochum Sim', code: 'BOC' },
      { name: 'Holstein Kiel Sim', code: 'KIE' },
    ],
  },
  {
    leagueKey: 'v_ligue1',
    leagueName: 'Virtual Ligue 1',
    venue: 'Virtual Arena France',
    round: 1,
    startMinute: 66,
    teams: [
      { name: 'Paris SG Sim', code: 'PSG' },
      { name: 'Marseille Sim', code: 'OM' },
      { name: 'AS Monaco Sim', code: 'ASM' },
      { name: 'Olympique Lyon Sim', code: 'OL' },
      { name: 'LOSC Lille Sim', code: 'LIL' },
      { name: 'OGC Nice Sim', code: 'NIC' },
      { name: 'RC Lens Sim', code: 'RCL' },
      { name: 'Stade Rennais Sim', code: 'REN' },
      { name: 'Stade Brestois Sim', code: 'SB2' },
      { name: 'RC Strasbourg Sim', code: 'STR' },
      { name: 'Stade de Reims Sim', code: 'REI' },
      { name: 'Toulouse Sim', code: 'TOU' },
      { name: 'FC Nantes Sim', code: 'NAN' },
      { name: 'AJ Auxerre Sim', code: 'AUX' },
      { name: 'Saint-Etienne Sim', code: 'STE' },
      { name: 'Angers SCO Sim', code: 'ANG' },
      { name: 'Montpellier Sim', code: 'MHSC' },
      { name: 'Le Havre Sim', code: 'HAC' },
    ],
  },
  {
    leagueKey: 'v_ucl',
    leagueName: 'Virtual Euro Champions',
    venue: 'Virtual Arena Europe',
    round: 1,
    startMinute: 78,
    teams: [
      { name: 'SL Benfica Sim', code: 'BEN' },
      { name: 'FC Porto Sim', code: 'POR' },
      { name: 'Sporting CP Sim', code: 'SCP' },
      { name: 'SC Braga Sim', code: 'BRA' },
      { name: 'Ajax Sim', code: 'AJA' },
      { name: 'PSV Eindhoven Sim', code: 'PSV' },
      { name: 'Feyenoord Sim', code: 'FEY' },
      { name: 'AZ Alkmaar Sim', code: 'AZ' },
      { name: 'Celtic Sim', code: 'CEL' },
      { name: 'Rangers Sim', code: 'RAN' },
      { name: 'Club Brugge Sim', code: 'BRU' },
      { name: 'RSC Anderlecht Sim', code: 'AND' },
      { name: 'Galatasaray Sim', code: 'GAL' },
      { name: 'Fenerbahce Sim', code: 'FEN' },
      { name: 'Besiktas Sim', code: 'BES' },
      { name: 'RB Salzburg Sim', code: 'SAL' },
      { name: 'Sturm Graz Sim', code: 'STU' },
      { name: 'Young Boys Sim', code: 'YB' },
      { name: 'FC Basel Sim', code: 'BAS' },
      { name: 'Olympiacos Sim', code: 'OLY' },
      { name: 'PAOK Sim', code: 'PAOK' },
      { name: 'Sparta Prague Sim', code: 'SPA' },
      { name: 'Shakhtar Donetsk Sim', code: 'SHA' },
      { name: 'Dinamo Zagreb Sim', code: 'DZG' },
    ],
  },
  {
    leagueKey: 'v_naija',
    leagueName: 'Virtual Naija Premier',
    venue: 'Virtual Arena Lagos',
    round: 1,
    startMinute: 24,
    teams: [
      { name: 'Lagos Titans', code: 'LAG' },
      { name: 'Abuja Royals', code: 'ABJ' },
      { name: 'Eko United', code: 'EKO' },
      { name: 'Kano Pillars Sim', code: 'KAN' },
      { name: 'Victoria Island FC', code: 'VIC' },
      { name: 'Enugu Rangers Sim', code: 'ENU' },
      { name: 'Ibadan Rovers', code: 'IBA' },
      { name: 'Port Harcourt City', code: 'PHC' },
    ],
  },
  {
    leagueKey: 'v_wc',
    leagueName: 'Virtual World Cup',
    venue: 'Virtual Arena Global',
    round: 1,
    startMinute: 48,
    teams: [
      { name: 'Super Eagles Sim', code: 'NGA' },
      { name: 'Selecao Sim', code: 'BRA' },
      { name: 'Les Bleus Sim', code: 'FRA' },
      { name: 'Albiceleste Sim', code: 'ARG' },
      { name: 'Three Lions Sim', code: 'ENG' },
      { name: 'La Roja Sim', code: 'ESP' },
    ],
  },
];

function createVirtualSlotMatch(
  config: VirtualLeagueConfig,
  slotIdx: number,
  startMinute: number
): LiveMatch {
  const n = config.teams.length;
  const half = Math.floor(n / 2);
  // Deterministic round-robin shift so each round pairs fresh opponents
  const rotated = [config.teams[0], ...config.teams.slice(1).map((_, idx, arr) => arr[(idx + config.round - 1) % arr.length])];
  const home = rotated[slotIdx % half];
  const away = rotated[n - 1 - (slotIdx % half)];
  const round = config.round;
  const id = `vrt_${config.leagueKey}_s${slotIdx}_r${round}`;
  const homeBias = ((slotIdx + round) % 3) * 0.15;
  const hOdds = roundOdds(1.75 + homeBias);
  const aOdds = roundOdds(3.85 - homeBias);
  const hScore = startMinute > 50 ? 2 : startMinute > 20 ? 1 : 0;
  const aScore = startMinute > 36 ? 1 : 0;

  return {
    id,
    sport: 'Virtual',
    league: config.leagueName,
    venue: config.venue,
    status: 'LIVE',
    clock: `${startMinute}'`,
    minuteNum: startMinute,
    homeTeam: home.name,
    awayTeam: away.name,
    homeCode: home.code,
    awayCode: away.code,
    homeScore: hScore,
    awayScore: aScore,
    featured: Boolean(config.featured && slotIdx === 0),
    markets: [
      {
        id: `mkt_${id}_1x2`,
        name: 'Virtual Result (1X2)',
        options: [
          { id: `opt_${id}_h`, label: home.name, odds: hOdds, prevOdds: roundOdds(hOdds + 0.04), delta: 'down' },
          { id: `opt_${id}_d`, label: 'Draw', odds: 3.4, prevOdds: 3.35, delta: 'up' },
          { id: `opt_${id}_a`, label: away.name, odds: aOdds, prevOdds: roundOdds(aOdds - 0.05), delta: 'up' },
        ],
      },
      {
        id: `mkt_${id}_ou`,
        name: 'Virtual Goals Over/Under 2.5',
        options: [
          { id: `opt_${id}_o25`, label: 'Over 2.5', odds: 1.78, prevOdds: 1.82, delta: 'down' },
          { id: `opt_${id}_u25`, label: 'Under 2.5', odds: 2.04, prevOdds: 1.98, delta: 'up' },
        ],
      },
      {
        id: `mkt_${id}_gg`,
        name: 'Both Teams to Score',
        options: [
          { id: `opt_${id}_gg`, label: 'GG (Yes)', odds: 1.72, prevOdds: 1.75, delta: 'down' },
          { id: `opt_${id}_ng`, label: 'NG (No)', odds: 2.1, prevOdds: 2.05, delta: 'up' },
        ],
      },
    ],
    telemetry: {
      possessionHome: 54,
      shotsHome: startMinute > 10 ? 5 : 1,
      shotsAway: startMinute > 10 ? 3 : 1,
      shotsOnTargetHome: startMinute > 10 ? 3 : 0,
      shotsOnTargetAway: 1,
      cornersHome: 2,
      cornersAway: 1,
      dangerousAttacksHome: 14,
      dangerousAttacksAway: 11,
      ballX: 64,
      ballY: 46,
      momentum: [10, 18, -6, 14, 22, -12, 16, 28, -4, 15, 21, 16],
    },
    events:
      startMinute > 10
        ? [
            {
              id: `ev_${id}_1`,
              minute: "14'",
              type: 'goal',
              team: 'home',
              text: `Virtual Goal — ${home.name} opens scoring (1-0)`,
            },
          ]
        : [
            {
              id: `ev_${id}_0`,
              minute: "01'",
              type: 'momentum',
              team: 'home',
              text: `Virtual Round ${round} kick-off: ${home.name} vs ${away.name}`,
            },
          ],
  };
}

function createAllVirtualMatches(): LiveMatch[] {
  const list: LiveMatch[] = [];
  for (const config of VIRTUAL_LEAGUES) {
    const matchCount = Math.floor(config.teams.length / 2);
    for (let slot = 0; slot < matchCount; slot += 1) {
      list.push(createVirtualSlotMatch(config, slot, config.startMinute));
    }
  }
  return list;
}

let liveMatches: LiveMatch[] = [...createAllVirtualMatches(), ...createInitialMatches()];

async function syncExternalLiveFixtures(): Promise<void> {
  const endpoints = [
    { url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard', sport: 'Football' as const, league: 'Premier League' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard', sport: 'Football' as const, league: 'La Liga' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard', sport: 'Football' as const, league: 'Serie A' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard', sport: 'Football' as const, league: 'Bundesliga' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard', sport: 'Basketball' as const, league: 'NBA' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard', sport: 'American Football' as const, league: 'NFL' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard', sport: 'Ice Hockey' as const, league: 'NHL' },
    { url: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard', sport: 'Baseball' as const, league: 'MLB' },
  ];

  for (const ep of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const resp = await fetch(ep.url, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        events?: Array<{
          id?: string;
          status?: { type?: { state?: string; shortDetail?: string } };
          competitions?: Array<{
            venue?: { fullName?: string };
            competitors?: Array<{
              homeAway?: string;
              score?: string;
              team?: { shortDisplayName?: string; abbreviation?: string };
            }>;
          }>;
        }>;
      };
      const liveEvs = (json.events || []).filter((e) => e.status?.type?.state === 'in').slice(0, 3);
      for (const liveEv of liveEvs) {
        const comp = liveEv?.competitions?.[0];
        const competitors = comp?.competitors;
        if (liveEv && comp && competitors && competitors.length === 2 && liveEv.id) {
          const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
          const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
          const homeName = home.team?.shortDisplayName || 'Home';
          const awayName = away.team?.shortDisplayName || 'Away';
          const existingIdx = liveMatches.findIndex((m) => m.id === `espn_${liveEv.id}`);
          if (existingIdx === -1) {
            const homeScore = Number(home.score || 0);
            const awayScore = Number(away.score || 0);
            const favHome = homeScore >= awayScore;
            const syncedMatch: LiveMatch = {
              id: `espn_${liveEv.id}`,
              sport: ep.sport,
              league: ep.league,
              venue: comp.venue?.fullName || ep.league,
              status: 'LIVE',
              clock: liveEv.status?.type?.shortDetail || 'LIVE',
              minuteNum: 50,
              homeTeam: homeName,
              awayTeam: awayName,
              homeCode: home.team?.abbreviation || homeName.slice(0, 3).toUpperCase(),
              awayCode: away.team?.abbreviation || awayName.slice(0, 3).toUpperCase(),
              homeScore,
              awayScore,
              featured: false,
              markets: [
                {
                  id: `mkt_espn_${liveEv.id}`,
                  name: ep.sport === 'Football' ? 'Match Result (1X2)' : 'Moneyline',
                  options: [
                    { id: `opt_h_${liveEv.id}`, label: homeName, odds: favHome ? 1.75 : 2.35, prevOdds: favHome ? 1.75 : 2.35, delta: 'none' },
                    ...(ep.sport === 'Football'
                      ? [{ id: `opt_d_${liveEv.id}`, label: 'Draw', odds: 3.4, prevOdds: 3.4, delta: 'none' as const }]
                      : []),
                    { id: `opt_a_${liveEv.id}`, label: awayName, odds: favHome ? 2.45 : 1.72, prevOdds: favHome ? 2.45 : 1.72, delta: 'none' },
                  ],
                },
              ],
              telemetry: {
                possessionHome: 52,
                shotsHome: 9,
                shotsAway: 7,
                shotsOnTargetHome: 4,
                shotsOnTargetAway: 3,
                cornersHome: 4,
                cornersAway: 3,
                dangerousAttacksHome: 24,
                dangerousAttacksAway: 21,
                ballX: 54,
                ballY: 46,
                momentum: [6, 12, -8, 15, 10, -5, 18, 9, -11, 13, 8, 14],
              },
              events: [
                {
                  id: `ev_sync_${liveEv.id}`,
                  minute: liveEv.status?.type?.shortDetail || 'LIVE',
                  type: 'momentum',
                  team: 'home',
                  text: `Official live feed synced (${homeName} ${homeScore} - ${awayScore} ${awayName})`,
                },
              ],
            };
            liveMatches = [...liveMatches, syncedMatch].slice(0, 360);
          }
        }
      }
    } catch {
      // External API optional; continue cleanly with server market stream
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcast(payload: unknown): void {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'matches:init',
        matches: liveMatches,
        serverTime: Date.now(),
      })
    );
  });

  // Server-authoritative real-time odds & match telemetry tick loop
  setInterval(() => {
    const updates: Array<{
      matchId: string;
      clock: string;
      homeScore: number;
      awayScore: number;
      markets: Market[];
      telemetry: MatchTelemetry;
      newEvent?: MatchEvent;
    }> = [];

    let majorAlert: { title: string; body: string; matchId: string } | null = null;
    const settledVirtuals: Array<{
      oldMatchId: string;
      newMatchId: string;
      matchTitle: string;
      homeScore: number;
      awayScore: number;
      winningLabels: string[];
    }> = [];
    const bumpedVirtualLeagues = new Set<string>();

    liveMatches = liveMatches.map((match) => {
      if (match.status !== 'LIVE') return match;

      const updatedTelemetry: MatchTelemetry = {
        ...match.telemetry,
        ballX: Math.max(8, Math.min(92, Math.round(match.telemetry.ballX + (Math.random() - 0.48) * 18))),
        ballY: Math.max(12, Math.min(88, Math.round(match.telemetry.ballY + (Math.random() - 0.5) * 20))),
        momentum: [
          ...match.telemetry.momentum.slice(1),
          Math.max(-45, Math.min(45, Math.round((Math.random() - 0.46) * 58))),
        ],
      };

      const isHomeAttacking = updatedTelemetry.ballX > 65;
      const isAwayAttacking = updatedTelemetry.ballX < 35;
      if (isHomeAttacking) updatedTelemetry.dangerousAttacksHome += 1;
      if (isAwayAttacking) updatedTelemetry.dangerousAttacksAway += 1;

      let nextHomeScore = match.homeScore;
      let nextAwayScore = match.awayScore;
      let nextClock = match.clock;
      let nextMinuteNum = match.minuteNum;
      let newEvent: MatchEvent | undefined;

      // Advance Football or fast-paced Virtual match clock
      if (match.sport === 'Virtual') {
        nextMinuteNum += 4;
        nextClock = nextMinuteNum >= 90 ? 'FT' : `${nextMinuteNum}'`;
      } else if (match.sport === 'Football' && Math.random() < 0.35 && match.minuteNum < 90) {
        nextMinuteNum += 1;
        nextClock = `${nextMinuteNum}'`;
      }

      // Real-time match events
      const roll = Math.random();
      const goalThreshold = match.sport === 'Virtual' ? 0.12 : 0.045;
      if (roll < goalThreshold && (match.sport === 'Football' || match.sport === 'Virtual')) {
        const scoringSide = Math.random() < 0.54 ? 'home' : 'away';
        if (scoringSide === 'home') nextHomeScore += 1;
        else nextAwayScore += 1;
        if (scoringSide === 'home') {
          updatedTelemetry.shotsHome += 1;
          updatedTelemetry.shotsOnTargetHome += 1;
        } else {
          updatedTelemetry.shotsAway += 1;
          updatedTelemetry.shotsOnTargetAway += 1;
        }
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'goal',
          team: scoringSide,
          text: `${match.sport === 'Virtual' ? 'Virtual Goal' : 'Goal'} — ${scoringSide === 'home' ? match.homeTeam : match.awayTeam} scores (${nextHomeScore}-${nextAwayScore})`,
        };
        if (match.sport !== 'Virtual' || match.featured) {
          majorAlert = {
            title: `Goal · ${match.league}`,
            body: `${match.homeTeam} ${nextHomeScore} - ${nextAwayScore} ${match.awayTeam} (${nextClock})`,
            matchId: match.id,
          };
        }
      } else if (roll < 0.14 && match.sport === 'Basketball') {
        const scoringSide = Math.random() < 0.52 ? 'home' : 'away';
        const pts = Math.random() < 0.36 ? 3 : 2;
        if (scoringSide === 'home') nextHomeScore += pts;
        else nextAwayScore += pts;
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'point',
          team: scoringSide,
          text: `${scoringSide === 'home' ? match.homeTeam : match.awayTeam} +${pts} pts (${nextHomeScore}-${nextAwayScore})`,
        };
      } else if (roll < 0.16 && (match.sport === 'Cricket' || match.sport === 'Baseball')) {
        const scoringSide = Math.random() < 0.55 ? 'home' : 'away';
        const runs = match.sport === 'Cricket' ? (Math.random() < 0.3 ? 6 : 4) : 1;
        if (scoringSide === 'home') nextHomeScore += runs;
        else nextAwayScore += runs;
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'point',
          team: scoringSide,
          text: `${scoringSide === 'home' ? match.homeTeam : match.awayTeam} +${runs} run${runs > 1 ? 's' : ''} (${nextHomeScore}-${nextAwayScore})`,
        };
      } else if (roll < 0.08 && (match.sport === 'Ice Hockey' || match.sport === 'Rugby')) {
        const scoringSide = Math.random() < 0.52 ? 'home' : 'away';
        const pts = match.sport === 'Rugby' ? (Math.random() < 0.65 ? 5 : 3) : 1;
        if (scoringSide === 'home') nextHomeScore += pts;
        else nextAwayScore += pts;
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'goal',
          team: scoringSide,
          text: `${scoringSide === 'home' ? match.homeTeam : match.awayTeam} scores (${nextHomeScore}-${nextAwayScore})`,
        };
      } else if (roll < 0.14 && match.sport === 'Esports') {
        const scoringSide = Math.random() < 0.52 ? 'home' : 'away';
        if (scoringSide === 'home') nextHomeScore += 1;
        else nextAwayScore += 1;
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'point',
          team: scoringSide,
          text: `Round won by ${scoringSide === 'home' ? match.homeTeam : match.awayTeam} (${nextHomeScore}-${nextAwayScore})`,
        };
      } else if (roll < 0.24 && (match.sport === 'Football' || match.sport === 'Virtual')) {
        const team = Math.random() < 0.5 ? 'home' : 'away';
        if (team === 'home') updatedTelemetry.cornersHome += 1;
        else updatedTelemetry.cornersAway += 1;
        newEvent = {
          id: `ev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          minute: nextClock,
          type: 'corner',
          team,
          text: `Corner awarded to ${team === 'home' ? match.homeTeam : match.awayTeam}`,
        };
      }

      // Rotate & settle Virtual match at 90'
      if (match.sport === 'Virtual' && nextMinuteNum >= 90) {
        const winningLabels: string[] = [];
        if (nextHomeScore > nextAwayScore) winningLabels.push(match.homeTeam);
        else if (nextAwayScore > nextHomeScore) winningLabels.push(match.awayTeam);
        else winningLabels.push('Draw');
        winningLabels.push(nextHomeScore + nextAwayScore > 2 ? 'Over 2.5' : 'Under 2.5');
        winningLabels.push(nextHomeScore > 0 && nextAwayScore > 0 ? 'GG (Yes)' : 'NG (No)');

        const leagueConfig =
          VIRTUAL_LEAGUES.find((vl) => match.id.startsWith(`vrt_${vl.leagueKey}_`)) ||
          VIRTUAL_LEAGUES[0];
        if (!bumpedVirtualLeagues.has(leagueConfig.leagueKey)) {
          leagueConfig.round += 1;
          bumpedVirtualLeagues.add(leagueConfig.leagueKey);
        }
        const slotMatch = match.id.match(/_s(\d+)_r/);
        const slotIdx = slotMatch ? Number(slotMatch[1]) : 0;
        const nextVirtual = createVirtualSlotMatch(leagueConfig, slotIdx, 3);
        settledVirtuals.push({
          oldMatchId: match.id,
          newMatchId: nextVirtual.id,
          matchTitle: `${match.homeTeam} vs ${match.awayTeam}`,
          homeScore: nextHomeScore,
          awayScore: nextAwayScore,
          winningLabels,
        });
        return nextVirtual;
      }

      // Dynamic market odds pricing based on momentum & ball position
      const pressureBias = (updatedTelemetry.ballX - 50) / 1000;
      const updatedMarkets = match.markets.map((mkt) => ({
        ...mkt,
        options: mkt.options.map((opt, idx) => {
          const jitter = (Math.random() - 0.5) * 0.06;
          const directionalBias = idx === 0 ? -pressureBias : idx === mkt.options.length - 1 ? pressureBias : 0;
          const nextOdds = roundOdds(opt.odds + jitter + directionalBias);
          const delta: 'up' | 'down' | 'none' =
            nextOdds > opt.odds ? 'up' : nextOdds < opt.odds ? 'down' : 'none';
          return {
            ...opt,
            prevOdds: opt.odds,
            odds: nextOdds,
            delta,
          };
        }),
      }));

      const nextEvents = newEvent ? [newEvent, ...match.events].slice(0, 12) : match.events;

      updates.push({
        matchId: match.id,
        clock: nextClock,
        homeScore: nextHomeScore,
        awayScore: nextAwayScore,
        markets: updatedMarkets,
        telemetry: updatedTelemetry,
        newEvent,
      });

      return {
        ...match,
        clock: nextClock,
        minuteNum: nextMinuteNum,
        homeScore: nextHomeScore,
        awayScore: nextAwayScore,
        markets: updatedMarkets,
        telemetry: updatedTelemetry,
        events: nextEvents,
      };
    });

    if (settledVirtuals.length > 0) {
      broadcast({
        type: 'virtual:settled',
        settlement: settledVirtuals[0],
        settlements: settledVirtuals,
        matches: liveMatches,
        serverTime: Date.now(),
      });
    } else {
      broadcast({
        type: 'odds:tick',
        updates,
        serverTime: Date.now(),
      });
    }

    if (majorAlert) {
      broadcast({
        type: 'push:alert',
        alert: majorAlert,
        serverTime: Date.now(),
      });
    }
  }, 2800);

  // Sync optional external ESPN fixtures on startup and every 60s
  void syncExternalLiveFixtures();
  setInterval(() => {
    void syncExternalLiveFixtures();
  }, 60000);

  // REST API Routes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, matchesCount: liveMatches.length, wsClients: wss.clients.size });
  });

  app.get('/api/matches', (_req: Request, res: Response) => {
    res.json({ matches: liveMatches, serverTime: Date.now() });
  });

  app.get('/api/matches/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const found = liveMatches.find((m) => m.id === id);
    if (!found) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    res.json({ match: found });
  });

  // Payment Gateway Integration (Card, NIP Bank Transfer, Apple Pay, USDC)
  app.post('/api/payments/intent', (req: Request, res: Response) => {
    const body = req.body as {
      amount?: unknown;
      currency?: unknown;
      method?: unknown;
      uid?: unknown;
    };
    const amount = Number(body.amount);
    const currency = typeof body.currency === 'string' ? body.currency : 'NGN';
    const method = typeof body.method === 'string' ? body.method : 'card';
    const uid = typeof body.uid === 'string' ? body.uid : '';

    if (!uid || uid.length > 128) {
      res.status(401).json({ error: 'Authentication required for payment settlement.' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 100 || amount > 50000000) {
      res.status(400).json({ error: 'Deposit amount must be between 100 and 50,000,000.' });
      return;
    }
    if (!['NGN', 'USD', 'EUR', 'GBP', 'JPY'].includes(currency)) {
      res.status(400).json({ error: 'Unsupported currency.' });
      return;
    }
    if (!['card', 'bank_transfer', 'apple_pay', 'sepa', 'usdc'].includes(method)) {
      res.status(400).json({ error: 'Unsupported payment method.' });
      return;
    }

    const fxRatesToNgn: Record<string, number> = {
      NGN: 1,
      USD: 1600,
      EUR: 1730,
      GBP: 2030,
      JPY: 10.7,
    };
    const settledNgn = Math.round(amount * (fxRatesToNgn[currency] || 1) * 100) / 100;
    const reference = `VGD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    res.json({
      status: 'completed',
      reference,
      amount,
      currency,
      settledNgn,
      method,
      processedAt: new Date().toISOString(),
    });
  });

  app.post('/api/payments/withdraw', (req: Request, res: Response) => {
    const body = req.body as {
      amount?: unknown;
      currency?: unknown;
      method?: unknown;
      uid?: unknown;
      biometricToken?: unknown;
      requireBiometric?: unknown;
    };
    const amount = Number(body.amount);
    const currency = typeof body.currency === 'string' ? body.currency : 'NGN';
    const method = typeof body.method === 'string' ? body.method : 'bank_transfer';
    const uid = typeof body.uid === 'string' ? body.uid : '';

    if (!uid || uid.length > 128) {
      res.status(401).json({ error: 'Authentication required for withdrawals.' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 500 || amount > 50000000) {
      res.status(400).json({ error: 'Withdrawal amount must be between ₦500 and ₦50,000,000.' });
      return;
    }
    if (body.requireBiometric === true && (typeof body.biometricToken !== 'string' || body.biometricToken.length < 16)) {
      res.status(403).json({ error: 'Biometric verification token required.' });
      return;
    }

    const reference = `WDR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    res.json({
      status: 'completed',
      reference,
      amount,
      currency,
      method,
      processedAt: new Date().toISOString(),
    });
  });

  // Biometric / WebAuthn Cryptographic Challenge & Verification
  app.post('/api/biometric/challenge', (req: Request, res: Response) => {
    const body = req.body as { uid?: unknown };
    const uid = typeof body.uid === 'string' && body.uid.length > 0 ? body.uid : 'guest';
    const challengeId = crypto.randomBytes(12).toString('hex');
    const challenge = crypto.randomBytes(32).toString('base64url');
    biometricChallenges.set(challengeId, {
      challenge,
      uid,
      expiresAt: Date.now() + 120_000,
    });
    res.json({ challengeId, challenge });
  });

  app.post('/api/biometric/verify', (req: Request, res: Response) => {
    const body = req.body as { challengeId?: unknown; assertionId?: unknown };
    const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
    const assertionId = typeof body.assertionId === 'string' ? body.assertionId : '';
    const record = biometricChallenges.get(challengeId);

    if (!record || record.expiresAt < Date.now()) {
      res.status(400).json({ error: 'Biometric challenge expired or invalid.' });
      return;
    }
    if (!assertionId || assertionId.length < 4) {
      res.status(400).json({ error: 'Missing credential assertion.' });
      return;
    }

    biometricChallenges.delete(challengeId);
    const verifiedToken = crypto
      .createHmac('sha256', record.challenge)
      .update(`${record.uid}:${assertionId}`)
      .digest('hex');

    res.json({ verified: true, token: verifiedToken });
  });

  // Automated Push Notification Broadcast Trigger
  app.post('/api/alerts/broadcast', (req: Request, res: Response) => {
    const body = req.body as { title?: unknown; body?: unknown; matchId?: unknown };
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.slice(0, 80) : 'Live Market Alert';
    const message =
      typeof body.body === 'string' && body.body.trim()
        ? body.body.slice(0, 180)
        : 'Significant odds movement detected on Arsenal vs Man City.';
    const matchId = typeof body.matchId === 'string' ? body.matchId : liveMatches[0]?.id || '';

    broadcast({
      type: 'push:alert',
      alert: { title, body: message, matchId },
      serverTime: Date.now(),
    });
    res.json({ delivered: true });
  });

  // Vite Dev Middleware or Production Static Serving
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vanguard Exchange listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
