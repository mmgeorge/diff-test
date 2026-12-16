import { OrderError } from "./model.ts"
import type { AccountTier, OrderRequest, Product, Quote, QuotedLine, Zone } from "./model.ts"
import { freightStrategy } from "./freight.ts"
import { couponValue } from "./promotions.ts"

const tierRate: Record<AccountTier, number> = { guest: 0, member: 650, contract: 1200 }
const taxRate: Record<Zone, number> = { metro: 825, regional: 650, remote: 400 }
const maximumParcelWeight = 28_000

/** Price the order using integer cents and deterministic remainder allocation. */
export function quoteOrder(request: OrderRequest, catalog: ReadonlyMap<string, Product>): Quote {
  let weight = 0
  let fragileCount = 0
  let chilledCount = 0
  const lines: QuotedLine[] = request.lines.map((line) => {
    const product = catalog.get(line.sku)
    if (!product) throw new OrderError("unknown_product", 422, `Unknown SKU ${line.sku}`)
    weight += product.weight * line.quantity
    if (product.handling === "fragile") fragileCount += line.quantity
    if (product.handling === "chilled") chilledCount += line.quantity
    return { ...line, subtotal: product.price * line.quantity, discount: 0 }
  })

  if (weight > maximumParcelWeight) {
    throw new OrderError("parcel_overweight", 422, "The order exceeds the parcel weight allowance")
  }
  if (chilledCount > 0 && request.zone === "remote") {
    throw new OrderError("cold_chain_unavailable", 422, "Remote destinations have no chilled route")
  }

  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0)
  const memberDiscount = Math.floor(subtotal * tierRate[request.tier] / 10_000)
  const promotion = couponValue(request, subtotal - memberDiscount)
  const discount = memberDiscount + promotion
  distributeDiscount(lines, subtotal, discount)

  const taxableMerchandise = subtotal - discount
  const freight = freightStrategy(request.service).quote(request, {
    merchandise: taxableMerchandise,
    weight,
    fragileCount,
    chilledCount,
  })
  const tax = Math.round(taxableMerchandise * taxRate[request.zone] / 10_000)
  return { lines, subtotal, discount, freight, tax, total: subtotal - discount + freight + tax }
}

/** Assign each cent of the discount to the corresponding refundable line. */
function distributeDiscount(lines: QuotedLine[], subtotal: number, discount: number): void {
  const shares = lines.map((line) => {
    const share = discount * line.subtotal
    line.discount = Math.floor(share / subtotal)
    return { line, remainder: share % subtotal }
  })
  let remaining = discount - lines.reduce((sum, line) => sum + line.discount, 0)
  shares.sort((left, right) => right.remainder - left.remainder || left.line.sku.localeCompare(right.line.sku))
  for (const { line } of shares) {
    if (remaining === 0) break
    line.discount += 1
    remaining -= 1
  }
}
