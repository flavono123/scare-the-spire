# Cloudflare Error Diagnostics

Use Workers metrics for historical error counts, Workers Logs for request details, and `wrangler tail` while reproducing an issue. The main Worker and patch Worker are separate services and must be inspected separately.

`pnpm cf:logs` is an on-demand lookup for a past window. It is not a collector: it does not run when the laptop is off, and it cannot see logs older than Workers Free retention (seven days since 2026-12-01). Free ingests at most 0.5 GB of logs per account per day; past that, new logs are dropped until 00:00 UTC while requests keep being served. Persistence for an incident is stdout plus a redacted `qa-reports/` write.

## Outcome names

GraphQL metrics (`pnpm cf:metrics`) and Workers Logs (`pnpm cf:logs`, dashboard Observability) use different names for the same Free-plan CPU kill:

| Surface | Resource-limit outcome | Typical HTTP |
|---|---|---|
| GraphQL metrics | `exceededResources` | 503 / Error 1102 |
| Workers Logs | `exceededCpu` (also `exceededMemory`) | 503 |

Do not filter logs with `$workers.outcome = "exceededResources"`. That string does not appear on invocation events. Client aborts are `clientDisconnected` in metrics and usually `canceled` in logs.

## Quick CLI workflow

Show invocation outcomes and CPU usage from the last 24 hours:

```bash
pnpm cf:metrics
```

Useful variations:

```bash
pnpm cf:metrics -- --hours 72
pnpm cf:metrics -- --worker main
pnpm cf:metrics -- --worker patch
pnpm cf:metrics -- --hours 6 --json
```

The command uses `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` when present. Otherwise it refreshes and reuses the local `wrangler login` session. It never prints the token.

Once metrics show `exceededResources`, look up paths in stored logs (last 72 hours):

```bash
pnpm cf:logs -- --hours 24 --outcome exceededCpu
pnpm cf:logs -- --from 2026-08-21T12:20:00+09:00 --to 2026-08-21T12:30:00+09:00 --outcome exceededCpu
pnpm cf:logs -- --worker patch --hours 24
```

Workers Logs REST requires a Custom API token with Account → Workers Observability → Write. That permission is log query, not Workers Scripts Edit / deploy. Wrangler OAuth is enough for `cf:metrics` and `cf:errors` but returns 403 here.

`cf:logs` redacts user IDs, unbounded Toy Box IDs, and request query strings. It records `_rsc` as a flag. Do not persist IPs, cookies, or `cf-connecting-ip`.

Watch only new main Worker invocation errors, then reproduce the issue on the phone:

```bash
pnpm cf:errors
```

Watch the patch Worker instead:

```bash
pnpm cf:errors -- --worker patch
```

An application can deliberately return HTTP 500 while the Worker invocation itself is still classified as successful. Use `--all` when investigating that case:

```bash
pnpm cf:errors -- --all
```

JSON output can be retained for later inspection:

```bash
pnpm cf:errors -- --format json | tee cloudflare-errors.ndjson
```

JSON tail output includes client IP addresses and request headers. Treat saved files as sensitive and redact them before sharing.

Do not add `--ip self` when reproducing on a phone. `self` is the computer running Wrangler, not the phone's network address.

## Cloudflare dashboard workflow

1. Open **Workers & Pages** and select `scare-the-spire`.
2. In **Metrics**, choose the relevant time window and open **Errors** in the Summary graph. Check whether the outcome is `exceededResources`, `scriptThrewException`, or `internalError`.
3. Open **Observability** and set the same time window. Workers Free retains stored logs for seven days.
4. In the query bar, start with one of these queries:

```text
$metadata.service = "scare-the-spire" AND $workers.event.response.status >= 500
```

```text
$metadata.service = "scare-the-spire" AND $workers.outcome = "exceededCpu"
```

5. Open **Invocations**, expand an invocation, and record the request URL, outcome, CPU time, exception, Worker version, and request ID.
6. Repeat with `scare-the-spire-patches` when the failing URL starts with `/patches` or `/_patches`.

If the exact query field is not offered by autocomplete, add the equivalent filters in Query Builder:

- `$metadata.service` equals `scare-the-spire`
- `$workers.event.response.status` greater than or equal to `500`
- or `$workers.outcome` equals `exceededCpu`

Save the query as `STS 5xx by path` and group a Count visualization by `$workers.event.request.path` and `$workers.event.response.status`.

Cloudflare documentation:

- [Workers metrics and invocation statuses](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)
- [Workers Logs and retention](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [Query Builder](https://developers.cloudflare.com/workers/observability/query-builder/)
- [Wrangler tail](https://developers.cloudflare.com/workers/wrangler/commands/workers/#tail)

## July 16, 2026 incident

The historical Workers metrics query found this cluster on the main Worker:

- Time: `2026-07-16 17:30:23–17:31:03 KST`
- Worker version: `9c01eda1-2e8d-4b19-9ecf-330626eef16b`
- Cloudflare location: `LAX`
- `exceededResources`: 38 requests / 38 errors
- successful invocations in the same 50-second window: 82
- client disconnects in the same window: 6
- error CPU P50/P99: 10.000 ms / 15.819 ms

All 38 errors were concentrated in the same 40-second interval as the production crawl benchmark. This was not exhaustion of the 100,000-request daily allowance. The failures crossed the Workers Free per-invocation CPU limit while the benchmark requested many uncached routes. A phone request during that interval could therefore have received a Cloudflare resource-limit 5xx response.

Metrics cannot identify the exact URL. Use `pnpm cf:logs` (or dashboard Observability) while the three-day retention still covers the window, or a live `pnpm cf:errors` tail while reproducing.

## August 21, 2026 incident

See `qa-reports/2026-08-21-cf-exceeded-cpu.md`. GraphQL counted 132 `exceededResources` on the main Worker; stored logs named the outcome `exceededCpu`. The noon burst was `/this-or-that/{id}` (often RSC) hitting the 10 ms Free CPU limit. Smaller clusters were other OpenNext ID routes: `/transfigure/{id}`, `/defragment/{kind}/{id}`, `/history-course/{id}`.

## Information to capture from a phone failure

- exact page URL
- approximate time including timezone
- screenshot of the error page
- Cloudflare Ray ID shown at the bottom of a Cloudflare error page
- whether reload immediately succeeded

The Ray ID and timestamp are the strongest keys for matching the phone response to a stored invocation.
