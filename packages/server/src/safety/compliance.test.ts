import { describe, it, expect } from "vitest";
import { driverComplianceItems, vehicleComplianceItems } from "./compliance.js";
import type { Driver, Vehicle } from "@pallivandi/shared";

const now = new Date("2026-06-15T00:00:00Z");

describe("compliance items", () => {
  it("marks an already-expired certificate as expired", () => {
    const driver: Driver = { id: "d1", schoolId: "s1", name: "D", phone: "+911", licenceNumber: "L", licenceExpiry: "2020-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null };
    const items = driverComplianceItems(driver, now);
    const licence = items.find((i) => i.field === "licence")!;
    expect(licence.status).toBe("expired");
  });

  it("marks a certificate expiring within 30 days as expiring_soon", () => {
    const expiry = new Date(now.getTime() + 10 * 86_400_000).toISOString();
    const vehicle: Vehicle = { id: "v1", schoolId: "s1", registrationNumber: "TN01", capacity: 40, fitnessCertExpiry: expiry, insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" };
    const items = vehicleComplianceItems(vehicle, now);
    expect(items.find((i) => i.field === "fitness_certificate")!.status).toBe("expiring_soon");
  });

  it("marks a far-future certificate as ok", () => {
    const vehicle: Vehicle = { id: "v1", schoolId: "s1", registrationNumber: "TN01", capacity: 40, fitnessCertExpiry: "2031-01-01", insuranceExpiry: "2031-01-01", pollutionCertExpiry: "2031-01-01", permitExpiry: "2031-01-01", deviceCalibrationExpiry: "2031-01-01" };
    const items = vehicleComplianceItems(vehicle, now);
    expect(items.every((i) => i.status === "ok")).toBe(true);
  });
});
