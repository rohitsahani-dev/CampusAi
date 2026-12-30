import React, { useState } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import { BrandLogo, Button } from '../ui/Primitives';

interface ThemeOnboardingModalProps {
  open: boolean;
  initialTheme: 'dark' | 'light';
  onPreviewTheme: (theme: 'dark' | 'light') => void;
  onComplete: (theme: 'dark' | 'light') => Promise<void>;
  onSkip: () => Promise<void>;
}

const ONBOARDING_IMAGE = '/src/assets/images/onboarding_study_lounge_1798378722887.jpg';

export function ThemeOnboardingModal({
  open,
  initialTheme,
  onPreviewTheme,
  onComplete,
  onSkip,
}: ThemeOnboardingModalProps) {
  const [selected, setSelected] = useState<'dark' | 'light'>(initialTheme);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const choose = (theme: 'dark' | 'light') => {
    setSelected(theme);
    onPreviewTheme(theme);
  };

  const handleContinue = async () => {
    setSubmitting(true);
    try {
      await onComplete(selected);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    setSubmitting(true);
    try {
      await onSkip();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-black/80 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-onboarding-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#131517] border border-[#E3E6E1] dark:border-[#262A2D] rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Subtle campus imagery banner */}
        <div className="relative h-32 sm:h-40 w-full bg-[#131517] overflow-hidden">
          <img
            src={ONBOARDING_IMAGE}
            alt="Modern university library and collaborative study commons"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#131517] via-[#131517]/55 to-black/20" />
          <div className="absolute top-4 left-5">
            <div className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0D]/88 border border-white/10">
              <BrandLogo />
            </div>
          </div>
          <div className="absolute bottom-3.5 left-5 right-5">
            <p className="text-[11px] font-medium text-[#C5C9C6]">
              Welcome · First-time workspace setup
            </p>
            <h1
              id="theme-onboarding-title"
              className="font-display text-lg sm:text-2xl font-bold tracking-tight text-white mt-0.5"
            >
              How would you like CAMPUS AI to look?
            </h1>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          <p className="text-xs sm:text-sm text-[#626764] dark:text-[#98A09C]">
            Pick your preferred appearance. Your choice is saved to your account and can be changed anytime in Settings.
          </p>

          <div className="grid sm:grid-cols-2 gap-3.5">
            {/* Dark Mode Card */}
            <button
              type="button"
              onClick={() => choose('dark')}
              aria-pressed={selected === 'dark'}
              className={`group text-left rounded-xl p-3 border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9588FA] ${
                selected === 'dark'
                  ? 'border-[#B7F357] bg-[#171A1C]/5 dark:bg-[#181C19] ring-1 ring-[#B7F357]/60'
                  : 'border-[#E3E6E1] dark:border-[#262A2D] hover:border-[#98A09C] bg-[#F7F8F6] dark:bg-[#17191C]'
              }`}
            >
              {/* Realistic dark mini preview */}
              <div className="rounded-lg overflow-hidden border border-[#262A2D] bg-[#0B0C0D] h-28 flex mb-3">
                <div className="w-12 bg-[#131517] border-r border-[#262A2D] p-2 space-y-1.5">
                  <div className="h-2 w-7 rounded-sm bg-[#B7F357]" />
                  <div className="h-1.5 w-full rounded-sm bg-[#262A2D]" />
                  <div className="h-1.5 w-6 rounded-sm bg-[#262A2D]" />
                  <div className="h-1.5 w-7 rounded-sm bg-[#262A2D]" />
                </div>
                <div className="flex-1 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div className="h-2 w-16 rounded-sm bg-[#F3F4F2]/80" />
                    <div className="h-3 w-8 rounded-sm bg-[#B7F357]" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-9 rounded bg-[#131517] border border-[#262A2D]" />
                    <div className="h-9 rounded bg-[#131517] border border-[#262A2D]" />
                    <div className="h-9 rounded bg-[#131517] border border-[#262A2D]" />
                  </div>
                  <div className="h-5 rounded bg-[#131517] border border-[#262A2D]" />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Moon className="w-4 h-4 text-[#141615] dark:text-[#F3F4F2] shrink-0" />
                  <span className="font-display text-sm font-semibold text-[#141615] dark:text-[#F3F4F2]">
                    Dark Mode
                  </span>
                  <span className="text-[11px] text-[#626764] dark:text-[#B7F357] font-medium">
                    · Recommended
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                    selected === 'dark'
                      ? 'bg-[#B7F357] border-[#B7F357] text-[#141615]'
                      : 'border-[#98A09C]/50'
                  }`}
                >
                  {selected === 'dark' && <Check className="w-3 h-3" />}
                </span>
              </div>
              <p className="text-xs text-[#626764] dark:text-[#98A09C] mt-1">
                Deep charcoal surfaces built for low-glare focus across long admissions sessions.
              </p>
            </button>

            {/* Light Mode Card */}
            <button
              type="button"
              onClick={() => choose('light')}
              aria-pressed={selected === 'light'}
              className={`group text-left rounded-xl p-3 border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9588FA] ${
                selected === 'light'
                  ? 'border-[#141615] dark:border-[#B7F357] bg-white dark:bg-[#181C19] ring-1 ring-[#141615]/30 dark:ring-[#B7F357]/60'
                  : 'border-[#E3E6E1] dark:border-[#262A2D] hover:border-[#98A09C] bg-[#F7F8F6] dark:bg-[#17191C]'
              }`}
            >
              {/* Realistic light mini preview */}
              <div className="rounded-lg overflow-hidden border border-[#E3E6E1] bg-[#F7F8F6] h-28 flex mb-3">
                <div className="w-12 bg-white border-r border-[#E3E6E1] p-2 space-y-1.5">
                  <div className="h-2 w-7 rounded-sm bg-[#141615]" />
                  <div className="h-1.5 w-full rounded-sm bg-[#E3E6E1]" />
                  <div className="h-1.5 w-6 rounded-sm bg-[#E3E6E1]" />
                  <div className="h-1.5 w-7 rounded-sm bg-[#E3E6E1]" />
                </div>
                <div className="flex-1 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div className="h-2 w-16 rounded-sm bg-[#141615]/75" />
                    <div className="h-3 w-8 rounded-sm bg-[#141615]" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-9 rounded bg-white border border-[#E3E6E1]" />
                    <div className="h-9 rounded bg-white border border-[#E3E6E1]" />
                    <div className="h-9 rounded bg-white border border-[#E3E6E1]" />
                  </div>
                  <div className="h-5 rounded bg-white border border-[#E3E6E1]" />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Sun className="w-4 h-4 text-[#141615] dark:text-[#F3F4F2] shrink-0" />
                  <span className="font-display text-sm font-semibold text-[#141615] dark:text-[#F3F4F2]">
                    Light Mode
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                    selected === 'light'
                      ? 'bg-[#B7F357] border-[#B7F357] text-[#141615]'
                      : 'border-[#98A09C]/50'
                  }`}
                >
                  {selected === 'light' && <Check className="w-3 h-3" />}
                </span>
              </div>
              <p className="text-xs text-[#626764] dark:text-[#98A09C] mt-1">
                Crisp warm-neutral daylight canvas suited for bright offices and lecture halls.
              </p>
            </button>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
            <Button
              type="button"
              variant="ghost"
              size="md"
              disabled={submitting}
              onClick={handleSkip}
              className="w-full sm:w-auto"
            >
              Skip for now
            </Button>
            <Button
              type="button"
              variant="lime"
              size="md"
              disabled={submitting}
              onClick={handleContinue}
              className="w-full sm:w-auto min-w-[140px]"
            >
              {submitting ? 'Saving...' : 'Continue'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
