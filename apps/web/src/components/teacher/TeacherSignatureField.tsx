'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, Trash2, Upload } from 'lucide-react';
import { exportTrimmedSignature, processSignatureFile } from '@/lib/signatureUtils';

type SignatureMode = 'upload' | 'draw';

interface TeacherSignatureFieldProps {
  value?: string;
  onChange: (signatureUrl: string) => void;
  teacherName?: string;
}

const PAD_CSS_HEIGHT = 140;
const PEN_COLOR = '#0f2a5c';

/**
 * Professional teacher signature input:
 * upload a scanned/photographed signature (background auto-removed) or sign directly on screen.
 */
export function TeacherSignatureField({ value, onChange, teacherName }: TeacherSignatureFieldProps) {
  const [mode, setMode] = useState<SignatureMode>('upload');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [hasStrokes, setHasStrokes] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastCanvasWidthRef = useRef<number>(0);
  const autoCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setupCanvas = useCallback((clearExisting: boolean = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rect.width));
    if (
      !clearExisting &&
      lastCanvasWidthRef.current > 0 &&
      Math.abs(cssWidth - lastCanvasWidthRef.current) < 4 &&
      canvas.width > 0
    ) {
      // Ignore mobile address-bar / virtual-keyboard vertical resize so drawn strokes never wipe!
      return;
    }

    let snapshotCanvas: HTMLCanvasElement | null = null;
    if (!clearExisting && lastCanvasWidthRef.current > 0 && canvas.width > 0 && canvas.height > 0) {
      try {
        snapshotCanvas = document.createElement('canvas');
        snapshotCanvas.width = canvas.width;
        snapshotCanvas.height = canvas.height;
        const snapCtx = snapshotCanvas.getContext('2d');
        snapCtx?.drawImage(canvas, 0, 0);
      } catch {
        snapshotCanvas = null;
      }
    }

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    canvas.height = Math.max(1, Math.round(PAD_CSS_HEIGHT * dpr));
    lastCanvasWidthRef.current = cssWidth;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    if (snapshotCanvas) {
      ctx.drawImage(snapshotCanvas, 0, 0, canvas.width, canvas.height);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PEN_COLOR;
    ctx.lineWidth = 2.4;
    if (clearExisting) {
      setHasStrokes(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (autoCommitTimerRef.current) {
        clearTimeout(autoCommitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (mode !== 'draw') {
      lastCanvasWidthRef.current = 0;
      return;
    }
    setupCanvas(true);
    const handleResize = () => setupCanvas(false);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mode, setupCanvas]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (autoCommitTimerRef.current) {
      clearTimeout(autoCommitTimerRef.current);
      autoCommitTimerRef.current = null;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    lastPointRef.current = pt;
    const ctx = e.currentTarget.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = PEN_COLOR;
      ctx.fill();
    }
    setHasStrokes(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext('2d');
    const last = lastPointRef.current;
    const pt = getPoint(e);
    if (ctx && last) {
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
    lastPointRef.current = pt;
  };

  const commitCanvasSignature = useCallback(
    (clearAfterCommit: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const dataUrl = exportTrimmedSignature(canvas);
      if (!dataUrl) return false;
      setError('');
      onChange(dataUrl);
      if (clearAfterCommit) {
        setupCanvas(true);
      }
      return true;
    },
    [onChange, setupCanvas]
  );

  const endStroke = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) e.stopPropagation();
    const wasDrawing = drawingRef.current;
    drawingRef.current = false;
    lastPointRef.current = null;
    if (!wasDrawing) return;
    if (autoCommitTimerRef.current) clearTimeout(autoCommitTimerRef.current);
    autoCommitTimerRef.current = setTimeout(() => {
      autoCommitTimerRef.current = null;
      commitCanvasSignature(false);
    }, 260);
  };

  const handleSaveDrawing = () => {
    if (autoCommitTimerRef.current) {
      clearTimeout(autoCommitTimerRef.current);
      autoCommitTimerRef.current = null;
    }
    if (!hasStrokes || !commitCanvasSignature(true)) {
      setError('আগে বক্সের ভেতরে স্বাক্ষর করুন');
    }
  };

  const handleClearCanvas = () => {
    if (autoCommitTimerRef.current) {
      clearTimeout(autoCommitTimerRef.current);
      autoCommitTimerRef.current = null;
    }
    setError('');
    setupCanvas(true);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setError('');
    try {
      onChange(await processSignatureFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'স্বাক্ষর প্রসেস করা যায়নি');
    } finally {
      setProcessing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const tabClass = (active: boolean) =>
    `flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
      active
        ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-sm border border-slate-200 dark:border-slate-700'
        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
    }`;

  return (
    <div className="p-3 bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
            <PenLine size={12} className="text-[#0B5D3B] dark:text-emerald-400" />
            শিক্ষকের স্বাক্ষর (ঐচ্ছিক)
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            সাদা কাগজে করা স্বাক্ষরের ছবি দিন অথবা নিচের বক্সে সরাসরি স্বাক্ষর করুন — পটভূমি স্বয়ংক্রিয়ভাবে স্বচ্ছ হবে
          </p>
        </div>
        {value && (
          <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 text-[10px] font-bold">
            সংযুক্ত
          </span>
        )}
      </div>

      {/* Saved signature preview on an official signature line */}
      {value && (
        <div className="flex items-end justify-between gap-3 px-3 pt-2 pb-1.5 bg-white dark:bg-slate-100 rounded-lg border border-slate-200 dark:border-slate-300">
          <div className="flex-1 min-w-0 text-center">
            <div className="h-14 flex items-end justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={value}
                alt={`${teacherName || 'শিক্ষক'} এর স্বাক্ষর`}
                className="max-h-14 max-w-full object-contain"
              />
            </div>
            <div className="border-t border-dashed border-slate-400 mt-0.5 pt-0.5 text-[9.5px] font-semibold text-slate-600 truncate">
              {teacherName || 'শিক্ষকের স্বাক্ষর'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChange('')}
            className="px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center gap-1 cursor-pointer transition shrink-0"
          >
            <Trash2 size={11} /> সরান
          </button>
        </div>
      )}

      <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-900/70 rounded-xl">
        <button type="button" onClick={() => { setMode('upload'); setError(''); }} className={tabClass(mode === 'upload')}>
          <Upload size={12} /> ছবি আপলোড
        </button>
        <button type="button" onClick={() => { setMode('draw'); setError(''); }} className={tabClass(mode === 'draw')}>
          <PenLine size={12} /> এখানে স্বাক্ষর করুন
        </button>
      </div>

      {mode === 'upload' ? (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onClick={(e) => e.stopPropagation()}
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={processing}
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-60"
          >
            <Upload size={12} />
            {processing ? 'স্বাক্ষর প্রসেস হচ্ছে...' : value ? 'নতুন স্বাক্ষরের ছবি দিন' : 'স্বাক্ষরের ছবি নির্বাচন করুন (PNG/JPG)'}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative bg-white rounded-lg border border-slate-300 overflow-hidden">
            <canvas
              ref={canvasRef}
              className="block w-full cursor-crosshair"
              style={{ height: PAD_CSS_HEIGHT, touchAction: 'none' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={endStroke}
              onPointerLeave={endStroke}
              onPointerCancel={endStroke}
              aria-label="স্বাক্ষর করার বক্স"
            />
            <div className="pointer-events-none absolute left-6 right-6 bottom-7 border-t border-dashed border-slate-300" />
            {!hasStrokes && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-slate-300">
                মাউস / আঙুল / স্টাইলাস দিয়ে এখানে স্বাক্ষর করুন
              </span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleClearCanvas}
              className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1 cursor-pointer transition"
            >
              <Eraser size={12} /> মুছুন
            </button>
            <button
              type="button"
              onClick={handleSaveDrawing}
              disabled={!hasStrokes}
              className="px-3 py-1.5 bg-[#0B5D3B] hover:bg-emerald-800 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <PenLine size={12} /> স্বাক্ষর ব্যবহার করুন
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
