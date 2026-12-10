# Plan 011: Make Inbox fetch, counts and pagination robust

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/navigation/tabs/BottomTabBar.tsx src/navigation/tabs/CustomTabBar.tsx src/navigation/tabs/specs src/screens/inbox src/store/notification`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none. NOTE: plan 006 (already merged in your base) added clearReadPending/reloadToken, deleteAllRead and fenced pagination after a bulk clear — keep that behavior and its tests green.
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

Finding IDs: INBOX-CORRECTNESS-02, INBOX-CORRECTNESS-03, INBOX-CORRECTNESS-04, INBOX-CORRECTNESS-05, INBOX-CORRECTNESS-06, INBOX-CORRECTNESS-07, INBOX-CORRECTNESS-09, INBOX-CORRECTNESS-10, PERF-10, PERF-08

### [CORRECTNESS-02] Prevent refresh from dropping or skipping a page

- **Evidence**: `src/screens/inbox/InboxScreen.tsx:119–148` — focus/reconnect reconciliation and pagination use the same fetch thunk; the screen tracks reconciliation in `pendingFetch` but does not track load-more there. The local page advances before the request succeeds. `src/store/notification/notificationSlice.ts:96–103,132–142` — a new fetch replaces the sole accepted request ID; responses for the replaced ID are ignored.
- **Impact**: Returning to Inbox or reconnecting while page 2 is loading can replace it with page-1 reconciliation. Page 2 then never reaches the list, but the next load requests page 3. A failed load-more also advances past the failed page.
- **Effort**: M.
- **Risk**: MED — pagination, refresh, and account/sort resets share the fetch path.
- **Confidence**: HIGH.
- **Fix sketch**: Advance the page only when its response is accepted. Coordinate load-more and reconciliation for the active account and sort so a refresh cannot silently discard a page.

### [CORRECTNESS-03] Distinguish a failed fetch from an empty Inbox

- **Evidence**: `src/screens/inbox/InboxScreen.tsx:100–110,150–158,178–211` — mount, sort change, account change, and pull-to-refresh clear the list before fetching; the screen renders the empty message when no rows remain and loading stops. `src/store/notification/notificationSlice.ts:132–142` — rejection sets `error` and sets `isAllNotificationsRead` to `true`. `src/store/notification/notificationSelectors.ts:30–33` — an error selector exists, but the screen does not use it.
- **Impact**: A failed refresh can replace real notifications with “No notifications yet.” The reducer also records a read-state claim that the failed request did not establish.
- **Effort**: S.
- **Risk**: MED — retaining rows for a refresh must never retain another account’s rows during an account switch.
- **Confidence**: HIGH.
- **Fix sketch**: Preserve the current list on same-query refresh failure, show an error/retry state when no rows are available, and stop changing read status on fetch failure.

### [CORRECTNESS-04] Remove stale rows when reconciliation proves they are gone

- **Evidence**: `src/screens/inbox/InboxScreen.tsx:119–132` — focus, foreground, and reconnect reconciliation always fetch page 1. `src/store/notification/notificationSlice.ts:101–130` — reconciliation only upserts, including when the response is empty. `src/screens/inbox/specs/inboxReadSync.spec.tsx:77–110` — the existing regression test explicitly preserves previously loaded pages.
- **Impact**: If an agent deletes notifications elsewhere while this client misses the socket events, they can remain visible after reconnect. Even a response reporting zero notifications leaves the old rows on screen. This would also leave stale rows on other clients after a bulk clear if they miss deletion events.
- **Effort**: M.
- **Risk**: MED — absence from page 1 does not prove deletion when older pages exist.
- **Confidence**: HIGH.
- **Fix sketch**: Clear stale rows when an accepted response proves the result set is empty. For nonempty responses, reconcile only the range the server response can establish, or explicitly invalidate and reload the loaded window.

### [CORRECTNESS-05] Keep notification counts authoritative after deletion and concurrent changes

- **Evidence**: `src/store/notification/notificationSlice.ts:55–73,143–147` — HTTP delete removes the entity without updating either count; the socket delete handler updates unread count but ignores the supplied total. `src/store/notification/notificationSlice.ts:101–121` — any revision change during a fetch skips both response counts, including after a local delete that updated neither. `src/store/notification/notificationTypes.ts:27–32` — the delete event contract carries both counts.
- **Impact**: Deleting an unread entry can leave the unread count and iOS app-icon badge too high when the socket event is missed. Total count can stay stale even when the delete event arrives.
- **Effort**: M.
- **Risk**: MED — local decrements and socket snapshots must not double-count the same mutation.
- **Confidence**: HIGH.
- **Fix sketch**: Consume authoritative event counts and reconcile counts after confirmed deletes when no authoritative counts are available. Test both HTTP/socket arrival orders and a delete with no socket event.

### [CORRECTNESS-06] Fence bulk-read and unread responses against later changes

- **Evidence**: `src/store/notification/notificationAction.ts:32–62,64–98` — mark-one captures a session/generation guard; bulk-read, unread, and delete do not. `src/store/notification/notificationSlice.ts:152–180` — bulk-read marks every entity present at fulfillment and zeros unread count; unread clears the current `readAt` without checking whether a newer event changed it. `src/services/APIService.ts:92–123` — implicit requests have a prior-account response check, but no notification generation or row-version guard.
- **Impact**: A notification delivered after the server processed Mark all as read but before its response reaches the client can be painted read and disappear from the unread count. A delayed unread response can also undo a later read event.
- **Effort**: M.
- **Risk**: MED — protecting newer changes must not discard valid confirmations for unaffected rows.
- **Confidence**: HIGH.
- **Fix sketch**: Reuse the existing session and row-version fencing where applicable. Apply bulk confirmation only to the state it can safely confirm, then reconcile counts. Carry the same session guard into any destructive bulk action.

### [CORRECTNESS-07] Make end-of-list handling reflect actual pagination

- **Evidence**: `src/store/notification/notificationSlice.ts:42–54,113–130` — reset leaves the old end-of-list flag intact, and successful pagination treats any payload of length `<= 15` as final. `src/screens/inbox/InboxScreen.tsx:84–94,142–148,172–177` — pagination requires a drag before it can start, while the footer shows a spinner whenever the list is ready and the end flag is false, even with no request running.
- **Impact**: The footer can show indefinite loading after a failed page request. If a supported server returns 15 rows per full page, pagination stops on the first full page. A page that fits without scrolling also depends on whether the device allows the drag required to unlock load-more.
- **Effort**: M.
- **Risk**: MED — page-size and short-list behavior can differ by server and device.
- **Confidence**: HIGH for the idle spinner and drag gate; LOW for whether supported servers hit the 15-row boundary.
- **Fix sketch**: Show the footer spinner only during load-more and reset pagination flags with the query. Verify the deployed server’s page contract before replacing the hard-coded cutoff; check a short list on an Android tablet.

### [CORRECTNESS-09] Keep the Inbox tab indicator separate from the app-icon badge

- **Evidence**: `src/navigation/tabs/Tabs.tsx:160–174` — Inbox uses `CustomTabBar` and defines no badge option. `src/navigation/tabs/CustomTabBar.tsx:1–5` — delegates to `BottomTabBar`. `src/navigation/tabs/BottomTabBar.tsx:47–67,181–203,292–310` — the renderer draws focused/unfocused icons without reading notification counts or rendering a badge. `src/utils/pushUtils.ts:30–34` — `updateBadgeCount` writes the iOS app-icon badge only.
- **Impact**: A nonzero Redux unread count produces no visible Inbox tab badge. The reducer’s badge updates do not supply an Android or iOS in-app tab indicator.
- **Effort**: S.
- **Risk**: LOW — keep OS badge behavior independent.
- **Confidence**: HIGH that the badge is absent; whether absence is a regression or a design decision was not established.
- **Fix sketch**: If the tab is intended to signal unread notifications, render the account’s authoritative unread count in the shared tab item. Do not derive it from the currently loaded rows.

### [CORRECTNESS-10] Verify account ownership and size limits of the persisted notification cache

- **Evidence**: `src/store/index.ts:32–44,51–57` — root persistence includes notifications and filters; logout resets application slices. `src/store/notification/notificationPersistUtils.ts:1–19` — rehydration preserves entities, counts, and pagination flags while clearing request bookkeeping. `src/screens/inbox/InboxScreen.tsx:96–110` — the list resets from a screen effect rather than validating the persisted cache’s owner before selecting it. `src/store/persistConfig.ts:24–43,69–85` — auth/settings persist separately, and the root read documents Android’s cursor-window limit.
- **Impact**: Independently restored session and cache state are not checked against each other before the list reads cached rows. Accumulated pages also contribute to a root entry that can fail to restore on Android. No cross-account flash or notification-specific size failure was verified.
- **Effort**: S to investigate; fix depends on what reproduces.
- **Risk**: MED — dropping the cache changes cold-start and offline behavior.
- **Confidence**: LOW for user-visible reproduction; HIGH that this cache is neither owner-validated nor bounded by the notification persistence repair.
- **Fix sketch**: Test cold start with independently restored account/cache state, and measure the notification contribution to a heavily paginated root entry. Use the result to decide whether to scope, cap, or stop persisting notification rows.

### [PERF-10] Avoid sorting the inbox and requesting a badge update on redundant read events

- **Evidence**: `src/store/notification/notificationSlice.ts:69–85` — known `notification.updated` events submit a `readAt` update regardless of equality, and any numeric unread count triggers `updateBadgeCount`. `src/store/notification/notificationSelectors.ts:42–55` — sorting depends on the complete notification array, so a changed `readAt` can invalidate ordering even though it is not a sort key.
- **Impact**: Bursts of read events can repeatedly sort loaded notifications; a repeated count still invokes the badge API. This is distinct from implementing read sync.
- **Effort**: M.
- **Risk**: MED — a repeated event may still need to fence an older HTTP snapshot; badge reconciliation must remain correct.
- **Confidence**: HIGH for the sort dependency and badge calls; MED for duplicate-event render frequency.
- **Fix sketch**: Preserve revision fencing independently of entity changes. Skip identical entity writes, verify whether equal counts need badge reconciliation, and measure whether ordered IDs independent of `readAt` are warranted.

### [PERF-08] Give FlashList rows stable IDs and move footer types out of render

- **Evidence**: `src/screens/inbox/InboxScreen.tsx:83–94,163–173,213–234` — the inbox recreates a `React.memo` component type and `renderItem` in render, and supplies no explicit key extractor. `src/screens/conversations/ConversationScreen.tsx:127–139,157–165,324–347` — the conversation list also recreates the footer type and has no explicit key extractor; its renderer captures the whole result for the next-row ID.
- **Impact**: The footer’s memo wrapper cannot preserve its identity across parent renders. When realtime ordering changes, the lists lack an explicit entity key to identify the same logical row, and inbox list updates replace the renderer even when its inputs are unchanged.
- **Effort**: S.
- **Risk**: MED — verify reorder anchoring, swipe state, and split-pane separators.
- **Confidence**: HIGH.
- **Fix sketch**: Use explicit notification and conversation ID extractors and a stable footer type or element. Stabilize the inbox renderer on its actual dependencies; avoid a second mapping pass solely to remove the next-row lookup.

> **Scope restriction for PERF-08**: ONLY the Inbox part (InboxScreen.tsx): stable keyExtractor and footer component defined outside render. ConversationScreen.tsx belongs to plan 012.

> **Scope restriction for INBOX-CORRECTNESS-06**: Reuse the existing session fence pattern of `markOneAsRead` (AccountScopedRequestConfig with sessionCurrent) — do NOT modify src/services/APIService.ts (owned by plan 013).

> **Scope restriction for INBOX-CORRECTNESS-09**: Render the badge from `state.notifications.unreadCount` in BottomTabBar.tsx/CustomTabBar.tsx only; do NOT edit src/navigation/tabs/Tabs.tsx (owned by plan 013).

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
- `src/store/notification/**`
- `src/screens/inbox/**`
- `src/navigation/tabs/BottomTabBar.tsx`
- `src/navigation/tabs/CustomTabBar.tsx`
- `src/navigation/tabs/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/011-inbox-robustez`.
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
