import { OrderError } from "./model.ts"
import type { OrderLine, OrderRequest, ReturnReason } from "./model.ts"

type CheckoutRequest = { order: OrderRequest; key: string; now: number }
type ReturnRequest = { line: OrderLine; reason: ReturnReason; now: number }

/** Validate a quote request and combine repeated SKUs into sorted quantities. */
export function parseOrder(value: unknown): OrderRequest {
  if (!isRecord(value)) throw invalid("Expected an order object")
  const { tier, zone, service, coupon, lines } = value
  if (tier !== "guest" && tier !== "member" && tier !== "contract") throw invalid("Unknown account tier")
  if (zone !== "metro" && zone !== "regional" && zone !== "remote") throw invalid("Unknown destination zone")
  if (service !== "economy" && service !== "priority") throw invalid("Unknown service")
  if (coupon !== null && typeof coupon !== "string") throw invalid("Expected a coupon string or null")
  if (!Array.isArray(lines) || lines.length === 0) throw invalid("Expected at least one order line")
  const totals = new Map<string, number>()
  for (const rawLine of lines) {
    const { sku, quantity } = parseLine(rawLine)
    const total = quantity + (totals.get(sku) ?? 0)
    if (!Number.isSafeInteger(total)) throw invalid("Combined quantity is invalid")
    totals.set(sku, total)
  }
  const normalized = [...totals].sort(([left], [right]) => left.localeCompare(right))
  return { tier, zone, service, coupon, lines: normalized.map(([sku, quantity]) => ({ sku, quantity })) }
}

/** Validate the checkout request and its idempotency key. */
export function parseCheckout(value: unknown, fallback: number): CheckoutRequest {
  if (!isRecord(value) || typeof value.key !== "string" || value.key.trim() === "") {
    throw invalid("Expected a checkout key")
  }
  return { key: value.key, order: parseOrder(value.order), now: parseTime(value.now, fallback) }
}

/** Validate a return request against the accepted reason codes. */
export function parseReturn(value: unknown, fallback: number): ReturnRequest {
  if (!isRecord(value)) throw invalid("Expected a return object")
  const { reason } = value
  if (reason !== "unwanted" && reason !== "damaged" && reason !== "incorrect") {
    throw invalid("Unknown return reason")
  }
  return { line: parseLine(value), reason, now: parseTime(value.now, fallback) }
}

/** Use the demo clock when omitted and validate supplied timestamps. */
export function parseTime(value: unknown, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== "string") throw invalid("Expected an ISO timestamp")
  const instant = Date.parse(value)
  if (!Number.isFinite(instant) || new Date(instant).toISOString() !== value) {
    throw invalid("Use an ISO UTC timestamp with milliseconds")
  }
  return instant
}

/** Narrow one request line to a valid SKU and positive integer quantity. */
function parseLine(value: unknown): OrderLine {
  if (!isRecord(value)) throw invalid("Expected an order line object")
  const { sku, quantity } = value
  if (typeof sku !== "string" || !/^[A-Z][A-Z0-9-]*$/.test(sku)) throw invalid("Invalid SKU")
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) {
    throw invalid("Quantity must be a positive safe integer")
  }
  return { sku, quantity }
}

/** Narrow a JSON object while retaining unknown field values. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Create an HTTP rejection for malformed input. */
function invalid(message: string): OrderError {
  return new OrderError("invalid_request", 400, message)
}
