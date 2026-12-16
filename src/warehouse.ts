import { OrderError } from "./model.ts"
import type { Allocation, DispatchSlot, Handling, OrderRequest, Product, Zone } from "./model.ts"
import { acceptsCold, compareLane } from "./routing.ts"

/** Stock and handling capabilities at a dispatch facility. */
export type Warehouse = {
  id: string
  zones: readonly Zone[]
  handling: readonly Handling[]
  stock: Map<string, number>
}

/** A proposed hold with one dispatch slot for each warehouse involved. */
export type DispatchPlan = {
  allocations: Allocation[]
  slots: DispatchSlot[]
}

/** Available capacity grouped by date and by facility. */
export type CapacityDay = {
  date: string
  departures: number
  facilities: { warehouse: string; departures: number; supportedSkus: string[] }[]
}

const slotHorizon = 4
const maximumWarehouses = 2

/** Allocate stock and dispatch capacity in one in-memory operation. */
export class FulfillmentYard {
  private readonly warehouse: Map<string, Warehouse>
  private readonly slots: DispatchSlot[]

  /** Take ownership of the seeded facility and slot records. */
  constructor(warehouse: Warehouse[], slots: DispatchSlot[]) {
    this.warehouse = new Map(warehouse.map((entry) => [entry.id, entry]))
    this.slots = slots
  }

  /** Hold all requested stock and dispatch slots or leave both resources untouched. */
  reserve(request: OrderRequest, catalog: ReadonlyMap<string, Product>, now: number): DispatchPlan {
    const available = this.openSlots(request, now)
    const plan: DispatchPlan = { allocations: [], slots: [] }
    const shortageFirst = [...request.lines].sort((left, right) => {
      const leftHandling = catalog.get(left.sku)?.handling
      const rightHandling = catalog.get(right.sku)?.handling
      return Number(rightHandling === "chilled") - Number(leftHandling === "chilled")
        || right.quantity - left.quantity
        || left.sku.localeCompare(right.sku)
    })
    for (const line of shortageFirst) {
      const product = catalog.get(line.sku)
      if (!product) throw new OrderError("unknown_product", 422, `Unknown SKU ${line.sku}`)
      let missing = line.quantity
      const orderedSlots = [...available].sort((left, right) => {
        const used = Number(plan.slots.includes(right)) - Number(plan.slots.includes(left))
        return used || compareLane(left, right, request.zone, request.service)
      })
      for (const slot of orderedSlots) {
        const warehouse = this.warehouse.get(slot.warehouse)
        if (!warehouse?.handling.includes(product.handling)) continue
        if (product.handling === "chilled" && !acceptsCold(slot, request.zone)) continue
        const existingSlot = plan.slots.find((entry) => entry.warehouse === warehouse.id)
        if (existingSlot && existingSlot !== slot) continue
        if (!existingSlot && plan.slots.length >= maximumWarehouses) continue
        const stock = warehouse.stock.get(line.sku) ?? 0
        const quantity = Math.min(stock, missing)
        if (quantity === 0) continue
        plan.allocations.push({ warehouse: warehouse.id, sku: line.sku, quantity })
        if (!existingSlot) plan.slots.push(slot)
        missing -= quantity
        if (missing === 0) break
      }
      if (missing > 0) {
        throw new OrderError("cannot_allocate", 409, `Unable to reserve ${missing} of ${line.sku}`)
      }
    }

    for (const allocation of plan.allocations) this.adjustStock(allocation, -allocation.quantity)
    for (const slot of plan.slots) slot.booked += 1
    return plan
  }

  /** Group open slots and stocked products for a quote request. */
  capacity(request: OrderRequest, catalog: ReadonlyMap<string, Product>, now: number): CapacityDay[] {
    const groups = new Map<string, CapacityDay>()
    for (const slot of this.openSlots(request, now)) {
      const warehouse = this.warehouse.get(slot.warehouse)
      if (!warehouse) continue
      const supportedSkus: string[] = []
      for (const { sku, quantity } of request.lines) {
        const product = catalog.get(sku)
        if (!product || !warehouse.handling.includes(product.handling)) continue
        if ((warehouse.stock.get(sku) ?? 0) < quantity) continue
        if (product.handling === "chilled") {
          if (!acceptsCold(slot, request.zone)) continue
        }
        supportedSkus.push(sku)
      }
      if (supportedSkus.length === 0) continue

      const departures = slot.capacity - slot.booked
      const group = groups.get(slot.date)
      const facility = { warehouse: warehouse.id, departures, supportedSkus }
      if (group) {
        group.departures += departures
        group.facilities.push(facility)
      } else {
        groups.set(slot.date, { date: slot.date, departures, facilities: [facility] })
      }
    }
    return [...groups.values()].sort((left, right) => left.date.localeCompare(right.date))
  }

  /** Restore the exact stock and dispatch capacity held by the plan. */
  release(plan: DispatchPlan): void {
    for (const slot of plan.slots) slot.booked -= 1
    for (const allocation of plan.allocations) this.adjustStock(allocation, allocation.quantity)
  }

  /** Select slots compatible with the destination, date window and capacity. */
  private openSlots(request: OrderRequest, now: number): DispatchSlot[] {
    const minimumDate = new Date(now).toISOString().slice(0, 10)
    const maximumDate = new Date(now + slotHorizon * 86_400_000).toISOString().slice(0, 10)
    return this.slots.filter((slot) => {
      const warehouse = this.warehouse.get(slot.warehouse)
      const full = slot.booked >= slot.capacity
      const weekend = new Date(slot.date).getUTCDay() === 6
      if (full || weekend && request.service === "economy") return false
      return slot.date >= minimumDate
        && slot.date <= maximumDate
        && warehouse?.zones.includes(request.zone) === true
    })
  }

  /** Apply a quantity change to the warehouse recorded on the allocation. */
  private adjustStock(allocation: Allocation, difference: number): void {
    const warehouse = this.warehouse.get(allocation.warehouse)
    if (!warehouse) throw new Error(`Missing warehouse ${allocation.warehouse}`)
    const available = warehouse.stock.get(allocation.sku) ?? 0
    warehouse.stock.set(allocation.sku, available + difference)
  }
}
