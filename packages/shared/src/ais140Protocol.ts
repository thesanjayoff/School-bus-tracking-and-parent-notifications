/**
 * "PV140" wire protocol — an original, simplified protocol built from the
 * publicly described AIS-140 packet concepts (login / location / health /
 * emergency packets sent to a configured server IP, per the AIS-140 code of
 * practice). This is NOT a transcription of any specific vendor's binary
 * spec — real vendor devices differ and a production deployment must add an
 * adapter per vendor behind the same DeviceAdapter interface. See README.
 *
 * Wire format (ASCII, newline-delimited, one packet per line):
 *   $PV140,<TYPE>,<imei>,<seq>,<isoTimestamp>,<field>...*<XORchecksumHex>
 *
 * TYPE is one of LOGIN | LOC | HLT | EMG. Checksum is the XOR of every byte
 * between (and excluding) '$' and '*', printed as 2 uppercase hex digits —
 * the same scheme NMEA sentences use, chosen for easy fuzzing/validation.
 */
export const PV140_PREFIX = "$PV140";

export function pv140Checksum(bodyWithoutDelimiters: string): string {
  let x = 0;
  for (let i = 0; i < bodyWithoutDelimiters.length; i++) {
    x ^= bodyWithoutDelimiters.charCodeAt(i);
  }
  return x.toString(16).toUpperCase().padStart(2, "0");
}

export function pv140Encode(fields: string[]): string {
  const body = fields.join(",");
  const cs = pv140Checksum(body);
  return `${PV140_PREFIX},${body}*${cs}`;
}

export interface Pv140ParsedFrame {
  fields: string[];
  checksumOk: boolean;
}

export function pv140Decode(line: string): Pv140ParsedFrame | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith(PV140_PREFIX + ",")) return null;
  const starIdx = trimmed.lastIndexOf("*");
  if (starIdx === -1) return null;
  const body = trimmed.slice(PV140_PREFIX.length + 1, starIdx);
  const checksum = trimmed.slice(starIdx + 1).trim();
  const fields = body.split(",");
  const checksumOk = checksum.toUpperCase() === pv140Checksum(body);
  return { fields, checksumOk };
}
