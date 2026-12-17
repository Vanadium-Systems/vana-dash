# vana-dash API

Every route needs a valid JWT in the HttpOnly cookie `vana_session`, except the ones listed
under [Routes without a session](#routes-without-a-session). Answers have the form
`{ "success": true, "data": … }` or `{ "success": false, "error": { "code": "…", "message": "…" } }`
(see [Errors](#errors)).

Feature keys, some status values and the labels the UI shows are in Romanian; they are quoted
here as they are in the code.

**Users and features.** The app has several people, each with a role (`admin`, `manager` or
`custom`). What a person can do is the feature list of their role (`roles.features`); the admin
has the whole catalog. The catalog is `backend/src/shared/lib/features.ts`: each feature
declares the route prefixes it covers, and the guard in `shared/middleware/feature-guard.ts`
resolves every authenticated route to exactly one feature. A route that resolves to nothing and
is not declared `self`, `public` or `machine` stops the server from starting. So does a route
registered without authentication that is not declared `public` or `machine`. Without the
feature the answer is `403 FEATURE_FORBIDDEN`. A page's `.view` feature is the gate of the
others on that page: while it is off, the rest are ignored.

Besides the guard, some modules filter per person in the service: email by the mailboxes
assigned (`MAILBOX_FORBIDDEN`), notes, plan, wishlist and assistant by owner, the Archive by
spaces and shares, the Calendar by owner, share and attendees. An object from someone else's
space asked for by id answers `404`, not `403`, so it does not reveal that it exists.

The access JWT is `{ sub, sv, sid }` and lives 15 minutes; `sid` is the login session row, checked on
every request, so logging out a device takes effect at once. The refresh token (cookie `vana_refresh`,
sent only to `/api/auth`) lives 60 days from its last use and is replaced at every refresh; a replaced
token presented again after 30 seconds revokes every session of that login. `session_version` goes up
when a person is deactivated or changes or resets their password, so old sessions get `401`. The role and the features are read on every request,
so a change in Modules takes effect without logging out.

## Language and display currency

Every text the server sends (errors, validation messages, feature labels, search groups) is in
the language of the request: the person's `locale` once signed in, otherwise the `X-Locale`
header sent by the pages before login, otherwise `DEFAULT_LOCALE`. The shape of an error does
not change, only its language. System emails and push notifications use the recipient's
language, not the sender's.

Responses with totals (Financials, Reports, Metrics, Wishlist) carry a `money` object next to
`data`:

```json
{ "success": true, "data": {}, "money": { "currency": "EUR", "converted": true, "rateSource": "BNR" } }
```

The figures are in `money.currency`, the person's display currency. Each row is converted in
SQL at the BNR rate of its own day. If no rate exists for that currency, the figures stay in
RON and `money` says `"converted": false, "fallback": "no_rate"`. The amount of a single
document, reconciliation, the D301/D390 declarations and the quarterly package are never
converted. `recurring-revenue` and `recurring-expenses` add `mrrDisplay` and `monthlyDisplay`,
converted at the latest rate.

## Errors

Every 4xx and 5xx answer has the same shape:

```json
{ "success": false, "error": { "code": "INVOICE_NOT_FOUND", "message": "Factura nu există.", "invoiceId": "…" } }
```

- `code` is stable, `UPPER_SNAKE`, in English. Decide on it, never on `message`.
- `message` is written for a person, in the language of the request (see below). It never carries
  the text of an exception: a 5xx answers `INTERNAL` and the cause stays in the server log.
- Extra keys on the same object are details of the case (`feature` on `FEATURE_FORBIDDEN`, the
  field, the person responsible).

Generic codes, used when nothing more precise applies: `VALIDATION_FAILED` (400, the message names
the field), `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND` (also for an unknown route),
`CONFLICT`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `RATE_LIMITED`, `INTERNAL`. A failing
external service answers with a code of its own: `ANAF_UNAVAILABLE`, `BANK_UNAVAILABLE`,
`MAIL_SEND_FAILED`, `PUSH_FAILED`, `ASSISTANT_PROVIDER_FAILED`, `PLATFORM_UNREACHABLE`.

Until 2026-11 `error` was a string on most routes. It is now always an object. Two legacy exceptions
remain: `/api/v1/public/booking` keeps string codes (`slot_taken`, `daily_cap`, `not_found`,
`too_late`, `validation`) for compatibility with external callers, and live-quote lookups under
`/api/assets` and `/api/crypto` return status `200` with `{ success: false, error }`.

## Routes without a session

These are all of them; a test snapshot (`feature-guard.test.ts`) keeps the list honest.

| Route | Protected by |
|---|---|
| `GET /health` | nothing, returns `{ status: 'ok' }` |
| `POST /api/auth/login` | rate limit, 5 per 15 minutes per IP |
| `GET /api/auth/locale` | nothing; returns only `{ defaultLocale, enabledLocales }` |
| `POST /api/auth/forgot-password`, `/reset-password`, `/accept-invite` | rate limit, 5 per minute per IP; one-time tokens |
| `GET`/`POST /api/email/unsubscribe/:token` | HMAC token |
| `GET /api/email-images/:filename` | unguessable generated name |
| `GET /api/email/settings/logo` | serves only the current logo |
| `/api/public/sign/:token…` | the link token (stored hashed) plus a code sent by email; rate limits per IP and per link (see Contracts) |
| `GET /api/public/calls/:publicId` | rate limit, 30 per minute per IP; an unguessable id; answers only the time window and, while open, the room |
| `POST /api/webhooks/resend-inbound` | Svix signature |
| `POST /api/webhooks/sentry` | HMAC signature |
| `POST /api/webhooks/cloudflare-inbound`, `/api/webhooks/vanagreen-alert`, `/api/monitoring/host-metrics`, `/api/v1/integrations/…`, `/api/v1/public/booking…` | a secret in a header, one per caller |

The header secrets are checked before the body is read. With a secret missing from env, its
route refuses every request.

## Auth

| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/login` | `{ email, password }` → sets the cookie. A deactivated or still-invited person gets 401, like a wrong password |
| POST | `/api/auth/logout` | Ends this device's session and clears both cookies |
| POST | `/api/auth/refresh` | No body, no session: exchanges the `vana_refresh` cookie for new cookies. `401 SESSION_EXPIRED` when the token is unknown, expired, revoked or reused. 30 per minute per IP |
| POST | `/api/auth/confirm-password` | `{ password }`. Marks the session as confirmed for 10 minutes. `401` on a wrong password, 5 per 15 minutes |

Sensitive actions answer `403 { error: { code: 'PASSWORD_CONFIRM_REQUIRED' } }` when the password was
not typed in the last 10 minutes of the session: `POST /api/me/api-tokens` and `PATCH /api/team/members/:id`
with `roleId` or `status`. The client asks for the password, calls `confirm-password` and retries.

| Method | Route | Description |
|---|---|---|
| GET | `/api/me/sessions` | The person's devices: `[{ familyId, deviceLabel, ip, createdAt, lastUsedAt, current }]` |
| DELETE | `/api/me/sessions/:familyId` | Logs that device out. `404` for a session that is not the person's |
| POST | `/api/me/sessions/revoke-others` | Logs out every other device |
| GET | `/api/auth/me` | `{ user: { id, email, displayName, role, status }, features, isPlatformAdmin, mailboxes, notificationPrefs, navLayout, updatesSeenAt, locale, enabledLocales, displayCurrency, displayCurrencies, motionPref, hideAmounts, soundOn, isDemo }`. `mailboxes: null` means all (admin). `isDemo` is true on a demo install and turns on the "Date de demonstrație" band. |
| GET | `/api/auth/locale` | `{ defaultLocale, enabledLocales }`, for the pages before login |
| PATCH | `/api/auth/me` | `{ displayName?, motionPref?: 'system'\|'full'\|'reduced'\|'off', hideAmounts?: boolean, soundOn?: boolean, notificationPrefs?: { chat: 'all'\|'dm'\|'none', emailNew, alerts }, updatesSeenAt?, locale?: 'ro'\|'en', displayCurrency?: 'RON'\|'EUR'\|'USD' }`. `400` for a language or currency outside the lists. `updatesSeenAt` (ISO) is how far the person has read What's new; the server caps it at now |
| POST | `/api/auth/me/password` | `{ currentPassword, newPassword }` (12 characters minimum). Logs out the other sessions |
| POST | `/api/auth/forgot-password` | `{ email }` → always `204`, whether the address has an account or not |
| POST | `/api/auth/reset-password` | `{ token, password }`. Single-use token, 1h. `RESET_TOKEN_EXPIRED` |
| POST | `/api/auth/accept-invite` | `{ token, password }`. Token valid 72h. `INVITE_EXPIRED` (expired or invalid), `INVITE_USED` (already accepted) |

## API tokens

A person can call the API from a terminal or a script with a personal token instead of the
cookie. Creating one needs the feature `echipa.tokenuri` (off by default); the page is
My profile → API tokens.

```
Authorization: Bearer vd_…
```

The token is `vd_` plus 32 random bytes in base64url. Only its SHA-256 is stored, and the full
value is shown once, in the answer to the creating request. A token has at most the features of
the person's role (it can carry a subset, and the page gates are applied again on top), and it
expires after 30, 90 or 365 days or never (default 90). Revoking is immediate and cannot be
undone. Disabling or deleting the person, a password change or reset, and an admin's password reset revoke their tokens.
In History a call made with a token reads "<person>, prin token <name>" (`audit_log.api_token_id`).
Through a token the person is never a platform admin and the role counts as `custom`.

| Answer | When |
|---|---|
| `401 TOKEN_INVALID` | Unknown, revoked or expired token, or a `Bearer` value that does not start with `vd_`. There is no fallback to the cookie |
| `403 TOKEN_NOT_ALLOWED` | The path is refused to tokens (below), or the request carries an `x-tenant-id` header |
| `403 { code: 'FEATURE_FORBIDDEN', feature }` | The token (or the role behind it) lacks the route's feature |
| `429` | More than 120 requests a minute on this token |

Refused to tokens: `/api/auth/*` (except `GET /api/auth/me`), `/api/me/api-tokens*`,
`/api/admin/api-tokens*`, `/api/team/*`, `/api/access/*` and `/api/platform/*`. A token cannot
create or widen tokens, invite people or change roles.

The 120 per minute is counted per token after it is verified, on top of the 900 per minute per IP.

| Method | Route | Description |
|---|---|---|
| GET | `/api/me/api-tokens` | The person's own tokens (active and revoked) → `[{ id, name, prefix, features, expiresAt, lastUsedAt, lastUsedIp, revokedAt, createdAt }]`. `features` is the list the token was created with. Never the token itself |
| POST | `/api/me/api-tokens` | `{ name, features?, expiresInDays?: 30\|90\|365\|null }`. Without `features` the token is read-only: it gets only the person's page gates (`<page>.view`). `201`; `403 FEATURE_FORBIDDEN` without `echipa.tokenuri`; `400 FEATURES_NOT_IN_ROLE` for a feature the person does not have |
| GET | `/api/me/api-tokens/features` | The labels of the person's own features, for the picker in the UI |
| DELETE | `/api/me/api-tokens/:id` | Revokes one of their own. `404` for someone else's |
| GET | `/api/admin/api-tokens` | The company's active tokens, each with `user: { id, displayName, email }`. Needs `echipa.administrare` |
| DELETE | `/api/admin/api-tokens/:id` | Revokes any token. Needs `echipa.administrare` |
| GET | `/api/meta/routes` | Query: `filter?` (a piece of the path or of the feature key). The routes the caller can call |

```http
POST /api/me/api-tokens
{ "name": "cron", "features": ["clienti.view"], "expiresInDays": 90 }

201
{
  "success": true,
  "data": {
    "token": "vd_…",
    "item": {
      "id": "…", "name": "cron", "prefix": "vd_…", "features": ["clienti.view"],
      "expiresAt": "2027-02-13T…", "lastUsedAt": null, "lastUsedIp": null,
      "revokedAt": null, "createdAt": "2026-11-15T…"
    }
  }
}
```

`GET /api/meta/routes` lists what the caller can really call: the route's feature is in the
person's list (narrowed by the token, when the request came with one) and, through a token,
the path is not one of the refused ones. It is built from the same map the guard enforces.

```json
{ "success": true, "data": [
  { "method": "GET", "path": "/api/prospects", "feature": "clienti.view",
    "query": { "type": "object", "properties": { … } } },
  { "method": "POST", "path": "/api/prospects", "feature": "clienti.prospectare",
    "body": { "type": "object", "properties": { … } } }
] }
```

`feature` is `null` for a route that is the person's own (`self`). `body`, `query` and `params`
are JSON Schemas of the input, and are left out for a route whose schema JSON Schema cannot
express.

## Access (Modules)

The Modules page. Every route except the catalog needs `echipa.administrare`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/access/catalog` | The pages with their features (`key`, `label`, `ownerOnly`) |
| GET | `/api/access/matrix` | `{ roles: [{ id, name, kind, features, memberCount, editable, lockedFeatures }] }`. For a manager, `lockedFeatures` is what they do not have themselves |
| PUT | `/api/access/roles/:id/features/:key` | `{ enabled }`. `FEATURE_REQUIRES_VIEW`, `PERMISSION_ESCALATION` (a manager gives only what they have), `ROLE_LOCKED` (Admin) |
| PUT | `/api/access/roles/:id/pages/:page` | `{ enabled }`, the whole page at once |
| POST | `/api/access/roles` | `{ name, copyFromRoleId? }` |
| PATCH | `/api/access/roles/:id` | `{ name }` |
| DELETE | `/api/access/roles/:id` | `409 ROLE_IN_USE { memberCount }` if people have it |

## Team

| Method | Route | Description |
|---|---|---|
| GET | `/api/team/members` | Any active person (the list behind "Scrie" and the share dialogs) → `[{ id, displayName, email, role, status, lastSeenAt }]` |
| POST | `/api/team/members` | `{ email, displayName?, roleId }` → `201 { id, status: 'invited' }` and an email with a link. `EMAIL_TAKEN`. Needs `echipa.administrare` |
| PATCH | `/api/team/members/:id` | `{ displayName?, roleId?, status?: 'active'\|'disabled' }`. `409 LAST_ADMIN` |
| POST | `/api/team/members/:id/resend-invite` | A new invitation link |
| POST | `/api/team/members/:id/reset-password` | Email with a reset link; logs the person out |
| GET/PUT | `/api/team/members/:id/mailboxes` | `{ identityKeys: [...] }`, the person's mailboxes. PUT also needs `email.cutii`; a manager gives only mailboxes they have |

## History

| Method | Route | Description |
|---|---|---|
| GET | `/api/audit` | Query: `entityType?`, `entityId?`, `actorId?`, `action?`, `before?` (ISO, for paging), `limit?` (1-200, default 50) → `[{ id, actor: { id, displayName } \| null, action, entityType, entityId, changes, createdAt }]`. Needs `echipa.istoric`. `actor: null` is a system job. The table is append-only |

## Search (Ctrl K)

| Method | Route | Description |
|---|---|---|
| GET | `/api/search` | Query: `q` (2-120 characters), `limit?` (1-10, default 5) → `[{ group, feature, items: [{ id, label, sublabel, to }] }]`. Groups: invoices, clients, email, archive, calendar, notes. A group is queried only if the person has its feature, and email, archive, calendar and notes go through their module's per-person filter. Notes match title and body without diacritics, only the person's own, not archived or deleted, and link to `/notes?note=<id>` |

## Messages

Chat between people, in real time. Every route needs `mesaje.view`; a conversation you are not
part of answers `404`. Real time is SSE over an in-memory bus (one backend container); sending
goes through POST. The admin has no way to read other people's direct messages.

| Method | Route | Description |
|---|---|---|
| GET | `/api/chat/stream` | SSE: `message.created`, `message.updated`, `conversation.updated`, `reaction.updated`, `typing`, `read`, `delivered` (`{ conversationId, userId, at }`), `presence`, `call.incoming` (`{ callId, conversationId, callerId, callerName, kind }`), `call.ended` (`{ callId, conversationId }`), `call.declined` (`{ callId, conversationId, userId, userName }`). Heartbeat every 25s |
| POST | `/api/chat/heartbeat` | A sign of life sent while the page is visible (every 45s). A sleeping device can keep the SSE socket "open", so presence relies on the heartbeat, not on the connection |
| GET | `/api/chat/conversations` | `[{ id, kind, name, members: [{ id, displayName, presence, lastSeenAt }], lastMessage, unreadCount }]`. `lastMessage` also carries `attachmentKind` and `refType`, for the list preview |
| POST | `/api/chat/conversations` | `{ kind: 'dm', userId }` (returns the existing one) or `{ kind: 'group', name, memberIds }` |
| PATCH | `/api/chat/conversations/:id` | `{ name?, addMemberIds?, removeMemberIds? }`. The group's owner or `echipa.administrare` |
| GET | `/api/chat/conversations/:id/messages` | Query: `before?` (message id), `after?`, `around?` (message id), `aroundDate?` (ISO date), `limit?` (default 50). `before`, `after`, `around` and `aroundDate` are mutually exclusive. `around*` returns 25 messages before the anchor and 25 from it on. → `{ messages, hasMore, hasNewer, lastReadMessageId, receipts }`; `receipts` is `[{ userId, deliveredUpTo, readUpTo }]` for the other members. Loading the thread, like loading the conversation list, marks its messages delivered to the reader |
| POST | `/api/chat/conversations/:id/messages` | `{ body, clientId, attachmentIds?, replyToId?, refs?: [{ type, id, quote? }] }`. `clientId` deduplicates a resend; `body` may be empty when there are attachments or refs. `replyToId` must be a message of the same conversation, else `400 REPLY_NOT_IN_CONVERSATION`. `refs` (max 5) share an object: `type` is `prospect`, `invoice`, `email_thread`, `calendar_event`, `archive_file` or `note`; `quote` (max 1000 characters) only on `email_thread`. `404` when the sender cannot see a ref; `413 REF_FILE_TOO_LARGE` for an Archive file over 20 MB (files are copied into the conversation). The message comes back with `replyTo`, `reactions: [{ emoji, userIds }]` and `refs: [{ id, type, refId, state, canOpen, card }]`: `state` is `live` (current data, for prospects and invoices the reader can see), `snapshot` (what the sender saw), `denied` (the reader has no access) or `gone`; `refId` is null when the reader cannot open the original. A `denied` prospect or invoice also carries `grantors: [{ userId, name }]`, the active people with `echipa.administrare`, since access to those pages comes with a role |
| PUT, DELETE | `/api/chat/messages/:id/reactions/:emoji` | Adds or removes the caller's reaction. Idempotent. → `{ reactions }` |
| POST | `/api/chat/conversations/:id/typing` | Nothing stored; members get a `typing` event |
| GET | `/api/chat/conversations/:id/search` | Query: `q` (2-120 characters, diacritics-insensitive). Up to 50 messages, newest first |
| GET | `/api/chat/conversations/:id/media` | Query: `kind=image\|file`, `cursor?`, `limit?` → `{ items, nextCursor }` |
| GET | `/api/chat/conversations/recent-targets` | Query: `q?`. People and conversations, most recent first, for the "Send to Messages" picker |
| GET | `/api/chat/refs` | Query: `type`, `id`. The caller's conversations where the object was shared |
| GET | `/api/chat/refs/preview` | Query: `type`, `id`. The card the caller would share; `404` when they cannot see the object |
| POST | `/api/chat/conversations/:id/read` | `{ messageId }` |
| PATCH | `/api/chat/messages/:id` | `{ body }`. The author only; marked as edited |
| DELETE | `/api/chat/messages/:id` | The author only; soft delete, shown as "Mesaj șters". Its refs and reactions are deleted with it |
| POST | `/api/chat/conversations/:id/calls` | `{ kind?: 'audio'\|'video', clientId, encrypted? }` → `{ call, message }`. Starts an encrypted call inside the conversation, attaches the `call` ref card (the room key travels inside the Megolm ciphertext), and rings members via SSE + Web Push |
| POST | `/api/chat/calls/:id/decline` | Declines an incoming conversation call and notifies participants via `call.declined` |
| POST | `/api/chat/calls/:id/end` | Ends a conversation call (`mesaje.view` + conversation membership) and notifies participants via `call.ended` |
| POST | `/api/chat/attachments` | Multipart, 50 MB per file at most, 10 per message. Uploads not sent within 24h are removed by a job |
| GET | `/api/chat/attachments/:id` | Members of the conversation only. Only plain images open inline; everything else (SVG and HTML included) is a download, with `nosniff`. `?size=thumb` on a JPEG, PNG or WebP returns a 640px JPEG made once and kept in R2. Cached as `immutable` |

## Platforms

| Method | Route | Description |
|---|---|---|
| GET | `/api/platforms` | The connected platforms. API keys are never returned |
| GET | `/api/platforms/types` | The types available in the connector registry |
| GET | `/api/platforms/:id` | One platform |
| POST | `/api/platforms` | `{ name, type, apiUrl, apiKey, syncCron }`. `apiKey` is write-only, encrypted with AES-256-GCM. `apiUrl` cannot point at a private or internal address |
| PATCH | `/api/platforms/:id` | Partial update; send `apiKey` only to change it |
| DELETE | `/api/platforms/:id` | Soft delete, and stops its cron |
| POST | `/api/platforms/:id/sync` | Manual sync (synchronous); the result goes to the sync log |
| GET | `/api/platforms/:id/sync-log` | The last 20 runs; a failed run has `errorCode` (`SYNC_TIMEOUT`, `SYNC_AUTH_FAILED`, `SYNC_UNREACHABLE` or `SYNC_FAILED`), never the raw text |
| GET | `/api/platforms/:id/ops-signals` | Operational health (CPU, RAM, disk, errors, backup), fetched live from the connector. 404 for an unknown platform; `{ supported: false, signals: [], history: [] }` if the connector does not implement `fetchOpsSignals`; 502 on a network or parsing error. See `docs/CONNECTOR_GUIDE.md` |

## Metrics

Common query params: `period` = `7d` | `30d` | `90d` | `mtd` | `ytd` (default `30d`), or `from`
+ `to` (ISO datetime); optionally `platformId`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/metrics/summary` | Per metric key: `{ metricKey, unit, total, latest, latestAt, previous? }`; `?compare=previous` or a start date adds `previous`, the same figure for the earlier period. Gauges (mrr, active_clients) use `latest`; flows use `total` |
| GET | `/api/metrics/series` | `?metricKey=revenue` → a daily series `{ date, value }` (SUM per day, in SQL) |
| GET | `/api/metrics/overview-config` | `{ visibleKpis: string[] }`, the optional cards shown on the overview. `mrr` is built in (it does not come from `platform_metrics`) |
| PUT | `/api/metrics/overview-config` | `{ visibleKpis: string[] }`. An empty array hides all the optional cards; the revenue card always stays |

## Financials

Query params: `period` or `from` + `to`, as above. The source is **`financial_records` only**,
not `platform_metrics`, so revenue is never counted twice.

| Method | Route | Description |
|---|---|---|
| GET | `/api/financials/pnl` | `{ byMonth, byCategory, byClient, byPlatform, totals, previous?, delta? }`. `byMonth` rows are `{ month, direction, total }` (`month` ISO 8601, `direction` `in`/`out`), `byCategory` falls back to `'necategorizat'`. Extra params: `compare=previous` or `compare=YYYY-MM-DD` (the start of the period to compare with; for the current month the same days of the last one are used), and `filter=category:<x>`, `platform:<id>` or `client:<key>`, which narrows every block |
| GET | `/api/financials/revenue-series` | `granularity=day\|week\|month`, `forecast=1`, `compare` as above. Returns `{ points, total, forecast, incompleteFrom, today, previous?, delta? }`: `forecast` is the estimate up to the end of the month, `incompleteFrom` the first period still open |
| GET | `/api/financials/cashflow` | `[{ direction, paymentStatus, total, count }]`, grouped by direction and payment status (paid/unpaid/partial) |

## Dashboard layout

The Home widget grid. The person's own layout is stored in `users.home_layout`; the company layout is the default for everyone who has not saved one.

| Method | Route | Description |
|---|---|---|
| GET | `/api/dashboard/layout` | The caller's layout, or the company one when they have none. Own data (`self`) |
| PUT | `/api/dashboard/layout` | Saves the caller's layout (widget ids, sizes, positions) |
| DELETE | `/api/dashboard/layout` | Drops it: "Back to the company layout" |
| PUT | `/api/dashboard/layout/company` | Sets the company layout. Needs `echipa.administrare` |

## Accounting

| Method | Route | Description |
|---|---|---|
| GET | `/api/accounting/records` | Always a page: `{ items, total, totals, counts, companyCurrency }`. Filters: `direction` (in/out), `type`, `paymentStatus`, `anafStatus`, `from`, `to`, `tab` (`all`, `draft`, `open`, `overdue`, `paid`, `rejected`), `q` (number or counterparty), `page`, `pageSize` (100 at most). `totals` and `counts` follow the filters, `counts` per tab; amounts in the company currency. Proformas are not in it |
| POST | `/api/accounting/records` | A manual record (expense, invoice, payment) |
| GET | `/api/accounting/deadlines` | `{ items }`: the upcoming fiscal and invoicing deadlines. Needs `facturi.view`; declaration deadlines are included only with `facturi.declaratii`, the ANAF token expiry only with `facturi.anaf` |
| GET | `/api/accounting/records/:id` | Detail and invoice lines |
| GET | `/api/accounting/records/:id/detail` | Everything the document page shows in one request: the record, lines, payments with the balance, the timeline, the storno and proforma links, the total for the same counterparty and the conversations it was shared in. `404 RECORD_NOT_FOUND` |
| PATCH | `/api/accounting/records/:id/payment` | `{ paymentStatus, paidAt? }`. Only for records that are not issued invoices; an issued invoice answers `409 USE_PAYMENTS` (use the payments routes below) |
| POST | `/api/accounting/records/:id/payments` | Records a payment, see Payments below |
| DELETE | `/api/accounting/records/:id/payments/:pid` | Removes a payment, see Payments below |
| POST | `/api/accounting/records/:id/confirm-review` | Confirms an auto-ingested email invoice (`needsReview = false`), updates extracted fields and archives documents (`facturi.emitere`) |
| POST | `/api/accounting/records/:id/upload-pdf` | `{ filename, contentBase64 }` (max 15 MB, `%PDF-` magic bytes) - attaches a PDF to a record and archives it (`facturi.emitere`) |
| POST | `/api/accounting/records/:id/archive` | Manually triggers archiving of a record's PDF/XML into the Archive module (`facturi.emitere`) |
| GET | `/api/accounting/month-close?month=YYYY-MM` | Monthly close checklist: records, synthetic expected rows, counts and closure status (`facturi.view`) |
| GET | `/api/accounting/month-close/package.zip?month=YYYY-MM` | Downloads `luna-YYYY-MM.zip` with `Emise/`, `Primite/`, `Declaratii/` and `sumar-YYYY-MM.csv` (`facturi.view`) |
| POST | `/api/accounting/month-close/archive-missing` | Archives all unarchived invoice documents for the given month (or all months if omitted) (`facturi.emitere`) |
| POST | `/api/accounting/month-close/fulfill-expected` | Uploads a PDF for an expected recurring expense or supplier rule row, creating/updating the record and archiving it (`facturi.emitere`) |
| PUT | `/api/accounting/month-close/status` | `{ month, closed, note? }` - marks a month as closed or reopens it (`facturi.emitere`) |
| GET | `/api/accounting/email-import/prefill?messageId=...&attachmentId=...` | Extracts PDF hints and rule defaults for an email attachment (`facturi.emitere`, `404` if mailbox inaccessible) |
| POST | `/api/accounting/email-import` | Imports a received email PDF attachment as a confirmed invoice and optionally saves a supplier rule (`facturi.emitere`) |
| GET | `/api/accounting/supplier-rules` | Lists supplier email ingestion rules (`facturi.setari`) |
| POST | `/api/accounting/supplier-rules` | Creates (or updates on matching sender+attachment pattern) a supplier email rule (`facturi.setari`) |
| PATCH | `/api/accounting/supplier-rules/:id` | Updates a supplier email rule (`facturi.setari`) |
| DELETE | `/api/accounting/supplier-rules/:id` | Soft-deletes a supplier email rule (`facturi.setari`) |
| POST | `/api/accounting/supplier-rules/backfill` | `{ months, ruleId? }` - scans recent inbound emails against active supplier rules (`facturi.setari`) |
| GET | `/api/accounting/records/:id/xml` | The UBL XML as a download (issued and received) |
| GET | `/api/accounting/records/:id/pdf` | The PDF, if one was generated |
| GET | `/api/accounting/anaf/status` | The state of the ANAF connection. Tokens are never returned |
| GET | `/api/accounting/anaf/authorize-url` | The OAuth consent URL (browser + digital certificate) |
| POST | `/api/accounting/anaf/refresh` | Renews the ANAF tokens now → the status. 400 if not connected, 502 if ANAF refuses; a failure does not mark the credentials as needing re-authorization |
| POST | `/api/accounting/anaf/exchange-code` | `{ code, cif }` → tokens, encrypted in the database |
| POST | `/api/accounting/anaf/sync` | Manual e-Factura sync (received invoices, last 30 days) |
| GET | `/api/accounting/d301?month=YYYY-MM` | Preview of declaration D301 (reverse charge, every line): `{ lines, totals, warnings }` |
| GET | `/api/accounting/d390?month=YYYY-MM` | Preview of D390 (VIES recapitulative), `eu_services` lines only |
| GET | `/api/accounting/d301/export?month=&format=xml\|csv` | XML ready to be signed, or a quick CSV |
| GET | `/api/accounting/d390/export?month=&format=xml\|csv` | Same, for D390 |
| GET | `/api/accounting/quarterly-package?quarter=YYYY-Qn` | Preview (summary; the zip is not rebuilt) |
| POST | `/api/accounting/quarterly-package/generate?quarter=YYYY-Qn` | Builds the zip (archive + summary CSV) and returns a presigned R2 link, valid 15 minutes |

## Invoicing

| Method | Route | Description |
|---|---|---|
| GET/POST | `/api/invoicing/clients` | Billing clients (PATCH/DELETE on `/:id`). `contactName` and `contactTitle` prefill a contract's party details; `contractDetails.calc` keeps the calculator inputs the price came from. Leaves out `isDemo: true` |
| GET | `/api/invoicing/clients/demo` | Demo tenants synced from VanaGreen, shown apart in the UI. Same shape |
| GET/POST | `/api/invoicing/invoices` | Issued invoices; POST creates a draft `{ billingClientId, currency, dueAt?, note?, lines[] }` |
| PATCH/DELETE | `/api/invoicing/invoices/:id` | Only while it is a draft (no number allocated) |
| POST | `/api/invoicing/invoices/:id/issue` | Allocates the number (atomically, on the sequence) and generates XML, HTML and PDF |
| POST | `/api/invoicing/invoices/:id/send-anaf` | Uploads to e-Factura → `anaf_status='pending'`; the poll job updates the state |
| GET/PATCH | `/api/invoicing/sequence` | Numbering settings (prefix, padding, yearly reset) |
| GET | `/api/invoicing/invoices/next-number?key=invoice\|proforma` | The number the next issue would get, without allocating it. Under `facturi.view`, so the editor's confirmation step can name it |
| GET | `/api/invoicing/invoices/clients` | Clients for the editor's picker. Under `facturi.view`, unlike `/api/invoicing/clients` which needs `facturi.clienti` |
| GET | `/api/invoicing/invoices/clients/:clientId/templates` | The client's invoice templates, for the editor |
| GET | `/api/invoicing/invoices/clients/:clientId/templates/:id/resolve` | `?currency=` The template's lines priced for the client |
| POST | `/api/invoicing/invoices/preview` | The create body → `{ html }`, the document as the PDF will show it, no number, marked as a draft. Limit of 60 per minute per person. BNR rates come from the database only, with no call out |
| GET | `/api/invoicing/invoices/:id/preview` | The stored document as `{ html }`; the preview of a storno draft or a proforma, which cannot be rebuilt from a form body |
| POST | `/api/invoicing/invoices/:id/duplicate` | A new draft with the same client and lines → `201` |

`PATCH /api/invoicing/invoices/:id` accepts `expectedUpdatedAt` (the `updatedAt` the editor last saw);
if the draft changed since, it answers `409 DRAFT_CHANGED` and writes nothing. The editor sends the draft
here on every pause in typing.

### Payments

The same two routes under two prefixes: `/api/invoicing/invoices/:id/payments` (issued invoices only)
and `/api/accounting/records/:id/payments`. Both need `facturi.emitere`.

| Method | Route | Description |
|---|---|---|
| POST | `…/:id/payments` | `{ amount, currency?, paidAt, method: 'bank'\|'cash'\|'card'\|'other', reference?, note? }` → `201`, the payment plus `paymentStatus` (`unpaid`/`partial`/`paid`) and `becamePaid`. `409 ALREADY_PAID`, `400 OVERPAYMENT` (more than what is left), `400 CURRENCY_MISMATCH` (the payment's currency differs from the invoice's), `409 DRAFT_NOT_PAYABLE` (a draft has no number yet), `409 NOT_PAYABLE` (a proforma or a storno), `404 RECORD_NOT_FOUND` |
| DELETE | `…/:id/payments/:pid` | Soft delete → `{ paymentStatus }`, recomputed from the payments left. `404 PAYMENT_NOT_FOUND` |

A bank match made in Reconciliation creates the same kind of payment, linked to the transaction.

### Storno

| Method | Route | Description |
|---|---|---|
| POST | `/api/invoicing/invoices/:id/storno` | `{ mode: 'full' }` or `{ mode: 'partial', lines: [{ lineId, quantity }] }` → `201`, a draft in the invoice series with negative quantities and a reference to the original; it is issued with `/issue` like any invoice. `409 NOT_STORNABLE` (not an issued invoice, or itself a storno), `409 NOTHING_TO_STORNO` (nothing left to reverse), `400 STORNO_EXCEEDS` (a quantity above what is left on the line), `400 STORNO_LINES_REQUIRED` |

### Proformas

Own series (`PRO`), never sent to e-Factura and never counted in the financial routes. Read under
`facturi.view`, the rest under `facturi.emitere`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/invoicing/proformas` | `status?` (`draft`, `open`, `invoiced`, `cancelled`), `page`, `pageSize` |
| POST | `/api/invoicing/proformas` | The same body as an invoice → `201`, a proforma draft |
| POST | `/api/invoicing/proformas/preview` | → `{ html }` |
| PATCH/DELETE | `/api/invoicing/proformas/:id` | Only while it is a draft. `404 PROFORMA_NOT_FOUND` |
| POST | `/api/invoicing/proformas/:id/issue` | Allocates the `PRO` number |
| POST | `/api/invoicing/proformas/:id/convert` | → `201`, an invoice draft with the proforma's lines; the proforma becomes `invoiced`. `409 PROFORMA_ALREADY_CONVERTED` / `PROFORMA_INVOICED` / `PROFORMA_CANCELLED`, `409 PROFORMA_NOT_ISSUED` before it has a number |
| POST | `/api/invoicing/proformas/:id/cancel` | The proforma becomes `cancelled` |

## Contracts

Isolated from `accounting` and `invoicing`: it reads `billing_clients` straight from the schema
and imports no service of another module. Features: `facturi.contracte`; writes to templates, series and settings also need `facturi.sabloane-contracte`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/contracts/registry` | The register. Only the admin and the owner see a contract. Filters by state, kind and text, paginated |
| POST | `/api/contracts/registry` | Creates a draft contract from one of the company templates and renders its PDF; the number comes from the series and a taken number is refused (409). `partyDetails` (`cui`, `nrRegCom`, `adresa`, `reprezentant`, `functie`, `email`) overrides what the client's or prospect's record holds. A contract made elsewhere goes through `/registry/upload` |
| GET | `/api/contracts/registry/party` | `?kind=client\|prospect\|user&id=`. What the app knows about the other party, to prefill the form's party details |
| POST | `/api/contracts/registry/upload` | Multipart: the JSON field `meta` must come before the file. Adds a signed contract received from outside, with our number or the other party's |
| GET/PATCH/DELETE | `/api/contracts/registry/:id` | One contract with its term, owner, documents and history; `404` for anyone who is neither admin nor owner. Saving re-creates the notice event in the owner's calendar |
| GET | `/api/contracts/numbers` | The shared series: used numbers, free gaps and reservations |
| POST | `/api/contracts/numbers/reservations` | Reserves a number for a contract made outside the app |
| DELETE | `/api/contracts/numbers/reservations/:id` | Releases a reservation |
| GET/POST | `/api/contracts/series` | The number series; `PUT /api/contracts/series/:id` edits one |
| GET/PUT | `/api/contracts/settings` | Contract settings, including the notice alert lead time in days (14 by default) |
| GET | `/api/contracts/settings-summary` | `{ reservedNumbers, templates }`, the counts shown on the settings tab headers |
| PATCH | `/api/contracts/documents/:id` | `{ isSigned: boolean }`, set by hand |
| GET | `/api/contracts/documents/:id/pdf` | Downloads the document |

**Company templates.** Every template is the company's own; none ship with the app. A body uses
its own fields plus the built-in tokens `contract.numar`, `contract.data`, `parte.nume`,
`parte.cui|nrRegCom|adresa|reprezentant|functie|email` and `firma.nume|cui|nrRegCom|adresa|reprezentant|email|telefon`
(our company, from the company sheet). Unknown tokens are refused on save.

| Method | Route | Description |
|---|---|---|
| GET | `/api/contracts/templates` | The company templates |
| POST | `/api/contracts/templates` | Creates a company template (fields, signatories, series) |
| PUT/DELETE | `/api/contracts/templates/custom/:id` | Edits or deletes a company template |
| GET | `/api/contracts/templates/custom/:id/preview` | The template as a PDF. Rendered with JavaScript off and no network access |

**Signing by link.** Feature `facturi.semnare-contracte`. The server signs with pyHanko
(`backend/signing/pdfsign.py`, run with `execFile`), always incrementally, so earlier signatures stay valid.

| Method | Route | Description |
|---|---|---|
| GET | `/api/contracts/registry/:id/sign-requests` | The contract's requests with their state; `404` for a contract the caller cannot see |
| POST | `/api/contracts/registry/:id/sign-requests` | `{ signerName, signerEmail, signerRole, unsigned? }`. Needs a valid company signature on the latest document, or `unsigned: true`. Emails the link and returns it once (`201`). `CONTRACT_SIGNING_CERT_MISSING` before the certificate exists, `CONTRACT_SIGN_LINK_CLOSED` for a contract already marked signed |
| DELETE | `/api/contracts/sign-requests/:id` | Revokes a request; a new revision of the document revokes open requests by itself |
| GET/PUT | `/api/contracts/signing` | Signing settings: whether the certificate exists, and `downloadDays` (1–365, 30 by default) |
| POST | `/api/contracts/signing/certificate` | Generates the company's signing certificate (P-256, self-signed, 5 years) |

Public, no session (`/semnare/:token` in the frontend):

| Method | Route | Limit | Description |
|---|---|---|---|
| GET | `/api/public/sign/:token` | 30/min/IP | Company, title, signer and state; no PDF |
| POST | `/api/public/sign/:token/otp` | 3 per 10 min per link | Emails a 6-digit code, valid 10 minutes |
| POST | `/api/public/sign/:token/verify` | 10/min/IP | `{ code }`. Five wrong codes lock the request; a right one sets a 15-minute cookie bound to the request and returns `{ pageCount, documentSha256 }` |
| GET | `/api/public/sign/:token/pages/:n` | 120/min/IP, cookie | Page `n` as PNG (`pdftoppm`) |
| POST | `/api/public/sign/:token/sign` | 10/min/IP, cookie | `{ signaturePng, consent: true }`. Signs from the latest revision under a row lock; one of two simultaneous calls wins |
| POST | `/api/public/sign/:token/decline` | 10/min/IP, cookie | `{ reason }` |
| POST | `/api/public/sign/:token/upload-qes` | 5/min/IP, cookie | Multipart PDF signed with a qualified certificate; must start with our revision's bytes and add only a signature and form filling |
| GET | `/api/public/sign/:token/download` | 10/min/IP | Before signing (cookie): the revision to sign. After: the signed PDF, until `download_until` |

Each `POST .../documents` creates a new row in `contract_documents`: the full history is kept
and no file on disk is overwritten. The UI warns when the latest document of that type is
already signed, but does not block generating a new one.

## Reconciliation

| Method | Route | Description |
|---|---|---|
| GET | `/api/reconciliation/providers` | Bank providers in the registry |
| GET/POST | `/api/reconciliation/accounts` | Bank accounts (`apiKey` is write-only, encrypted); PATCH/DELETE on `/:id` |
| POST | `/api/reconciliation/accounts/:id/sync` | Manual transaction sync and auto-match |
| POST | `/api/reconciliation/accounts/:id/generate-certificate` | Generates a self-signed certificate (RSA 2048) for the account → `{ certificatePem }`. The private key is encrypted in the database and never returned |
| GET | `/api/reconciliation/accounts/:id/authorize-url` | The Revolut OAuth consent URL → `{ url }`. 400 if `client_id` or the certificate is missing |
| POST | `/api/reconciliation/accounts/:id/exchange-code` | `{ code }` → exchanges the consent code for tokens (JWT client assertion, encrypted in the database). 502 if Revolut refuses |
| GET | `/api/reconciliation/transactions` | Filters: `accountId`, `unmatchedOnly`, `direction`, `limit` |
| GET | `/api/reconciliation/open-invoices` | Unpaid invoices, for the manual match dropdown |
| POST | `/api/reconciliation/transactions/:id/match` | `{ financialRecordId }`. Manual match; marks the payment |
| DELETE | `/api/reconciliation/transactions/:id/match` | Unmatch; the invoice goes back to unpaid |

The account object also has `authStatus` (`unconfigured`/`active`/`needs_reauth`),
`tokenExpiresAt`, `lastRefreshedAt`, `clientId` and `certificatePem` (the public key, safe to
show). The secrets (`privateKeyEnc`, `accessTokenEnc`, `refreshTokenEnc`, `apiKeyEnc`) never
appear in an answer.

## Email

Source of truth: `backend/src/modules/email/routes.ts` (templates, send, bulk send, sends) and
`inbound-routes.ts` (webhooks and threads).

**Mailboxes per person.** A person sees only the threads with a message received on one of
their mailboxes or sent from it (`user_mailboxes`; the admin has all of them). A thread from
another mailbox asked for by id → `404`. Sending (compose, reply, forward, bulk, sequences,
drafts, assistant) accepts only the person's identities, otherwise `403 MAILBOX_FORBIDDEN`.
Read/unread is per person (`email_thread_reads`), drafts belong to their author, and on outgoing
messages `sentByUserId` says who sent from a shared mailbox. A reply sends `lastSeenMessageId`;
if someone else replied in the meantime → `409 THREAD_REPLIED_MEANWHILE { by, at }`. The
signature is per identity (`email.signature.<identityKey>`), falling back to the company one.

| Method | Route | Description |
|---|---|---|
| GET | `/api/email/templates` | The templates |
| POST | `/api/email/templates` | `{ name, subject, body }`. `body` is HTML and may use the placeholder `{{nume}}`, replaced when sending |
| PATCH | `/api/email/templates/:id` | Partial update |
| DELETE | `/api/email/templates/:id` | Soft delete |
| POST | `/api/email/send` | `{ to, cc?, subject, body, from?, templateId?, attachments?, draftId? }`, one message. `to` is an address or an array (10 at most), `cc` an array (10 at most); the `outreach` identity takes a single recipient. `body` is HTML; the plain text is derived from it. `draftId` is the autosaved draft the send comes from: it is kept until the email has left, so Undo can reopen it. The message does not go out at once: `202 { sendId, sendAfter }`, with `sendAfter` 5 seconds ahead (see "Delayed send" below). 400 if `templateId` does not exist; `409 RECIPIENT_UNSUBSCRIBED { address }`; `429 OUTREACH_CAP_REACHED { limit }`. Needs `email.trimitere` |
| DELETE | `/api/email/sends/:id/scheduled` | Undo, inside the window and only by the author → `200 { draftId }`, the message is back in a draft. `404` for an unknown send or someone else's; `409 SEND_ALREADY_DISPATCHED` once the email left. Needs `email.trimitere` |
| GET | `/api/email/sends/:id/status` | Own sends only → `{ status, errorCode, threadId, draftId }`. `status` is `scheduled`, `sending`, `sent`, `cancelled` or `failed`; `threadId` is set once the message landed on a thread. `404` otherwise. Needs `email.trimitere` |
| POST | `/api/email/bulk-send` | `{ templateId, recipients: [{ email, nume? }] }` (50 at most) → `{ sent, skipped, suppressed, failed, results }`. `skipped` is the automatic dedup on `(recipient, templateId)`. `suppressed` are addresses in `email_suppressions` (unsubscribed), skipped without sending. An unsubscribe link is appended; messages go out one by one with a delay |
| GET | `/api/email/sends` | Send history. Query: `templateId?`, `recipient?`, `batchId?`, `source?`, `engagement?` (`opened`, `clicked`, `engaged`, `unengaged`, `unsubscribed`), `status?` (`delivered`, `bounced`, `complained`, `failed`), `period?`, `limit` (default 200, max 500). Undone sends are left out. The same filters apply to `/sends/report` and `/sends/export`. A failed row has `errorCode` (`EMAIL_SEND_RATE_LIMITED`, `EMAIL_SEND_AUTH_FAILED`, `EMAIL_RECIPIENT_REJECTED`, `EMAIL_SEND_TIMEOUT` or `EMAIL_SEND_FAILED`), never the raw text; the CSV has it in `cod_eroare` |
| GET | `/api/email/recipients/check` | `?addresses=a@x.ro,b@y.ro` (20 at most) → `{ unsubscribed: string[] }`, so a recipient chip can turn red before Send; the send gate still decides. Needs `email.trimitere` |
| GET | `/api/email/send-quota` | Usage against the daily and monthly limits of the Resend plan |
| GET/POST | `/api/email/unsubscribe/:token` | **No session.** The link in the footer of a bulk send, and the one-click POST of RFC 8058. A stateless token (HMAC-SHA256 over the address, `EMAIL_UNSUBSCRIBE_SECRET`). 400 if the secret is not configured or the signature fails. On success: an idempotent upsert into `email_suppressions`, and the matching prospect, if any, gets `status: 'dezabonat'` |
| POST | `/api/email/images` | Uploads a picture for the rich-text editor: multipart, 5 MB at most, PNG/JPEG/GIF/WEBP only → `{ url: '/api/email-images/<uuid>.<ext>' }`. The URL is for previews; when the message is really sent, `<img src>` is rewritten to `cid:` with a MIME attachment, because mail clients hide images loaded from an external URL |
| GET | `/api/email-images/:filename` | **No session.** Serves the picture above for previews. `filename` is validated strictly (a UUID and an extension from a fixed list). Cached for a year: the generated name is never reused |
| GET | `/api/email/recent-addresses` | Autocomplete for "Către" in compose: distinct addresses from `email_messages`, most recently used first |
| GET | `/api/email/threads` | `{ items, total }`, by `lastMessageAt` descending by default. Query: `folder?`, `labelId?`, `toAddress?`, `q?`, `isStarred?`, `hasAttachment?`, `snoozed?`, `from?` (sender, 200 characters at most), `unread?` (`true`/`false`), `after?` and `before?` (ISO datetimes), `sort?` (`date_desc`, `date_asc`, `subject_asc`), `limit` (default 50, max 200), `offset`. Each item adds `snippet` (the latest message's text, whitespace collapsed, 140 characters at most) and `attachments: [{ id, filename, contentType }]` (3 at most; `attachmentNames` stays for older clients) |
| GET | `/api/email/search/suggest` | Query: `q` (2-120 characters) → `{ addresses: string[], threads: [{ id, subject, fromAddress, lastMessageAt }] }`, 5 of each at most. Matching ignores diacritics; the threads come only from the person's mailboxes. Needs `email.view` |
| GET | `/api/email/threads/:id` | `{ thread, messages }`. `bodyHtml` is raw, unsanitized HTML; it is sanitized in the browser (DOMPurify) when rendered, never on the server |
| POST | `/api/email/threads/:id/reply` | `{ body, to?, cc?, replyAll?, lastSeenMessageId?, attachments?, draftId? }` → a reply in the thread, through Resend, with `In-Reply-To`/`References` set from the message replied to. Without `to` it goes to the last sender; `replyAll` adds the other participants as Cc. Delayed like `/send`: `202 { sendId, sendAfter }`. `409 RECIPIENT_UNSUBSCRIBED`, `409 THREAD_REPLIED_MEANWHILE`, `429 OUTREACH_CAP_REACHED`, `403 MAILBOX_FORBIDDEN`. Needs `email.trimitere` |
| POST | `/api/email/messages/:id/forward` | `{ to, cc?, extraBody?, includeOriginalAttachments, attachments?, draftId? }`. `to` is an address or an array (10 at most). `extraBody` is HTML; the quote of the original is built separately. Delayed like `/send`: `202 { sendId, sendAfter }`, with the same `409` / `429` refusals. Needs `email.trimitere` |
| GET | `/api/email/messages/:id/attachments.zip` | All the attachments of a message the person can see, as `application/zip`. `404` for an unknown or hidden message; `413 ZIP_TOO_LARGE { limitMb }` over 100 MB. Needs `email.view` |
| GET | `/api/email/attachments/:id/download` | An attachment of a message the person can see. Images, PDFs and plain text open inline; everything else is a download served as `application/octet-stream`, since the sender chose the type |
| GET | `/api/email/settings/logo` | **No session.** The current logo, used in the `<img>` of the signature |
| POST | `/api/webhooks/resend-inbound` | **No session.** Delivery status events from Resend. The **Svix** signature (headers `svix-id`, `svix-timestamp`, `svix-signature`, secret `RESEND_WEBHOOK_SECRET`) is verified on the raw body: 503 if the secret is not configured, 401 if the signature fails. A malformed payload or an unknown event → 200, so Resend does not retry forever |
| POST | `/api/webhooks/cloudflare-inbound` | **No session.** Received mail, posted by the Worker in `infra/cloudflare-email-worker/` with the header `X-Cloudflare-Email-Token`. The payload holds the whole message: `html`, `text`, attachments with `contentId` and `disposition` |

Sending works whether or not receiving is set up.

### Drafts

Source: `drafts-routes.ts`, `drafts-schema.ts`. Drafts belong to their author and are autosaved by the compose window. All routes need `email.trimitere`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/email/drafts` | Own drafts. Query: `threadId?`, to get the draft of a reply under one thread |
| GET | `/api/email/drafts/:id` | One draft; `404` if it is not the person's |
| POST | `/api/email/drafts` | `{ fromKey?, to?, cc?, subject?, body?, templateId?, attachments?, mode?, threadId?, sourceMessageId? }` → `201`. `mode` is `new` (default), `reply`, `reply_all` or `forward`; replies need `threadId` and forwards need `sourceMessageId`, else 400. `to` and `cc` are comma-separated strings. An attachment given as `storagePath` is accepted only if it is already on the draft or belongs to the source message |
| PATCH | `/api/email/drafts/:id` | Partial update, same fields, plus `expectedUpdatedAt?` (ISO). If the draft changed since then, `409 DRAFT_CHANGED { updatedAt }`, so a second tab does not overwrite the first |
| DELETE | `/api/email/drafts/:id` | Deletes the draft |
| POST | `/api/email/drafts/:id/send` | `{ lastSeenMessageId? }` (the body may be omitted). Delayed like `/send`: `202 { sendId, sendAfter }`; the same `409` / `429` refusals as the other send routes |

### Delayed send and the send gate

Compose, reply, forward and draft sends are written as a `scheduled` row in `email_sends` and leave
5 seconds later (`sendAfter`). An in-process timer sends them; `jobs/email-scheduled-sends.ts`
(every minute) catches what the timer missed after a restart, and a row stuck in `sending` for more
than 5 minutes is picked up again with the same `Idempotency-Key`. The claim is an atomic
`UPDATE ... WHERE status = 'scheduled'`, so a send goes out once. A failed send puts the message
back in a draft.

Every send passes `send-guard.ts` right before it reaches Resend: compose, reply, forward, draft,
bulk, sequences and the assistant. An address in `email_suppressions` is refused with
`409 RECIPIENT_UNSUBSCRIBED { address }`, and the `outreach` identity checks the daily cap, the
person's own one included (`429 OUTREACH_CAP_REACHED { limit }`). `email_messages` has no Cc column,
so a thread shows only "To"; the Cc does go out through Resend.

### My settings

Source: `me-routes.ts`, `me-schema.ts`. Everything under `/api/email/me` needs `email.setari_proprii`
and works on the person's own data only. Unsubscribes and the blocklist are the company's, so they
are read-only here.

| Method | Route | Description |
|---|---|---|
| GET | `/api/email/me/settings` | `{ mailboxes: [{ key, label, fromAddress, companySignature }], signatures, outreachDailyCap, companyOutreachCap }`. `signatures` is keyed by mailbox key; `outreachDailyCap` is `null` when the person has none of their own |
| PATCH | `/api/email/me/settings` | `{ signatures?: { [mailboxKey]: html }, outreachDailyCap?: number \| null }` (0-1000). An empty signature clears the person's one, so the mailbox's applies again; the HTML is stripped of active content on the server. `400 CAP_ABOVE_COMPANY { limit }` over the company's cap; `400 MAILBOX_NOT_MINE { identityKey }` for a mailbox the person does not have |
| GET/POST | `/api/email/me/labels` | The person's own labels; POST `201`. `409 LABEL_NAME_TAKEN` |
| PATCH/DELETE | `/api/email/me/labels/:id` | `404` for a label that is not theirs; `409 LABEL_NAME_TAKEN` on rename |
| GET/POST | `/api/email/me/rules` | The person's own rules; POST `201`. `400 RULE_LABEL_NOT_ALLOWED` for a label the person cannot use |
| PATCH/DELETE | `/api/email/me/rules/:id` | `404` for a rule that is not theirs. A rule applies only on mailboxes that belong to the person alone, since the label and the folder are set on the message and a shared mailbox would move it for colleagues too |
| GET | `/api/email/me/suppressions` | The company's unsubscribes, read-only |
| GET | `/api/email/me/blocklist` | The company's blocklist, read-only |

### Outreach sequences (automatic drip)

Source: `sequences-routes.ts`, `sequences-service.ts`, `sequences-schema.ts`, and the cron
`jobs/email-sequence-runner.ts` (hourly; it only sends inside the configured window, by default
10:00 Europe/Bucharest on weekdays, editable in Email settings as `outreachSendHour` and
`outreachSendWeekdaysOnly`).

| Method | Route | Description |
|---|---|---|
| GET | `/api/email/sequences` | The sequences with their steps (`steps: [{ kind, templateId, variantBTemplateId, taskTitle, taskDescription, delayDays, stepOrder }]`) and `paused` |
| POST | `/api/email/sequences` | `{ name, fromIdentity, stopOnMeeting?, stopOnWonLost?, steps: [...] }`. `fromIdentity` is the key of a sending identity; `stepOrder` comes from the position in the array. A step has a `kind`: `email` (default, needs `templateId`; `variantBTemplateId` makes it an A/B step) or `call`, `task`, `linkedin_connect`, `linkedin_message`, `linkedin_view`, `linkedin_engage` (need `taskTitle`, `{{firma}}` and `{{nume}}` allowed) |
| PATCH | `/api/email/sequences/:id` | Partial update. `steps`, if sent, **replaces** the whole list. `active`, `stopOnMeeting`, `stopOnWonLost`; `paused: false` resumes a sequence paused by the bounce guard (only resuming is a person's call) |
| DELETE | `/api/email/sequences/:id` | Soft delete |
| GET | `/api/email/sequences/:id/enrollments` | The enrollments (status, currentStep, nextSendAt) |
| GET | `/api/email/sequences/:id/stats` | Sends, opens, replies and bounces per step and per A/B variant |
| GET | `/api/email/sequences/:id/diagnostics` | Why the sequence is quiet or paused: the bounce rate over the last sends against the threshold, the state per step, enrollments waiting on a task. Under the same feature as the sequences (`email.bulk`) |
| POST | `/api/email/sequences/:id/enroll` | `{ recipients?: [{ email, nume?, prospectId? }], listId?, prospectIds? }` (at least one; 2000 at most; it only writes rows, nothing is sent in the request) → `{ enrolled, alreadyEnrolled: string[] }`. `listId` and `prospectIds` count only the prospects the person can see. Idempotent on `(sequence_id, recipient_email)`. An address that bounced or unsubscribed is not enrolled |
| PATCH | `/api/email/sequences/:id/enrollments/:enrollmentId` | `{ status: 'unsubscribed' \| 'active' \| 'replied' }`, the manual transitions. `completed` and `failed` belong to the cron |

**Multichannel runner.** A step that is not an email creates a task on the prospect and parks the
enrollment (`waiting_task_id`) until the task is done or 7 days pass. The runner re-checks the
address before each email. An enrollment of a prospect without an email can hold non-email steps
only; it never sends. The A/B variant is picked by a deterministic hash of the enrollment, so a
recipient always gets the same one. An enrollment stops on a reply, and, if set on the sequence,
when the prospect gets a meeting in the calendar (`stopOnMeeting`) or reaches a won or lost stage
(`stopOnWonLost`).

**Pause on bounce.** A bounce marks the contact point `bounced` and stops that address's
enrollments; it is not an unsubscribe. When the share of bounces over the last sends of a sequence
goes above the threshold (and at least the minimum number of sends), the sequence sets
`paused = true` and the runner skips it. `diagnostics` shows the numbers.

**Warm-up cap** (`getOutreachCapStatus`): on the `outreach` identity only, checked once per
batch or cron run. It is a manual cap, editable in Email settings (`outreachDailyCap`, default
50). When it is reached, a sequence send is postponed (`next_send_at` unchanged) and a bulk send
stops with a clear message (`capBlockedRecipients` in the answer); nothing is sent partially
without saying so.

**Stop on reply.** When any message is received, every active enrollment of the sender's
address is set to `status='replied'`. For a company domain the match is on the whole domain;
for public webmail domains it is on the exact address.

## Archive

File contents live on Cloudflare R2 (`shared/lib/r2.ts`); the database keeps metadata only.

**A space per person.** Each person has a root folder of their own, created on first use.
Access is held on the folder and inherited down the tree: the owner edits, a share gives `view`
or `edit`, and `arhiva.administrare` sees every space. The effective level is computed in one
place, `modules/archive/access.ts` (a recursive CTE on `parent_id`). A folder or file from
another space → `404`. Only the folder's owner and the admin can share it. The jobs (monthly
subfolders, the financial archive, the quarterly package) write into the platform admin's space
(`systemArchiveRoot`). Features: `arhiva.view` to read, `arhiva.editare` to write,
`arhiva.administrare` to assign.

| Method | Route | Description |
|---|---|---|
| GET | `/api/archive/spaces` | `{ own: { id, name }, shared: [...], spaces: [...] \| null }`. `shared` are the folders received through a share (the top ones only); `spaces` are everyone's roots, only with `arhiva.administrare`. Entries: `{ id, name, kind, level, ownerUserId, ownerName }` |
| POST | `/api/archive/folders` | `{ name, parentId? }`. Without `parentId`, in the person's space. Needs `edit` on the parent |
| GET | `/api/archive/folders` | Query: `parentId?` (missing = the root of the person's space), `sort?` (`recent`/`oldest`/`name`) → `[{ id, name, parentId, ownerUserId, color, starred, updatedAt, fileCount, subfolderCount, itemCount, autoMonthlySubfolders, level, canShare }]`. `updatedAt` is the newest direct file's change, or the folder's creation when it has none. Not paginated |
| GET | `/api/archive/folders/:id/path` | `{ path: [{ id, name }], level, canShare, ownerUserId, ownerName }`. The path starts at the topmost folder the person can access, so a shared folder does not show its ancestors |
| PATCH | `/api/archive/folders/:id` | `{ name?, parentId?, autoMonthlySubfolders?, color? }` (`color` 1-8 or `null`). 409 on a cycle in the tree. Moving also needs `edit` on the destination. Answers with `previousName` and `previousParentId`, which is what the client needs to undo a rename or a move |
| DELETE | `/api/archive/folders/:id` | Moves the folder and everything under it to the Trash (see below), whether or not it is empty. Needs `edit` on the parent folder. → `{ batchId, itemCount, totalBytes }` |
| GET | `/api/archive/folders/:id/download` | A zip of the whole subtree |
| GET | `/api/archive/folders/:id/shares` | `[{ id, userId, level, displayName, email }]`. Owner or admin |
| POST | `/api/archive/folders/:id/shares` | `{ userId, level: 'view'\|'edit' }`, adds or changes the level. Audited |
| DELETE | `/api/archive/folders/:id/shares/:userId` | Removes the access. Audited |
| POST | `/api/archive/folders/:id/assign` | `{ ownerUserId }`, moves the whole subtree to another person. `arhiva.administrare` |
| POST | `/api/archive/spaces/:ownerUserId/assign` | `{ toUserId }` → `{ moved }`, all of a person's folders in one call. `arhiva.administrare` |
| GET | `/api/archive/storage-usage` | `arhiva.spatiu`. What takes up the storage: `{ limitBytes, usedBytes, uncounted, bySource: [{ source: 'arhiva'\|'note_vocale'\|'mesaje', bytes, files }], byPerson: [{ userId, name, bytes, bySource }], topFolders }` (the ten largest folders). A person is the space owner for Archive files, the uploader for message attachments and the author for voice notes; `userId: null` = nobody. Files in the Trash count until it is emptied. The quarterly package has no size in the database and is listed in `uncounted` |
| POST | `/api/archive/files` | `multipart/form-data`, with `folderId`/`tags` before `file`. Without `folderId`, the root of the person's space. 200 MB at most |
| GET | `/api/archive/files` | Query: `folderId?` (missing = the root of the person's space), `q?` (name, no diacritics), `tags?` (all of them), `type?` (`pdf`/`image`/`document`/`spreadsheet`/`archive`/`other`), `modifiedAfter?`, `sort?` (`recent`/`oldest`/`name`), `page?`, `pageSize?` (10, 25 or 50; default 50) → `{ items, total, page, pageSize }`. Items carry `previewUrl` |
| GET | `/api/archive/search` | Query: `q`, `tags?`, `type?`, `modifiedAfter?` → up to 50 results from everything the person can see, folders and files, each with `kind` (`folder`/`file`) and `folderPath`. No diacritics; `%`, `_` and `\` in `q` are literal. With a `tags`, `type` or `modifiedAfter` filter only files come back |
| GET | `/api/archive/files/:id/download-url` | `{ url, expiresAt }`, a presigned R2 URL valid 15 minutes. For navigation, not for `fetch()` (R2 does not apply CORS to presigned URLs) |
| GET | `/api/archive/files/:id/download` | Same-origin streaming through the backend, for code that has to read the bytes in JS |
| PATCH | `/api/archive/files/:id` | `{ name?, folderId?, tags? }`. Answers with `previousName` and `previousFolderId` for undo |
| DELETE | `/api/archive/files/:id` | Moves the file to the Trash; there is no `permanent` flag any more, a permanent delete happens only from the Trash. Needs `edit` on the folder. → `{ batchId, itemCount, totalBytes }` |
| GET | `/api/archive/files/:id/details`, `/api/archive/folders/:id/details` | `{ id, name, …, path: [{ id, name }], owner, createdBy, updatedBy, starred, access: [{ userId, name, level, inherited, inheritedFrom: { id, name } \| null }] }`. `access` is one row per person, from the shares on the item's folder and its ancestors. The name of an ancestor the reader cannot open is left out (`inheritedFrom: null`) |
| GET | `/api/archive/recent` | The last 20 files changed, from folders the person can see |
| GET | `/api/archive/stars` | `{ folders, files }` the person starred and can still see |
| PUT/DELETE | `/api/archive/stars/:type/:id` | `type` is `file` or `folder`. Idempotent; the item has to be visible, else 404 → `{ starred }`. Stars are per person |
| GET | `/api/archive/trash` | One entry per deletion (a batch): `{ id, rootType, rootId, rootName, mimeType, parentId, parentName, itemCount, totalBytes, deletedBy: { id, name }, deletedAt, purgeAfter }`. Visible to the owner of the space it was deleted from and to anyone who still has `edit` on the folder it was deleted from |
| POST | `/api/archive/trash/:batchId/restore` | Puts the batch back where it was. If that folder is itself in the Trash, it goes to the root of the same space; a live item with the same name gets a "(restored)" suffix → `{ restoredTo: { id, name }, name }` |
| DELETE | `/api/archive/trash/:batchId` | Deletes the batch for good. The rows and the R2 objects (with thumbnails) are removed right after the response → `{ itemCount, totalBytes }` |
| POST | `/api/archive/bulk/move` | `{ items: [{ type, id }] (1-500), targetFolderId }` → `{ moved, previous: [{ type, id, folderId }] }`. All or nothing: one item without `edit` → 404 with its `itemId` and nothing moves. Between spaces is refused |
| POST | `/api/archive/bulk/delete` | `{ items }` → `{ batches: [{ batchId, itemCount, totalBytes }] }`, one batch per item |
| POST | `/api/archive/bulk/put-back` | `{ previous }` (the `previous` of a `bulk/move`) → same shape as `bulk/move`. Undoes a move |
| GET | `/api/archive/storage` | `{ usedBytes, limitBytes, totalUsedBytes }`, the space the person uses; `totalUsedBytes` only with `arhiva.administrare`, otherwise `null` |

**Trash.** A delete is a soft delete: the item (a folder with its whole subtree) gets a `deleted_batch_id` and a row in `archive_trash_batches` with `purge_after` 30 days ahead. The rows stay in the database and the objects stay in R2 until the batch is purged, by the nightly `jobs/trash-purge.ts` or by `DELETE /api/archive/trash/:batchId`. Features: `arhiva.view` to list, `arhiva.editare` to restore and purge.

**Storage limit.** Uploads count every file row, deleted ones included, because their objects are still in R2. Over the limit, `POST /api/archive/files` answers `413` with `code: 'STORAGE_FULL'`, `usedBytes` and `limitBytes`. A file over the size cap answers `413` without that code.

## Calendar

One table (`calendar_events`) for single and recurring events (RRULE, expanded on the server
over the window asked for, on the company's wall clock so a 10:00 meeting stays at 10:00 across
daylight saving). One occurrence can be moved or cancelled on its own (`calendar_event_exceptions`).

**A calendar per person.** Each event has an owner. A share is given on the person's whole
calendar (`view` / `edit`), only by the owner or the admin. A common event (one with attendees)
shows up for each attendee; only someone with `calendar.comune` creates or changes it.
`calendar.administrare` sees every calendar. An event from another calendar asked for by id →
`404`; visible but not writable → `403 EVENT_READ_ONLY`. Public bookings always go into the
platform admin's calendar, and free slots are computed from it alone.

| Method | Route | Description |
|---|---|---|
| GET | `/api/calendar/calendars` | `{ mine: [{ userId, name, level, owner }], given: [...], members: [...] }`, the layers in the UI and the share dialog |
| POST | `/api/calendar/events` | `{ title, startAt, endAt, description?, location?, allDay?, recurrenceRule?, recurrenceEndAt?, color?, reminders?, reminderMinutesBefore?, attendeeUserIds?, calendarOwnerUserId? }`. `reminders` is a list of 0-5 values, minutes before, 0..40320; `reminderMinutesBefore` (legacy) is still accepted. `attendeeUserIds` needs `calendar.comune` (`403 COMMON_NOT_ALLOWED`). `calendarOwnerUserId` creates in someone else's calendar, with an `edit` share (`403 CALENDAR_READ_ONLY`) |
| GET | `/api/calendar/events` | Query: `from`, `to` → the occurrences the person can see: `{ eventId, occurrenceStart, occurrenceEnd, ownerUserId, ownerName, attendees, isCommon, access: 'owner'\|'edit'\|'view'\|null, source: 'manual'\|'booking', ... }`. Recurring expenses appear with `ownerUserId: null`, and only for people with `facturi.cheltuieli`. A moved occurrence carries its new time and `occurrenceStart` is still the key the series gave it; a cancelled one is left out |
| PATCH | `/api/calendar/events/:id` | Partial update. Query: `scope=occurrence\|following\|all`, `occurrence=<ISO key>` (the occurrence's `occurrenceKey`: where the series put it, even after a move). Both are required on a recurring event, else `400 SCOPE_REQUIRED`. `occurrence` changes or moves one occurrence, `following` splits the series from that occurrence on, `all` changes the whole series (moving it to another weekday rotates `BYDAY`). `attendeeUserIds` needs `calendar.comune` |
| DELETE | `/api/calendar/events/:id` | Same `scope` and `occurrence` query. `occurrence` cancels one occurrence, `following` ends the series before it, `all` soft-deletes the series. A single event takes no query |
| POST | `/api/calendar/events/:id/duplicate` | `{ occurrence? }` (ISO key). Copies the event, or one occurrence of a series as a single event, into the same calendar, or into your own when that calendar is view only. Attendees are copied only with `calendar.comune` |
| GET | `/api/calendar/events/search` | Query: `q` (2-120 characters, ignores diacritics). The events the person can see that match, each with its next occurrence |
| POST | `/api/calendar/events/revert/:token` | Undoes the write that returned the token. Valid 60 seconds, only for its author (`404` for anyone else or after that) |
| POST | `/api/calendar/shares` | `{ ownerUserId, userId, level }` → the shares given. Owner or admin (`403 SHARE_NOT_ALLOWED`). Audited |
| DELETE | `/api/calendar/shares/:ownerUserId/:userId` | Removes the access. Audited |

Every write (`POST`, `PATCH`, `DELETE`, `duplicate`) answers with a `revertToken` next to the result. An event's reminders reach the owner and, for a common event, each attendee; each reminder fires once per occurrence.

## Notes

Each note belongs to the person who wrote it (`owner_user_id`), and every route filters on it: someone else's note, by id or inside `bulk` or `versions`, is a 404. Feature: `notite.view`.

A note is `{ id, title, body, bodyFormat, bodyJson, pinned, color, labels, archivedAt, deletedAt, createdAt, updatedAt }`. `bodyFormat` is `plain` (old notes, the assistant) or `rich`. `bodyJson` is the editor's document (a tiptap tree); the server keeps `body` as its plain text, recomputed on every save, and search, Ctrl K and message cards read that. A `bodyJson` that is not a document, deeper than 30 levels or larger than 1 MB is `400 INVALID_BODY`; link marks whose address is not `http(s)`, `mailto` or `tel` are dropped on save. `title` is optional; a note with no title and no text is `400 EMPTY_NOTE`. `color` is 1-8 or `null`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/notes` | Query: `view?` (`active` default, `archived`, `trash`), `q?` (title and body, no diacritics), `label?`, `color?`, `pinned?` → an array, no cursor. Pinned first, then by `updated_at` descending; `trash` by deletion time, only the last 30 days |
| GET | `/api/notes/:id` | One note, also one in the Trash (the client opens it read-only) |
| POST | `/api/notes` | `{ title?, body?, bodyJson?, color?, labels?, pinned? }` → 201 |
| PATCH | `/api/notes/:id` | Partial update, same fields, plus `expectedUpdatedAt`. If the note changed since then: `409` with `code: 'NOTE_CHANGED'` and the current note in `data`. A save with `bodyJson` makes the note `rich` and may write a version |
| PATCH | `/api/notes/:id/archive`, `/unarchive` | Sets or clears `archivedAt` |
| DELETE | `/api/notes/:id` | Moves to the Trash (soft delete) |
| POST | `/api/notes/:id/restore` | From the Trash, within 30 days; later it is a 404 |
| DELETE | `/api/notes/trash` | Empties the person's Trash for good |
| POST | `/api/notes/bulk` | `{ ids (1-200), action, value? }`; `action` is `archive`, `unarchive`, `delete`, `restore`, `pin`, `unpin`, `color` (`value` 1-8 or `null`), `addLabel` or `removeLabel` (`value` is the label) → `{ updated }`. All the ids belong to the person or nothing changes |
| GET | `/api/notes/labels` | `[{ name, count }]`, the person's labels |
| PATCH | `/api/notes/labels/:name` | `{ newName }`, renames the label on all the person's notes in one transaction |
| DELETE | `/api/notes/labels/:name` | Removes the label from all the person's notes |
| GET | `/api/notes/:id/versions` | `[{ id, createdAt, title, excerpt }]`, newest first |
| GET | `/api/notes/:id/versions/:vid` | The whole version |
| POST | `/api/notes/:id/versions/:vid/restore` | Makes the version current; the state it replaces is first kept as a version |

**Versions.** A save that changes the content writes the state from before the change as a version, but only when the last version is older than 10 minutes (or there is none). 50 are kept per note. The nightly `jobs/trash-purge.ts` also deletes notes that have been in the Trash for over 30 days, 200 per run; their versions go with them.

## Wishlist

Table `wishlist_items`, with an optional link to `financial_records`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/wishlist` | Query: `category?` (`necesitate`/`placere`), `purchased?` → `{ items, totals }`. `totals` is the SUM of `estimated_price` in RON per category, over the items not bought yet |
| POST | `/api/wishlist` | `{ title, category, priority?, estimatedPrice?, currency?, link? }` |
| PATCH | `/api/wishlist/:id` | Partial update. 404 if missing |
| DELETE | `/api/wishlist/:id` | Soft delete |
| POST | `/api/wishlist/:id/purchase` | `{ addExpense? }`, marks it bought. With `addExpense=true` (always an explicit choice) it also writes a `financial_records` row (`type='expense'`, `direction='in'`) and links it |

## Tenders

Watches open direct acquisitions and public tenders on e-licitatie.ro (SICAP). Tables
`tender_opportunities` (upsert on `source` + `externalId`) and `tender_watch_rules` (CPV prefix
or keyword). They are filled by the cron `jobs/tender-watch-sync.ts` (twice a day), not by a
write route. `modules/tenders/e-licitatie-client.ts` describes the SICAP endpoints, which are
not officially documented, and the traffic limits every request to SICAP goes through.

| Method | Route | Description |
|---|---|---|
| GET | `/api/tenders` | Query: `source?` (`direct_acquisition`/`contract_notice`), `isOpen?`, `isPriority?`, `dismissed?` (`only`; active ones by default), `search?` (title or authority). Sorted by `isPriority` descending, then `deadlineAt` ascending (NULL last) |
| PATCH | `/api/tenders/:id` | `{ dismissed }`, "not interested" or restore; nothing is deleted. 404 if missing |
| GET | `/api/tenders/watch-rules` | All the rules, active and inactive |
| POST | `/api/tenders/watch-rules` | `{ label, cpvPrefix?, keyword?, active?, highPriority? }`. At least one of `cpvPrefix`/`keyword`. With `highPriority=true`, new matches raise a separate `critical` alert |
| PATCH | `/api/tenders/watch-rules/:id` | Partial update. 404 if missing |
| DELETE | `/api/tenders/watch-rules/:id` | Soft delete |

## Plan

A game plan with two independent tracks (`personal`/`firma`, table `plan_goals`): ordered steps
that unlock in sequence. The unlocking is informative only: the status is computed on read and
any step can be ticked at any time. An optional `mrr_ron` threshold compares against the current
MRR and only shows progress; ticking stays manual. The plan belongs to each person
(`owner_user_id`), under `notite.view`.

Each goal has a `tier` (1-4, a visual grouping; the tier labels are in the frontend, not in the
data) and an optional `monthlyCostRon`. Ordering, and so unlocking, is on `(tier, position)`: a
step in tier N+1 becomes `available` only after the last step of tier N. `position` is scoped
to `(scope, tier)`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/plan` | `{ personal: PlanGoal[], firma: PlanGoal[], mrrRon: number }`. `status` is `locked`/`available`/`completed` |
| POST | `/api/plan` | `{ scope, tier? (1-4, default 1), title, note?, thresholdType?, thresholdValue?, monthlyCostRon? }`. `thresholdValue` is required when `thresholdType='mrr_ron'`. `position` is the last of `(scope, tier)` plus one |
| PATCH | `/api/plan/:id` | Partial update. Switching to `thresholdType='manual'` clears `thresholdValue`; switching to `mrr_ron` without a `thresholdValue` → 400. 404 if missing |
| DELETE | `/api/plan/:id` | Soft delete |
| PATCH | `/api/plan/:id/complete` | `{ completed }`, sets or clears `completedAt` |
| PATCH | `/api/plan/:id/move` | `{ tier (1-4), position (1-based) }`. Moves the goal to that place in that tier, which may be its own, and renumbers both tiers in one transaction. Only the person's own goal, else 404 |
| POST | `/api/plan/reorder` | `{ scope, tier, orderedIds }`, rewrites the positions of one `(scope, tier)` in a transaction. `orderedIds` has to match the existing goals of that tier exactly, otherwise 400 |

## Alerts

A threshold engine over `platform_metrics`, run hourly (`jobs/metric-alerts.ts`). The
`accounting.*` namespace is reserved for `jobs/accounting-alerts.ts` (event-based, daily).
`GET /api/alerts` shows both.

| Method | Route | Description |
|---|---|---|
| GET | `/api/alert-rules` | The rules, including the `accounting.*` ones created by the accounting job (their condition and threshold are placeholders) |
| POST | `/api/alert-rules` | `{ name, metricKey, condition, threshold, windowHours?, severity?, platformId?, enabled? }`. `metricKey` cannot start with `accounting.` |
| PATCH | `/api/alert-rules/:id` | Partial update, without `metricKey` (fixed after creation). 404 if missing |
| DELETE | `/api/alert-rules/:id` | Soft delete |
| POST | `/api/alert-rules/:id/test` | Dry run: evaluates the rule now, `{ value, triggered }`, and inserts no alert |
| GET | `/api/alerts` | Query: `status?` (`active`\|`acknowledged`\|`all`) |
| GET | `/api/alerts/active-count` | `{ count }`, for the badge in the sidebar |
| PATCH | `/api/alerts/:id/ack` | Acknowledges the alert |
| PATCH | `/api/alerts/:id/snooze` | `{ days }`, 90 at most |
| POST | `/api/alerts/ack-bulk` | `{ ruleId? }`, acknowledges all active alerts, or only those of one rule → `{ acked }` |
| GET | `/api/alert-rules/:id/sparkline` | The raw series of the rule's metric over its window (the last 120 samples) |

Three more sources create their rules on demand (`shared/lib/alerting.ts`, deduplicated on the
active rule):

- `jobs/platform-ops-alerts.ts` (every 5 minutes): a red signal from a platform's ops signals →
  `platform_ops.<platformId>.<signalKey>`; a platform that cannot be fetched →
  `platform_ops.<platformId>.unreachable`.
- `jobs/uptime-monitor.ts` (every 5 minutes): site down → `platform_uptime.<platformId>.site`;
  backend or database degraded (`connector.checkHealth()`) →
  `platform_uptime.<platformId>.backend`.
- `POST /api/webhooks/sentry`, below.

### Sentry webhook

**No session.** HMAC-SHA256 over the raw body, header `Sentry-Hook-Signature`, secret
`SENTRY_WEBHOOK_SECRET`: 503 if the secret is not configured, 400 if the header is missing, 401
if the signature fails. The payload is read best-effort in the two shapes Sentry can send
(Internal Integration `data.issue.*`, Issue Alert webhook `data.event.*`). It was not validated
against a live Sentry: if the alerts look thin, check the server log (the raw payload is logged
on every delivery, cut at 2000 characters) and adjust
`modules/webhooks/sentry-service.ts::extractIssue`. Deduplicated on `sentry.<issue id>`, or on
a hash of title and culprit when there is no stable id.

Setup on the Sentry side:

1. Settings → Developer Settings → New Internal Integration.
2. Webhooks → enable, URL: `https://<your domain>/api/webhooks/sentry`.
3. Subscribe to the "Issue" event.
4. Save, and copy the generated **Client Secret** into `SENTRY_WEBHOOK_SECRET`.

| Method | Route | Description |
|---|---|---|
| POST | `/api/webhooks/sentry` | Body: the Sentry issue payload, signed. Always answers 200 once the signature is valid |

## Reports

All P&L aggregation reuses `shared/lib/financial-aggregation.ts`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/reports/mrr-trend` | Query: `from`, `to` → `{ clientsByMonth, currentMrr }`: the monthly client counts (the last value of each month) and the current MRR, computed live from `billing_clients` |
| GET | `/api/reports/period-comparison` | Query: `fromA`, `toA`, `fromB`, `toB` → `{ periodA, periodB }`, each `{ revenue, expense, net }` in RON |
| GET | `/api/reports/period-comparison/csv` | Same params, as CSV |
| GET | `/api/reports/expense-breakdown-trend` | Query: `from`, `to` → expenses per category and month |
| GET | `/api/reports/monthly-snapshot` | Query: `month` (`YYYY-MM`) → revenue, expense, net, MRR, top 5 expense categories, alerts raised, sync success rate |
| POST | `/api/reports/monthly-snapshot/pdf` | Query: `month` → the PDF, streamed, nothing stored. 503 if Chromium is not available |

## Pricing (price calculator)

Settings per platform (`pricing_configs`, free jsonb validated strictly at the API by
`PricingConfigSchema`). The frontend has a mirror of the calculation
(`modules/pricing/calc.ts`, kept in step by a parity test), used as an offline fallback.

| Method | Route | Description |
|---|---|---|
| GET | `/api/pricing/config` | Query: `platformId` → `PricingConfigRow \| null` |
| PUT | `/api/pricing/config` | `{ platformId, config: PricingConfig }`, upsert (unique on `platformId`) |
| POST | `/api/pricing/calculate` | `{ platformId, flux, opDesktop, opMobil, puncte, documente, siatd, selectedEquipmentIds?, selectedAddonKeys?, selectedBundleKey?, cantare?, onboardingHours?, onboardingMarginPercent? }` → `PricingResult` (`totalMonthly`, `totalAnnual`, `onboardingTotal`, `onboardingHours`, `manualReviewNeeded`, `breakdown[]`). 404 if the platform has no saved config |
| GET/PUT | `/api/pricing/self-serve-toggle` | Kill switch, `{ enabled }`, `true` by default. Off → the self-serve ingest below answers 503 |

**Add-ons and bundles.** `PricingConfig.addons: [{key, label, price}]` is a generic catalog;
`selectedAddonKeys` sums on `key`, so a new add-on needs no new code. `PricingConfig.bundles:
[{key, label, addonKeys, discountPercent, puncteLucru?, operatoriDesktop?, operatoriMobil?,
documente?, onboardingHours?}]` are packages priced at the sum of their add-ons minus
`discountPercent`, combinable with add-ons outside the package (`selectedBundleKey`); add-ons
already in the package are left out of the individual sum, so nothing is charged twice.
`puncteLucru`, `operatoriDesktop`, `operatoriMobil` and `documente` are presets for the UI and
do not enter the formula.

**Setup fee and campaign discount.** The setup fee is hours × `onboardingHourlyRate`, plus
`onboardingMarginPercent` on top of the hours. The hours come from the request
(`onboardingHours`), else the selected package's `onboardingHours`, else
`onboardingDefaultHours`; the margin from `onboardingMarginPercent` in the request, else the
config. `PricingConfig.discountPercent` is a campaign discount on the monthly total and on the
setup fee, not on equipment bought at cost.

**Equipment.** `PricingConfig.equipmentItems` is an array of `{ id, name, purchasePrice,
integrationPrice, monthlyFee }`: purchase and integration are one-time and go into
`onboardingTotal`, `monthlyFee` recurs in `totalMonthly`. Configs saved before a field existed
parse with defaults; no migration is needed.

## VanaGreen integration: self-serve ingest

Called by the VanaGreen signup wizard, not by a browser session. Auth: the header
`X-Ingest-Token`, with a separate secret for the pricing routes and for billing-clients, never
shared with `VANAGREEN_ALERT_INGEST_TOKEN`.

| Method | Route | Description |
|---|---|---|
| POST | `/api/v1/integrations/vanagreen/pricing/calculate` | `{ workPoints, desktopOperators, mobileSeats, documentsPerMonth, siatdPurchasesPerMonth, flavor: 'simple'\|'deee_dba', addons: Array<'treatment'\|'pickup'\|'market_prices'\|'nexus'\|'crm'\|'accounting'\|'signature_pad'\|'id_scanner'\|'analytics'\|'partner_portal'\|'hr'\|'ai_assistant'>, bundle?, cantare?, includeOnboarding }` → `{ totalMonthly, totalAnnual, onboardingTotal, currency: 'RON' }`, with no `{success,data}` wrapper and no breakdown. 503 if the kill switch is off, the platform is not configured, there is no saved config, or the volume needs a manual quote. The caller treats any non-2xx as "price unavailable" |
| GET | `/api/v1/integrations/vanagreen/pricing/bundles` | `[{key, label, addonKeys, discountPercent, …presets, price, onboardingPrice}]`, the current package catalog. `price` (modules after both discounts) and `onboardingPrice` (default hours × rate) are computed on each request. Empty if the platform is not configured |
| POST | `/api/v1/integrations/vanagreen/billing-clients` | `{ vanagreenTenantId, companyName, contactEmail, quotedMonthlyTotal, quotedAnnualTotal, needsBillingInfo: true, autoInvoiceEnabled: false }`, creates a skeleton `billing_client` (tax id and address left empty, to be filled in by hand). Idempotent on `vanagreenTenantId` |

`POST /api/webhooks/vanagreen-alert` (header `X-Ingest-Token`, secret
`VANAGREEN_ALERT_INGEST_TOKEN`) receives an alert when a tenant's e-Factura upload fails for a
reason that is not the tenant's fault. Deduplicated on tenant, invoice and source.

## Push notifications

Web Push (VAPID) and, for the Android app, Firebase Cloud Messaging, behind one wrapper:
`shared/lib/push.ts` (`notifyPush`, fire-and-forget, cleans up expired subscriptions). The same
call fans out to both channels on the same preferences. With `VAPID_*` or
`FIREBASE_SERVICE_ACCOUNT_JSON` empty, that channel is a silent no-op. Triggers: new alerts, new
email, the ANAF status of an invoice, calendar reminders, payment matches, chat messages.

| Method | Route | Description |
|---|---|---|
| GET | `/api/push/vapid-public-key` | `{ publicKey }`. The private key is never returned |
| POST | `/api/push/subscribe` | `{ endpoint, keys: { p256dh, auth }, deviceLabel? }`, upsert on `endpoint` |
| DELETE | `/api/push/subscribe` | `{ endpoint }`, soft delete |
| GET | `/api/push/preferences` | Switches per `eventType` (`alerts`, `email`, `invoiceStatus`, `calendarReminder`, `paymentMatch`), all `true` by default |
| PUT | `/api/push/preferences` | Partial update |
| POST | `/api/push/test` | Sends a test notification to all active subscriptions, ignoring preferences → `{ sent, failed }` |
| POST | `/api/push/device` | `{ token }`, the FCM token of the Android app; upsert on the token |
| DELETE | `/api/push/device` | `{ token }`, removed on logout from the app |

## Prospects (CRM)

Tables `prospects`, `prospect_people`, `prospect_contact_points`, `prospect_notes`,
`prospect_tasks`, `prospect_collaborators`, `prospect_transfer_requests`, `prospect_stage_events`,
`prospect_views`, `prospect_lists`, `prospect_signals` and `prospect_scoring_config` (one row). No
connector: the data is local. Scoring is a set of pure functions (`modules/prospects/scoring.ts`).
The priority (HOT/WARM/NURTURE/SKIP) is derived from `score` on read with the current thresholds,
not stored.

**Who can use what.** Reads under `/api/prospects` need `clienti.view`, writes need
`clienti.prospectare`; the exceptions are noted per section. **Visibility** is applied on every
route by one function (`visibleProspectsWhere`): without `clienti.toti` a person sees their own
prospects, the free ones (no owner) and those where they are a collaborator. An object the person
cannot see answers `404`. **Edit rights** (`canEditProspect`): admin, `clienti.repartizare`, the
owner, or a collaborator with `edit`; a free prospect only after claim. A refusal is `403` with
`{ error: { code: 'PROSPECT_NOT_YOURS' }, ownerName }`.

**Filters.** The list-like routes (`GET /api/prospects`, `count`, `aggregate`, `board`, `forecast`,
`funnel`, `export`, `neighbors`, list-from-search) take the same `f` (a JSON array of
`{ field, op, value }`, an allowlist compiled once in `filters.ts`, never concatenated into SQL)
and `q` (free text, ignores diacritics).

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects` | Query: `f?`, `q?`, `kind?` (`companies` \| `people`), `sort?`, `page?`, `pageSize?` (at most 100). Rows carry `nextTask` and `daysInStage`; the answer has `rows`, `total` and the visible counts |
| GET | `/api/prospects/count` | `{ f, q, kind }` → the number of matches (the live count in "All filters") |
| GET | `/api/prospects/aggregate` | `{ f, q, field: score \| value \| employees \| revenue, fn: count \| sum \| avg \| min \| max }`, computed in SQL (the footer calculations) |
| GET | `/api/prospects/:id` | The sheet: the prospect, owner, collaborators, pending requests, `canEdit` |
| GET | `/api/prospects/:id/neighbors` | Previous and next id in the same `f` / `q` / `sort` (the sheet's arrows) |
| GET | `/api/prospects/:id/timeline` | Per-field changes, stage events, notes, tasks, calls, sent emails and sequence steps, newest first (`cursor`, 50 per page). Received emails are not in it |
| POST | `/api/prospects` | Manual creation: `{ name, cif?, phone?, email?, website?, contactName?, caenCode?, foundingYear?, employeeCount?, revenue?, profit?, debt?, equity?, cash?, receivables?, inventory?, source?, platformId?, address? }`; the score is computed. A CUI that already exists answers `409 PROSPECT_EXISTS` with the existing prospect |
| GET | `/api/prospects/company-lookup` | Query: `cif`. Company data from ANAF through the country pack (`clienti.prospectare`), one request per call, behind the ANAF gate |
| PATCH | `/api/prospects/:id` | Partial update; recomputes the score and writes each changed field to the history. `assignedUserId` is changed through `/transfer`, not here. A move to a lost stage needs `lostReason` (`400 LOST_REASON_REQUIRED`). A stage change writes a `prospect_stage_events` row |
| PATCH | `/api/prospects/bulk` | `{ ids? \| f, q, all?, action: status \| archive \| unarchive, value?, lostReason? }`. Rows the person cannot edit are skipped and counted |
| DELETE | `/api/prospects/:id` | Soft delete |
| POST | `/api/prospects/:id/archive`, `/unarchive` | Hides the prospect from the person's own list |
| POST | `/api/prospects/archive-bulk`, `/unarchive-bulk` | `{ ids }` |
| GET | `/api/prospects/assignees` | The active people a prospect can be assigned to → `[{ id, displayName, email }]` |
| POST | `/api/prospects/:id/promote` | `{ address, city?, county?, cif? }`, creates a `billing_client` from the prospect, links it and sets the status to `aprobat`. If the prospect has a saved offer (`PUT .../offer`), it is applied on the client |
| GET | `/api/prospects/scoring-config` | The weights, criteria, labels and thresholds; creates the default row on first read |
| PUT | `/api/prospects/scoring-config` | Updates the config and recomputes every score in SQL batches → `{ config, recalculated }`. Needs `clienti.repartizare` (`403 SCORING_FORBIDDEN`) |
| POST | `/api/prospects/scoring/preview` | A draft of the config (what is left out is read from the saved one) → the distribution of scores, without saving |
| POST | `/api/prospects/nl-filters` | `{ text }` (1-300 characters) → the filters the phrase means, as chips. Read-only, so it sits under `clienti.view`; it also needs `asistent.view` (`403 ASSISTANT_FORBIDDEN`) and uses the assistant's provider and monthly cap. No personal data is sent |

**Status catalog.** `prospect_statuses` (key, label, a `colorToken` from a fixed palette,
`kind`, sortOrder) is editable. `kind` (`open` \| `won` \| `lost` \| `invalid` \| `bounced`) is set
by the system and is ignored on create and `PATCH`. `PATCH /api/prospects/:id` validates `status`
against the active catalog.

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/statuses` | The catalog, by `sortOrder` |
| POST | `/api/prospects/statuses` | `{ key, label, colorToken }`. 409 if the `key` already exists |
| PATCH | `/api/prospects/statuses/:id` | `{ label?, colorToken? }` |
| DELETE | `/api/prospects/statuses/:id` | Soft delete. 409 if an active prospect still uses the status |
| POST | `/api/prospects/statuses/reorder` | `{ orderedIds }`. 400 if it does not match the active statuses exactly |

### People, contact points and notes

All need edit rights on the prospect (reads: visibility).

| Method | Route | Description |
|---|---|---|
| GET/POST | `/api/prospects/:id/people` | Contact people, each with `contactPoints[]`; create `{ name, role?, isDecisionMaker?, doNotContact?, doNotContactReason?, position? }` |
| PATCH/DELETE | `/api/prospects/:id/people/:personId` | `{ name, role?, isDecisionMaker?, doNotContact?, doNotContactReason?, position? }` |
| POST | `/api/prospects/:id/contact-points` | `{ personId?, kind, value, label?, isPrimary? }` (`kind` is a phone or an email). Phones are stored as E.164 |
| PATCH/DELETE | `/api/prospects/:id/contact-points/:cpId` | `{ personId?, value?, label?, isPrimary?, status?: ok \| invalid }`; `bounced` and `unsubscribed` are set by the system |
| GET/POST | `/api/prospects/:id/notes` | `{ body, pinned?, mentions? }` (`mentions` are user ids; each one is notified) |
| PATCH/DELETE | `/api/prospects/:id/notes/:noteId` | Only the author edits or deletes |
| GET | `/api/prospects/:id/contact-check` | Who has the prospect and who touched it last → `{ ownerName, claimedAt, lastActivityAt, lastActivityKind, lastActivityBy }`. It reads only visible prospects |

### Tasks

Source: `crm-routes.ts`, `crm-service.ts`. A task with a due time also writes an event in the
person's calendar.

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/tasks` | The cross-prospect page. Query: `tab?` (`all` \| `call` \| `email` \| `linkedin` \| `today` \| `overdue`), `scope?` (`mine` \| `team`; `team` is honored only with `clienti.repartizare`), `page?`, `pageSize?` |
| GET | `/api/prospects/tasks/counts` | The numbers per tab (the badge in the menu) |
| POST | `/api/prospects/tasks/:taskId/done` | `{ outcome?, outcomeNote?, contactPointId?, nextTask?: { kind, title, dueAt, priority?, addToCalendar? } }`. For a call `outcome` is `answered` \| `no_answer` \| `voicemail` \| `wrong_number` \| `callback`; `wrong_number` marks `contactPointId` invalid. Emits `task.done` |
| GET/POST | `/api/prospects/:id/tasks` | The prospect's tasks; create `{ kind, title, description?, dueAt, priority?, assigneeUserId?, personId?, addToCalendar? }`. A `meeting` also takes `durationMinutes?` (15-480, default 30), `location?`, `attendeeUserIds?` (colleagues, up to 20; they become attendees of the calendar event and are notified; needs `calendar.comune`, else 403 `CALENDAR_COMUNE_REQUIRED`) and `invitees?` (up to 10 addresses, only email contact points of this prospect and not of a person marked Do not contact, else 400 `INVITEE_NOT_ALLOWED`). Meeting rows also carry `invitees`, `inviteSequence`, `durationMinutes`, `location`, `attendeeUserIds` |
| PATCH/DELETE | `/api/prospects/:id/tasks/:taskId` | Edit or remove. On a meeting with invitees, a change of time or place and a delete raise `inviteSequence`, so the next `.ics` replaces the first one |
| GET | `/api/prospects/:id/tasks/:taskId/invite.ics` | Query: `method` = `request` (a live meeting) \| `cancel` (a removed one), `from?` = the mailbox the invitation goes out from (it becomes the `ORGANIZER`; one that isn't the person's falls back to their own address). → `{ filename, content (base64), uid, sequence }`, ready to attach to `POST /api/email/send`. The prospects module does not send email itself |
| GET/POST | `/api/snippets` | Text snippets (`self`: every person's own, plus the shared ones). `{ name, body, shared? }` |
| PATCH/DELETE | `/api/snippets/:id` | Only the author |

### Voice notes

Source: `voice-notes-routes.ts`, `voice-notes-service.ts`. The audio sits on R2 and counts
against the same storage limit as the Archive. Who hears a note follows the prospect's visibility;
a prospect the person cannot see → `404`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/:id/voice-notes` | `[{ id, taskId, mime, sizeBytes, durationSeconds, caption, createdAt, authorUserId, authorName, canManage }]` |
| POST | `/api/prospects/:id/voice-notes` | `multipart/form-data`, fields `durationSeconds`, `caption?`, `taskId?` before the file. 25 MB at most. The type is read from the first bytes (WebM, Ogg, MP4/M4A, MP3, WAV), not from the declared one: anything else → 415 `VOICE_UNSUPPORTED`. Over the size or the storage limit → 413. Storage not configured → 503 `VOICE_STORAGE_OFF` |
| PATCH | `/api/prospects/:id/voice-notes/:vid` | `{ caption }`. The author or an admin, else 403 `VOICE_NOT_YOURS` |
| DELETE | `/api/prospects/:id/voice-notes/:vid` | The author or an admin. Removes the row and the object from R2 |
| GET | `/api/prospects/:id/voice-notes/:vid/audio` | 302 to a presigned R2 link (one hour), which serves `Range`, so seeking works in `<audio>` |

### Team: claim, release, transfer, requests, collaborators

Source: `team-routes.ts`, `team-service.ts`, `release-service.ts`. Every step writes to the
history and notifies the other person in the app.

| Method | Route | Description |
|---|---|---|
| POST | `/api/prospects/:id/claim` | Takes a free prospect. 409 if it already has an owner |
| POST | `/api/prospects/:id/release` | The owner (or `clienti.repartizare`) makes it free again |
| POST | `/api/prospects/transfer` | `{ ids (1-200), toUserId, note? }`. → `{ transferred, skipped: [{ id, reason }] }` with status 200. `reason` is `notFound`, `alreadyThere` or `notYours` (not the person's prospect, and no `clienti.repartizare`). When nothing moved and something was `notYours`: `403 PROSPECT_NOT_YOURS` with `ownerName` |
| GET | `/api/prospects/transfer-requests` | Query: `scope` = `incoming` \| `outgoing` |
| POST | `/api/prospects/:id/transfer-requests` | `{ kind: transfer \| access, note? }`. `access` asks to become a collaborator; both need `clienti.prospectare` |
| PATCH | `/api/prospects/transfer-requests/:rid` | `{ action: accept \| refuse \| cancel }`. The owner or `clienti.repartizare` decides; the requester cancels |
| PUT | `/api/prospects/:id/collaborators/:userId` | `{ level: view \| edit }` |
| DELETE | `/api/prospects/:id/collaborators/:userId` | |
| GET | `/api/prospects/release-settings` | `{ enabled, idleDays, warnDays }` |
| PUT | `/api/prospects/release-settings` | Same body; `warnDays` must be lower than `idleDays`. Needs `clienti.repartizare` |

The daily job `jobs/prospect-release.ts` warns `warnDays` before and releases after `idleDays`
without activity; prospects that are won or lost are skipped. Deactivating a person in Team
releases their prospects.

| Method | Route | Description |
|---|---|---|
| GET | `/api/notifications` | `self`. The person's in-app notifications, newest first; `cursor` is an ISO date for the next page |
| POST | `/api/notifications/read` | `{ ids }` (1-100) or `{ all: true }` |

### Saved views, lists and folders

Views and lists are personal or shared with the team (`shared`).

| Method | Route | Description |
|---|---|---|
| GET/POST | `/api/prospects/views` | `{ name, kind, q, filters, columns, sort, calcs, layout: list \| board \| forecast, shared, notifyNew }` |
| PATCH/DELETE | `/api/prospects/views/:id` | Only the owner |
| PUT/DELETE | `/api/prospects/views/:id/star` | Stars a view for the person |
| GET/POST | `/api/prospects/list-folders` | `{ name, shared }` |
| PATCH/DELETE | `/api/prospects/list-folders/:id` | Deleting a folder keeps its lists |
| GET/POST | `/api/prospects/lists` | `{ name, folderId?, shared }` |
| PATCH/DELETE | `/api/prospects/lists/:id` | Deleting a list keeps the prospects |
| POST | `/api/prospects/lists/:id/members` | Either `{ ids }` (at most 1000) or a search `{ f, q, rules?, limit? }` (at most 5000). `rules` skips prospects already in other lists of the folder, without a phone, or marked do-not-contact; the answer counts what was skipped and why |
| DELETE | `/api/prospects/lists/:id/members` | `{ ids }`. Members are removed for good |

The job `jobs/prospect-view-alerts.ts` notifies the owner of a view with `notifyNew` when new
prospects match it.

### Pipeline: board, forecast, funnel, per-agent numbers

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/board` | `{ f, q }` → the stages with count, value and the first cards |
| GET | `/api/prospects/board/column` | `{ status, f, q, page }` → more cards of one stage |
| GET | `/api/prospects/forecast` | `{ f, q, months (1-12) }` → open value by month of the expected close, and a bucket without a date |
| GET | `/api/prospects/funnel` | `{ from, to, f, q }` (`YYYY-MM-DD`, at most 366 days) → how many prospects entered each stage in the period |
| GET | `/api/prospects/stats/by-agent` | `{ from, to }` → per person: `claimed`, `contactedToday`, `withoutNextStep`, `won`. Everyone sees their own numbers; `clienti.repartizare` sees all |

### Import and export

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/import/template.xlsx` | The template with the recognized columns and an example row |
| POST | `/api/prospects/import/preview` | Multipart (`file`, `.xlsx` or `.csv`, 10 MB, 5000 rows). Writes nothing; answers `{ token, rows }` with each row as `new`, `update`, `error` or `skip`. The token lives 30 minutes, per person. Errors carry a code (`IMPORT_TOO_MANY_ROWS`, `IMPORT_NO_NAME_COLUMN`, `IMPORT_UNREADABLE`, ...) |
| POST | `/api/prospects/import/commit` | `{ token, distribution: { mode: me \| user \| round_robin, userIds? } }`. Commits in batches of 500; a failed batch leaves the earlier ones written. `user` and `round_robin` need `clienti.repartizare` (`IMPORT_NEEDS_REASSIGN`). Match order: CUI, then phone, then email; a match fills only the empty fields and keeps its owner |
| GET | `/api/prospects/export` | Needs `clienti.export`. Query: `f`, `q`, `format` = `csv` \| `xlsx`. At most 10,000 rows (`400` above), only prospects the person can see; each export is audited |

### Data health, duplicates and merge

Needs `clienti.prospectare` for reads too (`403` otherwise).

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/health` | Counts: no phone, no email, invalid or bounced contacts, struck-off companies, duplicate pairs |
| GET | `/api/prospects/health/duplicates` | `page?`, `pageSize?`. The pairs found by the nightly job (stored in `dashboard_config` `clienti.duplicates`), with the reason (same CUI, phone, email, or name and county) |
| GET | `/api/prospects/merge/preview` | `masterId`, `otherId` → the fields that differ and what would move (people, notes, tasks, lists, enrollments, stage events, collaborators, calls) |
| POST | `/api/prospects/merge` | `{ masterId, otherId, fields }` (`fields[name]` = `master` \| `other`). One transaction, audited; `other` gets `merged_into_id` and its sheet URL follows it to `master`. Both must be editable by the person |

### Automations, signals and offer

| Method | Route | Description |
|---|---|---|
| GET | `/api/prospects/automations` | The six fixed rules (`reply_call_task`, `bounce_notify`, `no_next_step`, `meeting_stage`, `won_cleanup`, `import_list`) with their state and parameters |
| PUT | `/api/prospects/automations/:ruleKey` | `{ enabled, params }`, validated per rule. Needs `clienti.repartizare` (`403 AUTOMATION_FORBIDDEN`). Changes made by a rule are written to the history with `via: 'automation'` |
| GET/POST | `/api/prospects/signals` | Signals: a name, a group (`company` \| `activity` \| `contact`), the filters that define it and an optional "what to say" tip. Writes need `clienti.repartizare` |
| PATCH/DELETE | `/api/prospects/signals/:id` | |
| PUT | `/api/prospects/:id/offer` | The calculator inputs saved on the prospect (the same body as the client's pricing) |
| DELETE | `/api/prospects/:id/offer` | |

Automations and signals read the events emitted by `shared/lib/prospect-events.ts`
(`prospect.created`, `prospect.stage_changed`, `task.done`, email events) and run as the company,
never as the person who triggered them.

## Assistant

A chat with a language model over the tools of the rest of the app. Every route needs
`asistent.view`. The assistant talks to the person logged in: conversations are theirs, and the
tool list sent to the model contains only what their features and mailboxes allow (a scheduled
run recomputes them for its author each time). Tools are either "auto" (they run) or "confirm"
(they are only recorded, and run when the person confirms).

The message, confirm and reject routes do not return JSON. They answer with
`Content-Type: text/event-stream`, events `data: {...}\n\n` of type `text_delta`, `tool_call`,
`confirm_required`, `entity_refs`, `done` or `error`.

| Method | Route | Description |
|---|---|---|
| POST | `/api/assistant/conversations` | Creates a conversation |
| GET | `/api/assistant/conversations/:id/messages` | The message history (raw content blocks) |
| POST | `/api/assistant/conversations/:id/messages` | `{ text }`, sends a message. **SSE answer** |
| POST | `/api/assistant/actions/:id/confirm` | Runs the pending action. **SSE answer** with the rest of the conversation. 400 if the action is missing, no longer `pending` or expired |
| POST | `/api/assistant/actions/:id/reject` | Marks the action `rejected`. **SSE answer**; nothing is executed |
| GET | `/api/assistant/providers` | The provider settings (`anthropic`, `openrouter`, `local`). `apiKeyPreview` is masked; the raw key is never returned |
| PUT | `/api/assistant/providers/:provider` | `{ apiKey?, baseUrl?, models?, defaultModel?, enabled? }`. The key is write-only, encrypted with AES-256-GCM |
| GET | `/api/assistant/models` | The models available, from the active providers, with env as fallback |
| GET | `/api/assistant/scheduled` | The active tasks scheduled from chat (reminders and reports) |
| DELETE | `/api/assistant/scheduled/:id` | Cancels a pending task. 400 if it is no longer pending |
| DELETE | `/api/assistant/conversations/:id` | Deletes the conversation for good, with its messages and pending actions. 404 if missing |

The assistant writes references as `[[type:id|label]]` (invoice, email, archive, alert, client,
platform, reminder, page); the UI renders them as clickable chips. Scheduled reminders and
reports run in `jobs/scheduled-tick.ts` (a scan every minute; pending ones are recovered at
boot; older than 7 days → failed; recurrence once, daily or weekly, on Europe/Bucharest time).

**Never reachable through a tool:** sending an invoice to ANAF
(`POST /api/invoicing/invoices/:id/send-anaf`). It stays manual from the UI, or automatic
through the billing cron.

**The `local` provider** is an OpenAI-compatible server (llama.cpp) on a private network
(`LOCAL_AI_BASE_URL`, or `baseUrl` in its settings). Its models get a short system prompt and
no tools: nothing from the app is sent to them.

## Calls

End-to-end encrypted audio and video calls via LiveKit Cloud (`ExternalE2EEKeyProvider`, client-held room key). LiveKit Cloud credentials are stored per-tenant (encrypted with `v1:`) under `setari.apeluri`, with optional `.env` fallback (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). Feature access: `apeluri.view` / `apeluri.manage` for standalone calls, `mesaje.view` + conversation membership for in-chat calls. `publicUrl` is always our own `/apel/<publicId>` link; guest keys travel in the `#k=` URL fragment (never sent to the server) except website bookings, which keep an encrypted host/calendar copy (`guest_key_enc`) and never expose it publicly.

| Method | Route | Description |
|---|---|---|
| GET | `/api/calls/status` | Signed-in check (`self`): `{ configured }` |
| GET | `/api/calls` | Query: `status` (`open`, `ended`, `all`), `limit` (max 200). Calls created in conversations are filtered to active members |
| POST | `/api/calls` | `{ title, kind? ('video'\|'audio'), expiresInHours? (1-8, default 4), prospectId?, billingClientId?, scheduledAt? }` → 201. 503 when LiveKit is not configured, 502 on provider failure |
| PATCH | `/api/calls/:id` | `{ title?, prospectId?, billingClientId? }` |
| POST | `/api/calls/:id/token` | Signed-in (`self`, checked in service: conversation member with `mesaje.view`, or `apeluri.manage`). `{ provider: 'livekit', livekitUrl, token, roomName, kind, conversationId, guestKey }`. 410 once closed, and for rows left by the removed Daily provider (`provider = 'daily'`) |
| POST | `/api/calls/:id/join` | Alias for `POST /api/calls/:id/token` requiring `apeluri.manage` |
| POST | `/api/calls/:id/end` | Deletes the SFU room (removing everyone) and marks the call `ended` |
| GET | `/api/public/calls/:publicId` | No session. `{ status, opensAt, closesAt, kind, provider }` (a `provider = 'daily'` row always reads as `ended`) |
| POST | `/api/public/calls/:publicId/token` | No session, rate-limited (30/min). `{ name }` → `{ livekitUrl, token, roomName, kind }`; `409` before the window opens, `410` once closed or for a `provider = 'daily'` row |

A public booking gets a LiveKit room from 15 minutes before to an hour after its slot; canceling the booking closes it. `jobs/calls-close.ts` closes expired LiveKit rooms every 30 minutes (20 per run, one request at a time) and keeps the duration and participant counts. Expired `provider = 'daily'` rows are marked `ended` in the same run without any request.

## Crypto

Market data from the public CoinGecko API and DEX pools from GeckoTerminal (60s in-memory
cache, hostname allowlist); trading on Binance (production and testnet, HMAC-SHA256 signature).
Paper mode simulates orders in `crypto_paper_orders`, filled at the public price. Live mode
needs the kill switch on (`crypto_trading_enabled` in `dashboard_config`, off when missing) and
keys without withdrawal permission. Price alerts are ordinary rows in `alert_rules` on the
metrics `crypto.<id>` / `crypto.dex.<poolId>`, written by `jobs/crypto-price-sync.ts` (every 5
minutes, watchlist plus the top 50).

| Method | Route | Description |
|---|---|---|
| GET | `/api/crypto/markets` | Query: `page?` (1..20), `limit?` (25 default \| 50), `category?` (`all`\|`gainers`\|a CoinGecko category id) |
| GET | `/api/crypto/coin/:id` | Full detail for a coin's page |
| GET | `/api/crypto/coin/:id/chart` | Query: `days?` (1\|7\|30\|90\|365, default 7), the price series, downsampled to about 160 points |
| GET | `/api/crypto/coin/:id/candles` | Query: `days?`, OHLC candles |
| GET | `/api/crypto/search` | Query: `q` → `{ coins[], pools[] }`. DEX-only assets can be watched and alerted on, not traded |
| GET | `/api/crypto/watchlist` | The favourites |
| POST | `/api/crypto/watchlist` | Adds `{ kind: 'cex'\|'dex', id, symbol, name, network?, address?, dex? }` |
| DELETE | `/api/crypto/watchlist/:kind/:id` | Removes a favourite |
| GET | `/api/crypto/watchlist/prices` | Current price, 24h change and a mini series per favourite |
| GET | `/api/crypto/portfolio` | Query: `exchange?`. Paper positions (average cost, P&L at the live price) or live, read-only |
| GET | `/api/crypto/orders` | The last 100 paper orders |
| GET | `/api/crypto/trades` | Query: `exchange?`, `symbol?` (required on live), the trade history |
| POST | `/api/crypto/orders/preview` | Step one: validates and estimates (`referencePrice`, `estimatedQuoteValue`); places nothing |
| POST | `/api/crypto/orders` | Step two: executes. A paper market order fills at once; a limit order stays `open` until the sync crosses its price; a live order is refused while the kill switch is off |
| GET | `/api/crypto/exchanges` | The connections. `apiKeyMasked`; the raw key is never returned |
| PUT | `/api/crypto/exchanges/:exchange` | `{ apiKey, apiSecret, mode: 'paper'\|'live', enabled }`, encrypted, upsert |
| DELETE | `/api/crypto/exchanges/:exchange` | Disconnects (soft delete) |
| GET | `/api/crypto/settings` | `{ tradingEnabled }`, the kill switch |
| PUT | `/api/crypto/settings` | `{ tradingEnabled }`. `false` blocks live orders only |

### Trading bot (the "Bot" tabs)

An optional integration with an external paper trading bot. Its data arrives by **push**: the
bot's export POSTs every 5 minutes, so the bot's server does not have to be reachable from
outside. The feature (`investitii.bots`), the tabs and the alerts job exist only where
`JEFFBOT_INGEST_TOKEN` is set. The reference shape of the snapshot is
`backend/src/modules/jeffbot/fixtures/snapshot.json`.

| Method | Route | Description |
|---|---|---|
| POST | `/api/v1/integrations/jeffbot/snapshot` | Machine to machine, header `X-Ingest-Token`. Rate limit 30 per minute. Body: `schemaVersion: 1`, `services`, `data`, `model`, `strategies`, `equityPoints`, `trades`, `news`, `reviews`, and optionally `stocks`. Idempotent: `equityPoints` upsert on `(market, key, ts)`, `trades` on `sourceId`, `reviews` on `(date, kind)`. `200` · `400` validation · `401` token |
| GET | `/api/jeffbot/overview` | Query: `market` (`crypto`\|`stocks`, default `crypto`). `{ receivedAt, stale, snapshot, trades[50], reviews[10] }`, or `data: null` until the first snapshot (for `stocks`: until a snapshot has a `stocks` block). `stale` is true after 15 minutes |
| GET | `/api/jeffbot/equity` | Query: `days` (`7`\|`30`\|`90`\|`all`, default `30`), `market` → `[{ key, ts, equity }]` |
| GET | `/api/jeffbot/reviews/:id` | A full review, with `markdown`. 404 on an unknown id |

The `stocks` block is `{ currency, session: { isOpen, nextOpen, nextClose }, broker: { name,
mode, ok, error }, prices[], strategies[], equityPoints[], trades[], news[] }`. Amounts are in
`currency` although the fields are named `valueUsdt` / `feeUsdt`. Reference shape:
`fixtures/snapshot-stocks.json`.

Alerts (`jobs/jeffbot-alerts.ts`, every 5 minutes, only after the first snapshot):
`jeffbot.offline` (the last snapshot is older than 30 minutes), `jeffbot.service.<name>` (a
service that is not `active` in a fresh snapshot) and `jeffbot.review.critical`. One alert per
episode, even if you acknowledge it in between.

## Assets

The same skeleton as Crypto, on traditional markets. Prices: Finnhub (stocks, ETFs) and Twelve
Data (XAU/USD, XAG/USD), 60s cache, one encrypted key per provider in `asset_price_providers`.
Broker: Trading212, live only (it has no testnet, so paper is simulated locally in
`asset_paper_orders`). Kill switch `asset_trading_enabled`, off when missing. Price alerts are
ordinary rows in `alert_rules` on `asset.<symbol>`, written by `jobs/assets-price-sync.ts`
(every 15 minutes, watchlist only).

**Two symbol namespaces.** Preview and paper use the price provider's symbol (`AAPL`,
`XAU/USD`). A live order sends the symbol straight to Trading212 as its ticker (`AAPL_US_EQ`).
There is no automatic mapping between the two, because a wrong one would place a wrong order
with real money.

| Method | Route | Description |
|---|---|---|
| GET | `/api/assets/search` | Query: `q` → Finnhub symbols; empty without the key |
| GET | `/api/assets/metals` | The fixed Twelve Data pairs (XAU/USD, XAG/USD) |
| GET | `/api/assets/index-list` | Query: `page?`, `limit?` (25 default \| 50), `q?`. A static S&P 500 + Nasdaq 100 list, paginated; not a live ranking. Live prices only for the visible page |
| GET | `/api/assets/detail/:category/:symbol` | Quote and company profile for a symbol's page |
| GET | `/api/assets/detail/:category/:symbol/chart` | Query: `days?` (1\|7\|30\|90\|365, default 7), OHLC bars from Twelve Data |
| GET | `/api/assets/watchlist` | The favourites |
| POST | `/api/assets/watchlist` | Adds `{ category: 'stock'\|'etf'\|'metal', symbol, name }` |
| DELETE | `/api/assets/watchlist/:category/:symbol` | Removes a favourite |
| GET | `/api/assets/watchlist/prices` | Current price, change and a mini series (30 days) per favourite |
| GET | `/api/assets/portfolio` | Paper positions, or Trading212 live, read-only |
| GET | `/api/assets/orders` | The last 100 paper orders |
| POST | `/api/assets/orders/preview` | Step one: validates and estimates; places nothing |
| POST | `/api/assets/orders` | Step two: executes, as for crypto |
| GET | `/api/assets/brokers` | The connections. `apiKeyMasked` |
| PUT | `/api/assets/brokers/:broker` | `{ apiKey?, mode: 'paper'\|'live', enabled }`. `apiKey` is optional on paper and required on live |
| DELETE | `/api/assets/brokers/:broker` | Disconnects (soft delete) |
| GET | `/api/assets/price-providers` | The price keys connected. `apiKeyMasked` |
| PUT | `/api/assets/price-providers/:provider` | `{ apiKey }`. `provider`: `finnhub`\|`twelvedata` |
| DELETE | `/api/assets/price-providers/:provider` | Disconnects (soft delete) |
| GET | `/api/assets/settings` | `{ tradingEnabled }` |
| PUT | `/api/assets/settings` | `{ tradingEnabled }`. `false` blocks live orders only |

## Settings

| Method | Route | Description |
|---|---|---|
| GET | `/api/settings/nav-layout` | The order and visibility of the menu items; `null` means the default |
| PUT | `/api/settings/nav-layout` | `{ items: [{ to, visible }] }`. Items that are new in the code and missing here appear at the end, visible |
| GET | `/api/settings/analytics` | `{ posthogKey, posthogHost }`, empty strings when unset (`setari.analitica`) |
| PUT | `/api/settings/analytics` | `{ posthogKey, posthogHost }`; host a URL or empty (EU default) |
| GET | `/api/settings/livekit` | LiveKit Cloud config preview (`setari.apeluri`): `{ url, enabled, hasApiKey, apiKeyPreview, hasApiSecret, hasEnvFallback, configured }` |
| PUT | `/api/settings/livekit` | Save LiveKit Cloud settings (`setari.apeluri`, API key + secret encrypted at rest `v1:`) |
| POST | `/api/settings/livekit/test` | Verify LiveKit Cloud connection against RoomService (`listRooms`) |
| GET | `/api/analytics/client-config` | Any signed-in person: `{ key, host }` or `null` when PostHog is off |

## Host monitoring

| Method | Route | Description |
|---|---|---|
| POST | `/api/monitoring/host-metrics` | Sent by `infra/host-metrics-collector.sh` every minute, with the `X-Ingest-Token` header. `{ host?: 'dash'\|'server-1', cpu_pct, ram_pct, disk_pct, containers, sshLogins?, listeningPorts?, netTxBytes? }` |
| GET | `/api/monitoring/security-settings` | `{ egressGiBPerHour }`, default 1 (`setari.joburi`) |
| PUT | `/api/monitoring/security-settings` | `{ egressGiBPerHour }`, a positive number |

The three last fields of the ingest are optional (an older collector keeps working) and only act for `host: 'dash'`:

- `sshLogins`: `[{ user, ip, at }]`, the remote (pts) logins of the last ~2 minutes. A (user, ip) pair not seen before raises a `warning` alert.
- `listeningPorts`: `["0.0.0.0:22", …]`, the TCP addresses in LISTEN state. An address not seen before raises a `critical` alert.
- `netTxBytes`: the cumulative bytes sent on the default-route interface. The backend sums the differences over the last hour and raises a `warning` alert above the limit, at most once an hour; a value lower than the previous one (reboot) skips that interval.

The first payload that carries `sshLogins` or `listeningPorts` only learns what exists, with no alert. The body is strict: deploy the backend before the new collector.

## Support

Tickets to whoever runs the installation. `/api/support/*` belongs to any active person and
shows only their own tickets; someone else's answers `404`. `/api/platform/support/*` needs
`is_platform_admin` and answers `404` to anyone else. A ticket is `{ id, subject, description,
status: 'deschis'|'raspuns'|'inchis', page, createdAt, lastActivityAt, unread, author: { id,
name } }`; the detail adds `replies[]` (`{ id, body, isPlatformReply, createdAt, author }`).

| Method | Route | Description |
|---|---|---|
| GET | `/api/support/tickets` | My tickets, unread first |
| POST | `/api/support/tickets` | `{ subject (1-160), description (1-5000), page? }` → `201`. Push and email to the platform accounts |
| GET | `/api/support/tickets/:id` | The ticket and its thread; marks it read for the author |
| POST | `/api/support/tickets/:id/replies` | `{ body }`. Reopens the ticket, even a closed one, and makes it unread for the platform |
| PATCH | `/api/support/tickets/:id` | `{ status: 'inchis' }` |
| GET | `/api/support/unread` | `{ mine, platform }`; `platform` is `null` without a platform account |
| GET | `/api/platform/support/tickets?status=` | All tickets, unread first |
| GET | `/api/platform/support/tickets/:id` | The ticket and its thread; marks it read for the platform |
| POST | `/api/platform/support/tickets/:id/replies` | `{ body }`. The ticket moves to `raspuns`; push and email to the author |
| PATCH | `/api/platform/support/tickets/:id` | `{ status: 'inchis' }` |

## Public booking

Call bookings from the company website; see `docs/BOOKING.md`. The `/api/v1/public/*` routes
are called only by the website's server-side function, after Turnstile, with the header
`X-Booking-Token` (`BOOKING_TOKEN`). A browser does not call them. Booking starts with
`enabled=false`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/v1/public/booking/slots` | Query: `days?` (1–60, default 14). `{ timezone, durationMin, slots: [{ start, end }] }`, ISO UTC. Empty while booking is off. No titles or details from the calendar. Rate limit 60 per minute |
| POST | `/api/v1/public/booking` | `{ start, name, email, company?, topic, consent: true, locale? }`. `locale` is the two-letter language of the site page; it picks the language of the emails and the cancel link (`BOOKING_CANCEL_URL_<LANG>`). 201 `{ bookingId, start, end }`; 409 `slot_taken`; 422 `validation` (links in the name or company included); 429 `daily_cap` (5 new bookings a day). Rate limit 10 per minute |
| POST | `/api/v1/public/booking/cancel` | `{ token }` from the link in the email. 200 `{ start, end }`; 404 `not_found` (unknown, already cancelled or purged); 410 `too_late` (after the call started). There is no GET |
| GET | `/api/booking/settings` | `{ enabled, durationMin, bufferMin, minNoticeHours, horizonDays, weekly: [{ weekday 1–7, start, end }] }`, hours on Bucharest time |
| PUT | `/api/booking/settings` | The same object, validated as a whole |
| GET | `/api/booking/preview` | Query: `days?`. What the website sees now (same shape as `/slots`) |
| GET | `/api/booking/blocks` | Query: `from`, `to`. The intervals blocked for booking |
| POST | `/api/booking/blocks` | `{ startAt, endAt, reason? }` → 201 |
| DELETE | `/api/booking/blocks/:id` | Unblocks (soft delete) |
| GET | `/api/booking/bookings` | Query: `from`, `to`. `[{ id, calendarEventId, start, end, name, email, company, topic, status, call: { id, url, status } \| null, createdAt }]`, `call` being the video call of the booking (see Calls); the personal fields are `null` after the purge |
| POST | `/api/booking/bookings/:id/cancel` | `{ notifyVisitor? }` (default `true`). Cancels, deletes the event, and emails the visitor only with `notifyVisitor` |

A slot is free if it is inside the weekly schedule, after `minNoticeHours`, within
`horizonDays`, and does not touch (with `bufferMin` on both sides) a blocked interval, a
calendar occurrence (RRULE expanded; all-day events take the local day) or a confirmed booking.
Recurring expenses shown in the calendar take no time.

## MCP

`POST /mcp` is a Model Context Protocol endpoint for Claude Code and other MCP clients. It is
stateless: one POST per message, protocol version 2026-07-28 (2025 clients are served
statelessly too). `subscriptions/listen` is not supported.

It works only with a Bearer token (the [API tokens](#api-tokens) above). With the cookie the
answer is `403 TOKEN_REQUIRED`; a request with an `Origin` header (a browser) is `403`.
Limits: 300 messages a minute per IP, 256 KB per body.

```
claude mcp add --transport http vanadash https://dash.example.com/mcp --header "Authorization: Bearer vd_…"
```

Every tool is one existing route, called with the same token, so the rights, the History entry
and the 120-per-minute limit are the route's own. `tools/list` shows only the tools the token
can use. There are no deletes and no email sending.

| Tool | Route |
|---|---|
| `search` | `GET /api/search` |
| `list_prospects` | `GET /api/prospects` |
| `get_prospect` | `GET /api/prospects/:id` |
| `add_prospect` | `POST /api/prospects` |
| `add_prospect_note` | `POST /api/prospects/:id/notes` |
| `list_tasks` | `GET /api/prospects/tasks` |
| `add_task` | `POST /api/prospects/:id/tasks` |
| `complete_task` | `POST /api/prospects/tasks/:taskId/done` |
| `list_notes` | `GET /api/notes` |
| `add_note` | `POST /api/notes` |
| `list_invoices` | `GET /api/invoicing/invoices` |
| `get_invoice` | `GET /api/accounting/records/:id/detail` |
| `financial_summary` | `GET /api/metrics/summary` |
| `calendar_events` | `GET /api/calendar/events` |
| `add_calendar_event` | `POST /api/calendar/events` |
| `archive_search` | `GET /api/archive/search` |
| `list_email_threads` | `GET /api/email/threads` |
| `get_email_thread` | `GET /api/email/threads/:id` |
| `api_routes` | `GET /api/meta/routes` |

Inputs are loose on purpose: path parameters fill the `:name` segments, the rest goes to the
query string or the JSON body, and the route validates it. The route's `400` comes back as the
tool error; `api_routes` returns the exact schema.

## What a connected platform has to expose

A platform is anything that implements the connector interface; see `docs/CONNECTOR_GUIDE.md`
and `docs/METRIC_KEYS.md`. For the built-in `vanagreen` connector that is an aggregated metrics
endpoint (`GET /api/v1/platform/metrics`, Bearer key, no personal data), `GET /health`, and
optionally `GET /api/v1/platform/health-signals`.
