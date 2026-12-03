-- Pallivandi server schema (SQLite, via node:sqlite).
-- IDs are app-generated strings. Timestamps are ISO-8601 text. Booleans are 0/1.

CREATE TABLE IF NOT EXISTS schools (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  address TEXT NOT NULL,
  data_fiduciary_name TEXT NOT NULL,
  settings_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  registration_number TEXT NOT NULL,
  capacity INTEGER NOT NULL,
  fitness_cert_expiry TEXT NOT NULL,
  insurance_expiry TEXT NOT NULL,
  pollution_cert_expiry TEXT NOT NULL,
  permit_expiry TEXT NOT NULL,
  device_calibration_expiry TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  licence_number TEXT NOT NULL,
  licence_expiry TEXT NOT NULL,
  badge_expiry TEXT NOT NULL,
  medical_cert_expiry TEXT NOT NULL,
  police_verification_expiry TEXT NOT NULL,
  device_binding_id TEXT
);

CREATE TABLE IF NOT EXISTS attendants (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  police_verification_expiry TEXT NOT NULL,
  device_binding_id TEXT
);

CREATE TABLE IF NOT EXISTS buses (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  label TEXT NOT NULL,
  device_id TEXT
);

CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  bus_id TEXT REFERENCES buses(id),
  driver_id TEXT REFERENCES drivers(id),
  attendant_id TEXT REFERENCES attendants(id),
  polyline_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stops (
  id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL REFERENCES routes(id),
  sequence INTEGER NOT NULL,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  scheduled_morning_time TEXT NOT NULL,
  scheduled_afternoon_time TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stops_route ON stops(route_id);

CREATE TABLE IF NOT EXISTS children (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  school_student_id TEXT NOT NULL,
  first_name_or_nickname TEXT NOT NULL,
  class_name TEXT NOT NULL,
  assigned_stop_id TEXT NOT NULL REFERENCES stops(id),
  assigned_bus_id TEXT NOT NULL REFERENCES buses(id),
  qr_token TEXT NOT NULL UNIQUE,
  rfid_tag TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_children_bus ON children(assigned_bus_id);
CREATE INDEX IF NOT EXISTS idx_children_stop ON children(assigned_stop_id);

CREATE TABLE IF NOT EXISTS guardians (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  preferred_locale TEXT NOT NULL DEFAULT 'ta',
  notification_prefs_json TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_guardians_phone ON guardians(phone);

CREATE TABLE IF NOT EXISTS guardian_child_links (
  id TEXT PRIMARY KEY,
  guardian_id TEXT NOT NULL REFERENCES guardians(id),
  child_id TEXT NOT NULL REFERENCES children(id),
  is_primary INTEGER NOT NULL DEFAULT 0,
  can_receive_notifications INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  custody_restricted INTEGER NOT NULL DEFAULT 0,
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gcl_guardian ON guardian_child_links(guardian_id);
CREATE INDEX IF NOT EXISTS idx_gcl_child ON guardian_child_links(child_id);

CREATE TABLE IF NOT EXISTS authorized_pickup_persons (
  id TEXT PRIMARY KEY,
  child_id TEXT NOT NULL REFERENCES children(id),
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_child ON authorized_pickup_persons(child_id);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  bus_id TEXT REFERENCES buses(id),
  kind TEXT NOT NULL,
  imei_or_identity TEXT NOT NULL UNIQUE,
  secret_hash TEXT NOT NULL,
  last_seen_at TEXT,
  last_sequence INTEGER NOT NULL DEFAULT 0,
  last_health_json TEXT,
  registered_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS device_seen_sequences (
  device_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (device_id, sequence)
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  route_id TEXT NOT NULL REFERENCES routes(id),
  bus_id TEXT NOT NULL REFERENCES buses(id),
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  attendant_id TEXT,
  shift TEXT NOT NULL,
  service_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started',
  started_at TEXT,
  completed_at TEXT,
  cancelled_reason TEXT,
  substitute_bus_id TEXT,
  substitute_driver_id TEXT,
  current_stop_sequence INTEGER,
  sweep_completed_at TEXT,
  sweep_completed_by TEXT,
  incident_flagged INTEGER NOT NULL DEFAULT 0,
  incident_reason TEXT,
  incident_review_date TEXT,
  UNIQUE(route_id, shift, service_date)
);
CREATE INDEX IF NOT EXISTS idx_trips_bus_date ON trips(bus_id, service_date);
CREATE INDEX IF NOT EXISTS idx_trips_school_date ON trips(school_id, service_date);

CREATE TABLE IF NOT EXISTS trip_absences (
  trip_id TEXT NOT NULL REFERENCES trips(id),
  child_id TEXT NOT NULL REFERENCES children(id),
  marked_by_guardian_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, child_id)
);

CREATE TABLE IF NOT EXISTS processed_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bus_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  trip_id TEXT,
  timestamp TEXT NOT NULL,
  received_at TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  smoothed_lat REAL NOT NULL,
  smoothed_lng REAL NOT NULL,
  matched_route_distance_m REAL,
  speed_kmh REAL,
  heading_deg REAL,
  flags_json TEXT NOT NULL,
  spoof_score REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pos_bus_time ON processed_positions(bus_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_pos_trip ON processed_positions(trip_id);

CREATE TABLE IF NOT EXISTS boarding_events (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  child_id TEXT NOT NULL REFERENCES children(id),
  type TEXT NOT NULL,
  stop_id TEXT,
  recorded_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  method TEXT NOT NULL,
  corrected_from_event_id TEXT,
  correction_reason TEXT,
  picked_up_by_authorized_person_id TEXT,
  synced_from_offline INTEGER NOT NULL DEFAULT 0,
  client_event_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_boarding_trip ON boarding_events(trip_id);
CREATE INDEX IF NOT EXISTS idx_boarding_child ON boarding_events(child_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_boarding_client_dedupe ON boarding_events(trip_id, client_event_id);

CREATE TABLE IF NOT EXISTS safety_exceptions (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  child_id TEXT NOT NULL REFERENCES children(id),
  type TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT,
  escalated_to_admin_at TEXT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_exceptions_trip ON safety_exceptions(trip_id);

CREATE TABLE IF NOT EXISTS sweep_records (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  performed_by TEXT NOT NULL,
  performed_at TEXT NOT NULL,
  aisle_walked INTEGER NOT NULL,
  seats_checked INTEGER NOT NULL,
  luggage_rack_checked INTEGER NOT NULL,
  bus_empty_confirmed INTEGER NOT NULL,
  boarded_count INTEGER NOT NULL,
  dropped_off_count INTEGER NOT NULL,
  count_mismatch INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fleet_safety_events (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  bus_id TEXT NOT NULL,
  type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  lat REAL,
  lng REAL,
  detail_json TEXT NOT NULL,
  acknowledged_by TEXT,
  acknowledged_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_fse_trip ON fleet_safety_events(trip_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  guardian_id TEXT NOT NULL,
  child_id TEXT,
  trip_id TEXT,
  kind TEXT NOT NULL,
  title_key TEXT NOT NULL,
  body_params_json TEXT NOT NULL,
  channels_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_guardian ON notifications(guardian_id);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notification_id TEXT NOT NULL REFERENCES notifications(id),
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  error TEXT
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  guardian_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  keys_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_guardian ON push_subscriptions(guardian_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  role TEXT NOT NULL,
  school_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  device_binding_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_subject ON sessions(subject_id);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone);

CREATE TABLE IF NOT EXISTS otp_rate_limits (
  phone TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  school_id TEXT,
  detail_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_log(resource_type, resource_id);

CREATE TABLE IF NOT EXISTS learned_speed_profiles (
  route_id TEXT NOT NULL,
  shift TEXT NOT NULL,
  leg_index INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,
  hour_bucket INTEGER NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  avg_speed_kmh REAL NOT NULL,
  PRIMARY KEY (route_id, shift, leg_index, day_of_week, hour_bucket)
);

CREATE TABLE IF NOT EXISTS staff_users (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retention_runs (
  id TEXT PRIMARY KEY,
  ran_at TEXT NOT NULL,
  category TEXT NOT NULL,
  rows_deleted INTEGER NOT NULL,
  cutoff TEXT NOT NULL
);
