const dateTime = new Intl.DateTimeFormat('en-NZ', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Pacific/Auckland',
});
const dateOnly = new Intl.DateTimeFormat('en-NZ', {
  dateStyle: 'medium',
  timeZone: 'Pacific/Auckland',
});

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? dateTime.format(new Date(iso)) : '—';
export const fmtDate = (iso: string | null | undefined) => (iso ? dateOnly.format(new Date(iso)) : '—');

/** Keep in sync with reports.reason in migration 0007 and the app's report sheet. */
export const REASON_LABEL: Record<string, string> = {
  unsafe_driving: 'Unsafe driving',
  no_show: 'Didn’t show up',
  behaviour: 'Rude or inappropriate',
  harassment: 'Harassment',
  other: 'Something else',
};

export const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  reviewing: 'Reviewing',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

export const DIRECTION_LABEL: Record<string, string> = {
  toCampus: 'To Unitec',
  fromCampus: 'From Unitec',
};

export const ACTION_LABEL: Record<string, string> = {
  ban: 'Banned',
  unban: 'Unbanned',
  report_open: 'Reopened report',
  report_reviewing: 'Reviewing report',
  report_resolved: 'Resolved report',
  report_dismissed: 'Dismissed report',
};
