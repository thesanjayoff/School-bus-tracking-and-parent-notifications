/**
 * Minimal fake-clock helper so the eval harness can backtest ETA
 * predictions against historical simulated trips: it replays each GPS
 * sample with "now" pinned to that sample's own timestamp, so
 * computeEta() (which reads `new Date()` and DB row ages relative to
 * Date.now()) sees an internally consistent historical instant instead of
 * the eval script's real wall-clock time. Scoped tightly around each call
 * and always restored — safe because the wrapped function is synchronous.
 */
export function withFakeNow<T>(isoTime: string, fn: () => T): T {
  const RealDate = Date;
  const fixedMs = RealDate.parse(isoTime);
  class FakeDate extends RealDate {
    constructor(...args: ConstructorParameters<typeof Date>) {
      if (args.length === 0) super(fixedMs);
      else super(...(args as []));
    }
    static now(): number {
      return fixedMs;
    }
  }
  // @ts-expect-error intentional global monkey-patch, restored in finally
  globalThis.Date = FakeDate;
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
