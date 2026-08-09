# E2EE Privacy Architecture — Design Spec

## Status
Amends `ARCHITECTURE.md`. Goal: minimize what the operator can see/identify about users, to the point where the operator is structurally unable to read user-generated content, and remains a data controller only for a small, irreducible metadata layer.

## Goal
The original architecture already avoids accounts and relational user data. This spec pushes further: **the operator should not be able to identify a user or read list content from their own systems**, even in principle (e.g. under legal compulsion, insider access, or a server compromise). This does not remove GDPR applicability entirely (see GDPR Posture below) — it minimizes the practical scope of what the operator controls and the severity of what a breach or data request would expose.

## Scope Decision
Everything user-generated — nicknames, item text, notes, presence/awareness data — is end-to-end encrypted client-side. The relay/persistence layer never has the means to decrypt it.

## Architecture

### 1. Encryption boundary
- A symmetric key (WebCrypto AES-GCM) is generated client-side when a list is created.
- All data sent to the relay is ciphertext: Yjs document updates *and* awareness/presence payloads (nickname, cursor/online status) — not just item text.
- The Durable Object becomes a **dumb encrypted-blob store**: it stores and relays opaque bytes keyed by `list_id`, with no ability to distinguish this app's data from random bytes.

### 2. Key distribution
- The key travels in the URL fragment of the share link (`.../l/<list_id>#k=<key>`).
- Fragments are never sent by browsers to any server — not in HTTP requests, not in WebSocket handshake, not in server/CDN logs. The server only ever receives `list_id`.
- **Accepted limitation**: the full link (including the key) can persist in the *recipient's* local browser history, browser-sync services (Google/Mozilla/Apple), and the logs of whatever channel it was shared through (email, Slack, etc.). This is inherent to any capability-URL scheme and is not solved by fragment placement — it is out of the operator's control and is a different data controller's responsibility, not the operator's GDPR exposure.

### 3. Sync & storage (client-driven compaction)
Because the relay cannot read the CRDT, it cannot merge or compact updates itself. Storage per list is:

```
[baseline_blob] + [delta, delta, delta, ...]
```

- A connected client periodically (e.g. on each connect, or on an interval) merges all updates into full local state, encrypts it as a single new baseline, and sends a "replace everything before this" instruction.
- The server obeys blindly — it never decrypts, it just swaps the baseline and drops superseded deltas.
- This keeps server-side storage bounded without the server ever understanding the data.

### 4. Metadata minimization
- Application (Worker) code never reads, logs, or persists `CF-Connecting-IP` or any equivalent header. No IP is written to Durable Object storage or application logs.
- Cloudflare's infrastructure layer still transiently processes IPs to route packets — unavoidable for any network host — covered by Cloudflare's standard hosting DPA, distinct from data the operator's own code retains.

### 5. Owner delete token (unchanged from original doc)
- A random secret embedded only in the owner's link, used to trigger a real purge of the Durable Object's storage.
- Unaffected by encryption — deletion doesn't require reading content, just wiping storage for a `list_id`.

## What Remains Visible to the Operator (residual scope)
The operator remains a data controller for:
- `list_id` existence and rough activity timing (created/active/deleted).
- Encrypted blob sizes (coarse signal — e.g. relative list size — not content).
- IP addresses transiently, at the network layer only (not persisted by the app).

The operator has no practical means to read list content, nicknames, or presence data from any of the above.

## GDPR Posture
*(General overview, not legal advice — consult a professional for anything binding.)*

**This architecture does not remove GDPR applicability, but it substantially reduces its practical weight:**

- **Still a controller, still "processing."** GDPR's definition of processing (Art. 4(2)) includes storage and transmission, not just reading. Storing/relaying ciphertext is still processing, even though the operator cannot decrypt it. Encrypted personal data is not the same as *anonymized* data (Recital 26) — anonymization requires that **no one**, not just the operator, can re-identify it. Since users hold the key, the data isn't legally anonymized, just inaccessible to the operator specifically.
- **Metadata is squarely in scope.** `list_id`, connection timing, and IPs-in-transit are personal data the operator does control and is fully responsible for under GDPR.
- **Where the real benefit is:**
  - **Breach notification exposure drops sharply.** Art. 34(3)(a) exempts controllers from notifying affected individuals if appropriate measures (e.g. encryption rendering data unintelligible without the key) were applied — this architecture is close to a textbook case.
  - **Content-related data subject requests become trivially answerable.** "We do not hold the key and cannot read or alter your list content" is a complete, legitimate answer to access/rectification requests about content. Metadata requests still need to be answered normally.
  - **Article 25 (data protection by design) and Article 5(1)(c) (data minimization) are strongly satisfied** — this is the architecture regulators expect to see, which matters for enforcement risk even though it doesn't eliminate baseline obligations.
  - **Processor chain shrinks.** Cloudflare becomes an infra sub-processor for metadata only, not a processor with access to readable personal data.
- **Baseline obligations that remain regardless:**
  - A brief privacy notice on list creation/join describing what is retained (metadata only) and what isn't (content).
  - A lawful basis for the metadata layer (legitimate interest / implied consent from feature use, as in the original doc).
  - A real, verifiable deletion path for what the operator *does* hold (owner-token delete → real purge of the Durable Object, including the metadata).
  - Standard hosting DPA confirmation with Cloudflare (or chosen provider).

**Net effect:** the operator moves from "processor of readable personal data with real breach exposure" to an operator whose practical liability, breach severity, and content-handling burden sit close to the achievable floor for a real-time synced service — while remaining, formally, a controller for a narrow metadata layer.

## Trade-offs Introduced by This Design
- Server-side search, moderation, or content-based features (e.g. "find lists mentioning X") become impossible — the server cannot read content. Acceptable given the stated goal.
- Slightly more client-side complexity: key generation/management, client-driven baseline compaction, encrypting awareness payloads (not just document content).
- If a user loses the link (and thus the key), the list is unrecoverable by the operator — no "forgot my link" support flow is possible, by design.

## Open Questions (deferred, not blocking)
- Whether to add any client-side warning when a share link is about to be sent through a channel known to retain full history (e.g. clipboard-copy vs. "share via email" flows) — pure UX polish, not a data-flow change.
- Exact interval/trigger for client-driven baseline snapshots (e.g. on connect vs. periodic vs. on N deltas) — an implementation detail, not an architectural one.
