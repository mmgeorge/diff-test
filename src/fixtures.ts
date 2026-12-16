import type { DispatchSlot, Product, Zone } from "./model.ts"
import { FulfillmentYard } from "./warehouse.ts"
import { OrderService } from "./order-service.ts"

/** The fixed date used for dispatch and refund examples. */
export const demoDate = Date.parse("2026-12-15T09:00:00Z")

const product: Product[] = [
  { sku: "LANTERN", price: 2650, weight: 480, handling: "fragile" },
  { sku: "MAP", price: 850, weight: 120, handling: "standard" },
  { sku: "CIDER", price: 1200, weight: 900, handling: "chilled" },
  { sku: "BLANKET", price: 3900, weight: 1500, handling: "standard" },
  { sku: "CHEESE", price: 2050, weight: 330, handling: "chilled" },
  { sku: "INLAY", price: 5000, weight: 750, handling: "fragile" },
  { sku: "MUG", price: 1250, weight: 280, handling: "fragile" },
]

const zone: Zone[] = ["metro", "regional", "remote"]

/** Create a fresh service with stock and capacity for the demo orders. */
export function createDemoService(): OrderService {
  const warehouse = [
    {
      id: "harbor",
      zones: zone,
      handling: ["standard", "fragile"] as const,
      stock: new Map([["LANTERN", 8], ["MAP", 30], ["BLANKET", 5], ["INLAY", 2], ["MUG", 16]]),
    },
    {
      id: "ridge",
      zones: zone.slice(0, 2),
      handling: ["standard", "fragile", "chilled"] as const,
      stock: new Map([["LANTERN", 4], ["CIDER", 10], ["CHEESE", 12], ["BLANKET", 10]]),
    },
  ]
  const slots: DispatchSlot[] = warehouse.flatMap(({ id }) => [
    { warehouse: id, date: "2026-12-15", capacity: 5, booked: 0 },
    { warehouse: id, date: "2026-12-16", capacity: id === "ridge" ? 5 : 8, booked: 0 },
    { warehouse: id, date: "2026-12-18", capacity: 14, booked: 0 },
    { warehouse: id, date: "2026-12-19", capacity: 4, booked: 0 },
  ])
  return new OrderService(
    new Map(product.map((entry) => [entry.sku, entry])),
    new FulfillmentYard(warehouse, slots),
  )
}
