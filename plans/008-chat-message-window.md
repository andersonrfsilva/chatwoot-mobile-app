# Plan 008: Scope message-window pagination and recovery to the conversation

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/screens/chat-screen/components/message-list src/store/conversation/conversationActions.ts src/store/conversation/conversationSelectors.ts src/store/conversation/conversationSlice.ts src/store/conversation/conversationTypes.ts src/store/conversation/specs src/utils/conversationUtils.ts`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: plans/007 (DONE; your worktree branch starts at 007's head 9c4989f1, so diff against 43eb5f90 includes 007's commits — those files are expected)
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

Finding IDs: CHAT-CORRECTNESS-05, CHAT-CORRECTNESS-06, CHAT-CORRECTNESS-07, CHAT-CORRECTNESS-17, CHAT-CORRECTNESS-18, PERF-02

### [CORRECTNESS-05] Keep pagination state and request lifetimes local to the message window

- **Evidence**: `src/store/conversation/conversationSelectors.ts:36–49` — loading and exhaustion selectors take no conversation or window ID.
- **Evidence**: `src/store/conversation/conversationSlice.ts:276–330` — any page can set or clear those shared flags; fulfillment for a missing entity returns before clearing loading.
- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:213–244,355–396` — initial and edge requests are not tracked for cleanup; only the two search bootstrap requests are aborted. Both edge callbacks gate on a render-time loading value.
- **Impact**: A slow page from chat A can block chat B, clear B’s in-flight flag, or mark B’s history exhausted. Two edge callbacks before the next render can dispatch overlapping requests. A late fulfillment after its conversation disappears can leave loading stuck.
- **Effort**: M.
- **Risk**: MED — search intentionally loads two sides sequentially; ordinary history must remain scroll-driven.
- **Confidence**: HIGH.
- **Fix sketch**: Scope request identity, loading, and both exhaustion markers to the conversation and current window. Gate duplicate dispatch synchronously, and let only the owning request settle its state.

### [CORRECTNESS-06] Separate historical page cursors from live and optimistic rows

- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:161–175,193–211,221–243` — the initial newer request uses the search target, but later requests derive cursors from the first or last displayed row.
- **Evidence**: `src/store/conversation/conversationSelectors.ts:115–130` — the displayed list sorts all rows by creation time, including realtime and optimistic rows. `src/store/conversation/conversationSlice.ts:165–174,289–303` — socket rows enter the same array even while the search window is incomplete.
- **Impact**: A live message that arrives beyond the search window becomes the next `after` cursor. A subsequent empty page can mark newer history complete even though the messages between the search window and that live message were never fetched. An optimistic row can also supply a temporary string ID.
- **Effort**: M.
- **Risk**: MED — cursor handling must match the supported server’s ordering and boundary semantics.
- **Confidence**: HIGH for the live-row cursor jump.
- **Fix sketch**: Advance each cursor from the corresponding server page, independent of display ordering. Keep live and optimistic rows visible where appropriate without letting them define pagination boundaries.

### [CORRECTNESS-07] Acknowledge reconnect recovery only after its results are merged

- **Evidence**: `src/store/conversation/conversationSlice.ts:261–275` — the recovery reducer can drop a fulfilled response when the shared newer-history flag is false.
- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:307–324` — the component treats any fulfilled result as applied, advances the cursor, and clears the frozen checkpoint. Its effect restarts on the flag change, but only retries if the checkpoint is still frozen.
- **Impact**: A history-window transition can make recovery log success while applying zero messages. Clearing the checkpoint then prevents the deferred catch-up when the chat is eligible again. This is a defect in the implemented plan 003 flow.
- **Effort**: M.
- **Risk**: MED — retain checkpoint ownership for shared recoveries and avoid applying stale data to a replacement window.
- **Confidence**: HIGH.
- **Fix sketch**: Commit recovered rows and advance the checkpoint under the same conversation/window ownership check. If the response cannot be applied, retain the checkpoint for the next eligible recovery.

### [CORRECTNESS-17] Fence target scrolling to the current mounted list

- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:375–388,462–473` — search changes reset readiness only in an effect after render and key the list by target.
- **Evidence**: `src/screens/chat-screen/components/message-list/useScrollToMessage.ts:106–143` — the hook marks a target positioned before confirming `scrollToItem` ran. Its deferred reveal/highlight checks only unmount, not whether the target changed.
- **Impact**: A rapid target change can reveal the new list or highlight the old target from a queued callback. A missing or not-yet-ready list ref can still consume the one positioning attempt.
- **Effort**: S.
- **Risk**: LOW — retain the deleted-target fallback.
- **Confidence**: MED — timing depends on FlashList rendering and native scroll completion.
- **Fix sketch**: Associate readiness, positioning, and deferred callbacks with the current target/list instance. Retry when positioning could not run and cancel stale work on target change.

### [CORRECTNESS-18] Investigate ordinary paging against the supported server’s ordering contract

- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:221–243` — ordinary history derives numeric ID bounds from displayed chronological edges. `src/store/conversation/conversationSlice.ts:294–320` — both directions use 20 as the exhaustion threshold.
- **Evidence**: `plans/003-recuperar-mensagens-apos-reconexao.md:8–10,15–16` — the existing recovery plan documents timestamp ordering and different server caps for unbounded, `after`, and bounded recovery queries.
- **Impact**: If server IDs and timestamps diverge at a page boundary, ordinary pagination may overlap or skip messages. A short newer page at or above 20 can require an unnecessary follow-up request.
- **Effort**: S to investigate.
- **Risk**: LOW for investigation; MED for changing cursor semantics.
- **Confidence**: LOW for skipped ordinary history on the deployed server; its exact API contract was not exercised.
- **Fix sketch**: Confirm the supported server’s ordinary `before` and `after` semantics with boundary fixtures where ID and timestamp order differ. Change the ordinary cursor/exhaustion rules only if those fixtures establish a mismatch.

Not covered: runtime reproduction on Android/iOS, deployed API behavior, native/WebSocket dependency internals, Git history, test execution, exhaustive macro/template/voice-call paths, and code outside the assigned scope except directly cited helpers.

### [PERF-02] Stop rebuilding every message row on unrelated renders

- **Evidence**: `src/screens/chat-screen/components/message-list/MessagesListContainer.tsx:401–418` — grouping, flattening, separator creation, and neighbor decoration run in render. `src/utils/conversationUtils.ts:81–105` — grouping already formats dates and clones messages before the container clones them again. `src/screens/chat-screen/components/message-list/MessagesList.tsx:114–168` — FlashList receives the rebuilt data and a fresh renderer, item-type function, and key extractor.
- **Impact**: Readiness, focus, attachment, and highlight changes can rebuild the entire dataset without a message change. A single new message also replaces all decorated row objects, limiting how much work memoized rows could skip. Recycling itself is not disabled.
- **Effort**: M.
- **Risk**: MED — date separators, sender grouping, inverted pagination, and target centering depend on the derived data.
- **Confidence**: HIGH.
- **Fix sketch**: Memoize derivation on stable message input and stabilize the list callbacks. Preserve row identity when the source message and neighbor flags are unchanged; keep highlight separate from the data array.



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
- `src/screens/chat-screen/components/message-list/**`
- `src/store/conversation/conversationSlice.ts`
- `src/store/conversation/conversationSelectors.ts`
- `src/store/conversation/conversationActions.ts`
- `src/store/conversation/conversationTypes.ts`
- `src/utils/conversationUtils.ts`
- `src/store/conversation/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/008-chat-message-window`.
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
