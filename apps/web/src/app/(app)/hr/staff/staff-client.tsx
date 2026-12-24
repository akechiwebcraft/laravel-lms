'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { CustomFieldDefinition, LeaveType, Member, StaffProfile } from '@akechi/contracts';
import { Button, Can, controlClass, DataTable, EmptyState } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { CustomFields, readCustomFields } from '../../../../components/custom-fields';
import { useRefresh } from '../../../../lib/use-refresh';
import { useTableLabels } from '../../../../lib/use-table-labels';

const INPUT = controlClass('sm');

/**
 * The staff directory (E25).
 *
 * Adding a colleague is a `<select>` over the institute's members, not a name and an email box.
 * That is the whole "a staff record extends an account" rule made visible: if the person is not
 * in the list, the answer is to invite them, and the empty state says exactly that.
 */
export function StaffClient({
  staff,
  members,
  leaveTypes,
  fields,
}: {
  staff: StaffProfile[];
  members: Member[];
  leaveTypes: LeaveType[];
  fields: CustomFieldDefinition[];
}) {
  const t = useTranslations('staff');
  const tableLabels = useTableLabels();
  const { refresh, refreshing } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffProfile | null>(null);
  const [entitling, setEntitling] = useState<StaffProfile | null>(null);
  const [busy, setBusy] = useState(false);

  const withRecord = new Set(staff.map((row) => row.userId));
  const available = members.filter((member) => !withRecord.has(member.id));

  async function send(path: string, method: string, body?: unknown, fallback = t('actionError')) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/hr/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || fallback);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="staff-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="staff-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="hr.staff.create">
          <Button type="button" onClick={() => setAdding((open) => !open)}>
            {adding ? t('cancel') : t('add')}
          </Button>
        </Can>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {adding && (
        <StaffForm
          members={available}
          staff={staff}
          fields={fields}
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            if (await send('hr/staff', 'POST', values)) setAdding(false);
          }}
        />
      )}

      {editing && (
        <StaffForm
          members={available}
          staff={staff.filter((row) => row.id !== editing.id)}
          fields={fields}
          existing={editing}
          onCancel={() => setEditing(null)}
          onSubmit={async (values) => {
            if (await send(`hr/staff/${editing.id}`, 'PUT', values)) setEditing(null);
          }}
        />
      )}

      {entitling && (
        <EntitlementForm
          person={entitling}
          leaveTypes={leaveTypes}
          onCancel={() => setEntitling(null)}
          onSubmit={async (values) => {
            if (await send('hr/balances', 'PUT', { ...values, staffId: entitling.id })) setEntitling(null);
          }}
        />
      )}

      {staff.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('empty.cta'), href: '/admin/invitations' }}
        />
      ) : (
        <DataTable
          rows={staff}
          rowId={(person) => person.id}
          rowLabel={(person) => person.name}
          caption={t('tableCaption')}
          captionHidden
          sortMode="client"
          labels={tableLabels}
          columns={[
            {
              key: 'person',
              header: t('columns.person'),
              sortValue: (person) => person.name,
              cell: (person) => (
                <>
                  <span className="font-medium text-fg">{person.name}</span>
                  {person.email && <span className="block text-xs text-fg-muted">{person.email}</span>}
                </>
              ),
            },
            {
              key: 'code',
              header: t('columns.code'),
              sortValue: (person) => person.employeeCode,
              cell: (person) => <span className="text-fg-muted">{person.employeeCode}</span>,
            },
            {
              key: 'role',
              header: t('columns.role'),
              sortValue: (person) => person.designation,
              cell: (person) => (
                <span className="text-fg-muted">
                  {person.designation ?? '—'}
                  {person.department && <span className="block text-xs">{person.department}</span>}
                </span>
              ),
            },
            {
              key: 'reportsTo',
              header: t('columns.reportsTo'),
              hideBelow: 'lg',
              sortValue: (person) => person.reportsToName,
              cell: (person) => <span className="text-fg-muted">{person.reportsToName ?? '—'}</span>,
            },
            {
              key: 'status',
              header: t('columns.status'),
              sortValue: (person) => person.status,
              cell: (person) => (
                <span className="text-fg-muted">{t(`status.${person.status}` as 'status.ACTIVE')}</span>
              ),
            },
            {
              key: 'actions',
              header: t('columns.actions'),
              align: 'right',
              cell: (person) => (
                <div className="flex flex-wrap justify-end gap-2">
                  <Can permission="hr.balance.manage">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || leaveTypes.length === 0}
                      onClick={() => setEntitling(person)}
                    >
                      {t('entitlement.open')}
                    </Button>
                  </Can>
                  <Can permission="hr.staff.update">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || refreshing}
                      onClick={() => setEditing(person)}
                    >
                      {t('edit')}
                    </Button>
                  </Can>
                </div>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}

function StaffForm({
  members,
  staff,
  fields,
  existing,
  onCancel,
  onSubmit,
}: {
  members: Member[];
  staff: StaffProfile[];
  fields: CustomFieldDefinition[];
  existing?: StaffProfile;
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
}) {
  const t = useTranslations('staff');
  const [status, setStatus] = useState(existing?.status ?? 'ACTIVE');

  return (
    <form
      className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const base = {
          employeeCode: text(form, 'employeeCode'),
          designation: text(form, 'designation') || null,
          department: text(form, 'department') || null,
          employmentType: text(form, 'employmentType'),
          joinedOn: text(form, 'joinedOn'),
          reportsToId: text(form, 'reportsToId') || null,
          workPhone: text(form, 'workPhone') || null,
          // The institute's own fields, collected by the same component that rendered them (E27).
          customFields: readCustomFields(form, fields),
        };
        void onSubmit(
          existing
            ? { ...base, status, exitedOn: status === 'EXITED' ? text(form, 'exitedOn') : null }
            : { ...base, userId: text(form, 'userId') },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!existing && (
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="staff-user" className="block text-sm font-medium text-fg">
              {t('form.person')}
            </label>
            {members.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('form.noMembers')}</p>
            ) : (
              <select id="staff-user" name="userId" required className={INPUT}>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} · {member.email}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="staff-code" className="block text-sm font-medium text-fg">
            {t('form.code')}
          </label>
          <input
            id="staff-code"
            name="employeeCode"
            required
            maxLength={40}
            defaultValue={existing?.employeeCode ?? ''}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-joined" className="block text-sm font-medium text-fg">
            {t('form.joined')}
          </label>
          <input
            id="staff-joined"
            name="joinedOn"
            type="date"
            required
            defaultValue={existing?.joinedOn ?? new Date().toISOString().slice(0, 10)}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-designation" className="block text-sm font-medium text-fg">
            {t('form.designation')}
          </label>
          <input
            id="staff-designation"
            name="designation"
            maxLength={120}
            defaultValue={existing?.designation ?? ''}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-department" className="block text-sm font-medium text-fg">
            {t('form.department')}
          </label>
          <input
            id="staff-department"
            name="department"
            maxLength={120}
            defaultValue={existing?.department ?? ''}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-type" className="block text-sm font-medium text-fg">
            {t('form.employment')}
          </label>
          <select
            id="staff-type"
            name="employmentType"
            defaultValue={existing?.employmentType ?? 'FULL_TIME'}
            className={INPUT}
          >
            {(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'VISITING', 'INTERN'] as const).map((value) => (
              <option key={value} value={value}>
                {t(`employment.${value}` as 'employment.FULL_TIME')}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-manager" className="block text-sm font-medium text-fg">
            {t('form.reportsTo')}
          </label>
          <select
            id="staff-manager"
            name="reportsToId"
            defaultValue={existing?.reportsToId ?? ''}
            className={INPUT}
          >
            <option value="">{t('form.noManager')}</option>
            {staff.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="staff-phone" className="block text-sm font-medium text-fg">
            {t('form.phone')}
          </label>
          <input
            id="staff-phone"
            name="workPhone"
            type="tel"
            inputMode="tel"
            maxLength={30}
            defaultValue={existing?.workPhone ?? ''}
            className={INPUT}
          />
        </div>
        <CustomFields definitions={fields} values={existing?.customFields} idPrefix="staff" />
        <div className="hidden"></div>
        {existing && (
          <>
            <div className="space-y-1.5">
              <label htmlFor="staff-status" className="block text-sm font-medium text-fg">
                {t('form.status')}
              </label>
              <select
                id="staff-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as StaffProfile['status'])}
                className={INPUT}
              >
                {(['ACTIVE', 'ON_NOTICE', 'EXITED'] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(`status.${value}` as 'status.ACTIVE')}
                  </option>
                ))}
              </select>
            </div>
            {status === 'EXITED' && (
              <div className="space-y-1.5">
                <label htmlFor="staff-exited" className="block text-sm font-medium text-fg">
                  {t('form.exited')}
                </label>
                <input
                  id="staff-exited"
                  name="exitedOn"
                  type="date"
                  required
                  defaultValue={existing.exitedOn ?? new Date().toISOString().slice(0, 10)}
                  className={INPUT}
                />
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={!existing && members.length === 0}>
          {t('form.save')}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function EntitlementForm({
  person,
  leaveTypes,
  onCancel,
  onSubmit,
}: {
  person: StaffProfile;
  leaveTypes: LeaveType[];
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
}) {
  const t = useTranslations('staff');
  const year = new Date().getUTCFullYear();

  return (
    <form
      className="mb-6 space-y-3 rounded-lg border border-border bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void onSubmit({
          leaveTypeId: text(form, 'leaveTypeId'),
          year: Number(text(form, 'year')),
          entitledHalfDays: Number(text(form, 'days')) * 2,
          note: text(form, 'note') || null,
        });
      }}
    >
      <p className="text-sm font-medium text-fg">{t('entitlement.title', { name: person.name })}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="ent-type" className="block text-sm font-medium text-fg">
            {t('entitlement.type')}
          </label>
          <select id="ent-type" name="leaveTypeId" className={INPUT}>
            {leaveTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="ent-year" className="block text-sm font-medium text-fg">
            {t('entitlement.year')}
          </label>
          <input
            id="ent-year"
            name="year"
            type="number"
            min={2000}
            max={2100}
            defaultValue={year}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="ent-days" className="block text-sm font-medium text-fg">
            {t('entitlement.days')}
          </label>
          <input
            id="ent-days"
            name="days"
            type="number"
            min={0}
            max={365}
            defaultValue={12}
            className={INPUT}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-3">
          <label htmlFor="ent-note" className="block text-sm font-medium text-fg">
            {t('entitlement.note')}
          </label>
          <input id="ent-note" name="note" maxLength={300} className={INPUT} />
        </div>
      </div>
      <p className="text-xs text-fg-muted">{t('entitlement.help')}</p>
      <div className="flex gap-2">
        <Button type="submit">{t('entitlement.save')}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
