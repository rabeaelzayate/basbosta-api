# API reference

All routes use the `/api/v1` prefix and JSON unless a route streams media. Protected routes require both `Authorization: Bearer <Firebase ID token>` and `X-Basbosta-Session: <opaque app session>`. Errors use `{ "success": false, "code": "...", "message": "..." }`. Responses may include `X-Request-ID`. The generated [OpenAPI specification](openapi.json) and [Postman collection](postman/Basbosta.postman_collection.json) enumerate every registered HTTP route. Their write-request templates need the payloads below or the route's Zod schema.

## Public status and session bootstrap

| Method | Path                   | Auth            | Purpose                                                                                              |
| ------ | ---------------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| GET    | `/health`              | none            | Process health                                                                                       |
| GET    | `/ready`               | none            | Check D1 availability                                                                                |
| GET    | `/api/v1`              | none            | API identity                                                                                         |
| POST   | `/api/v1/auth/session` | Firebase bearer | Create app session. Body includes `deviceName`, `platform`, optional UUID `deviceId` and `fcmToken`. |

The session route still requires an allowlisted Firebase identity and an active D1 user. It returns the raw app session token once. Store it in Android Keystore-backed encrypted storage.

## Route groups

| Prefix                       | Main operations                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/auth`               | `GET /me`, `POST /logout`, `POST /logout-all`, `GET /sessions`, `DELETE /sessions/:id`, `GET /devices`, `DELETE /devices/:id`           |
| `/api/v1/users`              | Profile read/update, avatar assignment/removal by completed attachment ID, partner profile, and user settings read/update               |
| `/api/v1/conversation`       | Private conversation details, per-user settings, and statistics                                                                         |
| `/api/v1/messages`           | Cursor history, `GET /sync?afterSequence=`, unread count, send, fetch, edit, delete, reply, reactions, pins, and read/delivery receipts |
| `/api/v1/realtime`           | `POST /ticket` issues a one-use short-lived WebSocket ticket                                                                            |
| `/api/v1/attachments`        | Reserve upload, upload/complete, authorized download, and delete. Routes are disabled while `MEDIA_ENABLED=false`.                      |
| `/api/v1/relationship`       | Relationship date/settings, summary/countdowns, and milestones                                                                          |
| `/api/v1/dreams`             | Dream CRUD, status, and statistics                                                                                                      |
| `/api/v1/calendar`           | Event and reminder CRUD and upcoming items                                                                                              |
| `/api/v1/love-notes`         | Private notes, presets/history, reactions/favorites, and scheduled notes                                                                |
| `/api/v1/memories`           | Memories and albums, favorites and reactions                                                                                            |
| `/api/v1/encryption`         | Device identity/signed prekey registration, one-time prekeys, device list, key bundle claim, and revocation                             |
| `/api/v1/scheduled-messages` | Create/list/update/cancel encrypted scheduled payloads                                                                                  |
| `/api/v1/notifications`      | Inbox pagination, mark one read, and mark all read                                                                                      |
| `/api/v1/calls`              | Create, inspect, accept/reject/cancel/end call records and basic signaling metadata                                                     |
| `/api/v1/usage`              | App-side storage/message/notification estimates and configured limits                                                                   |

Message creation accepts a UUID `clientId`, `type`, optional `body`, optional UUID `replyToId`, and `attachmentIds`. Media types require at least one attachment. Text-like types require a body. Use `clientId` as the idempotency key per sender/conversation.

## Realtime

Call `POST /api/v1/realtime/ticket` with both auth headers, then connect to the returned WebSocket URL and ticket. Tickets are single-use and short-lived. The Durable Object supports connection lifecycle, heartbeat, typing, and basic call signaling. Clients should treat D1 REST sync as the durable source of truth and resync after reconnect.

## Current gaps

The generated OpenAPI file is a route inventory with generic request/response envelopes. Payload-specific Zod constraints remain in route modules and the summaries above. FCM delivery code is now implemented using a service-account OAuth flow and generic notification bodies, but remains inactive until Firebase service-account secrets are configured. Delivery has not been verified against a real device. Client-side E2EE and complete WebRTC negotiation remain client/integration work. Privacy export and account deletion APIs are not implemented. Live API calls are unavailable until account records are provisioned and a Worker is deployed.
