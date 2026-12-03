# Pallivandi — school bus tracking and parent notifications

Pallivandi ("school vehicle") tracks the **bus**, not the child, so a school's transport
operation can tell parents where the bus is, confirm a child boarded and was dropped off
safely, and raise an alarm fast when something goes wrong — without becoming a system that
surveils children, sells data, or shows anyone a falsely confident answer.

This repository is a complete, runnable implementation built for evaluation and demonstration.
**No real child, guardian, or vehicle data is used anywhere in this repo.** Every person, bus,
and GPS trace you'll see running it comes from a seeded, deterministic simulator
(`@pallivandi/simulator`) built for this purpose.

There are no ads, no analytics SDKs, no data broker integrations, and no code path that can send
personal data anywhere outside the five destinations enumerated in
[`packages/shared/src/dataUsePolicy.ts`](packages/shared/src/dataUsePolicy.ts) — see
[Privacy & legal design](#privacy--legal-design) below.

## What's here

| Package | What it is |
|---|---|
| `apps/parent` | Parent PWA — Tamil/English, bus-only live status, voice readout, alerts, history, emergency numbers, privacy screen |
| `apps/driver` | Driver/attendant PWA — offline-capable boarding/drop-off recording, trip sweep gate, SOS |
| `apps/admin` | School transport-office dashboard — fleet map, children/guardians, exceptions, compliance, route planning, audit log |
| `packages/server` | Express + WebSocket backend: REST API, realtime gateway, ingestion pipeline, ETA engine, notification dispatch, retention jobs |
| `packages/shared` | Shared types, i18n strings, geo utilities, the data-use policy module, emergency contact list |
| `packages/simulator` | Deterministic seed-data and GPS-trace generator used for every demo, test, and the evaluation suite — **the only source of "child" data in this project** |

## Quick start

Requires Node.js 22+.

```bash
npm install
npm run seed            # seeds a fictional demo school into packages/server/data/dev.db
npm run dev:server      # http://localhost:4000 (API + WebSocket at /ws, AIS-140 TCP on :4140)
```

In three more terminals:

```bash
npm run dev:admin       # school dashboard — Vite prints the local URL (default http://localhost:5173)
npm run dev:parent      # parent PWA
npm run dev:driver      # driver/attendant PWA
```

Each app's Vite dev server proxies `/api` and `/ws` to `localhost:4000`, so the backend must be
running first. Demo logins (printed again by `npm run seed`):

- **Admin dashboard** — `admin` / `admin123` (also: `manager`/`manager123`, `lead`/`lead123`, `viewer`/`viewer123`, each a different role)
- **Parent app** — phone `+91963000000` (father of the first seeded child); any seeded guardian phone works. Request an OTP; outside production the code is echoed in the response so there's nothing to configure.
- **Driver app** — phone `+91981000000` (first seeded driver); OTP the same way.

To watch a full trip run end-to-end without touching a phone, use the admin dashboard's **Fleet**
tab → "Run this trip" (or "Run today's trips" for all of them) — this drives a real bus through
the real ingestion pipeline at compressed speed using the simulator, so boarding events, ETAs, and
notifications all fire for real.

Run the automated tests and the evaluation suite:

```bash
npm test                        # 86 unit/integration tests across the server package
npm run eval -w @pallivandi/server   # see "Evaluation results" below
```

## Architecture

```
AIS-140 device  ─┐
Traccar (optional)├─► ingestion pipeline (validate, dedupe, rate-limit,     ─► SQLite (WAL)
Phone GPS fallback│    spoof-score, map-match, smooth) ─► fleet-safety /        │
Simulator        ─┘    boarding / geofence detectors                           │
                                                                                 │
                        ETA engine (road-network fallback → learned per-leg    │
                        speed profiles, bucketed by route/shift/stop/weekday/  │
                        hour; always carries an uncertainty range)             │
                                                                                 │
                        notification event bridge ─► push / SMS / WhatsApp     │
                        (fires on real boarding/exception events, filtered    │
                        by active-and-not-custody-restricted guardian links,   │
                        quiet hours respected except for exceptions)           │
                                                                                 │
REST API (session-token + RBAC) ──┬── parent routes (own children only)       │
WebSocket gateway (/ws) ──────────┼── driver/attendant routes                 │
                                   └── admin routes (same-school only)        │
```

Every WebSocket subscription is re-authorized **on every broadcast**, not just at subscribe
time — if a guardian link is revoked mid-trip, that socket stops receiving the bus's position on
the very next tick, not at the next reconnect (`packages/server/src/realtime/gateway.ts`,
covered by `gateway.test.ts`).

### Core principles enforced in code, not just policy

1. **Track the bus, not the child.** Raw GPS belongs to the bus/device; a child's location is
   only ever inferred as "near/on this bus," never stored as its own location trail.
2. **Purpose limitation.** `dataUsePolicy.ts` is the single list of every personal field this
   platform touches, why, and who may ever receive it — there is no "analytics" or "advertising"
   destination to add a field to.
3. **Parents see only their own child's bus, and only during an active trip.** Enforced both in
   the REST layer and, independently, in the realtime gateway's per-broadcast check.
4. **Custody restrictions are silently enforced.** A guardian link with `custodyRestricted: true`
   never receives a notification and is rejected by every read path — with no error that reveals
   the restriction exists.
5. **Short, configurable retention, with incident exceptions.** Raw location defaults to 60 days,
   boarding events to 1 year, audit log to 2 years; a trip flagged for an incident is never
   auto-deleted. Every retention run is itself logged (`src/retention/retentionJobs.ts`).
6. **Every ETA is labeled an estimate, with its data age shown.** `computeEta()` always returns a
   positive `uncertaintySeconds` and a `staleWarning` flag — there is no code path that returns a
   bare point-in-time number.
7. **Panic/SOS is visible to school admins only**, alongside sourced official emergency numbers
   (112 / 1091 / 1098, each with its verified source — see `packages/shared/src/config.ts`) — the
   app itself is never represented as an emergency service.

## Privacy & legal design

**This is not legal advice.** It is an engineering implementation of common DPDP-Act-aligned
practice, reviewed for internal consistency, not reviewed by a lawyer. A school deploying this
should have its own counsel confirm its DPA, notices, and retention windows before going live.

**Roles under India's DPDP Act, 2023:** the school (or its transport contractor, whichever
actually decides why and how the data is processed) is the **Data Fiduciary**. Pallivandi, as
software operated on the fiduciary's behalf and only on its instructions, is a **Data Processor**.
The fiduciary remains responsible for parent consent/notice, responding to data-principal rights
requests, and breach notification; the platform's job is to make those obligations technically
possible to honor (export, deletion-request logging, audit trail, field-level purpose limits).

### Data Processing Agreement (template)

A real deployment should execute a DPA between the school (fiduciary) and whoever operates this
software (processor) covering at least:

- **Scope & purpose** — processing is limited to the purposes in `dataUsePolicy.ts`'s
  `DataPurpose` list (`safety`, `eta`, `transport_ops`, `account_security`) and no other.
- **Instructions** — the processor acts only on the fiduciary's documented instructions
  (configuration: retention windows, guardian-link approvals, custody flags are all set by school
  staff, not the processor).
- **Confidentiality** — processor staff with system access are bound to confidentiality
  obligations at least as strict as this agreement.
- **Security measures** — TLS in transit (see note below), device-secret authentication for
  ingestion, hashed credentials, session tokens, per-request authorization checks (see
  [Security](#security--validation)).
- **Sub-processors** — any SMS/WhatsApp/push gateway used must be named and bound to the same
  purpose limits; none is wired to a real provider in this repository (see
  [Limitations](#honest-assumptions--limitations)).
- **Data-principal rights** — the fiduciary is responsible for honoring access/correction/erasure
  requests; the processor provides the `GET /parent/data-export` and
  `POST /parent/data-deletion-request` endpoints as the technical means, and the audit log as
  proof of action taken.
- **Retention & deletion** — per the table below; on contract termination, the processor deletes
  or returns all fiduciary data within an agreed window.
- **Breach notification** — processor notifies the fiduciary without undue delay on becoming
  aware of a personal data breach, to let the fiduciary meet its own regulatory timelines.
- **Audits** — fiduciary (or its auditor) may inspect the processor's compliance with this
  agreement on reasonable notice.

### Retention windows (defaults, overridable per school)

| Category | Default window | Notes |
|---|---|---|
| Raw location history | 60 days | Deleted by the automated retention job |
| Boarding/drop-off events | 365 days | |
| Trip summaries | 365 days | |
| Audit log | 730 days | |
| Incident-flagged trips | Not auto-deleted | Held until a human reviews the incident |

### Field-level policy

Every personal/location field this platform stores has a documented purpose, allowed recipients,
and retention category in [`packages/shared/src/dataUsePolicy.ts`](packages/shared/src/dataUsePolicy.ts)
(`FIELD_POLICIES`), and the parent app's **Privacy** tab renders this same list live from
`GET /api/parent/privacy` — it is not separate documentation that can drift from the code.

### Plain-language notice (for guardians)

**English:** *This app shows you your child's school bus — not your child's location. The school
uses it to know the bus is running safely and on schedule. A trusted adult (not the school) can
revoke another guardian's access to this information at any time. Location history is kept for a
short, limited time and then deleted automatically, except when it's part of a safety incident
under review. You can ask to see or delete your data from the Privacy screen in the app.*

**தமிழ்:** *இந்த செயலி உங்கள் குழந்தையின் பள்ளி பேருந்தை மட்டும் காட்டுகிறது — உங்கள்
குழந்தையின் இருப்பிடத்தைக் காட்டாது. பேருந்து பாதுகாப்பாகவும் நேரத்திற்கும் இயங்குகிறது
என்பதை அறிய பள்ளி இதைப் பயன்படுத்துகிறது. பள்ளி நிர்வாகம் எந்த நேரத்திலும் ஒரு பாதுகாவலரின்
அணுகலை நிறுத்தலாம். இருப்பிட வரலாறு குறுகிய காலத்திற்கு மட்டுமே வைக்கப்பட்டு பின்னர்
தானாகவே அழிக்கப்படும், பாதுகாப்பு சம்பவம் விசாரணையில் இருந்தால் தவிர. உங்கள் தரவைப் பார்க்கவோ
நீக்கவோ செயலியின் தனியுரிமைத் திரையில் கோரலாம்.*

## Security & validation

- **Device ingestion auth** — every device (AIS-140 unit, phone-GPS fallback, simulator) has a
  server-issued secret, hashed at rest; `verifyDeviceSecret()` gates every packet before anything
  else runs.
- **TLS** — not terminated inside this repo's dev servers; a production deployment puts the AIS-140
  TCP server and the HTTPS/WSS front end behind TLS termination (e.g. a reverse proxy or the
  cellular carrier's VPN APN), which is standard for this class of deployment and out of scope for
  an application-layer repo to implement itself.
- **Replay/dedup protection** — each device tracks a monotonic sequence number; a repeated or
  out-of-order sequence is rejected (`src/ingestion/validation.ts`).
- **Rate limiting** — per-device packet-rate limiting in the ingestion pipeline.
- **Spoofing/implausibility detection** — out-of-range coordinates, impossible speed, and
  GPS "teleports" are flagged/rejected; see the data-quality results below.
- **Parser fuzzing** — `src/ingestion/ais140Parser.test.ts` includes fuzz tests (2,000 random-byte
  inputs, 500 mutated-valid-frame inputs) feeding malformed frames at the PV140 parser to confirm
  it only ever returns a typed `ParseFailure`, never throws. (`PV140` is an original, simplified
  protocol built from publicly described AIS-140 concepts — see
  [Limitations](#honest-assumptions--limitations) — so this is validating this repo's own parser
  against its own malformed input, not a vendor conformance suite.) These run as part of `npm
  test`, which `.github/workflows/ci.yml` runs on every push once this repository has a remote.
- **Session/RBAC** — every API route runs behind `requireAuth` and a per-role check; parent routes
  additionally re-check guardian-link status and custody flags on every read, not just at login.
- **WebSocket subscription hijacking** — specifically tested: a guardian link revoked mid-trip
  stops that socket's updates on the very next broadcast (`gateway.test.ts`).

## Evaluation results

Produced by `npm run eval -w @pallivandi/server`, which seeds 15 synthetic weekday "training" days
(so each weekday-of-week bucket the learned speed model uses gets multiple samples), then
backtests against a 6th day's GPS trace that was **never** passed to the learning step — only used
afterwards as ground truth. The script re-runs the real `vitest` suite itself rather than quoting
a stale number, and writes the full machine-readable result to
[`packages/server/eval-report.json`](packages/server/eval-report.json). A sample run on this
machine:

**1. ETA accuracy** (mean absolute error / signed bias, against the held-out day)

| Lead time requested | n | MAE | Bias | Basis |
|---|---|---|---|---|
| 5 min out | 54 | 11.6 min | +7.1 min | 47 learned-model, 7 scheduled-fallback |
| 10 min out | 54 | 9.6 min | +3.5 min | 47 learned-model, 7 scheduled-fallback |
| 20 min out | 54 | 11.7 min | −1.4 min | 47 learned-model, 7 scheduled-fallback |

Honest reading: on routes whose full run is roughly 25–40 minutes, a MAE in the 10–12 minute range
is **not production-grade accuracy**. The positive bias at short lead times says the model tends
to predict a *later* arrival than what actually happens — plausibly because per-leg average speed
doesn't capture a bus decelerating on approach to a stop. This is reported as a real, unresolved
limitation, not smoothed over; see [Limitations](#honest-assumptions--limitations).

**2. Ingestion validator precision/recall** (on a mix of good and deliberately bad packets)

20/20 good packets correctly accepted, 4/4 bad packets (replayed sequence, out-of-range
coordinates, impossible speed, a GPS "teleport") correctly rejected.

**3. Safety & exception detection** — all four checked conditions fired correctly: panic button,
over-speed, wrong-stop drop-off exception, and boarding recorded after a trip was already closed.

**4. Ingestion load test** — ~15,000–27,000 packets/second sustained on this single machine,
single process, implying (at a 7.5-second device report interval) headroom for well over 100,000
buses from throughput alone. **This measures this development machine's SQLite/Node ingestion
path only — it is not a production capacity claim.** The pipeline holds no shared mutable state
beyond the database, so it scales horizontally across processes/instances in the ordinary way;
real-world capacity depends on network, device fleet behavior, and database choice at scale, none
of which this single-process test exercises.

**5. Automated test suite** — 86/86 tests passing at the time of the run (re-run live by the eval
script itself, not hard-coded).

## Honest assumptions & limitations

- **"PV140" is an original, simplified protocol**, not a transcription of a real vendor's AIS-140
  wire format. It implements the publicly described *concepts* (login/location/health/emergency
  frames, checksum, periodic reporting) so the ingestion pipeline has something concrete and
  testable to parse, but a real AIS-140-certified device's actual byte-level protocol will differ
  and would need its own adapter.
- **Map matching is a simplified nearest-segment projection** (`snapToPolyline` in
  `packages/shared/src/geo.ts`), not a real road-graph matcher. A production system should use
  OSRM, Valhalla, or similar against the actual road network.
- **GPS smoothing is a simple exponential filter**, not a Kalman filter. It reduces jitter but
  doesn't model velocity/acceleration the way a real tracking filter would.
- **Route planning is a greedy nearest-neighbor/2-opt heuristic**, explicitly a stand-in for a
  real solver like Google OR-Tools. It's presented in the admin dashboard as advisory only, with a
  prompt to review every stop before applying a change.
- **SMS and WhatsApp are mock/log channels.** No real provider (an India-market SMS gateway, or
  WhatsApp Business API) is wired up — sending logs the message instead. Push notifications use
  real Web Push (VAPID) and work against a real browser subscription.
- **The ETA learned-speed model is bucketed by route/shift/leg/day-of-week/hour**, which needs
  real historical volume to be accurate; with only a handful of days (as in the simulated
  evaluation above), it is thin and the reported MAE reflects that honestly.
- **The ingestion load test measures one machine, one process.** It is a useful smoke test for
  "does this pipeline have an obvious bottleneck," not a production sizing exercise.
- **No usability testing was performed** — there are no real end users (guardians, drivers, school
  staff) available in this environment. What follows is a **test plan**, not a result:
  - 5–8 guardians, including at least one non-smartphone-fluent and one Tamil-primary-language
    participant, complete: find today's bus status, understand an ETA's uncertainty, mute/unmute
    a notification type, and locate the emergency numbers — without being told where to tap.
  - 2–3 drivers/attendants complete a full morning run (start trip → mark boarding at each stop →
    sweep → complete) on a real low-end Android phone, including one run with the phone offline
    for part of the route, to confirm the sync queue behaves as expected outside a dev environment.
  - School-office staff complete: import a CSV of children, link/revoke a guardian, resolve an
    open exception, and run the retention job — and are asked afterward what they expected the
    custody-restriction behavior to do, to check it matches their mental model, not just the spec.
- **An IVR ("press 1 for bus status") phone option was scoped as a stretch goal and not built.**
  It would need a telephony provider integration (e.g. an IVR/voice gateway) that has no analogue
  in this environment to build against; the notification channel abstraction
  (`NotificationChannel` in `src/notifications/channels/types.ts`) is structured so one could be
  added behind the same interface as SMS/WhatsApp without touching the dispatch logic.
- **This repository has no configured git remote.** It has not been pushed anywhere. Two locally
  generated demo artifacts (a device-bootstrap secrets file and a VAPID push key pair) were
  briefly committed before being removed and gitignored (`**/data/`); since this was never pushed,
  the exposure is contained to local history, but anyone about to push this repository to a shared
  remote for the first time should rewrite history to drop those blobs first rather than rely on
  the later removal commit alone.

## Demo data

Everything seeded is fictional. `npm run seed` creates one demo school with buses, routes with
stops, drivers, attendants, children, and guardians, all generated by
`@pallivandi/simulator` from a fixed seed — re-running it produces the same fictional dataset.
No part of this process touches, requests, or references any real school, child, or family.
