import { useEffect, useState } from 'react';

import { ACTION_LABEL, fmtDateTime } from '../format';
import { niceError, supabase } from '../supabase';
import type { AuditEntry } from '../types';

/** Every admin action: who did it, to whom, when and why. Nobody can edit or delete entries. */
export function AuditPage() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('admin_list_audit', { p_limit: 200 }).then(({ data, error: err }) => {
      if (err) setError(niceError(err.message));
      else setRows(data as AuditEntry[]);
    });
  }, []);

  return (
    <>
      <div className="head">
        <div>
          <h1>Activity log</h1>
          <p className="muted">Every admin action, newest first. Entries can’t be edited.</p>
        </div>
      </div>
      {error ? <p className="notice error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Admin</th>
              <th>Action</th>
              <th>Person</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {rows?.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  Nothing yet.
                </td>
              </tr>
            ) : null}
            {rows?.map((a) => (
              <tr key={a.id} style={{ cursor: 'default' }}>
                <td>{fmtDateTime(a.at)}</td>
                <td>{a.admin_name ?? a.admin_email ?? '—'}</td>
                <td>{ACTION_LABEL[a.action] ?? a.action}</td>
                <td>
                  {a.target_user ? (
                    <a href={`#/users/${a.target_user}`}>{a.target_name ?? 'View'}</a>
                  ) : (
                    '—'
                  )}
                </td>
                <td style={{ whiteSpace: 'normal' }}>{describe(a.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function describe(d: Record<string, unknown>) {
  const parts: string[] = [];
  if (d.reason) parts.push(`Reason: ${d.reason}`);
  if (d.note) parts.push(`Note: ${d.note}`);
  if (typeof d.rides_cancelled === 'number')
    parts.push(
      `${d.rides_cancelled} ride(s) cancelled, ${d.requests_removed} request(s) and ${d.seats_removed} seat(s) removed`,
    );
  return parts.join(' · ') || '—';
}
