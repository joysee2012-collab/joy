# Firestore Security Specification

## Data Invariants
1. **Owner-Isolated Private Data**: `/users/{userId}` contains PII (`email`) and private wallet balance (`balance`). Only the authenticated owner (`request.auth.uid == userId`) with a verified email may read, create, or update their own record; listing `/users` is strictly denied.
2. **Public Leaderboard PII Isolation**: `/leaderboard/{userId}` contains zero PII (no `email`, `phone`, or credentials) and requires `isPublic == true`. Only the owner can write their own stats, and authenticated users may query only `isPublic == true`.
3. **Immutable Wager Provenance & Terminal Locking**: `/bets/{betId}` belongs strictly to `uid == request.auth.uid`. Once `status` reaches `'won'`, `'lost'`, or `'cashed_out'`, no further mutations are permitted.
4. **Immutable Financial Ledger**: `/transactions/{txId}` is append-only by the verified owner (`uid == request.auth.uid`); updates and deletes are strictly forbidden.
5. **Challenge State Machine**: `/challenges/{challengeId}` starts in `'open'`, can only be accepted by a different user (`creatorUid != request.auth.uid`), cancelled by creator while `'open'`, or settled once accepted, and is locked once `'settled'` or `'cancelled'`.
6. **Social Pick Integrity**: `/socialPicks/{pickId}` can only be created by its author (`uid == request.auth.uid`) and other authenticated users may only increment `tailCount` by exactly `1`.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Cross-User PII Read**: `GET /users/victim_uid` signed in as `attacker_uid` -> Denied.
2. **Users Collection Scrape**: `LIST /users` signed in as any user -> Denied.
3. **Shadow Field Injection on User**: `CREATE /users/attacker_uid` with `{ ..., isAdmin: true }` -> Denied by `hasOnly`.
4. **Negative Balance Poisoning**: `UPDATE /users/attacker_uid` with `{ balance: -500, updatedAt: request.time }` -> Denied by `balance >= 0`.
5. **Client Timestamp Forgery**: `CREATE /bets/bet_1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> Denied.
6. **Impersonated Bet Creation**: `CREATE /bets/bet_2` with `uid: "victim_uid"` while signed in as `attacker_uid` -> Denied.
7. **Terminal Bet Reversal**: `UPDATE /bets/bet_won` changing `status: "won"` back to `"active"` -> Denied.
8. **Transaction Tampering**: `UPDATE /transactions/tx_1` changing `amount: 99999` -> Denied (`allow update: if false`).
9. **Transaction Deletion**: `DELETE /transactions/tx_1` -> Denied (`allow delete: if false`).
10. **Self-Accepted Challenge**: `UPDATE /challenges/ch_1` where `creatorUid == request.auth.uid` setting `status: "accepted"` -> Denied.
11. **Oversized ID Poisoning**: `CREATE /bets/` + 200-char ID -> Denied by `isValidId`.
12. **Social Pick Note Hijack**: `UPDATE /socialPicks/pick_1` by non-author changing `note` or setting `tailCount: 9999` -> Denied.
