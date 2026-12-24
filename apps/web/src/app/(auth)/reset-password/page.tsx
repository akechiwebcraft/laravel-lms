import { ResetPasswordForm } from './reset-password-form';

/**
 * Choose a new password, reached from the emailed link.
 *
 * A server component only to pull the token out of the query string; everything else is in
 * the form. Nothing about the token is checked here — validity is the API's to judge when
 * the new password is submitted, and a page that pre-validated it would leak which tokens
 * exist to anyone who could enumerate them.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return <ResetPasswordForm token={token ?? ''} />;
}
