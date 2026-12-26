import React from 'react';
import { X } from 'lucide-react';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M16 4L3 10.5L16 17L29 10.5L16 4Z" fill="#171817" className="dark:fill-[#F5F6F3]" />
        <path d="M8 14.5V22.2C8 24.4 11.6 26.5 16 26.5C20.4 26.5 24 24.4 24 22.2V14.5L16 18.5L8 14.5Z" fill="#B7F357" />
        <path d="M27.5 12V20.5" stroke="#171817" strokeWidth="2" strokeLinecap="round" className="dark:stroke-[#F5F6F3]" />
      </svg>
      {!compact && (
        <span className="font-display text-[17px] font-bold tracking-tight text-[#171817] dark:text-[#F5F6F3]">
          CAMPUS <span className="text-[#65A30D] dark:text-[#B7F357]">AI</span>
        </span>
      )}
    </span>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] rounded-xl ${className}`}
    >
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'lime' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B7CF6] disabled:opacity-50 disabled:pointer-events-none cursor-pointer';
  const sizes = {
    sm: 'text-xs px-3 py-1.5 min-h-[32px]',
    md: 'text-sm px-4 py-2 min-h-[38px]',
    lg: 'text-sm px-5 py-2.5 min-h-[42px]',
  };
  const variants = {
    primary:
      'bg-[#171817] text-white hover:bg-[#2A2C29] dark:bg-[#F5F6F3] dark:text-[#171817] dark:hover:bg-[#E2E4DF]',
    lime:
      'bg-[#B7F357] text-[#171817] hover:bg-[#A6E83D] font-semibold',
    secondary:
      'bg-white dark:bg-[#202220] text-[#171817] dark:text-[#F5F6F3] border border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#F4F5F1] dark:hover:bg-[#2A2C29]',
    ghost:
      'text-[#777B78] dark:text-[#9CA09C] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#F4F5F1] dark:hover:bg-[#202220]',
    danger:
      'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 hover:bg-red-100 dark:hover:bg-red-950/60',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function StatusText({ status }: { status: string }) {
  const styles: Record<string, string> = {
    New: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-900',
    Active: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-900',
    Indexed: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-900',
    Completed: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-900',
    Enrolled: 'text-lime-800 dark:text-lime-300 bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E]',
    Contacted: 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border-blue-200/80 dark:border-blue-900',
    Interested: 'text-violet-700 dark:text-violet-300 bg-[#F1EEFE] dark:bg-[#26213B] border-violet-200/80 dark:border-violet-900',
    Processing: 'text-violet-700 dark:text-violet-300 bg-[#F1EEFE] dark:bg-[#26213B] border-violet-200/80 dark:border-violet-900',
    Applied: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-900',
    Pending: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-900',
    Paused: 'text-[#777B78] dark:text-[#9CA09C] bg-[#F4F5F1] dark:bg-[#202220] border-[#E9EAE6] dark:border-[#2A2C29]',
    Suspended: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900',
    Failed: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${
        styles[status] || 'text-[#777B78] bg-[#F4F5F1] border-[#E9EAE6]'
      }`}
    >
      {status}
    </span>
  );
}

export function Sparkline({
  color = '#84CC16',
  points = [18, 22, 19, 28, 25, 34, 42],
}: {
  color?: string;
  points?: number[];
}) {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const range = Math.max(1, max - min);
  const w = 72;
  const h = 28;
  const coords = points.map((p, idx) => {
    const x = (idx / Math.max(1, points.length - 1)) * w;
    const y = h - ((p - min) / range) * (h - 6) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden="true" className="shrink-0">
      <polyline
        points={coords.join(' ')}
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  delta,
  icon,
  iconBg = 'bg-[#EEFBD7] text-[#3F6212] dark:bg-[#263315] dark:text-[#B7F357]',
  sparkColor = '#84CC16',
  points,
}: {
  label: string;
  value: string | number;
  delta?: string;
  icon?: React.ReactNode;
  iconBg?: string;
  sparkColor?: string;
  points?: number[];
}) {
  return (
    <Card className="p-4 flex items-center justify-between gap-3">
      <div className="min-w-0">
        {icon && (
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2.5 ${iconBg}`}>
            {icon}
          </div>
        )}
        <p className="text-xs font-medium text-[#777B78] dark:text-[#9CA09C] truncate">{label}</p>
        <div className="flex items-baseline gap-2 mt-1">
          <span className="font-display text-2xl font-bold tracking-tight text-[#171817] dark:text-[#F5F6F3] tabular-nums">
            {value}
          </span>
          {delta && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
              {delta}
            </span>
          )}
        </div>
      </div>
      <Sparkline color={sparkColor} points={points} />
    </Card>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#E9EAE6] dark:border-[#2A2C29]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#171817] dark:text-[#F5F6F3] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#777B78] dark:text-[#9CA09C] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="p-1.5 rounded-lg text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      <div className="w-11 h-11 rounded-xl bg-[#F4F5F1] dark:bg-[#202220] text-[#777B78] flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="font-display text-sm font-semibold text-[#171817] dark:text-[#F5F6F3]">{title}</h3>
      <p className="text-xs text-[#777B78] dark:text-[#9CA09C] max-w-sm mt-1 mb-4">{description}</p>
      {action}
    </div>
  );
}
