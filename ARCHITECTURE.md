# Shopping List App — Architecture

## Goal
A PWA for shared, real-time shopping lists (multiple people, live updates, per-item notes) with **no traditional backend database** and **no authentication** — users join a list via a nickname tied to a shareable link.

## Core Requirements
- Real-time multi-user editing (not just occasional sync)
- Per-item notes, not just checkboxes
- No login/accounts — join by nickname + link
- Lists persist indefinitely until the **owner** deletes them (must survive all clients going offline)

## Architecture Overview

```
[Client PWA] <--WebSocket--> [Relay/Persistence Layer] <--WebSocket--> [Client PWA]
      |                              |                                      |
  IndexedDB                   Durable Object                           IndexedDB
 (local copy)              (CRDT snapshot,                            (local copy)
                             one per list)
```

### 1. Client (PWA)
- Offline-first: local copy of each list lives in **IndexedDB**.
- Built on a **CRDT** library — **Yjs** (recommended) or Automerge.
- Each list = one Yjs document. Each item = a sub-map/sub-doc so concurrent edits (checking an item, editing its note, changing quantity) merge without conflict.
- **Nickname**: stored in localStorage, broadcast via Yjs's built-in *awareness* protocol — gives live presence ("who's online / viewing") for free. Not an identity system, just a label.
- Web Share API / QR code used to distribute the list's join link.

### 2. Relay + Persistence Layer
Needed because "always alive until owner deletes" rules out pure peer-to-peer (nothing persists once all peers are offline).

**Recommended: Cloudflare Workers + Durable Objects**
- One Durable Object instance per list (`list_id` → DO).
- Holds the authoritative CRDT snapshot in its embedded SQLite storage.
- Relays WebSocket updates between all currently-connected clients for that list.
- Persists on change so the list survives even when no client is connected.
- Free tier is generous for this use case (rough limits, verify current numbers at developers.cloudflare.com/workers/platform/pricing before committing):
  - ~3M requests/month, ~390K GB-seconds/month included
  - 5 GB total Durable Object storage on the free plan
  - WebSocket messages billed favorably (20 incoming msgs ≈ 1 billed request; outgoing/pings free)
  - No credit card required, no idle spin-down
- Alternative: **PartyKit** (built on Cloudflare, higher-level abstraction for exactly this "rooms + presence + relay" pattern).
- Alternative: self-hosted `y-websocket` + SQLite on a free always-on VM (e.g. Oracle Cloud Always Free — generous specs, but free-tier capacity/region availability can be inconsistent; treat as hobby-grade, not guaranteed SLA).

### 3. List Lifecycle
- **Create**: client generates a random unguessable `list_id`, creates the Yjs doc, opens a WebSocket to the relay, gets a Durable Object provisioned for that ID.
- **Share**: owner shares a link containing `list_id` (view/edit access — anyone with the link can join).
- **Owner-only actions** (e.g. delete): require a separate secret embedded only in the *owner's* link/local storage — since there's no auth, this token is the only thing distinguishing "owner" from "any subscriber." Never expose it in the shared link.
- **Delete**: owner action triggers explicit deletion of the Durable Object's data — a real purge, not a soft delete.
- **Join**: subscriber opens the link, sets a nickname (stored locally only), connects — no account created anywhere.

### 4. Notifications (optional)
- Live in-app updates come free via the WebSocket connection.
- Push notifications when the app is closed require **Web Push**, which needs a small server component to hold push subscription endpoints (browsers mandate this) — can live alongside the relay layer.

## Why Not Pure P2P (e.g. y-webrtc only)?
Pure P2P (WebRTC + signaling server only) works if you only need sync while *some* device is online, and are fine with "last device to hold a copy wins" if everyone goes offline. Since the requirement is **lists must persist until explicitly deleted**, at least one always-on persistence point is required — hence the relay layer above, which is minimal (no user table, no relational schema) but is still infrastructure you run and are responsible for.

## GDPR Notes
*(General overview, not legal advice — consult a professional for anything binding.)*

- **You are a data controller** once you run the relay/persistence layer, even without accounts — it stores personal data (nicknames + list content, and IP addresses pass through in transit).
- **Nicknames + list content likely count as personal data** under GDPR's broad definition (combined data that could identify someone).
- **Lawful basis**: likely "legitimate interest" / implied consent from using the feature. A brief, one-time notice on list creation/join (not a full cookie-banner flow) covers this reasonably.
- **Data minimization** (aligns naturally with this architecture):
  - No accounts, no emails/passwords stored — genuinely reduces exposure.
  - Avoid persisting IP addresses beyond operational necessity; keep connection logs ephemeral.
  - Consider auto-expiring genuinely abandoned lists (e.g. untouched for a year) even though the default is "never expires until owner deletes."
- **Right to erasure**: "Delete list" should be a real purge in the Durable Object / storage layer, not a soft delete.
- **No-auth tradeoff**: you can't verify identity for support-driven erasure/export requests (e.g. someone emailing "delete my data"). Practical mitigation — make deletion self-service in the UI (only the owner, via their token, can delete) rather than offering a manual support flow you can't verify.
- **Hosting/DPA**: confirm your chosen provider (Cloudflare, etc.) offers standard EU/UK data processing terms; consider EU-region hosting for EU users if relevant.

## Recommended Stack Summary
| Layer | Choice |
|---|---|
| Frontend | PWA, IndexedDB for offline-first local storage |
| Sync/CRDT | Yjs (items + notes as merge-safe sub-documents) |
| Transport/Relay | Cloudflare Workers + Durable Objects (WebSocket + persistence) |
| Identity | None — nickname stored locally, broadcast via Yjs awareness |
| Ownership control | Secret token in owner's link only, not shared with subscribers |
| Push (optional) | Web Push, subscription endpoints stored in the same relay layer |

## Open Decisions
- Yjs vs. Automerge (Yjs generally has better tooling/ecosystem maturity for this use case)
- Whether to build directly on Durable Objects or use PartyKit as an abstraction layer
- Auto-expiry policy for abandoned lists (GDPR storage-limitation best practice vs. "never expires" requirement)
