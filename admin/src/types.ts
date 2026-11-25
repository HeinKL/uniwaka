export type AdminUser = {
  id: string;
  name: string | null;
  email: string | null;
  neighborhood: string | null;
  route_from: string | null;
  joined_at: string;
  last_sign_in_at: string | null;
  is_admin: boolean;
  banned: boolean;
  ban_reason: string | null;
  banned_at: string | null;
  rides_offered: number;
  seats_taken: number;
  lift_requests: number;
  open_reports: number;
  total_reports: number;
  total_count: number;
};

export type AdminReport = {
  id: string;
  created_at: string;
  reason: string;
  details: string | null;
  status: string;
  admin_note: string | null;
  handled_at: string | null;
  handled_by_name: string | null;
  reporter_id: string | null;
  reporter_name: string | null;
  reporter_email: string | null;
  reported_id: string;
  reported_name: string | null;
  reported_email: string | null;
  reported_banned: boolean;
  trip_id: string | null;
  trip_kind: string | null;
  trip_direction: string | null;
  trip_place: string | null;
  trip_depart_at: string | null;
};

export type AuditEntry = {
  id: number;
  at: string;
  action: string;
  details: Record<string, unknown>;
  admin_name: string | null;
  admin_email: string | null;
  target_user: string | null;
  target_name: string | null;
};
