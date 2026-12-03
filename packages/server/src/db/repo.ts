import type { DatabaseSync } from "node:sqlite";
import type {
  School, Vehicle, Driver, Attendant, Bus, Route, Stop, Child, Guardian,
  GuardianChildLink, AuthorizedPickupPerson, DeviceRecord, DeviceKind,
} from "@pallivandi/shared";

// ---------- Schools ----------

export function insertSchool(db: DatabaseSync, s: School): void {
  db.prepare(
    `INSERT OR REPLACE INTO schools (id, name, timezone, contact_phone, address, data_fiduciary_name, settings_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(s.id, s.name, s.timezone, s.contactPhone, s.address, s.dataFiduciaryName, JSON.stringify(s.settings));
}

export function listSchools(db: DatabaseSync): School[] {
  const rows = db.prepare(`SELECT * FROM schools`).all() as any[];
  return rows.map(rowToSchool);
}

export function getSchool(db: DatabaseSync, id: string): School | null {
  const row = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(id) as any;
  if (!row) return null;
  return rowToSchool(row);
}

function rowToSchool(row: any): School {
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    contactPhone: row.contact_phone,
    address: row.address,
    dataFiduciaryName: row.data_fiduciary_name,
    settings: JSON.parse(row.settings_json),
  };
}

// ---------- Vehicles / Buses / Drivers / Attendants ----------

export function insertVehicle(db: DatabaseSync, v: Vehicle): void {
  db.prepare(
    `INSERT OR REPLACE INTO vehicles (id, school_id, registration_number, capacity, fitness_cert_expiry, insurance_expiry, pollution_cert_expiry, permit_expiry, device_calibration_expiry)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(v.id, v.schoolId, v.registrationNumber, v.capacity, v.fitnessCertExpiry, v.insuranceExpiry, v.pollutionCertExpiry, v.permitExpiry, v.deviceCalibrationExpiry);
}

export function listVehicles(db: DatabaseSync, schoolId: string): Vehicle[] {
  const rows = db.prepare(`SELECT * FROM vehicles WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map((r) => ({
    id: r.id, schoolId: r.school_id, registrationNumber: r.registration_number, capacity: r.capacity,
    fitnessCertExpiry: r.fitness_cert_expiry, insuranceExpiry: r.insurance_expiry,
    pollutionCertExpiry: r.pollution_cert_expiry, permitExpiry: r.permit_expiry, deviceCalibrationExpiry: r.device_calibration_expiry,
  }));
}

export function insertDriver(db: DatabaseSync, d: Driver): void {
  db.prepare(
    `INSERT OR REPLACE INTO drivers (id, school_id, name, phone, licence_number, licence_expiry, badge_expiry, medical_cert_expiry, police_verification_expiry, device_binding_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(d.id, d.schoolId, d.name, d.phone, d.licenceNumber, d.licenceExpiry, d.badgeExpiry, d.medicalCertExpiry, d.policeVerificationExpiry, d.deviceBindingId);
}

export function listDrivers(db: DatabaseSync, schoolId: string): Driver[] {
  const rows = db.prepare(`SELECT * FROM drivers WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map(rowToDriver);
}

export function getDriver(db: DatabaseSync, id: string): Driver | null {
  const row = db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(id) as any;
  return row ? rowToDriver(row) : null;
}

function rowToDriver(r: any): Driver {
  return {
    id: r.id, schoolId: r.school_id, name: r.name, phone: r.phone, licenceNumber: r.licence_number,
    licenceExpiry: r.licence_expiry, badgeExpiry: r.badge_expiry, medicalCertExpiry: r.medical_cert_expiry,
    policeVerificationExpiry: r.police_verification_expiry, deviceBindingId: r.device_binding_id,
  };
}

export function getDriverByPhone(db: DatabaseSync, phone: string): Driver | null {
  const r = db.prepare(`SELECT * FROM drivers WHERE phone = ?`).get(phone) as any;
  return r ? rowToDriver(r) : null;
}

export function setDriverDeviceBinding(db: DatabaseSync, driverId: string, deviceBindingId: string | null): void {
  db.prepare(`UPDATE drivers SET device_binding_id = ? WHERE id = ?`).run(deviceBindingId, driverId);
}

export function insertAttendant(db: DatabaseSync, a: Attendant): void {
  db.prepare(
    `INSERT OR REPLACE INTO attendants (id, school_id, name, phone, police_verification_expiry, device_binding_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(a.id, a.schoolId, a.name, a.phone, a.policeVerificationExpiry, a.deviceBindingId);
}

export function listAttendants(db: DatabaseSync, schoolId: string): Attendant[] {
  const rows = db.prepare(`SELECT * FROM attendants WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map((r) => ({
    id: r.id, schoolId: r.school_id, name: r.name, phone: r.phone,
    policeVerificationExpiry: r.police_verification_expiry, deviceBindingId: r.device_binding_id,
  }));
}

export function getAttendantByPhone(db: DatabaseSync, phone: string): Attendant | null {
  const r = db.prepare(`SELECT * FROM attendants WHERE phone = ?`).get(phone) as any;
  return r ? { id: r.id, schoolId: r.school_id, name: r.name, phone: r.phone, policeVerificationExpiry: r.police_verification_expiry, deviceBindingId: r.device_binding_id } : null;
}

export function setAttendantDeviceBinding(db: DatabaseSync, attendantId: string, deviceBindingId: string | null): void {
  db.prepare(`UPDATE attendants SET device_binding_id = ? WHERE id = ?`).run(deviceBindingId, attendantId);
}

export function insertBus(db: DatabaseSync, b: Bus): void {
  db.prepare(`INSERT OR REPLACE INTO buses (id, school_id, vehicle_id, label, device_id) VALUES (?, ?, ?, ?, ?)`).run(
    b.id, b.schoolId, b.vehicleId, b.label, b.deviceId,
  );
}

export function listBuses(db: DatabaseSync, schoolId: string): Bus[] {
  const rows = db.prepare(`SELECT * FROM buses WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map((r) => ({ id: r.id, schoolId: r.school_id, vehicleId: r.vehicle_id, label: r.label, deviceId: r.device_id }));
}

export function getBus(db: DatabaseSync, id: string): Bus | null {
  const r = db.prepare(`SELECT * FROM buses WHERE id = ?`).get(id) as any;
  return r ? { id: r.id, schoolId: r.school_id, vehicleId: r.vehicle_id, label: r.label, deviceId: r.device_id } : null;
}

// ---------- Routes / Stops ----------

export function insertRoute(db: DatabaseSync, r: Route): void {
  db.prepare(
    `INSERT OR REPLACE INTO routes (id, school_id, name, bus_id, driver_id, attendant_id, polyline_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(r.id, r.schoolId, r.name, r.busId, r.driverId, r.attendantId, JSON.stringify(r.polyline));
  for (const stop of r.stops) insertStop(db, stop);
}

export function insertStop(db: DatabaseSync, s: Stop): void {
  db.prepare(
    `INSERT OR REPLACE INTO stops (id, route_id, sequence, name, lat, lng, scheduled_morning_time, scheduled_afternoon_time)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(s.id, s.routeId, s.sequence, s.name, s.lat, s.lng, s.scheduledMorningTime, s.scheduledAfternoonTime);
}

export function getRouteWithStops(db: DatabaseSync, routeId: string): Route | null {
  const r = db.prepare(`SELECT * FROM routes WHERE id = ?`).get(routeId) as any;
  if (!r) return null;
  const stops = listStopsForRoute(db, routeId);
  return {
    id: r.id, schoolId: r.school_id, name: r.name, busId: r.bus_id, driverId: r.driver_id, attendantId: r.attendant_id,
    polyline: JSON.parse(r.polyline_json), stops,
  };
}

export function getStop(db: DatabaseSync, stopId: string): Stop | null {
  const s = db.prepare(`SELECT * FROM stops WHERE id = ?`).get(stopId) as any;
  if (!s) return null;
  return {
    id: s.id, routeId: s.route_id, sequence: s.sequence, name: s.name, lat: s.lat, lng: s.lng,
    scheduledMorningTime: s.scheduled_morning_time, scheduledAfternoonTime: s.scheduled_afternoon_time,
  };
}

export function listStopsForRoute(db: DatabaseSync, routeId: string): Stop[] {
  const rows = db.prepare(`SELECT * FROM stops WHERE route_id = ? ORDER BY sequence`).all(routeId) as any[];
  return rows.map((s) => ({
    id: s.id, routeId: s.route_id, sequence: s.sequence, name: s.name, lat: s.lat, lng: s.lng,
    scheduledMorningTime: s.scheduled_morning_time, scheduledAfternoonTime: s.scheduled_afternoon_time,
  }));
}

export function listRoutes(db: DatabaseSync, schoolId: string): Route[] {
  const rows = db.prepare(`SELECT id FROM routes WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map((r) => getRouteWithStops(db, r.id)!).filter(Boolean);
}

export function getRouteByBus(db: DatabaseSync, busId: string): Route | null {
  const r = db.prepare(`SELECT id FROM routes WHERE bus_id = ?`).get(busId) as any;
  return r ? getRouteWithStops(db, r.id) : null;
}

// ---------- Children / Guardians ----------

export function insertChild(db: DatabaseSync, c: Child): void {
  db.prepare(
    `INSERT OR REPLACE INTO children (id, school_id, school_student_id, first_name_or_nickname, class_name, assigned_stop_id, assigned_bus_id, qr_token, rfid_tag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(c.id, c.schoolId, c.schoolStudentId, c.firstNameOrNickname, c.className, c.assignedStopId, c.assignedBusId, c.qrToken, c.rfidTag);
}

export function getChild(db: DatabaseSync, id: string): Child | null {
  const r = db.prepare(`SELECT * FROM children WHERE id = ? AND deleted_at IS NULL`).get(id) as any;
  return r ? rowToChild(r) : null;
}

export function getChildByQrToken(db: DatabaseSync, qrToken: string): Child | null {
  const r = db.prepare(`SELECT * FROM children WHERE qr_token = ? AND deleted_at IS NULL`).get(qrToken) as any;
  return r ? rowToChild(r) : null;
}

export function getChildByRfid(db: DatabaseSync, rfidTag: string): Child | null {
  const r = db.prepare(`SELECT * FROM children WHERE rfid_tag = ? AND deleted_at IS NULL`).get(rfidTag) as any;
  return r ? rowToChild(r) : null;
}

export function listChildrenForBus(db: DatabaseSync, busId: string): Child[] {
  const rows = db.prepare(`SELECT * FROM children WHERE assigned_bus_id = ? AND deleted_at IS NULL`).all(busId) as any[];
  return rows.map(rowToChild);
}

export function listChildrenForSchool(db: DatabaseSync, schoolId: string): Child[] {
  const rows = db.prepare(`SELECT * FROM children WHERE school_id = ? AND deleted_at IS NULL`).all(schoolId) as any[];
  return rows.map(rowToChild);
}

function rowToChild(r: any): Child {
  return {
    id: r.id, schoolId: r.school_id, schoolStudentId: r.school_student_id, firstNameOrNickname: r.first_name_or_nickname,
    className: r.class_name, assignedStopId: r.assigned_stop_id, assignedBusId: r.assigned_bus_id, qrToken: r.qr_token, rfidTag: r.rfid_tag,
  };
}

export function insertGuardian(db: DatabaseSync, g: Guardian): void {
  db.prepare(
    `INSERT OR REPLACE INTO guardians (id, school_id, name, phone, preferred_locale, notification_prefs_json) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(g.id, g.schoolId, g.name, g.phone, g.preferredLocale, JSON.stringify(g.notificationPrefs));
}

export function getGuardian(db: DatabaseSync, id: string): Guardian | null {
  const r = db.prepare(`SELECT * FROM guardians WHERE id = ? AND deleted_at IS NULL`).get(id) as any;
  return r ? rowToGuardian(r) : null;
}

export function getGuardianByPhone(db: DatabaseSync, phone: string): Guardian | null {
  const r = db.prepare(`SELECT * FROM guardians WHERE phone = ? AND deleted_at IS NULL`).get(phone) as any;
  return r ? rowToGuardian(r) : null;
}

function rowToGuardian(r: any): Guardian {
  return {
    id: r.id, schoolId: r.school_id, name: r.name, phone: r.phone, preferredLocale: r.preferred_locale,
    notificationPrefs: JSON.parse(r.notification_prefs_json),
  };
}

export function insertGuardianChildLink(db: DatabaseSync, l: GuardianChildLink): void {
  db.prepare(
    `INSERT OR REPLACE INTO guardian_child_links (id, guardian_id, child_id, is_primary, can_receive_notifications, status, custody_restricted, granted_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(l.id, l.guardianId, l.childId, l.isPrimary ? 1 : 0, l.canReceiveNotifications ? 1 : 0, l.status, l.custodyRestricted ? 1 : 0, l.grantedAt, l.revokedAt);
}

export function listLinksForGuardian(db: DatabaseSync, guardianId: string): GuardianChildLink[] {
  const rows = db.prepare(`SELECT * FROM guardian_child_links WHERE guardian_id = ?`).all(guardianId) as any[];
  return rows.map(rowToLink);
}

export function listLinksForChild(db: DatabaseSync, childId: string): GuardianChildLink[] {
  const rows = db.prepare(`SELECT * FROM guardian_child_links WHERE child_id = ?`).all(childId) as any[];
  return rows.map(rowToLink);
}

export function getLink(db: DatabaseSync, guardianId: string, childId: string): GuardianChildLink | null {
  const r = db.prepare(`SELECT * FROM guardian_child_links WHERE guardian_id = ? AND child_id = ?`).get(guardianId, childId) as any;
  return r ? rowToLink(r) : null;
}

export function revokeLink(db: DatabaseSync, linkId: string, revokedAtIso: string): void {
  db.prepare(`UPDATE guardian_child_links SET status = 'revoked', revoked_at = ? WHERE id = ?`).run(revokedAtIso, linkId);
}

function rowToLink(r: any): GuardianChildLink {
  return {
    id: r.id, guardianId: r.guardian_id, childId: r.child_id, isPrimary: !!r.is_primary,
    canReceiveNotifications: !!r.can_receive_notifications, status: r.status, custodyRestricted: !!r.custody_restricted,
    grantedAt: r.granted_at, revokedAt: r.revoked_at,
  };
}

export function insertAuthorizedPickupPerson(db: DatabaseSync, p: AuthorizedPickupPerson): void {
  db.prepare(`INSERT OR REPLACE INTO authorized_pickup_persons (id, child_id, name, relationship, phone) VALUES (?, ?, ?, ?, ?)`).run(
    p.id, p.childId, p.name, p.relationship, p.phone,
  );
}

export function listAuthorizedPickupPersons(db: DatabaseSync, childId: string): AuthorizedPickupPerson[] {
  const rows = db.prepare(`SELECT * FROM authorized_pickup_persons WHERE child_id = ?`).all(childId) as any[];
  return rows.map((r) => ({ id: r.id, childId: r.child_id, name: r.name, relationship: r.relationship, phone: r.phone }));
}

// ---------- Devices ----------

export function insertDevice(db: DatabaseSync, d: DeviceRecord): void {
  db.prepare(
    `INSERT OR REPLACE INTO devices (id, school_id, bus_id, kind, imei_or_identity, secret_hash, last_seen_at, last_sequence, last_health_json, registered_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(d.id, d.schoolId, d.busId, d.kind, d.imeiOrIdentity, d.secretHash, d.lastSeenAt, d.lastSequence, d.lastHealth ? JSON.stringify(d.lastHealth) : null, d.registeredAt, d.revokedAt);
}

export function getDeviceByIdentity(db: DatabaseSync, imeiOrIdentity: string): DeviceRecord | null {
  const r = db.prepare(`SELECT * FROM devices WHERE imei_or_identity = ?`).get(imeiOrIdentity) as any;
  return r ? rowToDevice(r) : null;
}

export function getDevice(db: DatabaseSync, id: string): DeviceRecord | null {
  const r = db.prepare(`SELECT * FROM devices WHERE id = ?`).get(id) as any;
  return r ? rowToDevice(r) : null;
}

export function listDevices(db: DatabaseSync, schoolId: string): DeviceRecord[] {
  const rows = db.prepare(`SELECT * FROM devices WHERE school_id = ?`).all(schoolId) as any[];
  return rows.map(rowToDevice);
}

function rowToDevice(r: any): DeviceRecord {
  return {
    id: r.id, schoolId: r.school_id, busId: r.bus_id, kind: r.kind as DeviceKind, imeiOrIdentity: r.imei_or_identity,
    secretHash: r.secret_hash, lastSeenAt: r.last_seen_at, lastSequence: r.last_sequence,
    lastHealth: r.last_health_json ? JSON.parse(r.last_health_json) : null, registeredAt: r.registered_at, revokedAt: r.revoked_at,
  };
}

export function updateDeviceSeen(db: DatabaseSync, deviceId: string, seenAtIso: string, sequence: number, health: DeviceRecord["lastHealth"]): void {
  db.prepare(`UPDATE devices SET last_seen_at = ?, last_sequence = ?, last_health_json = ? WHERE id = ?`).run(
    seenAtIso, sequence, health ? JSON.stringify(health) : null, deviceId,
  );
}

export function hasSeenSequence(db: DatabaseSync, deviceId: string, sequence: number): boolean {
  const r = db.prepare(`SELECT 1 FROM device_seen_sequences WHERE device_id = ? AND sequence = ?`).get(deviceId, sequence);
  return !!r;
}

export function recordSeenSequence(db: DatabaseSync, deviceId: string, sequence: number, receivedAtIso: string): void {
  db.prepare(`INSERT OR IGNORE INTO device_seen_sequences (device_id, sequence, received_at) VALUES (?, ?, ?)`).run(deviceId, sequence, receivedAtIso);
}
