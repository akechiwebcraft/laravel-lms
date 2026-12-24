import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { CertificatesClient } from './certificates-client';
import { MyCertificatesClient } from './my-certificates-client';

/**
 * Certificates (E17). Staff see the templates and everything issued; a learner sees their own.
 * Which of the two is decided by the API's answer, as with live classes and the gradebook.
 */
export default async function CertificatesPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('certificates');

  try {
    const staff = await apiClient.listCertificates(session.accessToken).catch((err: unknown) => {
      if (err instanceof ApiError && err.status === 403) return null;
      throw err;
    });

    if (staff) {
      const [templates, courses] = await Promise.all([
        apiClient.listCertificateTemplates(session.accessToken).catch(() => []),
        apiClient
          .listCourses(session.accessToken, { pageSize: 100 })
          .then((result) => result.items.map((course) => ({ id: course.id, title: course.title })))
          .catch(() => []),
      ]);
      return <CertificatesClient certificates={staff} templates={templates} courses={courses} />;
    }

    const mine = await apiClient.myCertificates(session.accessToken);
    return <MyCertificatesClient certificates={mine} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
