import type { DatabaseSync } from "node:sqlite";
import type { Driver, Vehicle, Attendant } from "@pallivandi/shared";
import { listDrivers, listVehicles, listAttendants } from "../db/repo.js";

export type ComplianceStatus = "ok" | "expiring_soon" | "expired";

export interface ComplianceItem {
  entityType: "driver" | "vehicle" | "attendant";
  entityId: string;
  entityLabel: string;
  field: string;
  expiry: string;
  status: ComplianceStatus;
  daysRemaining: number;
}

const EXPIRING_SOON_WINDOW_DAYS = 30;

function statusFor(daysRemaining: number): ComplianceStatus {
  if (daysRemaining < 0) return "expired";
  if (daysRemaining <= EXPIRING_SOON_WINDOW_DAYS) return "expiring_soon";
  return "ok";
}

function item(entityType: ComplianceItem["entityType"], entityId: string, entityLabel: string, field: string, expiry: string, now: Date): ComplianceItem {
  const daysRemaining = Math.floor((new Date(expiry).getTime() - now.getTime()) / 86_400_000);
  return { entityType, entityId, entityLabel, field, expiry, status: statusFor(daysRemaining), daysRemaining };
}

export function driverComplianceItems(d: Driver, now = new Date()): ComplianceItem[] {
  return [
    item("driver", d.id, d.name, "licence", d.licenceExpiry, now),
    item("driver", d.id, d.name, "badge", d.badgeExpiry, now),
    item("driver", d.id, d.name, "medical_certificate", d.medicalCertExpiry, now),
    item("driver", d.id, d.name, "police_verification", d.policeVerificationExpiry, now),
  ];
}

export function attendantComplianceItems(a: Attendant, now = new Date()): ComplianceItem[] {
  return [item("attendant", a.id, a.name, "police_verification", a.policeVerificationExpiry, now)];
}

export function vehicleComplianceItems(v: Vehicle, now = new Date()): ComplianceItem[] {
  return [
    item("vehicle", v.id, v.registrationNumber, "fitness_certificate", v.fitnessCertExpiry, now),
    item("vehicle", v.id, v.registrationNumber, "insurance", v.insuranceExpiry, now),
    item("vehicle", v.id, v.registrationNumber, "pollution_certificate", v.pollutionCertExpiry, now),
    item("vehicle", v.id, v.registrationNumber, "permit", v.permitExpiry, now),
    item("vehicle", v.id, v.registrationNumber, "device_calibration", v.deviceCalibrationExpiry, now),
  ];
}

export function computeSchoolCompliance(db: DatabaseSync, schoolId: string, now = new Date()): ComplianceItem[] {
  const items: ComplianceItem[] = [];
  for (const d of listDrivers(db, schoolId)) items.push(...driverComplianceItems(d, now));
  for (const a of listAttendants(db, schoolId)) items.push(...attendantComplianceItems(a, now));
  for (const v of listVehicles(db, schoolId)) items.push(...vehicleComplianceItems(v, now));
  return items.sort((a, b) => a.daysRemaining - b.daysRemaining);
}
