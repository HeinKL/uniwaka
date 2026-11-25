import { useCallback, useEffect, useState } from 'react';

import { DIRECTION_LABEL, fmtDate, fmtDateTime } from '../format';
import { niceError, supabase } from '../supabase';
import type { AdminReport, AdminUser } from '../types';
import { ReportCard } from './Reports';
import { StatusBadges } from './Users';

type TripRow = {
  id: string;
  kind: 'offer' | 'request';
  direction: string;
  place: string;
  depart_at: string;
  seats_total: number | null;
  status: string;
  cancelled_at: string | null;
};
type SeatRow = {
  id: string;
  status: string;
  pickup_place: string | null;
  trip: { place: string; depart_at: string; direction: string; owner: { name: string } | null } | null;
};

export function UserPage({ id }: { id: string }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [seats, setSeats] = useState<SeatRow[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, t, s, r] = await Promise.all([
      supabase.rpc('admin_list_users', { p_user: id }),
      supabase
        .from('trips')
        .select('id, kind, direction, place, depart_at, seats_total, status, cancelled_at')
        .eq('user_id', id)
        .order('depart_at', { ascending: false })
        .limit(50),
      supabase
        .from('seat_requests')
        .select(
          'id, status, pickup_place, trip:trips(place, depart_at, direction, owner:profiles(name))',
        )
        .eq('rider_id', id)
        .limit(50),
      supabase.rpc('admin_list_reports', { p_status: 'all', p_user: id }),
    ]);
    const err = u.error ?? t.error ?? s.error ?? r.error;
    if (err) return setError(niceError(err.message));
    setError(null);
    setUser((u.data as AdminUser[])[0] ?? null);
    setTrips(t.data as TripRow[]);
    setSeats(
      (s.data as unknown as SeatRow[]).sort((a, b) =>
        (b.trip?.depart_at ?? '').localeCompare(a.trip?.depart_at ?? ''),
      ),
    );
    setReports(r.data as AdminReport[]);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p className="notice error">{error}</p>;
  if (!user) return <p className="muted">Loading…</p>;

  const about = reports.filter((r) => r.reported_id === id);
  const by = reports.filter((r) => r.reporter_id === id);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <a href="#/users" className="small">
          ‹ All users
        </a>
      </div>
      <div className="head" style={{ marginBottom: 0 }}>
        <div>
          <h1>{user.name ?? '(no profile yet)'}</h1>
          <p className="muted">
            {user.email} · {user.neighborhood ?? 'no area'} · usual spot {user.route_from ?? '—'}
          </p>
        </div>
        <StatusBadges user={user} />
      </div>

      {notice ? <p className="notice ok">{notice}</p> : null}

      <div className="card facts">
        <div className="fact">
          <span className="small muted">Joined</span>
          <b>{fmtDate(user.joined_at)}</b>
        </div>
        <div className="fact">
          <span className="small muted">Last sign-in</span>
          <b>{fmtDate(user.last_sign_in_at)}</b>
        </div>
        <div className="fact">
          <span className="small muted">Rides offered</span>
          <b>{user.rides_offered}</b>
        </div>
        <div className="fact">
          <span className="small muted">Seats taken</span>
          <b>{user.seats_taken}</b>
        </div>
        <div className="fact">
          <span className="small muted">Lift requests</span>
          <b>{user.lift_requests}</b>
        </div>
        <div className="fact">
          <span className="small muted">Complaints about them</span>
          <b>{user.total_reports}</b>
        </div>
      </div>

      <BanPanel user={user} onChanged={(msg) => (setNotice(msg), load())} />

      <section>
        <h2>Complaints about them ({about.length})</h2>
        {about.length === 0 ? (
          <p className="muted">None.</p>
        ) : (
          <div className="stack">
            {about.map((r) => (
              <ReportCard key={r.id} report={r} onSaved={load} />
            ))}
          </div>
        )}
      </section>

      {by.length ? (
        <section>
          <h2>Complaints they made ({by.length})</h2>
          <div className="stack">
            {by.map((r) => (
              <ReportCard key={r.id} report={r} onSaved={load} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="stack" style={{ gap: 20 }}>
        <section>
          <h2>Their rides and lift requests</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Route</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {trips.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      None.
                    </td>
                  </tr>
                ) : null}
                {trips.map((t) => (
                  <tr key={t.id} style={{ cursor: 'default' }}>
                    <td>{fmtDateTime(t.depart_at)}</td>
                    <td>{t.kind === 'offer' ? `Ride (${t.seats_total} seats)` : 'Lift request'}</td>
                    <td>
                      {DIRECTION_LABEL[t.direction]} · {t.place}
                    </td>
                    <td>
                      {t.cancelled_at ? (
                        <span className="badge red">Cancelled</span>
                      ) : (
                        <span className="badge grey">{t.status}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section>
          <h2>Seats they asked for</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Driver</th>
                  <th>Route</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {seats.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      None.
                    </td>
                  </tr>
                ) : null}
                {seats.map((s) => (
                  <tr key={s.id} style={{ cursor: 'default' }}>
                    <td>{fmtDateTime(s.trip?.depart_at)}</td>
                    <td>{s.trip?.owner?.name ?? '—'}</td>
                    <td>
                      {s.trip ? DIRECTION_LABEL[s.trip.direction] : ''} ·{' '}
                      {s.pickup_place ?? s.trip?.place}
                    </td>
                    <td>
                      <span className={`badge ${s.status === 'accepted' ? 'green' : 'yellow'}`}>
                        {s.status === 'accepted' ? 'Accepted' : 'Waiting'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function BanPanel({ user, onChanged }: { user: AdminUser; onChanged: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user.is_admin) {
    return (
      <div className="card">
        <h2>Ban</h2>
        <p className="muted">Admins can’t be banned. Remove their admin access first.</p>
      </div>
    );
  }

  const ban = async () => {
    if (
      !window.confirm(
        `Ban ${user.name ?? user.email}?\n\nThey’ll be signed out and can’t sign in again. Their upcoming rides are cancelled (riders see “Cancelled by driver”), and their lift requests and seat requests are removed.`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('admin_ban_user', {
      p_user: user.id,
      p_reason: reason,
    });
    setBusy(false);
    if (err) return setError(niceError(err.message));
    const d = data as { rides_cancelled: number; requests_removed: number; seats_removed: number };
    setReason('');
    onChanged(
      `Banned. ${d.rides_cancelled} upcoming ride(s) cancelled, ${d.requests_removed} lift request(s) and ${d.seats_removed} seat request(s) removed.`,
    );
  };

  const unban = async () => {
    if (!window.confirm(`Unban ${user.name ?? user.email}? They’ll be able to sign in again.`))
      return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('admin_unban_user', { p_user: user.id });
    setBusy(false);
    if (err) return setError(niceError(err.message));
    onChanged('Unbanned. They can sign in again; cancelled rides stay cancelled.');
  };

  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>{user.banned ? 'Banned' : 'Ban'}</h2>
      {user.banned ? (
        <>
          <p>
            Since {fmtDateTime(user.banned_at)}. Reason: <i>{user.ban_reason}</i>
          </p>
          <div>
            <button onClick={unban} disabled={busy}>
              {busy ? 'Unbanning…' : 'Unban'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">
            Banning signs them out, stops them signing in, and takes their upcoming trips off the
            board. Use it for serious or repeated problems; the reason is kept in the activity log.
          </p>
          <label>
            Reason (required)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder="e.g. Repeated no-shows after two warnings (complaints of 3 and 10 March)"
            />
          </label>
          <div>
            <button className="danger" onClick={ban} disabled={busy || !reason.trim()}>
              {busy ? 'Banning…' : 'Ban this person'}
            </button>
          </div>
        </>
      )}
      {error ? <p className="notice error">{error}</p> : null}
    </div>
  );
}
