import { OrderError } from "./model.ts"
import type { Order, OrderLine, ReturnReason, ReturnReceipt } from "./model.ts"

const day = 86_400_000
const returnWindow = 45 * day
const damageWindow = 14 * day
const restockingRate = 1250

/** Settle a partial return against the original order price. */
export function settleReturn(
  order: Extract<Order, { state: "delivered" }>,
  line: OrderLine,
  reason: ReturnReason,
  now: number,
): ReturnReceipt {
  const deliveredAgo = now - order.deliveredAt
  const deadline = reason === "damaged" ? damageWindow : returnWindow
  if (deliveredAgo < 0 || deliveredAgo > deadline) {
    throw new OrderError("return_window_closed", 409, "The delivery falls outside the return window")
  }
  const purchased = order.quote.lines.find((entry) => entry.sku === line.sku)
  if (!purchased) throw new OrderError("sku_not_purchased", 422, "The order has no matching line")
  const returned = order.returns.filter((entry) => entry.sku === line.sku)
  const priorQuantity = returned.reduce((sum, entry) => sum + entry.quantity, 0)
  const nextQuantity = priorQuantity + line.quantity
  if (nextQuantity > purchased.quantity) {
    throw new OrderError("return_exceeds_purchase", 409, "The return exceeds the remaining quantity")
  }

  // Take the difference of cumulative shares to distribute rounding over partial returns.
  const paid = purchased.subtotal - purchased.discount
  const priorShare = Math.floor(paid * priorQuantity / purchased.quantity)
  const nextShare = Math.floor(paid * nextQuantity / purchased.quantity)
  const merchandise = nextShare - priorShare
  const fee = reason === "unwanted" && order.request.tier !== "contract"
    ? Math.floor(merchandise * restockingRate / 10_000)
    : 0
  return { ...line, reason, refund: merchandise - fee }
}
