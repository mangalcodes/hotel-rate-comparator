# Staywise · Hotel rate comparator

Staywise compares nightly hotel prices from two simulated suppliers. React displays the cheapest hotel, the winning supplier, each supplier’s best rate and the total for the stay. An Express API starts a Temporal workflow for every search.

## Run locally

Use Node.js 22.12+ (tested on Node 24) and npm. No global Temporal installation, cloud account or API key is needed.

```sh
git clone https://github.com/mangalcodes/hotel-rate-comparator.git
cd hotel-rate-comparator
npm ci
npm start
```

Open [Staywise](http://127.0.0.1:5173) once the worker reports `RUNNING`. Explore workflow histories at [Temporal UI](http://127.0.0.1:8233).

`npm start` starts an in-memory Temporal server on `127.0.0.1:7233`, then launches the API, worker and frontend. It shares the test suite's cached CLI. The first run or a cache refresh requires internet access unless `TEMPORAL_CLI_PATH` points to an existing binary. Press Ctrl+C to stop the processes. The local workflow history ends with that server.

### Using a separate Temporal server

If Temporal is already running, use `npm run dev` instead of `npm start`. You can also start your own server with the [Temporal CLI](https://docs.temporal.io/cli) in a separate terminal using `temporal server start-dev --ip 127.0.0.1`.

```sh
npm run dev
```

For separate logs, run these scripts in three terminals instead of `npm run dev`.

| Command | Process |
| --- | --- |
| `npm run backend` | Express and both mock suppliers on `127.0.0.1:3000` |
| `npm run worker` | Temporal worker polling the `hotel-search` task queue |
| `npm run frontend` | Vite and React on `127.0.0.1:5173`, with `/api` proxied to Express |

## Try the scenarios

Search for **Goa** to see Supplier A win, or **Jaipur** for Supplier B. Open **How it works**, pick a demo scenario and run another search. To test cancellation, select **Both suppliers are slow** and press **Cancel search** during loading. **Reset** restores normal behaviour.

The API also accepts an optional `modes` object. Each supplier defaults to `normal`. All rows below use Goa unless specified.

| Case | A | B | Expected behaviour |
| --- | --- | --- | --- |
| A cheaper | normal | normal | A wins |
| B cheaper in Jaipur | normal | normal | B wins |
| Same price | tie | tie | A wins regardless of response order |
| A unavailable | error | normal | B wins |
| Both unavailable | error | error | HTTP 502 |
| One list empty | empty | normal | B wins |
| Both lists empty | empty | empty | HTTP 404 with `No hotels found` |
| One supplier exceeds five seconds | timeout | normal | Cancel A and use B |
| A fails twice | flaky | normal | A succeeds on attempt three and wins |
| Client disconnect | delay | delay | Cancel the workflow and outstanding requests |
| Partial outage without offers | error | empty | HTTP 502 because availability is unknown |

## API

Send a JSON body to `POST /api/search-hotels`. Dates are calendar dates in `YYYY-MM-DD` format. Check-out must be later than check-in. Omit `modes` for an ordinary search.

```sh
curl -X POST http://127.0.0.1:3000/api/search-hotels \
  -H 'Content-Type: application/json' \
  -d '{"city":"Goa","checkIn":"2028-07-10","checkOut":"2028-07-13","modes":{"A":"flaky"}}'
```

The response includes an `X-Workflow-Id` header for tracing the run in Temporal.

```json
{
  "best": { "hotelId": "grove", "name": "Grove House, Goa", "price": 3550, "supplier": "A" },
  "comparison": {
    "A": { "hotelId": "grove", "name": "Grove House, Goa", "price": 3550, "supplier": "A" },
    "B": { "hotelId": "grove", "name": "Grove House, Goa", "price": 3900, "supplier": "B" }
  }
}
```

Each comparison entry contains an offer or one of `empty`, `failed` and `timeout`. Error responses contain `error`. Invalid searches return 400, service failures return 503 and workflow execution timeouts return 504.

The mocks accept `GET /supplierA/hotels` and `GET /supplierB/hotels` with the same three stay fields as query parameters and an optional `mode`. They return an array of `{ hotelId, name, price }` records. For example, [request the Supplier A inventory](http://127.0.0.1:3000/supplierA/hotels?city=Goa&checkIn=2028-07-10&checkOut=2028-07-13).

Normal requests take 350–849 ms. `delay` takes 2.5 seconds, `timeout` takes 10 seconds and `error` returns 503. In `flaky` mode the activity sends the Temporal attempt number in `X-Attempt`. This keeps retries independent across concurrent searches.

## Workflow decisions

- [The workflow](src/workflows.ts) schedules both activities with `Promise.all`. Each supplier gets its own five-second cancellation scope, including queueing and retries. A failed supplier does not discard the other supplier’s offers.
- [The activity](src/activities.ts) validates the HTTP response. Temporal retries transient failures up to three total attempts with 200 ms and 400 ms backoffs. Invalid payloads and most client errors are non-retryable.
- A deadline cancels one activity. A disconnected client cancels the workflow through [Express](src/app.ts). Heartbeats let running activities receive cancellation, and the activity signal aborts `fetch`. The workflow waits for acknowledgement, so responses may arrive slightly after five seconds. The 15-second execution timeout bounds a workflow with no available worker.
- [The comparator](src/rates.ts) scans all hotels. Equal prices within one supplier use the lexicographically smaller hotel ID. Equal prices across suppliers prefer A.

## Verification

| Command | What it checks |
| --- | --- |
| `npm test` | Unit tests followed by the workflow suite |
| `npm run test:unit` | Rate selection, validation, HTTP mocks, retry classification and activity cancellation |
| `npm run test:workflow` | [End-to-end scenarios](tests/search.workflow.test.ts) through Express, a real local Temporal service, a worker and HTTP mocks |
| `npm run build:server` | Compile the server, worker and tests to JavaScript in `.build/` |
| `npm run typecheck` | Server, tests, browser code and Vite configuration |
| `npm run build` | Type checking and production frontend build in `dist/` |

Tests start their own servers on free ports. The Temporal test environment downloads and caches its CLI on first use. To use an existing binary offline, set `TEMPORAL_CLI_PATH` to its absolute path. In PowerShell, run `$env:TEMPORAL_CLI_PATH = (Get-Command temporal).Source` before `npm test`.

### Windows workflow startup

Both `npm run worker` and `npm run test:workflow` compile the TypeScript first. Temporal bundles the generated JavaScript, so these commands work even when SWC's native binding fails to load. After updating an earlier checkout, run `npm test` again and restart any running worker. Use the npm scripts to keep the generated files current.

## Configuration and limitations

All settings are optional. Set them before starting the processes that use them.

| Variable | Default |
| --- | --- |
| `TEMPORAL_ADDRESS` | `127.0.0.1:7233` (custom addresses apply to `npm run dev`) |
| `TEMPORAL_NAMESPACE` | `default` |
| `TEMPORAL_TASK_QUEUE` | `hotel-search` |
| `PORT` | `3000` |
| `SUPPLIER_URL` | `http://127.0.0.1:<PORT>` |

- Inventory is fictional. Rates are whole INR per room per night, excluding taxes and fees. Dates affect mock pricing. The cheaper supplier depends on city name length to keep demos reproducible.
- The browser allows today or later. The API permits historical dates for repeatable tests. Up to five recent successful searches are stored in the browser and can be cleared.
- The app is a local demo. Both mock routes share the API process. There is no booking, authentication, production deployment or real supplier integration. A reverse proxy must pass disconnects through for cancellation to work.

[Artwork and photo credits](web/CREDITS.md)
