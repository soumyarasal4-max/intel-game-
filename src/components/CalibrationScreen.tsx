import React, { useEffect, useRef, useState } from 'react';
import { Camera, Keyboard, ShieldCheck, UserCheck } from 'lucide-react';
import { soundEngine } from '../game/audio';
import { PoseTelemetry, poseEngine } from '../ai/poseEngine';
import { ControlSymbolsStrip } from './ControlSymbolsStrip';

interface CalibrationScreenProps {
  telemetry: PoseTelemetry;
  onCalibrated: () => void;
  onFallbackKeyboard: () => void;
  onCancel: () => void;
}

export const CalibrationScreen: React.FC<CalibrationScreenProps> = ({
  telemetry,
  onCalibrated,
  onFallbackKeyboard,
  onCancel,
}) => {
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const [countdown, setCountdown] = useState<number>(3);
  const [statusText, setStatusText] = useState<string>('Starting camera...');
  const startedRef = useRef(false);

  useEffect(() => {
    poseEngine.setPreviewCanvas(previewRef.current);
    return () => {
      poseEngine.setPreviewCanvas(null);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let timerId = 0;

    const run = async () => {
      const ok = await poseEngine.startCamera();
      if (!active) return;
      if (!ok) {
        setStatusText('Camera control unavailable, using keyboard');
        timerId = window.setTimeout(() => {
          if (!active) return;
          onFallbackKeyboard();
        }, 1200);
        return;
      }

      if (startedRef.current) return;
      startedRef.current = true;
      setStatusText('Sit upright');
      poseEngine.beginCalibration();

      setCountdown(3);
      soundEngine.playTick(false);

      timerId = window.setTimeout(() => {
        if (!active) return;
        setCountdown(2);
        soundEngine.playTick(false);
        timerId = window.setTimeout(() => {
          if (!active) return;
          setCountdown(1);
          soundEngine.playTick(false);
          timerId = window.setTimeout(() => {
            if (!active) return;
            poseEngine.finishCalibration();
            soundEngine.playTick(true);
            onCalibrated();
          }, 950);
        }, 950);
      }, 950);
    };

    void run();

    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [onCalibrated, onFallbackKeyboard]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-xl rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-2xl font-extrabold text-slate-50">
              {telemetry.cameraError ? 'Keyboard Fallback Active' : 'Look Straight Ahead'}
            </h2>
          </div>
          <span className="font-mono-num text-lg font-extrabold text-amber-400">
            {telemetry.cameraError ? 'Keyboard' : `${countdown}s`}
          </span>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950 aspect-video flex items-center justify-center">
          {telemetry.cameraError ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <Camera className="h-10 w-10 text-amber-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-amber-200">{telemetry.cameraError}</p>
            </div>
          ) : (
            <>
              <canvas
                ref={previewRef}
                width={480}
                height={270}
                className="h-full w-full object-cover"
              />
              {/* Upright silhouette guide overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-36 w-28 rounded-t-full border-2 border-dashed border-amber-400/75" />
              </div>
              <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-slate-200 bg-slate-950/80 px-3 py-1.5 rounded-xl border border-slate-800">
                <span>{telemetry.poseDetected ? 'Pose locked · Look straight ahead' : statusText}</span>
                <span className="font-mono-num font-bold text-amber-400">{countdown}</span>
              </div>
            </>
          )}
        </div>

        <ControlSymbolsStrip compact />

        <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>100% on-device · Camera never uploaded</span>
          </div>
          <span>Lean to steer · Left hand = Shield</span>
        </div>

        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-700 text-sm font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onFallbackKeyboard}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-amber-500 text-sm font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            <span>Use Keyboard</span>
          </button>
        </div>
      </div>
    </div>
  );
};
