'use client';

import React, { useId } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { useAccessibleModal } from '@/lib/useAccessibleModal';

export interface FormSectionProps {
  id?: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  stepNumber?: string | number;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Standardized dashboard form section card following 60-30-10 brand tokens
 * (#0B5D3B light / #10B981 dark), 8px baseline spacing, and clear hierarchy.
 */
export function FormSection({
  id,
  title,
  subtitle,
  icon,
  stepNumber,
  badge,
  actions,
  children,
  className = '',
}: FormSectionProps) {
  return (
    <section
      id={id}
      className={`scroll-mt-24 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 p-5 sm:p-6 shadow-2xs space-y-5 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/80 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          {stepNumber !== undefined ? (
            <span className="w-8 h-8 rounded-xl bg-[#0B5D3B] dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
              {stepNumber}
            </span>
          ) : icon ? (
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
              {icon}
            </div>
          ) : null}
          <div className="min-w-0">
            <h2 className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-white leading-tight truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {(badge || actions) && (
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {badge}
            {actions}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

export function FormGrid({
  cols = 2,
  compact = false,
  children,
  className = '',
}: {
  cols?: 1 | 2 | 3 | 4;
  compact?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const colsClass =
    cols === 1
      ? 'grid-cols-1'
      : cols === 3
        ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
        : cols === 4
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          : 'grid-cols-1 md:grid-cols-2';
  return (
    <div className={`grid ${colsClass} ${compact ? 'gap-3' : 'gap-4'} ${className}`}>
      {children}
    </div>
  );
}

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  required,
  hint,
  error,
  icon,
  action,
  children,
  className = '',
}: FormFieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="form-label">
          {icon && (
            <span className="text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true">
              {icon}
            </span>
          )}
          <span>{label}</span>
          {required && (
            <span className="text-rose-500 font-black" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
      {error ? (
        <p role="alert" className="form-error">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="form-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export interface FormInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label: string;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  mono?: boolean;
  compact?: boolean;
  wrapperClassName?: string;
}

export const FormInput = React.forwardRef<HTMLInputElement, FormInputProps>(
  function FormInput(
    {
      id,
      label,
      hint,
      error,
      icon,
      action,
      required,
      mono,
      compact,
      className = '',
      wrapperClassName = '',
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const inputId = id || generatedId;
    const descId = error || hint ? `${inputId}-desc` : undefined;

    return (
      <div className={`space-y-1.5 ${wrapperClassName}`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={inputId} className="form-label">
            {icon && (
              <span className="text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true">
                {icon}
              </span>
            )}
            <span>{label}</span>
            {required && (
              <span className="text-rose-500 font-black" aria-hidden="true">
                *
              </span>
            )}
          </label>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={descId}
          className={`form-input ${compact ? 'form-input-compact' : ''} ${
            mono ? 'font-mono tracking-wide' : ''
          } ${className}`}
          {...rest}
        />
        {error ? (
          <p id={descId} role="alert" className="form-error">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p id={descId} className="form-hint">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

export interface FormSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
  wrapperClassName?: string;
  options?: Array<{ value: string; label: string; disabled?: boolean }>;
}

export const FormSelect = React.forwardRef<HTMLSelectElement, FormSelectProps>(
  function FormSelect(
    {
      id,
      label,
      hint,
      error,
      icon,
      action,
      required,
      compact,
      className = '',
      wrapperClassName = '',
      options,
      children,
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const selectId = id || generatedId;
    const descId = error || hint ? `${selectId}-desc` : undefined;

    return (
      <div className={`space-y-1.5 ${wrapperClassName}`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={selectId} className="form-label">
            {icon && (
              <span className="text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true">
                {icon}
              </span>
            )}
            <span>{label}</span>
            {required && (
              <span className="text-rose-500 font-black" aria-hidden="true">
                *
              </span>
            )}
          </label>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        <select
          ref={ref}
          id={selectId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={descId}
          className={`form-select ${compact ? 'form-select-compact' : ''} ${className}`}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        {error ? (
          <p id={descId} role="alert" className="form-error">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p id={descId} className="form-hint">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

export interface FormTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  showCount?: boolean;
  wrapperClassName?: string;
}

export const FormTextarea = React.forwardRef<HTMLTextAreaElement, FormTextareaProps>(
  function FormTextarea(
    {
      id,
      label,
      hint,
      error,
      icon,
      action,
      required,
      showCount,
      maxLength,
      value,
      className = '',
      wrapperClassName = '',
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const textareaId = id || generatedId;
    const descId = error || hint ? `${textareaId}-desc` : undefined;
    const len = typeof value === 'string' ? value.length : 0;

    return (
      <div className={`space-y-1.5 ${wrapperClassName}`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={textareaId} className="form-label">
            {icon && (
              <span className="text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true">
                {icon}
              </span>
            )}
            <span>{label}</span>
            {required && (
              <span className="text-rose-500 font-black" aria-hidden="true">
                *
              </span>
            )}
          </label>
          {showCount && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {len}
              {maxLength ? `/${maxLength}` : ''}
            </span>
          )}
          {action && <div className="shrink-0">{action}</div>}
        </div>
        <textarea
          ref={ref}
          id={textareaId}
          required={required}
          maxLength={maxLength}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={descId}
          className={`form-textarea ${className}`}
          {...rest}
        />
        {error ? (
          <p id={descId} role="alert" className="form-error">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p id={descId} className="form-hint">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

export function FormActionBar({
  primaryLabel,
  onPrimary,
  primaryType = 'submit',
  secondaryLabel,
  onSecondary,
  isSubmitting = false,
  disabled = false,
  savedNotice,
  leftMeta,
  sticky = false,
  className = '',
}: {
  primaryLabel: string;
  onPrimary?: () => void;
  primaryType?: 'submit' | 'button';
  secondaryLabel?: string;
  onSecondary?: () => void;
  isSubmitting?: boolean;
  disabled?: boolean;
  savedNotice?: string;
  leftMeta?: React.ReactNode;
  sticky?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200/80 dark:border-slate-800 ${
        sticky
          ? 'sticky bottom-0 z-20 -mx-5 sm:-mx-6 px-5 sm:px-6 py-3.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-b-2xl shadow-[0_-6px_18px_rgba(15,23,42,0.06)]'
          : ''
      } ${className}`}
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
        {savedNotice ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            {savedNotice}
          </span>
        ) : (
          leftMeta
        )}
      </div>
      <div className="flex items-center justify-end gap-2.5 flex-wrap">
        {secondaryLabel && onSecondary && (
          <button
            type="button"
            onClick={onSecondary}
            disabled={isSubmitting}
            className="form-btn-secondary"
          >
            {secondaryLabel}
          </button>
        )}
        <button
          type={primaryType}
          onClick={onPrimary}
          disabled={isSubmitting || disabled}
          className="form-btn-primary"
        >
          {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{primaryLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function FormModalShell({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  maxWidth = 'max-w-2xl',
  footer,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidth?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useAccessibleModal<HTMLDivElement>(isOpen, onClose, {
    initialFocusSelector: 'input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full ${maxWidth} max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden dashboard-forms-scope`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
