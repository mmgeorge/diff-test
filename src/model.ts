/** Customer contract used to calculate service and discount eligibility. */
export type AccountTier = "guest" | "member" | "contract"

/** Service speeds supported by the carrier network. */
export type Service = "economy" | "priority"

/** Destination group used for both routing and taxes. */
export type Zone = "metro" | "regional" | "remote"

/** Warehouse capability required by a product. */
export type Handling = "standard" | "fragile" | "chilled"

/** An orderable product with prices in cents and weight in grams. */
export type Product = {
  sku: string
  price: number
  weight: number
  handling: Handling
}

/** A requested quantity of one product. */
export type OrderLine = {
  sku: string
  quantity: number
}

/** Customer choices that affect allocation and checkout. */
export type OrderRequest = {
  tier: AccountTier
  zone: Zone
  service: Service
  coupon: string | null
  lines: OrderLine[]
}

/** A priced order line with its allocated discount in cents. */
export type QuotedLine = OrderLine & {
  subtotal: number
  discount: number
}

/** The financial snapshot retained at checkout. All amounts are in cents. */
export type Quote = {
  lines: QuotedLine[]
  subtotal: number
  discount: number
  freight: number
  tax: number
  total: number
}

/** The quantity held for dispatch at a single warehouse. */
export type Allocation = OrderLine & {
  warehouse: string
}

/** A spendable warehouse dispatch slot. */
export type DispatchSlot = {
  warehouse: string
  date: string
  capacity: number
  booked: number
}

/** The active reservations, deadlines and prices for an order. */
export type Reservation = {
  id: string
  request: OrderRequest
  quote: Quote
  allocations: Allocation[]
  slots: DispatchSlot[]
  expiresAt: number
}

/** The state machine for a parcel order. */
export type Order =
  | (Reservation & { state: "reserved" })
  | (Reservation & { state: "cancelled"; reason: "customer" | "expired" })
  | (Reservation & { state: "dispatched"; dispatchedAt: number })
  | (Reservation & { state: "delivered"; deliveredAt: number; returns: ReturnReceipt[] })

/** Return conditions that change the refundable amount. */
export type ReturnReason = "unwanted" | "damaged" | "incorrect"

/** Settled refund for one line. */
export type ReturnReceipt = OrderLine & {
  reason: ReturnReason
  refund: number
}

/** A business rejection with a status suitable for an HTTP response. */
export class OrderError extends Error {
  /** Create an error with a stable code callers can use for recovery. */
  constructor(
    readonlyCode: string,
    status: number,
    message: string,
  ) {
    super(message)
    this.code = readonlyCode
    this.status = status
  }

  readonly code: string
  readonly status: number
}

/** A lifecycle transition recorded against a specific order. */
export type OrderEvent = {
  orderId: string
  occurredAt: number
  effect: "reserved" | "expired" | "cancelled" | "dispatched" | "delivered" | "refunded"
  refund?: number
}
