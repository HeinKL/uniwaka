import { useCallback, useEffect, useState } from 'react';

import { DIRECTION_LABEL, fmtDateTime, REASON_LABEL, STATUS_LABEL } from '../format';
import { niceError, supabase } from '../supabase';
import type { AdminReport } from '../types';

const FILTERS = [
  { value: 'active', label: 'To do' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All' },
];

export function ReportsPage() {
  const [filter, setFilter] = useState('active');
  const [rows, setRows] = useState<AdminReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('admin_list_reports', { p_status: filter });
    if (err) return setError(niceError(err.message));
    setError(null);
    setRows(data as AdminReport[]);
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="head">
        <div>
          <h1>Complaints</h1>
          <p className="muted">
            Reports people sent from a ride in the app. The person reported isn’t told who sent it.
          </p>
        </div>
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              role="tab"
              aria-selected={filter === f.value}
              className={filter === f.value ? 'on' : ''}
              onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {error ? <p className="notice error">{error}</p> : null}
      {rows?.length === 0 ? (
        <p className="muted">{filter === 'active' ? 'Nothing to do. 🎉' : 'None.'}</p>
      ) : null}
      <div className="stack">
        {rows?.map((r) => (
          <ReportCard key={r.id} report={r} onSaved={load} />
        ))}
      </div>
    </>
  );
}

const statusColour: Record<string, string> = {
  open: 'red',
  reviewing: 'yellow',
  resolved: 'green',
  dismissed: 'grey',
};

export function ReportCard({ report: r, onSaved }: { report: AdminReport; onSaved: () => void }) {
  const [status, setStatus] = useState(r.status);
  const [note, setNote] = useState(r.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = status !== r.status || note !== (r.admin_note ?? '');

  const save = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('admin_update_report', {
      p_report: r.id,
      p_status: status,
      p_note: note,
    });
    setBusy(false);
    if (err) return setError(niceError(err.message));
    onSaved();
  };

  return (
    <article className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <strong>{REASON_LABEL[r.reason] ?? r.reason}</strong>
          <span className={`badge ${statusColour[r.status]}`}>{STATUS_LABEL[r.status]}</span>
        </div>
        <span className="small muted">{fmtDateTime(r.created_at)}</span>
      </div>
      <div className="report-meta">
        <span>
          About{' '}
          <a href={`#/users/${r.reported_id}`}>{r.reported_name ?? r.reported_email}</a>
          {r.reported_banned ? (
            <>
              {' '}
              <span className="badge red">Banned</span>
            </>
          ) : null}
        </span>
        <span>
          From{' '}
          {r.reporter_id ? (
            <a href={`#/users/${r.reporter_id}`}>{r.reporter_name ?? r.reporter_email}</a>
          ) : (
            'a deleted account'
          )}
        </span>
        {r.trip_id ? (
          <span>
            {r.trip_kind === 'offer' ? 'Ride' : 'Lift request'} ·{' '}
            {r.trip_direction ? `${DIRECTION_LABEL[r.trip_direction]} · ` : ''}
            {r.trip_place} · {fmtDateTime(r.trip_depart_at)}
          </span>
        ) : null}
      </div>
      {r.details ? <p className="quote">{r.details}</p> : <p className="muted small">No details.</p>}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label style={{ width: 160 }}>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.entries(STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1, minWidth: 220 }}>
          Team note (only admins see this)
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            placeholder="What was done, e.g. Called both, warning given"
          />
        </label>
        <button className="primary" onClick={save} disabled={busy || !changed}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {r.handled_at ? (
        <p className="small muted">
          Last updated by {r.handled_by_name ?? 'an admin'} on {fmtDateTime(r.handled_at)}
        </p>
      ) : null}
      {error ? <p className="notice error">{error}</p> : null}
    </article>
  );
}
