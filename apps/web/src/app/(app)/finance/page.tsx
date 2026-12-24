import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { InvoiceStatus } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { FinanceClient } from './finance-client';
import { MyInvoicesClient } from './my-invoices-client';

/**
 * Finance (E18). Staff get the ledger — invoices, what has been collected, what is outstanding;
 * a learner gets their own bills. Which of the two is the API's answer, as everywhere else in
 * this phase.
 */
export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('finance');
  const { status, page } = await searchParams;

  try {
    const staff = await apiClient
      .listInvoices(session.accessToken, {
        status: status as InvoiceStatus | undefined,
        page: page ? Number(page) : 1,
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 403) return null;
        throw err;
      });

    if (staff) {
      const [feePlans, courses] = await Promise.all([
        apiClient.listFeePlans(session.accessToken).catch(() => []),
        // A plan may be tied to a course. Seeing courses is a different permission, so an empty
        // list here just means the plan can only be institute-wide — not that the panel breaks.
        apiClient
          .listCourses(session.accessToken, { pageSize: 100 })
          .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
          .catch(() => []),
      ]);
      return (
        <FinanceClient
          invoices={staff}
          feePlans={feePlans}
          courses={courses}
          filters={{ status: status ?? '' }}
        />
      );
    }

    const mine = await apiClient.myInvoices(session.accessToken);
    return <MyInvoicesClient invoices={mine} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
