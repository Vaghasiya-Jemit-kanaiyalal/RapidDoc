import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Clock,
  FileText,
  Play,
  Sparkles,
  X,
} from 'lucide-react';

const isFinalized = (doc) => (
  (doc.pipeline_stage || 1) === 4 || doc.pipeline_status === 'Finalized'
);

const editedAt = (doc) => String(
  doc.last_edited_date || doc.upload_date || ''
);

const dismissalKeyFor = (doc) => (
  `rapiddoc:resume-dismissed:${doc.id}:${editedAt(doc)}`
);

/**
 * Floating dashboard reminder for the most recently edited document that is
 * still in progress. It is intentionally dismissible and session-scoped so it
 * helps the user resume work without becoming a permanent obstruction.
 */
export const ResumeEditingReminder = ({ documents = [], onSelectDocument }) => {
  const [open, setOpen] = useState(false);

  const activeDocuments = useMemo(
    () => documents.filter((doc) => !isFinalized(doc)),
    [documents],
  );

  const recentDocument = useMemo(() => {
    if (activeDocuments.length === 0) return null;
    return [...activeDocuments].sort((a, b) => {
      const dateOrder = editedAt(b).localeCompare(editedAt(a));
      if (dateOrder !== 0) return dateOrder;
      return String(b.id || '').localeCompare(String(a.id || ''));
    })[0];
  }, [activeDocuments]);

  const dismissalKey = recentDocument
    ? dismissalKeyFor(recentDocument)
    : '';

  useEffect(() => {
    if (!recentDocument || !dismissalKey) {
      setOpen(false);
      return undefined;
    }

    let dismissed = false;
    try {
      dismissed = window.sessionStorage.getItem(dismissalKey) === '1';
    } catch {
      // Storage can be unavailable in private browsing; show the reminder.
    }

    if (dismissed) {
      setOpen(false);
      return undefined;
    }

    const timer = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [dismissalKey, recentDocument]);

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(dismissalKey, '1');
    } catch {
      // Closing still works for this render even if storage is unavailable.
    }
    setOpen(false);
  };

  if (!recentDocument) return null;

  const isPdf = recentDocument.file_type?.toLowerCase() === 'pdf';
  const completion = Math.max(
    5,
    Math.min(100, Number(recentDocument.completion_percent) || 25),
  );
  const lastEdited = editedAt(recentDocument) || 'recently';
  const activeCount = activeDocuments.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 18, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className="fixed inset-x-3 bottom-3 z-40 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[400px]"
          role="dialog"
          aria-live="polite"
          aria-label="Continue editing your recent document"
        >
          <div className="relative overflow-hidden rounded-3xl border border-brand-100 bg-white/95 shadow-[0_24px_70px_rgba(15,23,42,0.2)] backdrop-blur-xl">
            <div
              className="pointer-events-none absolute -right-12 -top-14 h-36 w-36 rounded-full bg-brand-400/15 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-16 -left-12 h-32 w-32 rounded-full bg-indigo-400/10 blur-3xl"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={dismiss}
              className="absolute right-3 top-3 z-10 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              aria-label="Dismiss resume reminder"
              title="Dismiss reminder"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative p-5 pr-11">
              <div className="mb-3 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-brand-600">
                <Sparkles className="h-3.5 w-3.5" />
                Welcome back
              </div>

              <div className="flex items-start gap-3.5">
                <div className={`mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${
                  isPdf
                    ? 'border-red-100 bg-red-50 text-red-600'
                    : 'border-blue-100 bg-blue-50 text-blue-600'
                }`}>
                  <FileText className="h-6 w-6" />
                </div>

                <div className="min-w-0">
                  <h3 className="text-base font-extrabold leading-snug text-ink">
                    Pick up where you left off
                  </h3>
                  <p
                    className="mt-1 truncate text-sm font-bold text-slate-800"
                    title={recentDocument.name}
                  >
                    {recentDocument.name}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-secondary">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-400" />
                      Edited {lastEdited}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      {recentDocument.pipeline_status || 'In Progress'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-secondary">
                  <span>Document progress</span>
                  <span className="text-brand-600">{completion}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${completion}%` }}
                    transition={{ delay: 0.2, duration: 0.7, ease: 'easeOut' }}
                    className="h-full rounded-full bg-gradient-to-r from-brand-500 via-indigo-500 to-brand-600"
                  />
                </div>
              </div>

              <p className="mt-3 text-[11px] font-medium leading-relaxed text-secondary">
                {activeCount > 1
                  ? `This is your latest of ${activeCount} documents still in progress.`
                  : 'This document is still in progress. Continue editing or upload something new.'}
              </p>

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDocument(recentDocument)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-soft-blue transition hover:from-brand-500 hover:to-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Continue editing
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={dismiss}
                  className="rounded-xl border border-borderline/80 bg-white px-3.5 py-2.5 text-xs font-bold text-secondary transition hover:border-slate-300 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                >
                  Later
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
