import { useEffect } from 'react';
import { GAME_ASSETS } from '../game/assets';
import { sharedGLBRunnerManager } from '../game/glbRunnerManager';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  useEffect(() => {
    let finished = false;
    let minElapsed = false;
    let preloadDone = false;

    const tryFinish = () => {
      if (finished) return;
      if (minElapsed && preloadDone) {
        finished = true;
        onComplete();
      }
    };

    // Preload all 8 bundled 3D runner .glb files from ./models/ during the intro screen
    void sharedGLBRunnerManager.preloadBundledModels('./models').finally(() => {
      preloadDone = true;
      tryFinish();
    });

    const minTimer = window.setTimeout(() => {
      minElapsed = true;
      tryFinish();
    }, 2200);

    // Hard cap so slow storage never blocks entry beyond 3.4s
    const maxTimer = window.setTimeout(() => {
      if (!finished) {
        finished = true;
        onComplete();
      }
    }, 3400);

    return () => {
      finished = true;
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, [onComplete]);

  return (
    <main
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#171c20] px-6 text-white"
      onClick={onComplete}
    >
      {/* Subtle alpine radial lighting behind emblem */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(201,134,23,0.14) 0%, rgba(23,28,32,0.92) 60%, #101417 100%)',
        }}
      />

      <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center">
        {/* Crafted graphic design emblem */}
        <div className="animate-flo-reveal mb-7 overflow-hidden rounded-3xl border border-white/15 bg-[#1b2024] p-2 shadow-2xl shadow-black/50">
          <img
            src={GAME_ASSETS.logoFlo}
            alt="Emblème Crête & Foulée par Flo"
            referrerPolicy="no-referrer"
            className="h-36 w-36 rounded-2xl object-cover sm:h-44 sm:w-44"
          />
        </div>

        {/* Precision graphic-design SVG wordmark lockup for "Created by Flo" */}
        <div className="animate-flo-reveal flex flex-col items-center" style={{ animationDelay: '120ms' }}>
          <svg
            viewBox="0 0 360 76"
            className="h-16 w-72 sm:h-20 sm:w-80"
            role="img"
            aria-label="Created by Flo"
          >
            <line x1="26" y1="14" x2="112" y2="14" stroke="#c88d68" strokeWidth="1.2" opacity="0.7" />
            <circle cx="180" cy="14" r="2.2" fill="#c88d68" />
            <line x1="248" y1="14" x2="334" y2="14" stroke="#c88d68" strokeWidth="1.2" opacity="0.7" />
            <text
              x="180"
              y="32"
              textAnchor="middle"
              fill="#b8c0c7"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontSize="11"
              fontWeight="600"
              letterSpacing="5.5"
            >
              CREATED BY
            </text>
            <text
              x="180"
              y="66"
              textAnchor="middle"
              fill="#f4f6f7"
              fontFamily="Barlow Condensed, sans-serif"
              fontSize="40"
              fontWeight="800"
              letterSpacing="6"
            >
              FLO
            </text>
          </svg>
        </div>

        {/* Subtle progress bar */}
        <div className="mt-8 h-1 w-48 overflow-hidden rounded-full bg-white/10">
          <div className="animate-flo-bar h-full w-full bg-[#c88d68]" />
        </div>

        <button
          type="button"
          data-start="true"
          onClick={(e) => {
            e.stopPropagation();
            onComplete();
          }}
          className="mt-7 min-h-[44px] rounded-full border border-white/20 px-6 py-2 text-xs font-semibold tracking-wider text-white/80 transition hover:border-white/45 hover:text-white whitespace-nowrap shrink-0"
        >
          Passer l’intro
        </button>
      </div>
    </main>
  );
}
