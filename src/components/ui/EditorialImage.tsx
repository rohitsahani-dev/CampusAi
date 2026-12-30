import React, { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

export interface EditorialImageProps {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  fallbackLabel?: string;
  priority?: boolean;
  caption?: string;
}

/**
 * Resilient photography container with explicit layout preservation, lazy loading,
 * referrerPolicy hardening, and a styled fallback if an image fails to load.
 */
export function EditorialImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  fallbackLabel,
  priority = false,
  caption,
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);

  const hasPosition = /\b(absolute|fixed|sticky)\b/.test(className);

  if (failed || !src) {
    return (
      <div
        className={`${hasPosition ? '' : 'relative '}overflow-hidden bg-gradient-to-br from-[#1B1E21] via-[#131517] to-[#0B0C0D] flex flex-col items-center justify-center text-[#98A09C] px-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <ImageIcon className="w-6 h-6 opacity-50 mb-1.5" />
        <span className="text-[11px] font-medium opacity-80">{fallbackLabel || alt}</span>
      </div>
    );
  }

  return (
    <div className={`${hasPosition ? '' : 'relative '}overflow-hidden bg-[#131517] ${className}`}>
      <img
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover transition-transform duration-500 ease-out motion-reduce:transition-none motion-reduce:transform-none ${imgClassName}`}
      />
      {caption && (
        <span className="absolute bottom-2 right-2.5 px-2 py-0.5 rounded bg-[#0B0C0D]/72 text-[10px] font-medium text-[#E3E6E1] tracking-wide pointer-events-none">
          {caption}
        </span>
      )}
    </div>
  );
}

export interface PageHeroBannerProps {
  imageSrc: string;
  imageAlt: string;
  imageClassName?: string;
  breadcrumb: string;
  title: string;
  subtitle: string;
  attribution?: string;
  actions?: React.ReactNode;
  priority?: boolean;
}

/**
 * Slim, high-contrast editorial page header banner matching OverviewPage's visual language.
 * Keeps dashboard headers cohesive and visually warm without displacing KPIs or tables.
 */
export function PageHeroBanner({
  imageSrc,
  imageAlt,
  imageClassName = 'object-center',
  breadcrumb,
  title,
  subtitle,
  attribution = 'Illustrative campus photography',
  actions,
  priority = true,
}: PageHeroBannerProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] min-h-[124px] flex items-center">
      {!failed && imageSrc && (
        <img
          src={imageSrc}
          alt={imageAlt}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover opacity-68 dark:opacity-60 ${imageClassName}`}
        />
      )}
      <div
        className="absolute inset-0 bg-gradient-to-r from-[#0B0C0D]/92 via-[#0B0C0D]/72 to-[#0B0C0D]/28"
        aria-hidden="true"
      />
      <div className="relative z-10 w-full p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#C5C9C6] mb-0.5 tracking-wide">
            {breadcrumb}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
            {title}
          </h1>
          <p className="text-xs text-[#D4D8D5] mt-0.5 max-w-2xl leading-snug">
            {subtitle}
          </p>
          {attribution && (
            <p className="text-[10px] text-[#98A09C] mt-1 tracking-wide">
              {attribution}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
