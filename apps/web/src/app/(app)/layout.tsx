import { redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { PermissionProvider } from '@akechi/ui';
import { AppShell } from '../../components/layout/app-shell';
import { getServerSession } from '../../lib/server/get-session';
import { readSession } from '../../lib/server/session';
import { decodeImpersonator } from '../../lib/server/session-codec';

/**
 * Layout for authenticated app routes.
 *
 * Resolves the session server-side (cookie → API). Middleware has already refreshed the
 * access token if needed, so a null here means genuinely signed out → bounce to /login.
 * The user, permission grants and memberships flow into the providers and the shell.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [messages, session, cookieSession] = await Promise.all([
    getMessages(),
    getServerSession(),
    readSession(),
  ]);

  if (!session) {
    redirect('/login');
  }

  return (
    <NextIntlClientProvider messages={messages}>
      <PermissionProvider permissions={session.permissions} version={session.permissionVersion}>
        <AppShell
          user={{ name: session.user.name, email: session.user.email }}
          memberships={session.memberships}
          activeTenantId={session.tenantId}
          // The `imp` claim, read from the token the cookie already holds. A support session that
          // looks identical to a real one is the failure this banner exists to prevent.
          impersonating={cookieSession ? decodeImpersonator(cookieSession.accessToken) !== null : false}
        >
          {children}
        </AppShell>
      </PermissionProvider>
    </NextIntlClientProvider>
  );
}
