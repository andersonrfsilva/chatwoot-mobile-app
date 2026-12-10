# Plan 007: Fix chat store and realtime ingestion bugs

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/store/conversation/conversationActions.ts src/store/conversation/conversationSelectors.ts src/store/conversation/conversationSlice.ts src/store/conversation/conversationTypingSlice.ts src/store/conversation/specs src/utils/actionCable.ts src/utils/baseActionCableConnector.ts src/utils/camelCaseKeys.ts src/utils/conversationUtils.ts src/utils/specs`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED
- **Depends on**: none
- **Category**: bug + perf
- **Planned at**: commit `43eb5f90` (branch `advisor/integracao` = develop + plans 005, 006), 2026-12-10

## Why this matters

The owner asked to fix every bug and performance problem found by the 2026-12-10 audit of this
fork (Chatwoot mobile, React Native 0.86 + Expo 57, used by one company's agents on Android phones
and a 7" Android tablet in Portuguese; Android is the primary target, keep iOS behavior intact).
This plan owns the findings listed below. Each finding states evidence, impact, risk and a fix
sketch. The fix sketch is guidance, not a spec: implement the smallest change that removes the
described failure without changing unrelated behavior.

## Current state — findings owned by this plan

Finding IDs: CHAT-CORRECTNESS-04, CHAT-CORRECTNESS-08, CHAT-CORRECTNESS-14, CHAT-CORRECTNESS-15, ARCH-01, PERF-01, PERF-06, PERF-07, PERF-13, CHAT-CORRECTNESS-16

### [CORRECTNESS-04] Reconcile optimistic rows with server acknowledgments before applying failures

- **Evidence**: `src/utils/conversationUtils.ts:66–72` — matching finds the first row whose `id` equals the incoming ID or echo ID; it neither matches a stored row’s `echoId` nor collapses both matches.
- **Evidence**: `src/store/conversation/conversationSlice.ts:165–174,289–315` — realtime/HTTP replace one match, while page fetches dedupe only by server ID.
- **Evidence**: `src/store/conversation/conversationActions.ts:158–184,218–240` — a POST success forces `SENT`; a failure writes back the original pending or failed object without checking for a newer socket confirmation.
- **Impact**: If the socket confirms creation before the POST times out, the catch path can add a false failed row next to the delivered message. If REST inserts the server row before echo reconciliation, both matches can survive in Redux. A delayed POST can also overwrite a delivery state already reported by the socket.
- **Effort**: M.
- **Risk**: MED — preserve real delivery failures and retryable local uploads.
- **Confidence**: HIGH.
- **Fix sketch**: Reconcile by both server ID and echo ID across send, realtime, and page merges. Apply a transport failure only to a still-unconfirmed attempt, and prevent a delayed creation acknowledgment from downgrading a later delivery state.

### [CORRECTNESS-08] Preserve unsent messages and newer events when snapshots land

- **Evidence**: `src/store/conversation/conversationSlice.ts:193–228,240–254` — the recovery list path preserves cached messages, but ordinary conversation snapshots and detail upserts can replace them.
- **Evidence**: `src/store/conversation/conversationSlice.ts:284–294` — search reset assigns the REST window directly over the message array. `src/utils/camelCaseKeys.ts:22–28` — an omitted snapshot message list becomes `[]`.
- **Evidence**: `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:506–513` — send clears the draft immediately after dispatch.
- **Impact**: A normal refresh or search jump can erase a failed attachment or draft-backed optimistic row, removing the agent’s only retry copy. A snapshot taken before a realtime event can erase that event when it lands afterward.
- **Effort**: M.
- **Risk**: MED — blindly unioning historical and live data would reintroduce gaps in search results.
- **Confidence**: HIGH.
- **Fix sketch**: Keep canonical message and outbox records independent of the displayed history window. Replace window membership on search reset; reconcile ordinary snapshots without removing local attempts or updates received after request start.

### [CORRECTNESS-14] Key typing expiry by both conversation and user

- **Evidence**: `src/utils/actionCable.ts:297–331` — all typists in a conversation share one timer; any typing-off clears it. `src/utils/baseActionCableConnector.ts:48–53` — disconnect clears the presence interval but does not dispose subclass typing timers.
- **Evidence**: `src/store/conversation/conversationTypingSlice.ts:22–33` — a new typist replaces the entire conversation map.
- **Impact**: One typist can cancel another’s expiry, leaving a stuck indicator. Typing in a second conversation erases the first conversation’s indicator. A retired connector’s timer can still dispatch into the current store.
- **Effort**: S.
- **Risk**: LOW — preserve the existing user ID/type identity and expiry period.
- **Confidence**: HIGH.
- **Fix sketch**: Update only the relevant conversation entry, key timers by conversation and user identity, and cancel the connector’s outstanding typing timers on retirement.

### [CORRECTNESS-15] Stop message upserts from resetting unread metadata

- **Evidence**: `src/store/conversation/conversationActions.ts:139–146,159–182` — optimistic, confirmed, and failed sends all dispatch the shared message upsert.
- **Evidence**: `src/utils/actionCable.ts:108–129` — both message creation and updates also dispatch it. `src/store/conversation/conversationSlice.ts:165–174` — it always assigns the message timestamp and uses zero when nested unread metadata is missing.
- **Impact**: An optimistic send or a later update to an old message can clear an existing unread count without an authoritative read event. The same update can move the conversation timestamp backward.
- **Effort**: S.
- **Risk**: LOW — explicit server counts, including zero, must still apply.
- **Confidence**: HIGH.
- **Fix sketch**: Separate message reconciliation from conversation metadata updates. Preserve unread count when it is missing; do not treat an old message edit as new conversation activity.

### [ARCH-01] Apply incoming-message state consistently during recovery

- **Evidence**: `src/store/conversation/conversationSlice.ts:146–174` — the realtime reducer sets `canReply` for incoming messages and updates the conversation timestamp. `src/store/conversation/conversationSlice.ts:260–275` — the recovery reducer merges messages and metadata but does neither. `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:695–705` — the composer uses `canReply` to show its reply warning.
- **Impact**: If an inbound message arrives while the socket is down, REST recovery can show it in chat while leaving the prior reply state in place. A recovered incoming message and the same message received live take different state-transition paths.
- **Effort**: S; one reducer module and focused tests.
- **Risk**: MED — historical pages must not reopen a reply window or move a newer timestamp backward.
- **Confidence**: HIGH for the divergence; MED for the visible stale state because a separate conversation refresh can repair it.
- **Fix sketch**: Define which recovery events should advance conversation-level state, then share those rules with realtime ingestion. Test a missed inbound message and an older recovery completing after a newer live event.

### [PERF-01] Remove quadratic deduplication from the chat selector

- **Evidence**: `src/store/conversation/conversationSelectors.ts:117–132` — the selector depends on the whole conversation, then copies, sorts, reverses, and deduplicates messages with `filter` plus `findIndex`. `src/store/conversation/conversationSlice.ts:165–173` — a last-activity update can replace the conversation reference without changing its messages.
- **Impact**: With distinct IDs, the deduplication performs Θ(n²) comparisons over loaded history. A metadata-only update can pay the same cost as a new message and return a fresh array to subscribers.
- **Effort**: S.
- **Risk**: MED — equal timestamps, duplicate winners, and optimistic IDs affect display and scroll order.
- **Confidence**: HIGH.
- **Fix sketch**: Key the selector on the message-array reference with a shared empty result. Preserve current ordering and duplicate precedence while replacing nested scans with a single `Set` pass.

### [PERF-06] Index reconnect merges instead of scanning history for each recovered message

- **Evidence**: `src/store/conversation/conversationSlice.ts:261–274` — one recovery fulfillment scans for each recovered message, then sorts the entire history even when no message changed. `src/utils/conversationUtils.ts:68–74` — the lookup is a linear `findIndex` on ID or echo ID. `src/store/conversation/conversationSlice.ts:299–313` — older-page merging already uses an ID-to-index map.
- **Impact**: Replaying \(k\) missed messages into \(n\) loaded messages can cost \(O(kn+k^2)\) matching work in one synchronous reducer invocation, before selector and render work. This is a cost in the implemented recovery path, separate from adding reconnect recovery.
- **Effort**: M.
- **Risk**: MED — first-match ID/echo precedence, optimistic replacements, and voice-call updates must survive.
- **Confidence**: HIGH.
- **Fix sketch**: Index the held messages once and maintain the index as the batch inserts or replaces entries. Avoid a history sort on a true no-op; retain the existing merge and metadata semantics.

### [PERF-07] Apply one Redux update per ordinary socket message and filter before sorting

- **Evidence**: `src/utils/actionCable.ts:108–114` — `message.created` dispatches last activity and message upsert separately. `src/store/conversation/conversationSlice.ts:138–173` — both actions can change the same conversation entity. `src/store/conversation/conversationSelectors.ts:53–115` — the list selector copies and sorts all loaded conversations before applying status, inbox, and assignee filters.
- **Impact**: An event can invalidate the conversation-list selector twice even when React batches commits. Each selector miss sorts rows that may be excluded from the visible list, including updates to conversations outside the active filter.
- **Effort**: M.
- **Risk**: MED — preserve `message.updated` behavior, optimistic sends, activity ordering, and voice routing.
- **Confidence**: HIGH.
- **Fix sketch**: Apply the creation event’s message and activity changes in one reducer invocation. Filter once before sorting the resulting array; only pursue incremental ordering if traces still show a bottleneck.

### [PERF-13] Investigate the serial per-notification read fallback

- **Evidence**: `src/store/conversation/conversationActions.ts:347–353,378–395` — after the conversation read request, the thunk walks captured unread notifications and awaits each per-ID mark before proceeding. `plans/002-sincronizar-leitura-da-caixa.md:19–20` — per-ID fallback is intentional for compatibility.
- **Impact**: On a server that does not synchronize these reads, \(k\) eligible loaded notifications can add \(k\) serial request round trips before the conversation thunk fulfills. The loop correctly rechecks account, generation, and version; removing it wholesale would break the compatibility contract.
- **Effort**: M.
- **Risk**: HIGH — parallel or batched writes can race notification events and corrupt count or snapshot semantics.
- **Confidence**: MED — serial behavior is certain; prevalence and user-visible delay are unknown.
- **Fix sketch**: Measure fallback frequency, request counts, and time to conversation-read fulfillment on deployed servers. Consider a supported batch endpoint or bounded concurrency only if the latency is material and fencing remains intact.

### [CORRECTNESS-16] Initialize email recipients from the newest qualifying message

- **Evidence**: `src/store/conversation/conversationSelectors.ts:133–150` — the “last email” selector reverses stored insertion order instead of comparing timestamps.
- **Evidence**: `src/store/conversation/conversationSlice.ts:272–298` — recovery and search explicitly store messages newest-first. `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:209–247` — a changed source message rebuilds the To/CC/BCC draft.
- **Impact**: Recovery or history navigation can select an older email from another sender and overwrite manually edited recipients while the agent is composing.
- **Effort**: S.
- **Risk**: MED — recipient defaults and user edits must remain distinct.
- **Confidence**: HIGH.
- **Fix sketch**: Choose the newest qualifying email by timestamp with a stable tie-breaker. Apply defaults without overwriting explicitly edited fields in a live draft.

> **Scope restriction for CHAT-CORRECTNESS-16**: ONLY the selector part: make the last-email selector in conversationSelectors.ts pick the newest qualifying email by createdAt with a stable tie-breaker. The ReplyBoxContainer part belongs to plan 009.

### Repo conventions (match them)
- Redux Toolkit slices + `createAsyncThunk` actions + static service classes (`src/store/<domain>/`).
  Session/generation fencing pattern to reuse: `notificationActions.markOneAsRead` in
  `src/store/notification/notificationAction.ts` (captures account/user/headers/installation and a
  `sessionCurrent()` check) and `AccountScopedRequestConfig` in `src/services/APIService.ts`.
- Success toasts only after `<thunk>.fulfilled.match(result)` (see `InboxItemContainer.tsx`).
- Tailwind via `useTailwind()`; i18n via `i18n.t('KEY')` with keys in `src/i18n/en.json` AND
  `src/i18n/pt_BR.json` (add any new user-visible string to both).
- Tests: jest-expo, colocated `specs/` folders, `react-test-renderer` for hooks/components (no
  `@testing-library`). Jest mock factories may only reference variables prefixed `mock`.
- Conventional commits, e.g. `fix(chat): Follow new messages while at the bottom`.

## Commands you will need

`node_modules` is already symlinked in your worktree (git-ignored; never commit it).

| Purpose | Command | Expected |
|---|---|---|
| Scoped tests | `node_modules/.bin/jest <dirs you touched>` | all pass |
| Full suite (once, at the end) | `node_modules/.bin/jest` | all pass; baseline at `43eb5f90` is 116 suites / 852 tests |
| Lint | `node_modules/.bin/eslint <changed .ts/.tsx files>` | exit 0 |
| Typecheck | `node_modules/.bin/tsc --noEmit -p . 2>&1 \| grep -F -f <(git diff --name-only 43eb5f90..HEAD)` | no NEW diagnostics (the cache-based env has ~113 pre-existing ones: missing @storybook/react, react-test-renderer types, NodeJS.Timeout, voice modules). Compare against `git stash`-free baseline by checking the same line existed at 43eb5f90 if unsure. |
| Format | `node_modules/.bin/prettier --write <changed files>` | exit 0 |

## Scope

**In scope** (the only files you may modify; globs allowed):
- `src/store/conversation/conversationSlice.ts`
- `src/store/conversation/conversationActions.ts`
- `src/store/conversation/conversationSelectors.ts`
- `src/utils/conversationUtils.ts`
- `src/utils/camelCaseKeys.ts`
- `src/utils/actionCable.ts`
- `src/utils/baseActionCableConnector.ts`
- `src/store/conversation/conversationTypingSlice.ts`
- `src/store/conversation/specs/**`
- `src/utils/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/007-chat-store-realtime`.
- One commit per finding (or per tightly coupled pair), message `fix(<area>): <what> (<FINDING-ID>)`
  or `perf(<area>): …`.
- Do NOT push, do NOT merge.

## Steps

For each finding, in the order listed:

1. **Confirm** the evidence in the live code. If the finding is false or already fixed, do not
   change code; record `REJECTED <ID>: <evidence>` in your report.
2. **Pin it with a test first** when the behavior is reachable from a reducer, thunk, selector,
   hook or small component: write a test in the nearest `specs/` folder that fails on the current
   code. Run it and confirm it FAILS for the reason in the finding.
3. **Fix** with the smallest change that makes the test pass. Preserve the "Risk" notes of the
   finding (behavior that must keep working).
4. **Verify**: scoped jest → all pass; eslint on changed files → exit 0. Commit.

Findings whose Confidence is LOW or whose title starts with "Investigate"/"Verify": investigate
only; change code only if you can reproduce the failure in a test. Otherwise report
`INVESTIGATED <ID>: <conclusion + evidence>`.

Performance findings: keep behavior identical (existing tests green). Where feasible add a test
that proves the property (e.g. selector returns the same reference when only unrelated state
changes; a row does not re-render for an unrelated update; complexity no longer quadratic via a
large-input test that runs well under 1 s).

## Test plan

- One new failing-then-passing test per fixed bug where reachable (see Steps). Model hook/
  component tests after `src/screens/chat-screen/components/message-list/specs/MessagesListAutoscroll.spec.tsx`
  and reducer/thunk tests after `src/store/notification/specs/deleteAllRead.spec.ts`.
- Tests must assert consumer-visible behavior, not implementation wiring.

## Done criteria

- [ ] Every finding ID above appears in your report as FIXED (with test name), REJECTED, INVESTIGATED or BLOCKED.
- [ ] `node_modules/.bin/jest` (full suite) exits 0.
- [ ] eslint exits 0 on every changed .ts/.tsx file; no new tsc diagnostics in changed files.
- [ ] `git diff --name-only 43eb5f90..HEAD` contains only in-scope paths.

## STOP conditions

- Drift: cited code differs materially and you cannot locate it by symbol → mark that finding BLOCKED and continue with the others (do not stop the whole plan).
- A fix needs an out-of-scope file → do what you can, report NEEDS.
- A verification fails twice after a reasonable fix attempt → revert that finding's change, mark BLOCKED, continue.
- The full suite has failures you did not cause → report them; do not fix unrelated tests.

## Maintenance notes

- Sibling plans 007–014 change neighboring code in parallel; the reviewer merges them. Keep diffs
  tight and avoid reformatting untouched code to minimize merge conflicts.
