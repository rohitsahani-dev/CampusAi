import React, { useState } from 'react';
import { Building2, User } from 'lucide-react';

export function InstitutionLogo({
  src,
  name,
  size = 'md',
  className = '',
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const sizes = {
    xs: 'w-5 h-5 rounded-md',
    sm: 'w-7 h-7 rounded-lg',
    md: 'w-8 h-8 rounded-lg',
    lg: 'w-12 h-12 rounded-xl',
    xl: 'w-20 h-20 rounded-2xl',
  };
  const iconSizes = {
    xs: 'w-3 h-3',
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-6 h-6',
    xl: 'w-9 h-9',
  };

  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`${name} logo`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${sizes[size]} object-cover shrink-0 border border-[#E3E6E1] dark:border-[#262A2D] bg-[#EFF1ED] dark:bg-[#1B1E21] ${className}`}
      />
    );
  }

  return (
    <div
      className={`${sizes[size]} shrink-0 bg-[#EFF1ED] dark:bg-[#1B1E21] border border-[#E3E6E1] dark:border-[#262A2D] text-[#141615] dark:text-[#F3F4F2] flex items-center justify-center ${className}`}
      aria-hidden="true"
    >
      <Building2 className={iconSizes[size]} />
    </div>
  );
}

export function UserAvatar({
  src,
  fullName,
  size = 'md',
  className = '',
}: {
  src?: string;
  fullName: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const sizes = {
    sm: 'w-7 h-7 text-[10px]',
    md: 'w-8 h-8 text-xs',
    lg: 'w-12 h-12 text-sm',
    xl: 'w-16 h-16 text-lg',
  };
  const initials = (fullName || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`${fullName} avatar`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${sizes[size]} rounded-full object-cover shrink-0 border border-[#E3E6E1] dark:border-[#262A2D] bg-[#1B1E21] ${className}`}
      />
    );
  }

  return (
    <div
      className={`${sizes[size]} rounded-full shrink-0 bg-[#1B1E21] text-[#B7F357] border border-[#262A2D] flex items-center justify-center font-semibold ${className}`}
      aria-label={fullName}
    >
      {initials || <User className="w-4 h-4" />}
    </div>
  );
}
