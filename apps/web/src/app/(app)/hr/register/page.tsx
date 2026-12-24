import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { RegisterClient } from './register-client';

/**
 * The staff register (E25).
 *
 * The date is a URL parameter so a day can be linked to and reloaded — a register you have to
 * click back to is one people mark twice.
 */
export default async function StaffRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('staffRegister');
  const params = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? '')
    ? (params.date as string)
    : new Date().toISOString().slice(0, 10);

  try {
    const [register, holidays, settings] = await Promise.all([
      apiClient.staffRegister(session.accessToken, date),
      apiClient.holidays(session.accessToken, Number(date.slice(0, 4))).catch(() => ({ items: [] })),
      apiClient.hrSettings(session.accessToken).catch(() => null),
    ]);
    return <RegisterClient register={register} holidays={holidays.items} settings={settings} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
