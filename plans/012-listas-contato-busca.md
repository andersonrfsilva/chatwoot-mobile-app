# Plan 012: Fix conversation list, contact details and search lifecycle bugs

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/components-next/common/swipeable/Swipeable.tsx src/navigation/split/ContactPane.tsx src/screens/contact-details src/screens/conversations src/screens/search src/store/contact/contactConversationActions.ts src/store/contact/contactConversationSlice.ts src/store/contact/specs src/store/conversation/conversationSelectedSlice.ts src/store/search`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW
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

Finding IDs: APP-CORRECTNESS-06, APP-CORRECTNESS-07, APP-CORRECTNESS-08, APP-CORRECTNESS-09, APP-CORRECTNESS-17, APP-CORRECTNESS-18, PERF-09, PERF-15, PERF-08

### [CORRECTNESS-06] Refetch contact details when the contact becomes available

- **Evidence**: `src/screens/contact-details/ContactDetailsScreen.tsx:121–129,176–187` — the contact ID can arrive from a conversation loaded after mount, but labels/history fetch only on mount. `src/navigation/split/ContactPane.tsx:9–28` — a new `route.key` is passed as data, not as a React remount key. `src/screens/contact-details/components/ContactPreviousConversations.tsx:26–40` — history spins until the cache has a record for that contact.
- **Impact**: A cold contact route or a reused tablet pane can show missing labels and an indefinite history spinner even after the contact ID is known.
- **Effort**: S.
- **Risk**: LOW — effect dependencies change; endpoints do not.
- **Confidence**: HIGH.
- **Fix sketch**: Fetch on resolved contact and account identity changes. Test an initially unknown contact and a prop change without remount.

### [CORRECTNESS-07] Distinguish failed contact history from an empty history

- **Evidence**: `src/store/contact/contactConversationActions.ts:13–24` — the thunk explicitly rejects failures. `src/store/contact/contactConversationSlice.ts:18–34` — rejection inserts `[]` and the loaded selector checks only record presence. `src/screens/contact-details/components/ContactPreviousConversations.tsx:36–57` — the resulting view says history is empty.
- **Impact**: A network, authorization, or cancellation failure is presented as “no previous conversations,” with no retry in the section.
- **Effort**: S.
- **Risk**: LOW — successful empty results still need their current presentation.
- **Confidence**: HIGH.
- **Fix sketch**: Model loading, failure, and successful empty results separately. Keep previously loaded history visible on refresh failure and provide retry.

### [CORRECTNESS-08] Retry the failed conversation page before advancing

- **Evidence**: `src/screens/conversations/ConversationScreen.tsx:209–222` — the fetch helper dispatches without returning or awaiting the request. `src/screens/conversations/ConversationScreen.tsx:258–269` — pagination advances local state before dispatching. The pull-to-refresh path at `:171–177` clears its indicator when the reset helper settles, not when the HTTP request settles.
- **Impact**: After page 2 fails, the next end-reached event can request page 3, silently leaving a gap. Pull-to-refresh can stop indicating progress while the replacement list is still loading.
- **Effort**: S.
- **Risk**: LOW — keep first-page recovery and pagination independent.
- **Confidence**: HIGH.
- **Fix sketch**: Return the actual request from the fetch helper. Advance the page only after success for the current account and filters; retry the same page after failure.

### [CORRECTNESS-09] Retain a reconnect signal received during list recovery

- **Evidence**: `src/screens/conversations/ConversationScreen.tsx:224–248` — recovery clears the dirty bit and checks it on completion, but the signal handler returns when a request is active *before* setting it. `src/screens/conversations/ConversationScreen.tsx:249–256` — dependencies can also abort the active request without restoring the consumed dirty bit.
- **Impact**: A second reconnect while the first recovery is in flight can leave an unobserved gap. Leaving the screen during recovery can cancel the only refresh without making it run again on focus.
- **Effort**: S.
- **Risk**: LOW — coalesce signals; do not introduce retry polling.
- **Confidence**: HIGH.
- **Fix sketch**: Record invalidation before the in-flight check and consume it only after a successful refresh for the current scope. Test a second disconnect/reconnect during a deferred response and abort on blur.

### [CORRECTNESS-17] Don’t leave a search loading when blur cancels its debounce

- **Evidence**: `src/screens/search/hooks/useSearchScreen.ts:134–144` — typing marks all sections loading immediately, before the debounced request exists. `src/screens/search/hooks/useSearchScreen.ts:347–357` — blur cancels the timer and aborts existing requests but does not reset or rerun the pending search. `src/screens/search/components/views/SearchContent.tsx:99–142,156–161` — loading and retry presentation depend on completion or cancellation state.
- **Impact**: Leave within the debounce window and return to a still-mounted search screen: sections can stay loading until the agent changes the text.
- **Effort**: S.
- **Risk**: LOW — preserve completed results when opening and returning from a result.
- **Confidence**: HIGH.
- **Fix sketch**: Represent pending debounce separately or restart a cancelled pending query on focus. Test blur before any request dispatch, not just abort after dispatch.

### [CORRECTNESS-18] Match search results to the request, not just the query text

- **Evidence**: `src/store/search/searchSlice.ts:76–132` — terminal actions compare only query text and append late pages without checking request ID. `src/screens/search/hooks/useSearchScreen.ts:124–144,197–236` — a query can change before cancellation runs, and the load-more guard uses render-time section state.
- **Impact**: An old result or abort can update a newer search using the same text. Back-to-back end-reached callbacks can append the same page twice.
- **Effort**: S.
- **Risk**: LOW — keep section paging and per-section retry independent.
- **Confidence**: HIGH for missing request identity; MED for duplicate callback frequency.
- **Fix sketch**: Track the current request ID per section and deduplicate the same page at dispatch time. Test repeated query text and two load-more callbacks before rerender.

### [PERF-09] Scope typing and bulk-selection subscriptions to each row

- **Evidence**: `src/screens/conversations/components/conversation-item/ConversationItemContainer.tsx:97–109` — each row instantiates a typing selector and subscribes to the entire bulk-selection map. `src/store/conversation/conversationTypingSlice.ts:43–46` — the typing selector reads the whole records map and allocates a fresh empty result on a miss. `src/store/conversation/conversationSelectedSlice.ts:66–70` — a row-specific selection predicate already exists.
- **Impact**: One bulk-selection toggle invalidates every mounted row subscribed to the map. Typing updates can also wake rows without typers; memoizing derived booleans inside the row does not prevent that render.
- **Effort**: S.
- **Risk**: LOW — preserve typing updates and bulk-selection behavior for the affected row.
- **Confidence**: HIGH.
- **Fix sketch**: Select the row’s selection boolean and typing array directly, using a shared empty typing array. Apply the same typing selector to the reply box, which also creates it during render.

### [PERF-15] Investigate swipe work that fans out to already-closed rows

- **Evidence**: `src/components-next/common/swipeable/Swipeable.tsx:162–184` — each mounted row reacts to the shared open index and calls `closeRow` on index changes for other rows, with no closed-position guard. `src/components-next/common/swipeable/Swipeable.tsx:209–263` — the active gesture also assigns a spring target on each eligible update.
- **Impact**: A swipe-open or close can ask multiple already-closed rows to start zero-target springs. This is UI-thread work, not a per-frame JS bridge claim.
- **Effort**: S.
- **Risk**: MED — a guard must not interfere with active gestures, rapid row handoff, or overswipe.
- **Confidence**: LOW — Reanimated may make zero-distance springs cheap; profile before changing gesture mechanics.
- **Fix sketch**: Trace one swipe in a populated list. If idle-row reaction work is measurable, guard already-closed rows before considering changes to active swipe springs.

Not covered: device profiling, runtime network/cache behavior, tests or git verification, generated native code, stories, or an exhaustive sweep of non-list components and selectors; `find` was unavailable, so discovery used scoped globs and direct source reads.

### [PERF-08] Give FlashList rows stable IDs and move footer types out of render

- **Evidence**: `src/screens/inbox/InboxScreen.tsx:83–94,163–173,213–234` — the inbox recreates a `React.memo` component type and `renderItem` in render, and supplies no explicit key extractor. `src/screens/conversations/ConversationScreen.tsx:127–139,157–165,324–347` — the conversation list also recreates the footer type and has no explicit key extractor; its renderer captures the whole result for the next-row ID.
- **Impact**: The footer’s memo wrapper cannot preserve its identity across parent renders. When realtime ordering changes, the lists lack an explicit entity key to identify the same logical row, and inbox list updates replace the renderer even when its inputs are unchanged.
- **Effort**: S.
- **Risk**: MED — verify reorder anchoring, swipe state, and split-pane separators.
- **Confidence**: HIGH.
- **Fix sketch**: Use explicit notification and conversation ID extractors and a stable footer type or element. Stabilize the inbox renderer on its actual dependencies; avoid a second mapping pass solely to remove the next-row lookup.

> **Scope restriction for PERF-08**: ONLY the ConversationScreen.tsx part.

> **Scope restriction for PERF-09**: Do not edit conversationTypingSlice.ts (owned by plan 007); change only how rows subscribe (ConversationItemContainer.tsx, conversationSelectedSlice.ts selectors).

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
- `src/screens/conversations/**`
- `src/screens/contact-details/**`
- `src/navigation/split/ContactPane.tsx`
- `src/store/contact/contactConversationActions.ts`
- `src/store/contact/contactConversationSlice.ts`
- `src/store/contact/specs/**`
- `src/screens/search/**`
- `src/store/search/**`
- `src/store/conversation/conversationSelectedSlice.ts`
- `src/components-next/common/swipeable/Swipeable.tsx`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/012-listas-contato-busca`.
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
