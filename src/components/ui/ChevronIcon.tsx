import React from 'react';

export interface ChevronIconProps {
  direction?: 'left' | 'right' | 'up' | 'down';
  size?: number;
  className?: string;
}

const POINTS: Record<'left' | 'right' | 'up' | 'down', string> = {
  left: '15 18 9 12 15 6',
  right: '9 18 15 12 9 6',
  up: '18 15 12 9 6 15',
  down: '6 9 12 15 18 9',
};

export function ChevronIcon({
  direction = 'right',
  size = 15,
  className = '',
}: ChevronIconProps): React.ReactElement {
  return (
    <svg
      className={className ? `chevron-icon ${className}` : 'chevron-icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points={POINTS[direction]} />
    </svg>
  );
}

export default ChevronIcon;
