import { randomUUID } from "node:crypto"
import { OrderError } from "./model.ts"
import type { Order, OrderEvent, OrderLine, OrderRequest, Product, Quote, ReturnReason, ReturnReceipt } from "./model.ts"
import { quoteOrder } from "./pricing.ts"
import { settleReturn } from "./returns.ts"
import { FulfillmentYard } from "./warehouse.ts"
import type { CapacityDay } from "./warehouse.ts"

type CheckoutReceipt = { fingerprint: string; orderId: string }

const standardHold = 20 * 60_000
const contractHold = 45 * 60_000

/** Own the lifecycle and idempotency keys of all orders in one yard. */
export class OrderService {
  private readonly orders = new Map<string, Order>()
  private readonly events = new Map<string, OrderEvent[]>()
  private readonly checkoutReceipt = new Map<string, CheckoutReceipt>()
  private readonly catalog: ReadonlyMap<string, Product>
  private readonly yard: FulfillmentYard

  /** Create a service over the supplied product catalog and stock allocator. */
  constructor(catalog: ReadonlyMap<string, Product>, yard: FulfillmentYard) {
    this.catalog = catalog
    this.yard = yard
  }

  /** Calculate a quote without holding resources. */
  quote(request: OrderRequest): Quote {
    return quoteOrder(request, this.catalog)
  }

  /** Describe dispatch capacity for the supplied order without reserving stock. */
  capacity(request: OrderRequest, now: number): CapacityDay[] {
    this.expire(now)
    return this.yard.capacity(request, this.catalog, now)
  }

  /** Reserve the order or replay the current result for a matching checkout key. */
  checkout(request: OrderRequest, key: string, now: number): Order {
    this.expire(now)
    const fingerprint = JSON.stringify(request)
    const prior = this.checkoutReceipt.get(key)
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        throw new OrderError("checkout_key_conflict", 409, "A different order uses this checkout key")
      }
      return this.get(prior.orderId, now)
    }

    const quote = this.quote(request)
    const id = randomUUID()
    const plan = this.yard.reserve(request, this.catalog, now)
    const hold = request.tier === "contract" ? contractHold : standardHold
    const lastPickup = plan.slots.reduce((latest, slot) => Math.max(latest, Date.parse(slot.date)), now)
    const order: Order = {
      id,
      request,
      quote,
      ...plan,
      expiresAt: lastPickup + hold,
      state: "reserved",
    }
    this.record(order, now, "reserved")
    this.checkoutReceipt.set(key, { fingerprint, orderId: id })
    return structuredClone(order)
  }

  /** Read an order and expire its hold if the deadline has elapsed. */
  get(id: string, now: number): Order {
    const order = this.orders.get(id)
    if (!order) throw new OrderError("order_missing", 404, "Unknown order")
    if (order.state === "reserved" && order.expiresAt <= now) {
      this.yard.release(order)
      return this.record({ ...order, state: "cancelled", reason: "expired" }, now, "expired")
    }
    return structuredClone(order)
  }

  /** Release a reserved order and preserve repeat cancellation responses. */
  cancel(id: string, now: number): Order {
    const current = this.get(id, now)
    if (current.state === "cancelled") return current
    if (current.state !== "reserved") {
      throw new OrderError("cannot_cancel", 409, "The order has already left the warehouse")
    }
    const held = this.orders.get(id)
    if (held?.state !== "reserved") throw new Error("Reservation disappeared during cancellation")
    this.yard.release(held)
    return this.record({ ...held, state: "cancelled", reason: "customer" }, now, "cancelled")
  }

  /** Record dispatch after every warehouse slot has reached its scheduled date. */
  dispatch(id: string, now: number): Order {
    const current = this.get(id, now)
    if (current.state === "dispatched" || current.state === "delivered") return current
    if (current.state !== "reserved") {
      throw new OrderError("cannot_dispatch", 409, "An active reservation is required")
    }
    const date = new Date(now).toISOString().slice(0, 10)
    if (current.slots.some((slot) => slot.date > date)) {
      throw new OrderError("dispatch_too_early", 409, "A warehouse slot is scheduled for a later date")
    }
    return this.record({ ...current, state: "dispatched", dispatchedAt: now }, now, "dispatched")
  }

  /** Record delivery on or after dispatch. */
  deliver(id: string, now: number): Order {
    const current = this.get(id, now)
    if (current.state === "delivered") return current
    if (current.state !== "dispatched" || now < current.dispatchedAt) {
      throw new OrderError("cannot_deliver", 409, "Delivery must follow dispatch")
    }
    return this.record({ ...current, state: "delivered", deliveredAt: now, returns: [] }, now, "delivered")
  }

  /** Record one refund against a delivered purchase and its previous returns. */
  returnLine(id: string, line: OrderLine, reason: ReturnReason, now: number): ReturnReceipt {
    const current = this.get(id, now)
    if (current.state !== "delivered") {
      throw new OrderError("cannot_return", 409, "Delivery is required before recording returns")
    }
    const receipt = settleReturn(current, line, reason, now)
    const returns = [...current.returns, receipt]
    this.record({ ...current, returns }, now, "refunded", receipt.refund)
    return receipt
  }

  /** Read the transitions recorded for an order, including a hold expiring now. */
  history(id: string, now: number): OrderEvent[] {
    this.get(id, now)
    return structuredClone(this.events.get(id) ?? [])
  }

  /** Store an order and its corresponding lifecycle event. */
  private record(order: Order, occurredAt: number, effect: OrderEvent["effect"], refund?: number): Order {
    const event: OrderEvent = { orderId: order.id, occurredAt, effect }
    if (refund !== undefined) event.refund = refund
    const history = this.events.get(order.id) ?? []
    history.push(event)
    this.orders.set(order.id, order)
    this.events.set(order.id, history)
    return structuredClone(order)
  }

  /** Release expired holds before allocating another order. */
  private expire(now: number): void {
    for (const order of this.orders.values()) {
      if (order.state !== "reserved" || order.expiresAt > now) continue
      this.yard.release(order)
      this.record({ ...order, state: "cancelled", reason: "expired" }, now, "expired")
    }
  }
}
