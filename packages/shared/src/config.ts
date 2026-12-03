/**
 * Single source of truth for the product name and other cross-app constants.
 * Rename the whole platform by changing APP_NAME here.
 */
export const APP_NAME = "Pallivandi";

export const APP_TAGLINE_EN = "Know the bus. Protect the child.";
export const APP_TAGLINE_TA = "பஸ்ஸை பாருங்கள். பிள்ளையை பாதுகாக்கவும்.";

export const SUPPORTED_LOCALES = ["en", "ta"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ta";

/** Official emergency numbers shown in SOS / panic UI. Verified against the
 * Government of India's National Emergency Number Service as of 2025-06.
 * This platform is NOT an emergency service; it only displays these numbers
 * and relays device panic flags to school staff. */
export const EMERGENCY_CONTACTS = [
  { label: "All-in-one emergency (police / fire / ambulance)", number: "112", source: "National Emergency Number Service (ERSS), verified 2025-06" },
  { label: "Women helpline", number: "1091", source: "National Commission for Women, verified 2025-06" },
  { label: "Child helpline", number: "1098", source: "Childline India, verified 2025-06" },
] as const;

/** Default retention windows (days), overridable per school in school_settings. */
export const RETENTION_DEFAULTS = {
  rawLocationHistoryDays: 60,
  boardingEventsDays: 365,
  tripSummariesDays: 365,
  auditLogDays: 730,
  incidentFlaggedTripsDays: null, // retained until reviewed; no automatic expiry
} as const;

/** Notification quiet-hours default window (local school time), 24h clock. */
export const DEFAULT_QUIET_HOURS = { startHour: 21, endHour: 6 };

/** Thresholds used by the trip/geofence/notification engines. */
export const ENGINE_DEFAULTS = {
  geofenceRadiusMeters: 150,
  delayAlertThresholdMinutes: 10,
  arrivalAlertLeadMinutesDefault: 10,
  boardingExceptionWindowMinutes: 5,
  exceptionEscalationMinutes: 10,
  gpsStaleWarningSeconds: 45,
  gpsStaleCriticalSeconds: 120,
  maxPlausibleSpeedKmh: 110,
  maxPlausibleAccelerationMs2: 4,
  deviceOfflineAlertSeconds: 180,
} as const;

export const DEVICE_PROTOCOL_VERSION = "ais140-sim-1";
