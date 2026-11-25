import { useEffect, useState } from 'react';

import { fmtDate } from '../format';
import { go } from '../router';
import { niceError, supabase } from '../supabase';
import type { AdminUser } from '../types';

const PAGE = 50;
type Filter = 'all' | 'reported' | 'banned';

export function UsersPage() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Search after typing pauses
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let live = true;
    supabase
      .rpc('admin_list_users', {
        p_search: query,
        p_filter: filter,
        p_limit: PAGE,
        p_offset: page * PAGE,
      })
      .then(({ data, error: err }) => {
        if (!live) return;
        if (err) setError(niceError(err.message));
        else {
          setError(null);
          setRows(data as AdminUser[]);
        }
      });
    return () => {
      live = false;
    };
  }, [query, filter, page]);

  const total = rows?.[0]?.total_count ?? 0;

  return (
    <>
      <div className="head">
        <div>
          <h1>Users</h1>
          <p className="muted">
            {rows ? `${total} ${total === 1 ? 'person' : 'people'}` : 'Loading…'}
          </p>
        </div>
        <div className="row">
          <div className="tabs" role="tablist">
            {(['all', 'reported', 'banned'] as const).map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? 'on' : ''}
                onClick={() => {
                  setFilter(f);
                  setPage(0);
                }}>
                {f === 'all' ? 'Everyone' : f === 'reported' ? 'Open complaints' : 'Banned'}
              </button>
            ))}
          </div>
          <input
            type="search"
            placeholder="Search name, email or area"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="search"
            aria-label="Search users"
          />
        </div>
      </div>

      {error ? <p className="notice error">{error}</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Area</th>
              <th>Joined</th>
              <th>Last sign-in</th>
              <th className="num">Rides offered</th>
              <th className="num">Seats taken</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows?.length === 0 ? (
              <tr>
                <td colSpan={8} className="muted">
                  Nobody matches.
                </td>
              </tr>
            ) : null}
            {rows?.map((u) => (
              <tr key={u.id} onClick={() => go(`users/${u.id}`)}>
                <td>
                  <a href={`#/users/${u.id}`} onClick={(e) => e.stopPropagation()}>
                    {u.name ?? '(no profile yet)'}
                  </a>
                </td>
                <td>{u.email}</td>
                <td>{u.neighborhood ?? '—'}</td>
                <td>{fmtDate(u.joined_at)}</td>
                <td>{fmtDate(u.last_sign_in_at)}</td>
                <td className="num">{u.rides_offered}</td>
                <td className="num">{u.seats_taken}</td>
                <td>
                  <StatusBadges user={u} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > PAGE ? (
        <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <span className="small muted">
            {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}
          </span>
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </>
  );
}

export function StatusBadges({ user }: { user: AdminUser }) {
  return (
    <span className="row" style={{ gap: 4 }}>
      {user.is_admin ? <span className="badge blue">Admin</span> : null}
      {user.banned ? <span className="badge red">Banned</span> : null}
      {user.open_reports ? (
        <span className="badge yellow">
          {user.open_reports} open complaint{user.open_reports === 1 ? '' : 's'}
        </span>
      ) : null}
      {!user.is_admin && !user.banned && !user.open_reports ? (
        <span className="badge green">Active</span>
      ) : null}
    </span>
  );
}
