import { navigation, type NavItem, type NavSection } from '../config/navigation';

/**
 * Flatten + filter helpers behind the command palette. Kept pure (no React) so the
 * matching logic is unit-tested independently of the dialog.
 */

export interface Command {
  key: string;
  href: string;
  /** i18n key resolving to the visible label */
  labelKey: string;
  icon: string;
  /** Permission required to reach it (null = everyone). */
  permission: string | null;
  /** Parent label key for grouping/breadcrumb context, if nested. */
  parentLabelKey?: string;
}

/** Flatten the nav tree (one level of children) into a single command list. */
export function flattenNav(sections: NavSection[] = navigation): Command[] {
  const out: Command[] = [];
  const push = (item: NavItem, parentLabelKey?: string) => {
    // A parent with children is a group header, not a destination of its own only
    // when it lacks a real page — but our registry parents do have an href, so keep them.
    out.push({
      key: item.key,
      href: item.href,
      labelKey: item.labelKey,
      icon: item.icon,
      permission: item.permission,
      parentLabelKey,
    });
    item.children?.forEach((child) => push(child, item.labelKey));
  };
  sections.forEach((section) => section.items.forEach((item) => push(item)));
  return out;
}

/** Normalize for accent/case-insensitive substring matching. */
function norm(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Filter commands by permission and a text query.
 *
 * - `can(permission)` gates visibility exactly like the sidebar — the palette never
 *   surfaces a destination the user can't reach.
 * - `resolveLabel` turns a labelKey into its display string so the query matches what
 *   the user actually sees, not the i18n key.
 * - An empty query returns all permitted commands (so the palette shows everything on open).
 */
export function filterCommands(
  commands: Command[],
  query: string,
  can: (permission: string) => boolean,
  resolveLabel: (labelKey: string) => string,
): Command[] {
  const permitted = commands.filter((c) => c.permission === null || can(c.permission));
  const q = norm(query);
  if (!q) return permitted;
  return permitted.filter((c) => {
    const label = norm(resolveLabel(c.labelKey));
    const parent = c.parentLabelKey ? norm(resolveLabel(c.parentLabelKey)) : '';
    return label.includes(q) || parent.includes(q) || norm(c.href).includes(q);
  });
}
