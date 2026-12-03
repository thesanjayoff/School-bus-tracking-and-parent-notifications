import { pv140Decode } from "@pallivandi/shared";

export type Pv140Packet =
  | { type: "LOGIN"; imei: string; sequence: number; timestampIso: string; authToken: string }
  | { type: "LOC"; imei: string; sequence: number; timestampIso: string; lat: number; lng: number; speedKmh: number; headingDeg: number; satelliteCount: number; accuracyMeters: number; panic: boolean; mainPowerOn: boolean }
  | { type: "HLT"; imei: string; sequence: number; timestampIso: string; batteryPercent: number; ignitionOn: boolean; mainPowerOn: boolean; gsmSignal: number; satelliteCount: number }
  | { type: "EMG"; imei: string; sequence: number; timestampIso: string; lat: number; lng: number };

export interface ParseFailure {
  reason: "checksum" | "unknown_type" | "field_count" | "unparseable" | "not_pv140";
  raw: string;
}

export type ParseResult = { ok: true; packet: Pv140Packet; raw: string } | { ok: false; failure: ParseFailure };

function toNum(s: string | undefined): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Parses one PV140 (AIS140-style) line. Never throws — a fuzzer or a
 * misbehaving/compromised device must only ever get a typed ParseResult
 * back, never crash the ingestion process. See ais140Protocol.ts for the
 * wire format and why it is a simplified, original protocol.
 */
export function parsePv140Line(line: string): ParseResult {
  let decoded;
  try {
    decoded = pv140Decode(line);
  } catch {
    return { ok: false, failure: { reason: "unparseable", raw: line } };
  }
  if (!decoded) return { ok: false, failure: { reason: "not_pv140", raw: line } };
  if (!decoded.checksumOk) return { ok: false, failure: { reason: "checksum", raw: line } };

  const [type, imei, seqStr, ts, ...rest] = decoded.fields;
  if (!type || !imei || !seqStr || !ts) return { ok: false, failure: { reason: "field_count", raw: line } };
  const sequence = toNum(seqStr);
  if (!Number.isFinite(sequence)) return { ok: false, failure: { reason: "field_count", raw: line } };

  try {
    switch (type) {
      case "LOGIN": {
        const [authToken] = rest;
        if (!authToken) return { ok: false, failure: { reason: "field_count", raw: line } };
        return { ok: true, raw: line, packet: { type: "LOGIN", imei, sequence, timestampIso: ts, authToken } };
      }
      case "LOC": {
        const [latS, lngS, speedS, headS, satS, accS, panicS, powerS] = rest;
        const lat = toNum(latS), lng = toNum(lngS), speedKmh = toNum(speedS), headingDeg = toNum(headS);
        const satelliteCount = toNum(satS), accuracyMeters = toNum(accS);
        if (![lat, lng, speedKmh, headingDeg, satelliteCount, accuracyMeters].every(Number.isFinite)) {
          return { ok: false, failure: { reason: "field_count", raw: line } };
        }
        return {
          ok: true, raw: line,
          packet: { type: "LOC", imei, sequence, timestampIso: ts, lat, lng, speedKmh, headingDeg, satelliteCount, accuracyMeters, panic: panicS === "1", mainPowerOn: powerS !== "0" },
        };
      }
      case "HLT": {
        const [battS, ignS, powerS, gsmS, satS] = rest;
        const batteryPercent = toNum(battS), gsmSignal = toNum(gsmS), satelliteCount = toNum(satS);
        if (![batteryPercent, gsmSignal, satelliteCount].every(Number.isFinite)) {
          return { ok: false, failure: { reason: "field_count", raw: line } };
        }
        return {
          ok: true, raw: line,
          packet: { type: "HLT", imei, sequence, timestampIso: ts, batteryPercent, ignitionOn: ignS === "1", mainPowerOn: powerS !== "0", gsmSignal, satelliteCount },
        };
      }
      case "EMG": {
        const [latS, lngS] = rest;
        const lat = toNum(latS), lng = toNum(lngS);
        if (![lat, lng].every(Number.isFinite)) return { ok: false, failure: { reason: "field_count", raw: line } };
        return { ok: true, raw: line, packet: { type: "EMG", imei, sequence, timestampIso: ts, lat, lng } };
      }
      default:
        return { ok: false, failure: { reason: "unknown_type", raw: line } };
    }
  } catch {
    return { ok: false, failure: { reason: "unparseable", raw: line } };
  }
}

/** Splits a raw TCP chunk (possibly containing multiple/partial lines) into
 * complete lines plus any leftover partial line to prepend to the next chunk. */
export function splitFrames(buffer: string): { lines: string[]; remainder: string } {
  const parts = buffer.split("\n");
  const remainder = parts.pop() ?? "";
  return { lines: parts.map((p) => p.trimEnd()).filter((p) => p.length > 0), remainder };
}
