# Database ERD

All data is held in Cloudflare D1. IDs are UUID strings, timestamps are UTC ISO-8601 text, and all API access is scoped to one pre-provisioned two-member conversation. The Mermaid diagram shows primary relationships. It omits columns for readability. The authoritative constraints and indexes are in the ordered SQL files under `migrations/`.

```mermaid
erDiagram
    users ||--o{ devices : owns
    users ||--o{ sessions : authenticates
    devices ||--o{ sessions : hosts
    users ||--o| user_settings : configures
    conversations ||--|{ conversation_members : contains
    users ||--o{ conversation_members : joins
    conversations ||--o{ messages : stores
    users ||--o{ messages : sends
    messages ||--o{ message_versions : revises
    messages ||--o{ message_receipts : receives
    messages ||--o{ message_reactions : reacts
    messages ||--o{ message_attachments : references
    messages ||--o{ message_user_deletions : hides
    messages ||--o{ pinned_messages : pins
    users ||--o{ message_user_states : reads
    users ||--o{ attachments : owns
    attachments ||--o{ upload_reservations : reserves
    devices ||--o| encryption_devices : registers
    encryption_devices ||--o{ one_time_prekeys : publishes
    conversations ||--o{ calls : records
    users ||--o{ calls : participates
    conversations ||--o| relationships : describes
    relationships ||--o{ relationship_milestones : contains
    conversations ||--o{ memories : remembers
    memories ||--o{ memory_attachments : attaches
    memories ||--o{ memory_favorites : favorites
    memories ||--o{ memory_reactions : reacts
    albums ||--o{ album_memories : groups
    memories ||--o{ album_memories : grouped_in
    conversations ||--o{ love_notes : shares
    love_notes ||--o{ love_note_reactions : receives
    conversations ||--o{ dreams : plans
    conversations ||--o{ calendar_events : schedules
    calendar_events ||--o{ reminders : reminds
    users ||--o{ notifications : receives
    users ||--o{ notification_outbox : delivers
    conversations ||--o{ websocket_tickets : authorizes
    users ||--o{ privacy_exports : requests
    users ||--o{ audit_logs : acts
```

## Integrity notes

- A user can be a member of one conversation, and a conversation can have at most two members. The app bootstrap must provision exactly two users and both memberships.
- Session token hashes are unique. Raw app session tokens are returned once and are not stored.
- Active calls are unique per conversation through a partial unique index.
- Message idempotency is enforced per sender/client UUID.
- One-time prekeys are claimed with an atomic update-and-return operation.
- Pending storage reservations are tied to attachment rows and expire. R2 remains disabled until a free-only bucket can be provisioned.
- Privacy export metadata is present in schema. Export API execution has not been implemented. Account deletion needs a shared-data retention policy before an endpoint is offered.
