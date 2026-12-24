import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { ThemeToggle } from '../../components/theme/theme-toggle';

/**
 * Layout for auth routes — login, signup, forgot password, MFA, etc.
 * No sidebar, no topbar — just a centered card.
 *
 * The theme toggle is pinned to the corner because this is the one surface a signed-out
 * visitor can reach. Without it the only theme control lived in the signed-in topbar, so
 * light mode was unreachable for exactly the people who had not signed in yet.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const messages = await getMessages();

  return (
    <NextIntlClientProvider messages={messages}>
      {/*
        `--surface-bg`, not `--background`: the latter is not a token this design system
        defines, so the declaration was invalid and this container painted no background at
        all. It only ever looked right because <body> happens to paint the same colour.
      */}
      <div className="relative flex min-h-dvh items-center justify-center bg-surface-bg p-4">
        <div className="absolute end-4 top-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </NextIntlClientProvider>
  );
}
