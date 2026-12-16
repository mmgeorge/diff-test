# Parcel Yard

Parcel Yard is a synthetic Node.js backend for a carrier that stores goods, reserves warehouse capacity and ships prepaid orders. It uses a fixed demo clock and an in-memory catalog. Restart the process to reset orders, stock and slots.

Run `npm start` with Node.js 24 or newer. The HTTP service listens on `127.0.0.1:3175`. Node runs the TypeScript directly. The development dependencies provide an optional `npm run typecheck` command.

## Try an order

Send this JSON to `POST /quotes` to see a quote. Send the same object under `order` in a `POST /orders` request with a unique string `key` to reserve stock and capacity.

```json
{
  "tier": "member",
  "zone": "metro",
  "service": "priority",
  "coupon": "WINTER10",
  "lines": [
    { "sku": "MAP", "quantity": 2 },
    { "sku": "LANTERN", "quantity": 1 }
  ]
}
```

Use the returned order ID in the order routes. Amounts are in integer cents.

| Route | Effect |
| --- | --- |
| `GET /health` | Read the service name and fixed demo time |
| `GET /orders/<id>` | Read the order and expire its hold if due |
| `GET /orders/<id>/events` | Read the lifecycle and refund events |
| `POST /orders/<id>/dispatch` | Dispatch stock from its assigned warehouses |
| `POST /orders/<id>/deliver` | Record delivery |
| `POST /orders/<id>/returns` | Refund a quantity from a delivered order |
| `POST /orders/<id>/cancel` | Release stock and slots for a reserved order |

A return body includes `sku`, `quantity` and a `reason` of `unwanted`, `damaged` or `incorrect`. Supply `now` in checkout and return bodies or in the query string for other order routes to advance the clock. Use UTC ISO strings with milliseconds, such as `2026-12-15T09:05:00.000Z`.

## Design patterns

A factory selects the economy or priority freight strategy. Each strategy applies its own weight bands, waivers and surcharges. A chain of promotion rules distinguishes unknown codes from recognized offers that fail eligibility. The order state machine uses a tagged union and records transitions in an event history.

Send the quote body to `POST /capacity` for a breakdown of remaining departures by date and facility, along with the requested SKUs each facility can fill individually.

## Diff scenarios

The fulfillment policy revision contains shifted matches in pricing and clearance rules, unequal replacement runs in refund and dispatch rules, reordered carrier lanes, and repetitive slot and product records. The editor can compare the working tree against the Git index to inspect these changes.
