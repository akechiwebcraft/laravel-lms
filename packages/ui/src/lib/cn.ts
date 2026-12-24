import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merge class names, letting later Tailwind utilities win over earlier ones.
 *
 * Without `twMerge`, `cn('px-4', 'px-6')` emits both and the winner depends on
 * stylesheet order — which means a consumer passing `className` to override a
 * component's padding sometimes works and sometimes does not. That inconsistency is
 * far more expensive to debug than this dependency.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
