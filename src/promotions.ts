import { OrderError } from "./model.ts"
import type { OrderRequest } from "./model.ts"

type PromotionDecision = { type: "skip" } | { type: "reject"; message: string } | { type: "apply"; discount: number }
type Promotion = (request: OrderRequest, subtotal: number) => PromotionDecision

const promotions: readonly Promotion[] = [
  winterOffer,
  flatOffer(
    "RIDGE5",
    5000,
    500,
    (request) => request.zone === "regional",
    "RIDGE5 requires a regional order with 5000 cents of merchandise",
  ),
  flatOffer(
    "WELCOME",
    4000,
    500,
    (request) => request.tier !== "contract",
    "WELCOME requires a guest or member order with 4000 cents of merchandise",
  ),
]

/** Apply the first rule that recognizes the coupon or reject it with a reason. */
export function couponValue(request: OrderRequest, subtotal: number): number {
  if (request.coupon === null) return 0
  for (const promotion of promotions) {
    const decision = promotion(request, subtotal)
    if (decision.type === "apply") return decision.discount
    if (decision.type === "reject") throw new OrderError("coupon_unavailable", 422, decision.message)
  }
  throw new OrderError("coupon_unavailable", 422, "The coupon code is unknown")
}

/** Apply the seasonal percentage discount up to its maximum value. */
function winterOffer(request: OrderRequest, subtotal: number): PromotionDecision {
  if (request.coupon !== "WINTER10") return { type: "skip" }
  if (subtotal < 3500) return { type: "reject", message: "WINTER10 requires 3500 cents of merchandise" }
  return { type: "apply", discount: Math.min(1500, Math.floor(subtotal / 10)) }
}

/** Create a promotion rule that retains its eligibility and amounts. */
function flatOffer(
  code: string,
  minimum: number,
  discount: number,
  eligible: (request: OrderRequest) => boolean,
  message: string,
): Promotion {
  return (request, subtotal) => {
    if (request.coupon !== code) return { type: "skip" }
    if (subtotal < minimum || !eligible(request)) return { type: "reject", message }
    return { type: "apply", discount }
  }
}
