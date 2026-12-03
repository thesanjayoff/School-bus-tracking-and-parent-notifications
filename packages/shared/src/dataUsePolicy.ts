/**
 * Data-use policy module — the single place that documents every personal /
 * location field this platform touches, why it exists, and who may ever see
 * it or receive it. Every code path that sends data outside the platform
 * (notification providers, CSV/PDF exports, deletion tooling) MUST call
 * assertAllowedExport() first. There is deliberately no destination for
 * advertising, analytics SDKs, profiling, or data resale — adding one here
 * is the only way such a path could exist, and this file is reviewed data,
 * not a configuration flag a feature can quietly flip.
 */

export type DataPurpose =
  | "safety" // locating the bus / confirming a child's physical safety
  | "eta" // arrival estimates for parents and staff
  | "transport_ops" // school's operation of its transport (compliance, scheduling, exceptions)
  | "account_security"; // auth, sessions, audit

export type Consumer =
  | "authorized_guardian" // a guardian with an active, non-custody-restricted link to the specific child
  | "assigned_staff" // driver/attendant assigned to the specific bus/trip
  | "school_admin" // school_admin / transport_manager role at the child's own school
  | "system_engine" // server-side ETA/notification/geofence/retention engines, never a human
  | "notification_provider_minimal"; // push/SMS/WhatsApp gateway, minimal content only, see NOTIFICATION_MINIMAL_FIELDS

/** Destinations a field is allowed to ever reach. There is no "advertising",
 * "analytics", "broker" or "unrestricted_export" destination — that absence
 * is the enforcement. */
export const ALLOWED_DESTINATIONS: ReadonlySet<Consumer> = new Set([
  "authorized_guardian",
  "assigned_staff",
  "school_admin",
  "system_engine",
  "notification_provider_minimal",
]);

export interface FieldPolicy {
  entity: string;
  field: string;
  purpose: DataPurpose[];
  consumers: Consumer[];
  retentionCategory: "raw_location" | "boarding_event" | "trip_summary" | "audit" | "account";
  notes?: string;
}

export const FIELD_POLICIES: FieldPolicy[] = [
  { entity: "ProcessedPosition", field: "lat/lng/smoothedLat/smoothedLng", purpose: ["safety", "eta"], consumers: ["authorized_guardian", "assigned_staff", "school_admin", "system_engine"], retentionCategory: "raw_location", notes: "Bus location only. Never joined to an individual child." },
  { entity: "ProcessedPosition", field: "speedKmh/headingDeg", purpose: ["safety", "eta"], consumers: ["assigned_staff", "school_admin", "system_engine"], retentionCategory: "raw_location" },
  { entity: "Child", field: "firstNameOrNickname", purpose: ["transport_ops", "safety"], consumers: ["authorized_guardian", "assigned_staff", "school_admin"], retentionCategory: "account" },
  { entity: "Child", field: "assignedStopId/assignedBusId", purpose: ["transport_ops", "eta"], consumers: ["authorized_guardian", "assigned_staff", "school_admin", "system_engine"], retentionCategory: "account" },
  { entity: "Child", field: "qrToken/rfidTag", purpose: ["safety", "transport_ops"], consumers: ["assigned_staff", "system_engine"], retentionCategory: "account", notes: "Opaque token, not scannable to reveal identity by itself." },
  { entity: "BoardingEvent", field: "type/stopId/recordedAt", purpose: ["safety", "transport_ops"], consumers: ["authorized_guardian", "assigned_staff", "school_admin"], retentionCategory: "boarding_event" },
  { entity: "Guardian", field: "phone", purpose: ["account_security", "transport_ops"], consumers: ["school_admin", "system_engine", "notification_provider_minimal"], retentionCategory: "account", notes: "Never shown to other guardians or exported to any third party beyond the messaging gateway." },
  { entity: "FleetSafetyEvent", field: "type/detail", purpose: ["safety", "transport_ops"], consumers: ["assigned_staff", "school_admin"], retentionCategory: "trip_summary", notes: "Describes the vehicle/driver event, never the children aboard." },
  { entity: "NotificationRecord", field: "bodyParams", purpose: ["safety", "eta", "transport_ops"], consumers: ["authorized_guardian", "notification_provider_minimal"], retentionCategory: "audit" },
];

/** Fields that notification provider adapters (push/SMS/WhatsApp) are allowed
 * to receive in a message payload. Precise coordinates are deliberately
 * excluded — SMS/WhatsApp bodies carry status text and minute-level ETAs only. */
export const NOTIFICATION_MINIMAL_FIELDS = new Set([
  "childFirstNameOrNickname",
  "stopName",
  "etaMinutes",
  "statusText",
  "tripShift",
]);

const FORBIDDEN_NOTIFICATION_FIELDS = ["lat", "lng", "smoothedLat", "smoothedLng", "qrToken", "rfidTag", "phone", "address"];

export class DataUsePolicyViolation extends Error {}

/** Call before any code path hands data to something outside the platform's
 * own server/apps. Throws if the destination isn't one of the few allowed
 * consumers — there is no destination value for ads, analytics or resale,
 * so passing one always throws rather than silently degrading. */
export function assertAllowedExport(destination: string, context: string): void {
  if (!ALLOWED_DESTINATIONS.has(destination as Consumer)) {
    throw new DataUsePolicyViolation(
      `Blocked export to unrecognized/disallowed destination "${destination}" (context: ${context}). ` +
        `Pallivandi does not export data for advertising, analytics, profiling or resale.`,
    );
  }
}

/** Call from every notification channel adapter before sending. Ensures SMS
 * / WhatsApp / push payloads never carry precise location or credentials. */
export function assertNotificationPayloadMinimal(payload: Record<string, unknown>, context: string): void {
  for (const key of Object.keys(payload)) {
    if (FORBIDDEN_NOTIFICATION_FIELDS.includes(key)) {
      throw new DataUsePolicyViolation(
        `Blocked notification payload field "${key}" in ${context}: not in the minimal-content allowlist.`,
      );
    }
  }
}

/** Used by the parent-facing privacy screen and admin data-audit report to
 * render the field-by-field documentation required by principle 2 and 8. */
export function describeFieldPolicies(): FieldPolicy[] {
  return FIELD_POLICIES;
}
