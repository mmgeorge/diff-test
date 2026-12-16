import type { OrderRequest, Service, Zone } from "./model.ts"

/** Freight inputs expressed in cents, grams and item counts. */
export type Parcel = {
  merchandise: number
  weight: number
  fragileCount: number
  chilledCount: number
}

/** Calculate freight for a specific service speed. */
export interface FreightStrategy {
  quote(request: OrderRequest, parcel: Parcel): number
}

const baseFreight: Record<Zone, number> = { metro: 550, regional: 850, remote: 1500 }

/** Create the freight strategy for the selected delivery service. */
export function freightStrategy(service: Service): FreightStrategy {
  switch (service) {
    case "economy":
      return new EconomyFreight()
    case "priority":
      return new PriorityFreight()
  }
}

class EconomyFreight implements FreightStrategy {
  /** Calculate economy freight with a metro waiver for eligible orders. */
  quote(request: OrderRequest, parcel: Parcel): number {
    const base = baseFreight[request.zone]
    const threshold = request.tier === "contract" ? 6500 : 9000
    const waived = request.zone === "metro" && parcel.merchandise >= threshold ? base : 0
    return base + handlingCharge(parcel, 2500, 125) - waived
  }
}

class PriorityFreight implements FreightStrategy {
  /** Calculate priority freight with a remote surcharge and contract credit. */
  quote(request: OrderRequest, parcel: Parcel): number {
    const base = baseFreight[request.zone]
    const priority = request.zone === "remote" ? 975 : 725
    const credit = request.tier === "contract" && parcel.merchandise >= 12_000 ? 300 : 0
    return base + handlingCharge(parcel, 2000, 160) + priority - credit
  }
}

/** Calculate handling fees and round excess weight up to the next billable band. */
function handlingCharge(parcel: Parcel, includedWeight: number, excessRate: number): number {
  const chilled = parcel.chilledCount > 0 ? 650 : 0
  const fragile = parcel.fragileCount > 0 ? 240 + Math.max(0, parcel.fragileCount - 1) * 75 : 0
  const oversize = Math.ceil(Math.max(0, parcel.weight - includedWeight) / 500) * excessRate
  return chilled + fragile + oversize
}
