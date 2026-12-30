import { useMemo } from 'react';
import type { RaceSegment } from '../game/types';

interface ElevationProfileProps {
  segments: RaceSegment[];
  progress?: number;
  variant?: 'light' | 'dark' | 'hero';
  height?: number;
  className?: string;
}

const VIEW_W = 160;
const VIEW_H = 38;
const PAD_TOP = 5;
const PAD_BOTTOM = 4;

export function ElevationProfile({
  segments,
  progress,
  variant = 'light',
  height = 30,
  className = '',
}: ElevationProfileProps) {
  const { linePath, areaPath, donePath, doneAreaPath, markerX, markerY } = useMemo(() => {
    if (!segments.length) {
      return {
        linePath: '',
        areaPath: '',
        donePath: '',
        doneAreaPath: '',
        markerX: 0,
        markerY: VIEW_H - PAD_BOTTOM,
      };
    }

    let minAlt = Infinity;
    let maxAlt = -Infinity;
    for (const s of segments) {
      if (s.altitudeM < minAlt) minAlt = s.altitudeM;
      if (s.altitudeM > maxAlt) maxAlt = s.altitudeM;
    }
    const span = Math.max(8, maxAlt - minAlt);
    const innerH = VIEW_H - PAD_TOP - PAD_BOTTOM;
    const count = segments.length;

    const sampleCount = Math.min(48, Math.max(12, count));
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < sampleCount; i++) {
      const t = sampleCount === 1 ? 0 : i / (sampleCount - 1);
      const rawIdx = t * (count - 1);
      const i0 = Math.floor(rawIdx);
      const i1 = Math.min(count - 1, i0 + 1);
      const frac = rawIdx - i0;
      const alt = segments[i0].altitudeM + (segments[i1].altitudeM - segments[i0].altitudeM) * frac;
      const x = t * VIEW_W;
      const y = PAD_TOP + (1 - (alt - minAlt) / span) * innerH;
      pts.push({ x, y });
    }

    const line = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L${VIEW_W},${VIEW_H} L0,${VIEW_H} Z`;

    let mx = 0;
    let my = pts[0].y;
    let dLine = '';
    let dArea = '';
    if (typeof progress === 'number') {
      const pClamped = Math.max(0, Math.min(1, progress));
      mx = pClamped * VIEW_W;
      const rawIdx = pClamped * (count - 1);
      const i0 = Math.floor(rawIdx);
      const i1 = Math.min(count - 1, i0 + 1);
      const frac = rawIdx - i0;
      const alt = segments[i0].altitudeM + (segments[i1].altitudeM - segments[i0].altitudeM) * frac;
      my = PAD_TOP + (1 - (alt - minAlt) / span) * innerH;

      const donePts = pts.filter((p) => p.x <= mx);
      donePts.push({ x: mx, y: my });
      dLine = donePts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');
      dArea = `${dLine} L${mx.toFixed(1)},${VIEW_H} L0,${VIEW_H} Z`;
    }

    return {
      linePath: line,
      areaPath: area,
      donePath: dLine,
      doneAreaPath: dArea,
      markerX: mx,
      markerY: my,
    };
  }, [segments, progress]);

  if (!linePath) return null;

  const isLight = variant === 'light';
  const strokeBase = isLight ? '#99a6ae' : variant === 'hero' ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.45)';
  const fillBase = isLight ? 'rgba(31,92,67,0.14)' : variant === 'hero' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.12)';
  const activeStroke = isLight ? '#d9532f' : '#f4a261';
  const activeFill = isLight ? 'rgba(217,83,47,0.22)' : 'rgba(244,162,97,0.34)';

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      style={{ height: `${height}px` }}
      className={`block w-full overflow-visible ${className}`}
      aria-hidden="true"
    >
      <path d={areaPath} fill={fillBase} />
      <path d={linePath} fill="none" stroke={strokeBase} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      {doneAreaPath && <path d={doneAreaPath} fill={activeFill} />}
      {donePath && (
        <path d={donePath} fill="none" stroke={activeStroke} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      )}
      {typeof progress === 'number' && (
        <circle
          cx={markerX}
          cy={markerY}
          r={3.2}
          fill="#d9532f"
          stroke="#ffffff"
          strokeWidth={1.4}
        />
      )}
    </svg>
  );
}
