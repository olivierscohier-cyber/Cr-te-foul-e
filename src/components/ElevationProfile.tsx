import { useMemo } from 'react';
import { sampleElevationAtProgress, type CourseElevationProfile } from '../game/elevationProfile';
import type { RaceSegment } from '../game/types';

interface ElevationProfileProps {
  segments: RaceSegment[];
  profile?: CourseElevationProfile;
  progress?: number;
  variant?: 'light' | 'dark' | 'hero';
  height?: number;
  className?: string;
}

const VIEW_W = 180;
const VIEW_H = 44;
const PAD_TOP = 6;
const PAD_BOTTOM = 5;

function slopeStrokeColor(gradePct: number, isLight: boolean): string {
  if (gradePct >= 14) return '#dc2626'; // Extreme wall (+14%..+25%): intense vivid red
  if (gradePct >= 8.5) return '#ef4444'; // Steep climb: vivid red
  if (gradePct >= 2.2) return '#f97316'; // Moderate climb / false-flat: warm orange
  if (gradePct <= -10) return '#8b5cf6'; // Technical steep descent (-10%..-22%): vivid blue-violet
  if (gradePct <= -6) return '#38bdf8'; // Fast descent: alpine blue
  if (gradePct <= -2.2) return '#22c55e'; // Gentle descent: trail green
  return isLight ? '#64748b' : 'rgba(226, 232, 240, 0.85)'; // Flat
}

export function ElevationProfile({
  segments,
  profile,
  progress,
  variant = 'light',
  height = 34,
  className = '',
}: ElevationProfileProps) {
  const isLight = variant === 'light';

  const {
    areaPath,
    doneAreaPath,
    coloredRuns,
    markerX,
    markerY,
    markerColor,
  } = useMemo(() => {
    const hasProfile = Boolean(profile && profile.elevationPoints.length > 1);
    if (!hasProfile && !segments.length) {
      return {
        areaPath: '',
        doneAreaPath: '',
        coloredRuns: [] as Array<{ d: string; color: string; isDone: boolean }>,
        markerX: 0,
        markerY: VIEW_H - PAD_BOTTOM,
        markerColor: '#f97316',
      };
    }

    let minAlt = Infinity;
    let maxAlt = -Infinity;
    if (hasProfile && profile) {
      minAlt = profile.minAltitudeM;
      maxAlt = profile.maxAltitudeM;
    } else {
      for (const s of segments) {
        if (s.altitudeM < minAlt) minAlt = s.altitudeM;
        if (s.altitudeM > maxAlt) maxAlt = s.altitudeM;
      }
    }
    const span = Math.max(8, maxAlt - minAlt);
    const innerH = VIEW_H - PAD_TOP - PAD_BOTTOM;
    const count = segments.length;

    const sampleCount = 64;
    const pts: Array<{ x: number; y: number; gradePct: number }> = [];

    for (let i = 0; i < sampleCount; i++) {
      const t = i / (sampleCount - 1);
      let alt = 0;
      let gradePct = 0;
      if (hasProfile && profile) {
        const s = sampleElevationAtProgress(profile, t);
        alt = s.altitudeM;
        gradePct = s.gradePct;
      } else {
        const rawIdx = t * (count - 1);
        const i0 = Math.floor(rawIdx);
        const i1 = Math.min(count - 1, i0 + 1);
        const frac = rawIdx - i0;
        alt = segments[i0].altitudeM + (segments[i1].altitudeM - segments[i0].altitudeM) * frac;
        gradePct = segments[i0].gradePct + (segments[i1].gradePct - segments[i0].gradePct) * frac;
      }
      const x = t * VIEW_W;
      const y = PAD_TOP + (1 - (alt - minAlt) / span) * innerH;
      pts.push({ x, y, gradePct });
    }

    const fullLine = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const area = `${fullLine} L${VIEW_W},${VIEW_H} L0,${VIEW_H} Z`;

    let mx = 0;
    let my = pts[0].y;
    let mGrade = pts[0].gradePct;
    let dArea = '';

    if (typeof progress === 'number') {
      const pClamped = Math.max(0, Math.min(1, progress));
      mx = pClamped * VIEW_W;
      if (hasProfile && profile) {
        const s = sampleElevationAtProgress(profile, pClamped);
        my = PAD_TOP + (1 - (s.altitudeM - minAlt) / span) * innerH;
        mGrade = s.gradePct;
      } else {
        const rawIdx = pClamped * (count - 1);
        const i0 = Math.floor(rawIdx);
        const i1 = Math.min(count - 1, i0 + 1);
        const frac = rawIdx - i0;
        const alt = segments[i0].altitudeM + (segments[i1].altitudeM - segments[i0].altitudeM) * frac;
        my = PAD_TOP + (1 - (alt - minAlt) / span) * innerH;
        mGrade = segments[i0].gradePct + (segments[i1].gradePct - segments[i0].gradePct) * frac;
      }

      const donePts = pts.filter((p) => p.x <= mx);
      donePts.push({ x: mx, y: my, gradePct: mGrade });
      const dLine = donePts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');
      dArea = `${dLine} L${mx.toFixed(1)},${VIEW_H} L0,${VIEW_H} Z`;
    }

    // Group adjacent micro-segments sharing the same slope color & completion state into compact SVG paths
    const runs: Array<{ d: string; color: string; isDone: boolean }> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const avgGrade = (a.gradePct + b.gradePct) * 0.5;
      const color = slopeStrokeColor(avgGrade, isLight);
      const isDone = typeof progress === 'number' ? (a.x + b.x) * 0.5 <= mx : true;
      const last = runs[runs.length - 1];
      if (last && last.color === color && last.isDone === isDone) {
        last.d += ` L${b.x.toFixed(1)},${b.y.toFixed(1)}`;
      } else {
        runs.push({
          d: `M${a.x.toFixed(1)},${a.y.toFixed(1)} L${b.x.toFixed(1)},${b.y.toFixed(1)}`,
          color,
          isDone,
        });
      }
    }

    return {
      areaPath: area,
      doneAreaPath: dArea,
      coloredRuns: runs,
      markerX: mx,
      markerY: my,
      markerColor: slopeStrokeColor(mGrade, false),
    };
  }, [segments, profile, progress, isLight]);

  if (!areaPath) return null;

  const fillBase = isLight
    ? 'rgba(31,92,67,0.10)'
    : variant === 'hero'
      ? 'rgba(255,255,255,0.12)'
      : 'rgba(255,255,255,0.09)';
  const doneFill = isLight
    ? 'rgba(249,115,22,0.16)'
    : 'rgba(249,115,22,0.20)';

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      style={{ height: `${height}px` }}
      className={`block w-full overflow-visible ${className}`}
      data-testid="hud-elevation-graph"
      aria-hidden="true"
    >
      <path d={areaPath} fill={fillBase} />
      {doneAreaPath && <path d={doneAreaPath} fill={doneFill} />}

      {coloredRuns.map((run, idx) => (
        <path
          key={idx}
          d={run.d}
          fill="none"
          stroke={run.color}
          strokeOpacity={run.isDone ? 1 : 0.72}
          strokeWidth={run.isDone ? 2.4 : 1.85}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}

      {typeof progress === 'number' && (
        <>
          <line
            x1={markerX}
            y1={markerY}
            x2={markerX}
            y2={VIEW_H}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
          <circle
            cx={markerX}
            cy={markerY}
            r={5.2}
            fill={markerColor}
            fillOpacity={0.32}
          />
          <circle
            cx={markerX}
            cy={markerY}
            r={3.2}
            fill={markerColor}
            stroke="#ffffff"
            strokeWidth={1.4}
          />
        </>
      )}
    </svg>
  );
}
