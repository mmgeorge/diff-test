import type { DispatchSlot, Service, Zone } from "./model.ts"

type Lane = {
  mileage: number
  economyDays: number
  priorityDays: number
  acceptsCold: boolean
}

const lane: ReadonlyMap<string, Partial<Record<Zone, Lane>>> = new Map([
  ["harbor", {
    remote: { mileage: 330, economyDays: 6, priorityDays: 4, acceptsCold: false },
    metro: { mileage: 28, economyDays: 1, priorityDays: 1, acceptsCold: false },
    regional: { mileage: 110, economyDays: 2, priorityDays: 2, acceptsCold: false },
  }],
  ["ridge", {
    metro: { mileage: 52, economyDays: 2, priorityDays: 1, acceptsCold: true },
    regional: { mileage: 63, economyDays: 2, priorityDays: 1, acceptsCold: true },
  }],
])

/** Estimate delivery using the service calendar and lane transit allowance. */
export function deliveryDate(slot: DispatchSlot, zone: Zone, service: Service): string | undefined {
  const route = lane.get(slot.warehouse)?.[zone]
  if (!route) return undefined
  const transit = service === "priority" ? route.priorityDays : route.economyDays
  const calendar = new Date(`${slot.date}T00:00:00Z`)
  let businessDays = 0
  while (businessDays < transit) {
    calendar.setUTCDate(calendar.getUTCDate() + 1)
    const weekday = calendar.getUTCDay()
    if (weekday === 0) continue
    if (weekday === 6 && service === "economy") continue
    businessDays += 1
  }
  return calendar.toISOString().slice(0, 10)
}

/** Prefer earlier delivery, then the shorter carrier lane. */
export function compareLane(left: DispatchSlot, right: DispatchSlot, zone: Zone, service: Service): number {
  const leftDate = deliveryDate(left, zone, service) ?? "9999-12-31"
  const rightDate = deliveryDate(right, zone, service) ?? "9999-12-31"
  const leftMileage = lane.get(left.warehouse)?.[zone]?.mileage ?? Infinity
  const rightMileage = lane.get(right.warehouse)?.[zone]?.mileage ?? Infinity
  return leftDate.localeCompare(rightDate)
    || leftMileage - rightMileage
    || left.date.localeCompare(right.date)
    || left.warehouse.localeCompare(right.warehouse)
}

/** Check whether a route can preserve chilled goods in transit. */
export function acceptsCold(slot: DispatchSlot, zone: Zone): boolean {
  return lane.get(slot.warehouse)?.[zone]?.acceptsCold === true
}
