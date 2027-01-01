'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  Loader2,
  MessageSquareText,
  Printer,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import {
  downloadReportCsv,
  getQuickPromptChips,
  runAskSchoolReport,
  type AskReportLang,
  type AskReportResponse,
  type AskTraceStep,
} from '@/lib/askSchoolReportAdapter';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text?: string;
  report?: AskReportResponse;
  errorPrompt?: string;
  traceSteps?: AskTraceStep[];
  createdAt: string;
}

interface AskSchoolAiDrawerProps {
  open: boolean;
  onClose: () => void;
  lang?: AskReportLang;
  examTitle?: string;
  initialPrompt?: string | null;
  onInitialPromptHandled?: () => void;
}

const BAR_TONE_CLASS: Record<string, string> = {
  emerald: 'bg-[#0B5D3B] dark:bg-emerald-500',
  teal: 'bg-teal-600 dark:bg-teal-400',
  amber: 'bg-amber-500 dark:bg-amber-400',
  rose: 'bg-rose-600 dark:bg-rose-500',
  slate: 'bg-slate-500 dark:bg-slate-400',
};

const METRIC_TONE_CLASS: Record<string, string> = {
  emerald: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300',
  amber: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300',
  rose: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/60 text-rose-700 dark:text-rose-300',
  slate: 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100',
};

export default function AskSchoolAiDrawer({
  open,
  onClose,
  lang = 'bn',
  examTitle,
  initialPrompt,
  onInitialPromptHandled,
}: AskSchoolAiDrawerProps) {
  const isBn = lang === 'bn';
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [openTraceMap, setOpenTraceMap] = useState<Record<string, boolean>>({});
  const [printReport, setPrintReport] = useState<AskReportResponse | null>(null);
  const [showJumpLatest, setShowJumpLatest] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const scrollToLatest = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setShowJumpLatest(false);
  }, []);

  // Capture focus when opened and restore on close; handle Escape
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      returnFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  const handleViewportScroll = () => {
    const el = viewportRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowJumpLatest(dist > 80);
  };

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  }, []);

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isRunning) return;

      const userMsg: ChatMessageItem = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setDraft('');
      setIsRunning(true);
      setTimeout(() => scrollToLatest('smooth'), 40);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        // Brief visible progress trace so users perceive live query execution (not silent freeze)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 180);
          controller.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new DOMException('Cancelled', 'AbortError'));
            },
            { once: true },
          );
        });

        const report = await runAskSchoolReport(text, {
          lang,
          examTitle,
          signal: controller.signal,
        });

        const botMsg: ChatMessageItem = {
          id: report.id,
          role: 'assistant',
          report,
          traceSteps: report.traceSteps,
          createdAt: report.generatedAt,
        };
        setMessages((prev) => [...prev, botMsg]);
        setTimeout(() => scrollToLatest('smooth'), 60);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: 'error',
              text:
                isBn
                  ? 'রিপোর্ট তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
                  : 'Unable to generate this report right now. Please retry.',
              errorPrompt: text,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsRunning(false);
      }
    },
    [examTitle, isBn, isRunning, lang, scrollToLatest],
  );

  // Auto-run prompt injected from GradeDistributionChart click
  useEffect(() => {
    if (!open || !initialPrompt) return;
    const timer = setTimeout(() => {
      submitPrompt(initialPrompt);
      onInitialPromptHandled?.();
    }, 0);
    return () => clearTimeout(timer);
  }, [open, initialPrompt, submitPrompt, onInitialPromptHandled]);

  const handlePrintReport = (rep: AskReportResponse) => {
    setPrintReport(rep);
    if (typeof document !== 'undefined') {
      document.body.classList.add('ask-ai-printing');
    }
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.classList.remove('ask-ai-printing');
      }, 300);
    }, 80);
  };

  if (!open) return null;

  const chips = getQuickPromptChips(lang);

  return (
    <>
      {/* Screen Slide-Over Drawer (Fullscreen on 360px Mobile, 480px Right Panel on Desktop) */}
      <div className="fixed inset-0 z-50 flex justify-end print:hidden" role="dialog" aria-modal="true" aria-labelledby="ask-ai-title">
        <div
          className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
          aria-hidden="true"
          onClick={onClose}
        />

        <aside className="relative z-10 flex flex-col w-full sm:w-[480px] h-full bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl">
          {/* Header */}
          <header className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-950">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <MessageSquareText size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="ask-ai-title" className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {isBn ? 'Ask SchoolPro AI · রিপোর্ট চ্যাট' : 'Ask SchoolPro AI · Report Chat'}
                </h2>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                  <Database size={11} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {isBn ? 'লাইভ স্কুল ডাটাবেস · Local Report Engine' : 'Live School DB · Local Report Engine'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title={isBn ? 'চ্যাট পরিষ্কার করুন' : 'Clear chat'}
                  aria-label={isBn ? 'চ্যাট পরিষ্কার করুন' : 'Clear chat'}
                  className="min-w-[36px] min-h-[36px] px-2 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isBn ? 'ক্লিয়ার' : 'Clear'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={isBn ? 'রিপোর্ট চ্যাট বন্ধ করুন' : 'Close report chat'}
                className="size-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Message Scroller */}
          <div className="relative flex-1 min-h-0">
            <div
              ref={viewportRef}
              onScroll={handleViewportScroll}
              className="h-full overflow-y-auto px-4 py-4 flex flex-col gap-4"
            >
              {/* Transparency Marker */}
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                <span>
                  {isBn
                    ? 'কোনো ভুয়া AI নয় · সরাসরি লাইভ ডেটা বিশ্লেষণ'
                    : 'Deterministic live database analysis'}
                </span>
                <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              </div>

              {/* Empty State with Bilingual Prompt Chips */}
              {messages.length === 0 && (
                <div className="flex flex-col gap-4 py-6">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col gap-1.5">
                    <p className="text-sm font-black text-slate-900 dark:text-white">
                      {isBn ? 'কী রিপোর্ট দেখতে চান?' : 'What report do you need?'}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {isBn
                        ? 'নিচের যেকোনো দ্রুত প্রশ্নে ট্যাপ করুন অথবা বাংলা/ইংরেজিতে লিখুন। প্রতিটি উত্তরে চার্ট, টেবিল, CSV এবং A4 প্রিন্ট সুবিধা থাকবে।'
                        : 'Tap a quick suggestion below or ask in English/Bangla. Every answer includes a structured summary, mini chart, table, CSV export, and A4 print.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {chips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => submitPrompt(chip)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#0B5D3B] dark:hover:border-emerald-500 text-xs font-semibold text-slate-800 dark:text-slate-100 text-left transition cursor-pointer"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Message Rows */}
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#0B5D3B] text-white px-3.5 py-2.5 text-xs font-semibold leading-relaxed shadow-xs">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                if (msg.role === 'error') {
                  return (
                    <div key={msg.id} className="flex justify-start">
                      <div className="w-full rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 p-3.5 flex flex-col gap-2 text-xs">
                        <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200 font-bold">
                          <AlertCircle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{msg.text}</span>
                        </div>
                        {msg.errorPrompt && (
                          <button
                            type="button"
                            onClick={() => submitPrompt(msg.errorPrompt!)}
                            className="self-start inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <RotateCcw size={12} aria-hidden="true" />
                            <span>{isBn ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                const rep = msg.report!;
                const traceExpanded = !!openTraceMap[msg.id];
                const maxBar = rep.chart
                  ? Math.max(1, ...rep.chart.items.map((i) => i.value))
                  : 1;

                return (
                  <div key={msg.id} className="flex flex-col gap-2">
                    {/* Trace Collapsible Card (agent-ui-design + shadcn rules/chat.md) */}
                    {rep.traceSteps.length > 0 && (
                      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenTraceMap((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          aria-expanded={traceExpanded}
                          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <CheckCircle2 size={12} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                            <span className="truncate">{rep.sourceLabel}</span>
                          </span>
                          {traceExpanded ? (
                            <ChevronDown size={13} className="shrink-0" aria-hidden="true" />
                          ) : (
                            <ChevronRight size={13} className="shrink-0" aria-hidden="true" />
                          )}
                        </button>
                        {traceExpanded && (
                          <div className="px-3 py-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-col gap-1.5 text-[11px]">
                            {rep.traceSteps.map((step) => (
                              <div key={step.id} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                                <span className="truncate">• {step.label}</span>
                                {step.detail && (
                                  <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                    {step.detail}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Structured Report Card */}
                    <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 shadow-2xs">
                      <div className="flex flex-col gap-1">
                        <h3 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                          {rep.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {rep.summary}
                        </p>
                      </div>

                      {rep.metrics && rep.metrics.length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {rep.metrics.map((m) => (
                            <div
                              key={m.label}
                              className={`p-2 rounded-xl border text-center ${METRIC_TONE_CLASS[m.tone || 'slate']}`}
                            >
                              <div className="text-[11px] font-semibold opacity-85 truncate">{m.label}</div>
                              <div className="text-sm font-black tabular-nums mt-0.5 truncate">{m.value}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      {rep.chart && rep.chart.items.length > 0 && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 flex flex-col gap-2">
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            {rep.chart.title}
                          </div>
                          <div className="flex flex-col gap-1.5">
                            {rep.chart.items.map((item) => {
                              const w = item.value > 0 ? Math.max(4, Math.round((item.value / maxBar) * 100)) : 0;
                              return (
                                <div key={item.key} className="flex items-center gap-2 text-[11px]">
                                  <span className="w-20 font-semibold text-slate-700 dark:text-slate-300 truncate shrink-0">
                                    {item.label}
                                  </span>
                                  <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${BAR_TONE_CLASS[item.tone || 'emerald']}`}
                                      style={{ width: `${w}%` }}
                                    />
                                  </div>
                                  <span className="w-10 text-right font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                                    {item.value}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {rep.table && rep.table.rows.length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead>
                              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold">
                                {rep.table.columns.map((col) => (
                                  <th key={col} className="px-2.5 py-2 whitespace-nowrap">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {rep.table.rows.slice(0, 12).map((row, idx) => (
                                <tr key={idx} className="text-slate-800 dark:text-slate-200">
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-2.5 py-1.5 align-top">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {rep.table.rows.length > 12 && (
                            <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {isBn
                                ? `প্রথম ১২টি দেখানো হচ্ছে (মোট ${rep.table.rows.length}টি — সব পেতে CSV বা A4 প্রিন্ট করুন)`
                                : `Showing first 12 of ${rep.table.rows.length} rows — export CSV or Print A4 for full list.`}
                            </div>
                          )}
                        </div>
                      )}

                      {rep.emptyHint && (
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {rep.emptyHint}
                        </div>
                      )}

                      {/* Report Action Bar: CSV + A4 Print */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePrintReport(rep)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0B5D3B] text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Printer size={13} aria-hidden="true" />
                            <span>{isBn ? 'A4 প্রিন্ট' : 'Print A4'}</span>
                          </button>
                          {rep.table && rep.table.rows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => downloadReportCsv(rep.table!)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0B5D3B] text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Download size={13} aria-hidden="true" />
                              <span>CSV</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {rep.followUpPrompts && rep.followUpPrompts.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {rep.followUpPrompts.map((fp) => (
                            <button
                              key={fp}
                              type="button"
                              onClick={() => submitPrompt(fp)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-[#0B5D3B] dark:hover:text-emerald-300 text-[11px] font-semibold text-slate-700 dark:text-slate-300 transition cursor-pointer"
                            >
                              {fp}
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  </div>
                );
              })}

              {/* Live Executing Progress Trace */}
              {isRunning && (
                <div role="status" className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/40 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#0B5D3B] dark:text-emerald-300">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin shrink-0" aria-hidden="true" />
                    <span>
                      {isBn ? 'লাইভ স্কুল ডাটাবেস বিশ্লেষণ চলছে...' : 'Analyzing live school data...'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={stopGeneration}
                    className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square size={10} fill="currentColor" aria-hidden="true" />
                    <span>{isBn ? 'থামান' : 'Stop'}</span>
                  </button>
                </div>
              )}
            </div>

            {showJumpLatest && (
              <button
                type="button"
                onClick={() => scrollToLatest('smooth')}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 min-h-[32px] px-3 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-bold shadow-lg cursor-pointer"
              >
                {isBn ? '↓ নিচে যান' : '↓ Jump to latest'}
              </button>
            )}
          </div>

          {/* Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPrompt(draft);
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
          >
            <div className="flex items-end gap-2 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1.5 focus-within:border-[#0B5D3B] focus-within:ring-2 focus-within:ring-[#0B5D3B]/15">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitPrompt(draft);
                  }
                }}
                placeholder={
                  isBn
                    ? 'প্রশ্ন লিখুন (যেমন: আজকের অনুপস্থিত কারা?)...'
                    : 'Ask about attendance, fails, pending marks, or fees...'
                }
                aria-label={isBn ? 'রিপোর্ট প্রশ্ন লিখুন' : 'Ask a report question'}
                className="flex-1 bg-transparent px-2.5 py-2 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 outline-none resize-none max-h-28"
              />
              {isRunning ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  aria-label={isBn ? 'থামান' : 'Stop'}
                  className="size-9 rounded-xl bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Square size={14} fill="currentColor" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  aria-label={isBn ? 'পাঠান' : 'Send'}
                  className="size-9 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send size={15} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-1.5 px-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{isBn ? 'Enter: পাঠান · Shift+Enter: নতুন লাইন' : 'Enter: send · Shift+Enter: new line'}</span>
              <span>{isBn ? 'Esc: বন্ধ' : 'Esc: close'}</span>
            </div>
          </form>
        </aside>
      </div>

      {/* Dedicated A4 Print-Only Container */}
      {printReport && (
        <section id="ask-ai-print-target" className="hidden print:block p-6 text-slate-900 bg-white">
          <div className="border-b-2 border-[#0B5D3B] pb-3 mb-4">
            <h1 className="text-lg font-black text-slate-900">{printReport.title}</h1>
            <p className="text-xs text-slate-600 mt-0.5">
              {printReport.sourceLabel} · {new Date(printReport.generatedAt).toLocaleString(isBn ? 'bn-BD' : 'en-US')}
            </p>
          </div>
          <p className="text-xs mb-4 leading-relaxed">{printReport.summary}</p>
          {printReport.table && printReport.table.rows.length > 0 && (
            <table className="w-full text-left text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  {printReport.table.columns.map((c) => (
                    <th key={c} className="border border-slate-300 px-2 py-1.5 font-bold">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {printReport.table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((cell, ci) => (
                      <td key={ci} className="border border-slate-300 px-2 py-1">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
