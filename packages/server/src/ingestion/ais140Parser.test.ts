import { describe, it, expect } from "vitest";
import { parsePv140Line, splitFrames } from "./ais140Parser.js";
import { pv140Encode } from "@pallivandi/shared";

describe("parsePv140Line", () => {
  it("parses a valid LOGIN frame", () => {
    const line = pv140Encode(["LOGIN", "861234567890123", "1", "2026-01-01T00:00:00.000Z", "secret-token"]);
    const r = parsePv140Line(line);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.packet).toMatchObject({ type: "LOGIN", imei: "861234567890123" });
  });

  it("parses a valid LOC frame", () => {
    const line = pv140Encode(["LOC", "861234567890123", "2", "2026-01-01T00:00:05.000Z", "13.08", "80.27", "25.5", "90.0", "9", "8.0", "0", "1"]);
    const r = parsePv140Line(line);
    expect(r.ok).toBe(true);
    if (r.ok && r.packet.type === "LOC") {
      expect(r.packet.lat).toBeCloseTo(13.08);
      expect(r.packet.panic).toBe(false);
    }
  });

  it("rejects a tampered checksum", () => {
    const line = pv140Encode(["LOC", "x", "2", "2026-01-01T00:00:05.000Z", "13.08", "80.27", "25", "90", "9", "8", "0", "1"]);
    const tampered = line.slice(0, -2) + "00";
    const r = parsePv140Line(tampered === line ? line.slice(0, -1) + "9" : tampered);
    expect(r.ok).toBe(false);
  });

  it("rejects an unknown packet type", () => {
    const line = pv140Encode(["XYZ", "861234567890123", "1", "2026-01-01T00:00:00.000Z"]);
    const r = parsePv140Line(line);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.reason).toBe("unknown_type");
  });

  it("never throws on random garbage input (fuzz)", () => {
    const seed = 1234567;
    let s = seed;
    const rnd = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
    for (let i = 0; i < 2000; i++) {
      const len = Math.floor(rnd() * 200);
      let str = "";
      for (let j = 0; j < len; j++) {
        str += String.fromCharCode(Math.floor(rnd() * 256));
      }
      expect(() => parsePv140Line(str)).not.toThrow();
    }
  });

  it("never throws on mutated valid frames (fuzz)", () => {
    const valid = pv140Encode(["LOC", "861234567890123", "2", "2026-01-01T00:00:05.000Z", "13.08", "80.27", "25.5", "90.0", "9", "8.0", "0", "1"]);
    let s = 42;
    const rnd = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
    for (let i = 0; i < 500; i++) {
      const chars = valid.split("");
      const mutations = 1 + Math.floor(rnd() * 5);
      for (let m = 0; m < mutations; m++) {
        const idx = Math.floor(rnd() * chars.length);
        chars[idx] = String.fromCharCode(Math.floor(rnd() * 128));
      }
      expect(() => parsePv140Line(chars.join(""))).not.toThrow();
    }
  });
});

describe("splitFrames", () => {
  it("splits complete lines and keeps a trailing partial line as remainder", () => {
    const { lines, remainder } = splitFrames("A\nB\nC_partial");
    expect(lines).toEqual(["A", "B"]);
    expect(remainder).toBe("C_partial");
  });
});
