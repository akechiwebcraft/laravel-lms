import type { Metadata } from 'next';
import { apiClient } from '../../lib/server/api-client';

export const metadata: Metadata = { title: 'Status' };

/**
 * The public status page (E23).
 *
 * No session, no shell, no nav — the people who most need this are the ones who cannot sign in to
 * ask. It reports exactly what the API could probe and nothing else: there is no "all systems
 * operational" banner covering components nobody checked.
 */
export default async function StatusPage() {
  let status;
  try {
    status = await apiClient.platformStatus();
  } catch {
    // Even the status endpoint being unreachable is a status, and the honest one to show.
    status = {
      status: 'down' as const,
      checkedAt: new Date().toISOString(),
      components: [{ key: 'api', status: 'down' as const, latencyMs: null }],
    };
  }

  const tone =
    status.status === 'ok'
      ? 'text-success'
      : status.status === 'degraded'
        ? 'text-warning-text'
        : 'text-danger-text';

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16">
      <h1 className="text-2xl font-semibold text-fg">Akechi Lms status</h1>
      <p className={`mt-2 text-lg font-medium ${tone}`}>
        {status.status === 'ok'
          ? 'Everything we can check is answering'
          : status.status === 'degraded'
            ? 'Something we depend on is slow'
            : 'We are having trouble'}
      </p>
      <p className="mt-1 text-sm text-fg-muted">
        Checked {new Date(status.checkedAt).toLocaleString('en-IN')}
      </p>

      <ul className="mt-8 divide-y divide-border rounded-lg border border-border">
        {status.components.map((component) => (
          <li key={component.key} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm text-fg">{component.key}</span>
            <span className="flex items-center gap-2 text-sm">
              {component.latencyMs !== null && (
                <span className="tabular-nums text-fg-muted">{component.latencyMs} ms</span>
              )}
              <span className={component.status === 'ok' ? 'text-success' : 'text-danger-text'}>
                {component.status === 'ok' ? 'OK' : component.status}
              </span>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-fg-muted">
        This page lists only the components this deployment can probe directly. It is not a historical uptime
        record — that needs a monitor outside this system, which does not exist yet.
      </p>
    </main>
  );
}
