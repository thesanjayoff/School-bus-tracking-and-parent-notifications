// Core domain types shared by the server and all three frontends.
// Field comments double as the "documented purpose" the data-use policy module checks against.

export type ID = string;

export type Role = "admin" | "transport_manager" | "attendant_lead" | "read_only" | "driver" | "attendant" | "parent";

export interface School {
  id: ID;
  name: string;
  timezone: string; // e.g. "Asia/Kolkata"
  contactPhone: string; // transport desk number shown to parents (masked in app)
  address: string;
  dataFiduciaryName: string; // legal entity responsible for this school's data (DPDP)
  settings: SchoolSettings;
}

export interface SchoolSettings {
  retentionRawLocationDays: number;
  retentionBoardingEventsDays: number;
  retentionTripSummariesDays: number;
  authorizedPickupVerificationEnabled: boolean;
  absenceMarkingCutoffMinutesBeforeTrip: number;
}

export interface Driver {
  id: ID;
  schoolId: ID;
  name: string;
  phone: string;
  licenceNumber: string;
  licenceExpiry: string; // ISO date
  badgeExpiry: string;
  medicalCertExpiry: string;
  policeVerificationExpiry: string;
  deviceBindingId: ID | null; // bound phone/device for the driver app
}

export interface Attendant {
  id: ID;
  schoolId: ID;
  name: string;
  phone: string;
  policeVerificationExpiry: string;
  deviceBindingId: ID | null;
}

export interface Vehicle {
  id: ID;
  schoolId: ID;
  registrationNumber: string;
  capacity: number;
  fitnessCertExpiry: string;
  insuranceExpiry: string;
  pollutionCertExpiry: string;
  permitExpiry: string;
  deviceCalibrationExpiry: string;
}

export interface Bus {
  id: ID;
  schoolId: ID;
  vehicleId: ID;
  label: string; // e.g. "Bus 7"
  deviceId: ID | null; // bound AIS-140 / Traccar / simulator device
}

export type StopId = ID;

export interface Stop {
  id: StopId;
  routeId: ID;
  sequence: number;
  name: string;
  lat: number;
  lng: number;
  scheduledMorningTime: string; // "HH:mm"
  scheduledAfternoonTime: string;
}

export interface Route {
  id: ID;
  schoolId: ID;
  name: string;
  busId: ID | null;
  driverId: ID | null;
  attendantId: ID | null;
  polyline: Array<[number, number]>; // [lat, lng] simplified road path, for ETA + map matching
  stops: Stop[];
}

export type TripShift = "morning" | "afternoon";
export type TripStatus = "not_started" | "en_route" | "at_stop" | "completed" | "cancelled";

export interface Trip {
  id: ID;
  schoolId: ID;
  routeId: ID;
  busId: ID;
  driverId: ID;
  attendantId: ID | null;
  shift: TripShift;
  serviceDate: string; // ISO date, local to school timezone
  status: TripStatus;
  startedAt: string | null;
  completedAt: string | null;
  cancelledReason: string | null;
  substituteBusId: ID | null;
  substituteDriverId: ID | null;
  currentStopSequence: number | null;
  sweepCompletedAt: string | null;
  sweepCompletedBy: ID | null;
  incidentFlagged: boolean;
  incidentReason: string | null;
  incidentReviewDate: string | null;
}

export interface Child {
  id: ID;
  schoolId: ID;
  schoolStudentId: string; // school-issued ID, not a national ID
  firstNameOrNickname: string;
  className: string;
  assignedStopId: StopId;
  assignedBusId: ID;
  qrToken: string; // opaque token encoded in the child's QR card, rotated on reissue
  rfidTag: string | null;
}

export interface Guardian {
  id: ID;
  schoolId: ID;
  name: string;
  phone: string; // verified via school-provided contact + OTP
  preferredLocale: "en" | "ta";
  notificationPrefs: NotificationPrefs;
}

export interface NotificationPrefs {
  arrivalLeadMinutes: number[]; // e.g. [10] -> "arriving in 10 minutes"
  delayAlerts: boolean;
  boardingAlerts: boolean;
  dropoffAlerts: boolean;
  channels: Array<"push" | "sms" | "whatsapp">;
  quietHoursOverride: { startHour: number; endHour: number } | null;
}

export type GuardianLinkStatus = "active" | "revoked";

export interface GuardianChildLink {
  id: ID;
  guardianId: ID;
  childId: ID;
  isPrimary: boolean;
  canReceiveNotifications: boolean;
  status: GuardianLinkStatus;
  custodyRestricted: boolean; // true => this guardian must NOT see or receive anything for this child
  grantedAt: string;
  revokedAt: string | null;
}

export interface AuthorizedPickupPerson {
  id: ID;
  childId: ID;
  name: string;
  relationship: string;
  phone: string | null;
}

// ---------- Device ingestion ----------

export type DeviceKind = "ais140" | "traccar" | "phone_gps" | "simulator";

export interface DeviceRecord {
  id: ID;
  schoolId: ID;
  busId: ID | null;
  kind: DeviceKind;
  imeiOrIdentity: string;
  secretHash: string; // never store plaintext device secret
  lastSeenAt: string | null;
  lastSequence: number;
  lastHealth: DeviceHealth | null;
  registeredAt: string;
  revokedAt: string | null;
}

export interface DeviceHealth {
  batteryPercent: number | null;
  ignitionOn: boolean | null;
  mainPowerOn: boolean | null;
  gsmSignal: number | null; // 0-31 style bars
  satelliteCount: number | null;
  packetRatePerMin: number | null;
  tamperSuspected: boolean;
}

export interface RawPositionPacket {
  deviceId: ID;
  sequence: number;
  deviceTimestamp: string; // ISO, from device clock
  receivedAt: string; // ISO, server clock
  lat: number;
  lng: number;
  speedKmh: number | null;
  headingDeg: number | null;
  accuracyMeters: number | null;
  satelliteCount: number | null;
  health: DeviceHealth | null;
  panic: boolean;
  raw: string; // original encoded packet, for audit/replay debugging only (no personal data)
}

export type ValidationFlag =
  | "ok"
  | "duplicate"
  | "replayed"
  | "bad_signature"
  | "malformed"
  | "rate_limited"
  | "impossible_speed"
  | "impossible_jump"
  | "frozen_position"
  | "accuracy_unrealistic"
  | "road_network_inconsistent"
  | "sequence_out_of_order"
  | "clock_skew";

export interface ProcessedPosition {
  busId: ID;
  deviceId: ID;
  tripId: ID | null;
  timestamp: string;
  receivedAt: string;
  lat: number;
  lng: number;
  smoothedLat: number;
  smoothedLng: number;
  matchedRouteDistanceMeters: number | null; // distance from map-matched point on route polyline
  speedKmh: number | null;
  headingDeg: number | null;
  ageSeconds: number;
  flags: ValidationFlag[];
  spoofScore: number; // 0-1, higher = more likely spoofed/tampered
}

// ---------- Boarding / safety ----------

export type BoardingEventType = "boarded" | "dropped_off";
export type BoardingRecordMethod = "attendant_tap" | "qr_scan" | "rfid_scan" | "stop_checklist";

export interface BoardingEvent {
  id: ID;
  tripId: ID;
  childId: ID;
  type: BoardingEventType;
  stopId: StopId | null;
  recordedAt: string;
  recordedBy: ID; // attendant or driver id
  method: BoardingRecordMethod;
  correctedFromEventId: ID | null;
  correctionReason: string | null;
  pickedUpByAuthorizedPersonId: ID | null; // set only when the school enables pickup verification
  syncedFromOffline: boolean;
}

export type SafetyExceptionType =
  | "expected_not_boarded"
  | "boarded_after_trip_ended"
  | "dropped_at_wrong_stop";

export interface SafetyException {
  id: ID;
  tripId: ID;
  childId: ID;
  type: SafetyExceptionType;
  detectedAt: string;
  resolvedAt: string | null;
  resolvedBy: ID | null;
  escalatedToAdminAt: string | null;
  notes: string | null;
}

export interface SweepRecord {
  id: ID;
  tripId: ID;
  performedBy: ID;
  performedAt: string;
  aisleWalked: boolean;
  seatsChecked: boolean;
  luggageRackChecked: boolean;
  busEmptyConfirmed: boolean;
  boardedCount: number;
  droppedOffCount: number;
  countMismatch: boolean;
}

export type FleetSafetyEventType =
  | "over_speeding"
  | "harsh_braking"
  | "harsh_acceleration"
  | "route_deviation"
  | "long_unscheduled_stop"
  | "door_open_while_moving"
  | "device_offline_during_trip"
  | "panic";

export interface FleetSafetyEvent {
  id: ID;
  tripId: ID;
  busId: ID;
  type: FleetSafetyEventType;
  occurredAt: string;
  lat: number | null;
  lng: number | null;
  detail: Record<string, number | string | boolean | null>;
  acknowledgedBy: ID | null;
  acknowledgedAt: string | null;
}

// ---------- ETA ----------

export interface EtaEstimate {
  stopId: StopId;
  tripId: ID;
  etaIso: string;
  uncertaintySeconds: number; // +/- range
  basis: "scheduled_fallback" | "road_network" | "learned_model";
  computedAt: string;
  dataAgeSeconds: number; // age of the position the estimate is based on
  staleWarning: boolean;
}

// ---------- Notifications ----------

export type NotificationKind =
  | "arrival_lead"
  | "arriving_now"
  | "delay"
  | "route_change"
  | "breakdown"
  | "early_arrival"
  | "bus_left_stop"
  | "boarded"
  | "dropped_off"
  | "exception";

export interface NotificationRecord {
  id: ID;
  guardianId: ID;
  childId: ID | null;
  tripId: ID | null;
  kind: NotificationKind;
  titleKey: string; // i18n key, rendered per guardian locale
  bodyParams: Record<string, string>;
  channels: Array<"push" | "sms" | "whatsapp">;
  createdAt: string;
  deliveries: NotificationDelivery[];
}

export interface NotificationDelivery {
  channel: "push" | "sms" | "whatsapp";
  status: "pending" | "sent" | "failed" | "delivered";
  attemptedAt: string;
  error: string | null;
}

// ---------- Auth ----------

export interface Session {
  id: ID;
  subjectType: "guardian" | "staff";
  subjectId: ID;
  role: Role;
  schoolId: ID;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  deviceBindingId: ID | null;
}

// ---------- Audit ----------

export interface AuditLogEntry {
  id: ID;
  at: string;
  actorType: "guardian" | "staff" | "system";
  actorId: ID | null;
  action: string; // e.g. "view_child", "export_data", "permission_change"
  resourceType: string;
  resourceId: ID | null;
  schoolId: ID | null;
  detail: Record<string, string | number | boolean | null>;
}
