import { createServer } from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"
import { createDemoService, demoDate } from "./fixtures.ts"
import { OrderError } from "./model.ts"
import { parseCheckout, parseOrder, parseReturn, parseTime } from "./request.ts"

const orders = createDemoService()
const port = 3175
const server = createServer((request, response) => {
  void route(request, response).catch((failure: unknown) => {
    if (failure instanceof OrderError) {
      send(response, failure.status, { code: failure.code, message: failure.message })
      return
    }
    console.error(failure)
    send(response, 500, { code: "unexpected_error" })
  })
})
server.listen(port, "127.0.0.1", () => {
  console.log(`Parcel Yard is listening on http://127.0.0.1:${port}`)
})

/** Dispatch one request after validating route-specific input. */
async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost")
  const method = request.method
  if (method === "GET" && url.pathname === "/health") {
    send(response, 200, { service: "parcel-yard", date: new Date(demoDate).toISOString() })
    return
  }
  if (method === "POST" && url.pathname === "/quotes") {
    const order = parseOrder(await readJson(request))
    send(response, 200, orders.quote(order))
    return
  }
  if (method === "POST" && url.pathname === "/capacity") {
    const order = parseOrder(await readJson(request))
    const now = parseTime(url.searchParams.get("now") ?? undefined, demoDate)
    send(response, 200, orders.capacity(order, now))
    return
  }
  if (method === "POST" && url.pathname === "/orders") {
    const { order, key, now } = parseCheckout(await readJson(request), demoDate)
    send(response, 200, orders.checkout(order, key, now))
    return
  }

  const match = /^\/orders\/([a-f0-9-]+)(?:\/(cancel|dispatch|deliver|returns|events))?$/.exec(url.pathname)
  const id = match?.[1]
  if (id) {
    const action = match?.[2]
    if (method === "POST" && action === "returns") {
      const { line, reason, now } = parseReturn(await readJson(request), demoDate)
      send(response, 201, orders.returnLine(id, line, reason, now))
      return
    }

    const now = parseTime(url.searchParams.get("now") ?? undefined, demoDate)
    if (method === "GET" && action === "events") {
      send(response, 200, orders.history(id, now))
      return
    }
    if (method === "GET" && action === undefined) {
      send(response, 200, orders.get(id, now))
      return
    }
    if (method === "POST" && action === "cancel") {
      send(response, 200, orders.cancel(id, now))
      return
    }
    if (method === "POST" && action === "dispatch") {
      send(response, 200, orders.dispatch(id, now))
      return
    }
    if (method === "POST" && action === "deliver") {
      send(response, 200, orders.deliver(id, now))
      return
    }
  }
  send(response, 404, { code: "route_missing" })
}

/** Read one JSON value from the request stream. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  request.setEncoding("utf8")
  let body = ""
  for await (const chunk of request) body += chunk
  try {
    const value: unknown = JSON.parse(body)
    return value
  } catch {
    throw new OrderError("malformed_json", 400, "The body must contain valid JSON")
  }
}

/** Publish a JSON response with its HTTP status. */
function send(response: ServerResponse, status: number, result: object): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" })
  response.end(JSON.stringify(result))
}
