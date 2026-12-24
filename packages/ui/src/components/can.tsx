'use client';

import { createContext, useContext, useMemo } from 'react';
import { can as matches, canAny } from '@akechi/authz';

/**
 * Permission gating for the UI.
 *
 * This is a **UX affordance, not a security boundary**. It imports the same matcher
 * the API guard uses, so the two can never drift into different dialects — but an
 * attacker editing this state in devtools gains a prettier menu and nothing else.
 * Every call is re-checked server-side (docs/06-RBAC.md §1.2).
 */

interface PermissionContextValue {
  permissions: string[];
  /** Bumped by the server when grants change; forces a re-resolve within 60s. */
  version: number;
}

const PermissionContext = createContext<PermissionContextValue>({ permissions: [], version: 0 });

export function PermissionProvider({
  permissions,
  version = 0,
  children,
}: {
  permissions: string[];
  version?: number;
  children: React.ReactNode;
}) {
  const value = useMemo(() => ({ permissions, version }), [permissions, version]);
  return <PermissionContext.Provider value={value}>{children}</PermissionContext.Provider>;
}

export function usePermissions(): string[] {
  return useContext(PermissionContext).permissions;
}

export function useCan(): {
  can: (key: string) => boolean;
  canAny: (keys: string[]) => boolean;
} {
  const { permissions } = useContext(PermissionContext);
  return useMemo(
    () => ({
      can: (key: string) => matches(permissions, key),
      canAny: (keys: string[]) => canAny(permissions, keys),
    }),
    [permissions],
  );
}

export interface CanProps {
  /** A single key, or several — satisfied when `mode` is met. */
  permission: string | string[];
  mode?: 'all' | 'any';
  children: React.ReactNode;
  /**
   * What to render when the check fails. Default is nothing: a control the user
   * cannot use is noise. Pass a disabled variant only when its absence would make
   * the interface confusing.
   */
  fallback?: React.ReactNode;
}

export function Can({ permission, mode = 'all', children, fallback = null }: CanProps) {
  const { permissions } = useContext(PermissionContext);
  const keys = Array.isArray(permission) ? permission : [permission];
  const allowed = mode === 'any' ? canAny(permissions, keys) : keys.every((k) => matches(permissions, k));
  return <>{allowed ? children : fallback}</>;
}
