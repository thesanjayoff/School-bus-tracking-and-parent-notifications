import { EventEmitter } from "node:events";
import type { ProcessedPosition, Trip, BoardingEvent, SafetyException, FleetSafetyEvent, NotificationRecord } from "@pallivandi/shared";

export interface PallivandiEvents {
  position: (p: ProcessedPosition) => void;
  tripStatus: (t: Trip) => void;
  boarding: (e: BoardingEvent) => void;
  exception: (e: SafetyException) => void;
  fleetSafety: (e: FleetSafetyEvent) => void;
  notification: (n: NotificationRecord) => void;
}

class TypedBus extends EventEmitter {
  emitTyped<K extends keyof PallivandiEvents>(event: K, ...args: Parameters<PallivandiEvents[K]>): void {
    this.emit(event as string, ...args);
  }
  onTyped<K extends keyof PallivandiEvents>(event: K, listener: PallivandiEvents[K]): void {
    this.on(event as string, listener as (...a: unknown[]) => void);
  }
}

export const bus = new TypedBus();
bus.setMaxListeners(100);
