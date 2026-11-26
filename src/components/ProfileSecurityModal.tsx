import React, { useState } from 'react';
import { Bell, Check, Cloud, Fingerprint, Globe, Moon, Sun, X } from 'lucide-react';
import type { LanguageCode, OddsFormat, ThemeMode, UserProfile } from '../types';
import { LANGUAGE_NAMES, type TranslationBundle } from '../i18n/translations';

interface ProfileSecurityModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  language: LanguageCode;
  theme: ThemeMode;
  oddsFormat: OddsFormat;
  biometricEnabled: boolean;
  pushEnabled: boolean;
  onChangeLanguage: (lang: LanguageCode) => Promise<void>;
  onChangeTheme: (theme: ThemeMode) => Promise<void>;
  onChangeOddsFormat: (fmt: OddsFormat) => Promise<void>;
  onToggleBiometric: () => Promise<void>;
  onTogglePush: () => Promise<void>;
  onSendTestPush: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSignIn: () => Promise<void>;
  t: TranslationBundle;
}

export const ProfileSecurityModal: React.FC<ProfileSecurityModalProps> = ({
  open,
  onClose,
  profile,
  language,
  theme,
  oddsFormat,
  biometricEnabled,
  pushEnabled,
  onChangeLanguage,
  onChangeTheme,
  onChangeOddsFormat,
  onToggleBiometric,
  onTogglePush,
  onSendTestPush,
  onSignOut,
  onSignIn,
  t,
}) => {
  const [pushSent, setPushSent] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.profileSettings}
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {t.profileSettings}
            </h2>
            {profile && (
              <span className="text-xs text-emerald-500 flex items-center gap-1">
                <Cloud className="w-3.5 h-3.5" />
                {t.cloudSynced}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Account Info */}
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B101B] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            {profile ? (
              <>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {profile.displayName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {profile.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {t.signOut}
                </button>
              </>
            ) : (
              <>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Sign in with Google for cloud backup & cross-device sync
                </div>
                <button
                  type="button"
                  onClick={() => void onSignIn()}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
                >
                  {t.signIn}
                </button>
              </>
            )}
          </div>

          {/* Language Selector */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              {t.languageLabel}
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {(Object.keys(LANGUAGE_NAMES) as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => void onChangeLanguage(code)}
                  className={`py-2 px-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    language === code
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* Dark / Light Theme */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.themeLabel}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void onChangeTheme('dark')}
                className={`py-2.5 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                  theme === 'dark'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Night Dark
              </button>
              <button
                type="button"
                onClick={() => void onChangeTheme('light')}
                className={`py-2.5 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                  theme === 'light'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Daylight
              </button>
            </div>
          </div>

          {/* Odds Format */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.oddsFormatLabel}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'decimal', label: 'Decimal (2.45)' },
                  { id: 'american', label: 'US (+145)' },
                  { id: 'fractional', label: 'Frac (29/20)' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => void onChangeOddsFormat(fmt.id)}
                  className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    oddsFormat === fmt.id
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-50 dark:bg-[#0B101B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Biometric & Push Security Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Fingerprint className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {t.biometricLockLabel}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    WebAuthn passkey verification on wagers & payouts
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onToggleBiometric()}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  biometricEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {biometricEnabled ? 'Enabled' : 'Enable'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2.5">
                <Bell className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {t.pushAlertsLabel}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Real-time goals, red cards & odds surge alerts
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onTogglePush()}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  pushEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {pushEnabled ? 'Active' : 'Enable'}
              </button>
            </div>

            <button
              type="button"
              onClick={async () => {
                await onSendTestPush();
                setPushSent(true);
                setTimeout(() => setPushSent(false), 3000);
              }}
              className="w-full py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#0B101B] flex items-center justify-center gap-1.5 transition-colors"
            >
              {pushSent ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  Live Alert Broadcasted
                </>
              ) : (
                t.testPushBtn
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
