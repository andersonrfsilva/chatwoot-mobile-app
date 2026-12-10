# Plan 013: Bind session, account switch, logout and push registration to the right session

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/hooks/specs src/hooks/useAndroidPushRegistration.ts src/navigation/index.tsx src/navigation/specs src/navigation/tabs/Tabs.tsx src/screens/conversations/components/conversation-actions/UpdateLabels.tsx src/screens/settings src/services/APIService.ts src/services/specs src/store/auth src/store/contact/contactConversationSlice.ts src/store/contact/contactLabelSlice.ts src/store/inbox/inboxSlice.ts src/store/index.ts src/store/label src/store/persistConfig.ts src/store/settings src/store/specs src/store/team/teamSlice.ts src/utils/accountUtils.ts src/utils/specs`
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

Finding IDs: APP-CORRECTNESS-01, APP-CORRECTNESS-02, APP-CORRECTNESS-03, APP-CORRECTNESS-04, APP-CORRECTNESS-05, APP-CORRECTNESS-11, APP-CORRECTNESS-12, APP-CORRECTNESS-13, APP-CORRECTNESS-14, APP-CORRECTNESS-19

### [CORRECTNESS-01] Bind HTTP completions to the session that sent them

- **Evidence**: `src/services/APIService.ts:22–30,88–141` — ordinary requests have no session guard; the account check compares only numeric IDs, returns false when there is no active account, and is bypassed for explicit-account requests. `src/store/auth/authService.ts:71–85` — profile reads and preference writes use unscoped profile routes. `src/store/auth/authSlice.ts:143–198` — their fulfilled handlers can write `auth.user` after logout. `src/store/auth/authSelectors.ts:14` — navigation treats any non-null user as signed in.
- **Impact**: A delayed profile success can reopen the signed-in UI without credentials or overwrite a newly signed-in user's profile. An old 401 can log out a new session. An A→B→A switch also accepts responses from the first visit to A.
- **Effort**: M.
- **Risk**: MED — cross-account call requests must remain valid where intentional.
- **Confidence**: HIGH.
- **Fix sketch**: Capture session and installation identity for every authenticated request, plus account generation for current-account UI reads. Reject stale completions before reducer writes or global 401 handling. Require usable auth headers as well as a user for signed-in navigation.

### [CORRECTNESS-02] Keep old account data out of the new account's controls

- **Evidence**: `src/utils/accountUtils.ts:39–63` — switch clears selected slices but leaves inboxes, labels, teams, contact labels/history, and notification settings. `src/store/inbox/inboxSlice.ts:15–28` and `src/store/team/teamSlice.ts:14–28` — pending and rejected fetches keep previous entities. `src/screens/conversations/components/conversation-actions/UpdateLabels.tsx:58–70` — the label picker reads current store labels and uses them in bulk writes. `src/store/contact/contactLabelSlice.ts:12–29` and `src/store/contact/contactConversationSlice.ts:12–34` — contact caches have no account key or switch reset.
- **Impact**: Agents can see the previous account's choices during loading or indefinitely after fetch failure. Bulk actions can be built from stale labels. Contact details can retain history or labels for the same numeric cache key.
- **Effort**: M.
- **Risk**: MED — keep user preferences and deliberate call state across switches.
- **Confidence**: HIGH.
- **Fix sketch**: Reset or re-key account-scoped data as part of the same account transition, including account-specific settings. Gate writes until the current account's options are loaded; test with a failed bootstrap and overlapping fixture IDs.

### [CORRECTNESS-03] Prevent profile mutations from reversing an account switch

- **Evidence**: `src/store/auth/authService.ts:78–91` — availability, work preferences, and account selection use global profile routes. `src/store/auth/authSlice.ts:176–198` — mutation completions merge the entire returned user, and availability applies its requested value to the resulting active account. `src/screens/settings/hooks/useWorkPreferences.ts:17–26` — a failed optimistic write restores a snapshot through an action that targets whichever account is now active (`src/store/auth/authSlice.ts:94–108`).
- **Impact**: Change preferences in A, switch to B, then let A's request complete. A success can restore A as active or apply A's availability to the wrong account; a rejection can overwrite B's preferences.
- **Effort**: M.
- **Risk**: MED — preserve valid server updates for the account actually modified.
- **Confidence**: HIGH.
- **Fix sketch**: Apply success and rollback to the account in the original request. Keep profile mutation payloads from changing the app's selected account and ignore superseded optimistic writes.

### [CORRECTNESS-04] Guarantee local sign-out when cleanup fails

- **Evidence**: `src/screens/settings/SettingsScreen.tsx:266–276` — Android registration stops before cookie/history deletion and remote cleanup; local logout happens only after all awaits, with no `finally`. `src/store/settings/settingsService.ts:55–57` — subscription DELETE has no explicit timeout. `src/services/APIService.ts:132–134` — automatic expiry dispatches logout directly and bypasses the UI cleanup sequence.
- **Impact**: A storage rejection leaves the user signed in with Android registration stopped. A stalled DELETE delays sign-out indefinitely. Automatic expiry leaves cookie/history cleanup undone and does not attempt server-side subscription removal.
- **Effort**: M.
- **Risk**: MED — native call teardown and authenticated unregister operations have ordering constraints.
- **Confidence**: HIGH.
- **Fix sketch**: Centralize session teardown. Bound authenticated cleanup, guarantee local cleanup and logout despite individual failures, and do not send DELETE with cleared or replacement credentials.

### [CORRECTNESS-05] Preserve cached account selection only after server confirmation

- **Evidence**: `src/utils/accountUtils.ts:60–63` — selection changes locally, dispatches `setActiveAccount`, and returns success without observing the result. `src/screens/settings/SettingsScreen.tsx:240–243` — the UI replaces the stack immediately. `src/store/auth/authSlice.ts:143–160,225–236` — profile refresh preserves a locally selected member account, and no `setActiveAccount` completion reconciles the optimistic choice.
- **Impact**: A failed server write leaves the client showing B while the server's active account remains A. Rapid switches can also leave the server with a different final choice if it processes writes out of order.
- **Effort**: M.
- **Risk**: MED — deep links and call-related switching rely on local navigation timing.
- **Confidence**: HIGH for unchecked failure; MED for ordering on the deployed server.
- **Fix sketch**: Make the account-selection write latest-wins and observable. Reconcile or visibly retry a failed current selection without rolling back a newer choice.

### [CORRECTNESS-11] Keep VoIP and FCM registration tied to the originating iOS session

- **Evidence**: `src/navigation/tabs/Tabs.tsx:75–87` — permission/readiness work dispatches iOS registration after awaits without a session check. `src/store/settings/settingsActions.ts:129–166` — FCM waits, reads a token, and supplies an always-true guard; VoIP also awaits metadata before posting. `src/store/settings/settingsService.ts:36–53` — only Android FCM passes a session guard to HTTP. `src/store/settings/settingsSlice.ts:99–107` — old FCM results can replace or clear the current token.
- **Impact**: Rapid logout/relogin or an installation change can register on the replacement session or allow a late result to alter the token used for logout. A late VoIP POST can race the logout DELETE.
- **Effort**: M.
- **Risk**: MED — preserve APNs/VoIP registration and logout order.
- **Confidence**: HIGH.
- **Fix sketch**: Apply the same originating-session checks and POST-before-DELETE ordering to iOS FCM and VoIP. Guard state changes on both fulfillment and rejection.

### [CORRECTNESS-12] Don’t lose Android unregister state after a restart

- **Evidence**: `src/hooks/useAndroidPushRegistration.ts:29–36,54–60,134–141` — the hook starts without a confirmed token and can return only a token confirmed in the current mount. `src/screens/settings/SettingsScreen.tsx:266–275` — Android does not use the saved token when the hook returns none. `src/store/index.ts:53–58` — the settings slice survives logout, so its saved token is not safely attributable as-is.
- **Impact**: If the server already has this installation's subscription, restarting and signing out before the new registration succeeds leaves the subscription behind. Native card identity cleanup does not remove a remote subscription or prevent legacy FCM display.
- **Effort**: M.
- **Risk**: MED — never use a token recorded for another user or installation.
- **Confidence**: HIGH for the missing DELETE; MED for delivery after logout, which depends on server and payload mode.
- **Fix sketch**: Persist a confirmed registration record scoped to user and installation, separate from retry state. Use it for best-effort unregister and clear it only according to an explicit teardown policy.

### [CORRECTNESS-13] Honor foreground retry when it races an Android registration failure

- **Evidence**: `src/hooks/useAndroidPushRegistration.ts:46–84,113–120` — foreground handling checks `retry` before a pending POST may have failed. A later transient rejection requeues the same token, but completion schedules again only for a different token or generation.
- **Impact**: If the app returns to foreground just before the POST fails, the registration can remain pending while the agent stays in the foreground. The next background/foreground cycle or rotation is then required.
- **Effort**: S.
- **Risk**: LOW — retain the no-polling policy and avoid retry loops.
- **Confidence**: HIGH.
- **Fix sketch**: Give each foreground transition a consumable retry generation. Use it once when the running attempt settles, including after a failed initial token read.

### [CORRECTNESS-14] Make the session-storage split recoverable across partial writes

- **Evidence**: `src/store/persistConfig.ts:17–23,43–55,68–78` — the nested reducers fall back only on a missing nested entry, using the original root snapshot. `src/store/index.ts:32–45` — root persistence can rewrite the legacy entry without either session slice. `src/store/specs/persistConfig.spec.ts:78–103` — the migration test waits for a successful full flush.
- **Impact**: A process death or failed write during the split may leave a root already stripped of session data but with only one nested entry committed. Restart could lose the session or restore auth without its original self-hosted URL.
- **Effort**: M.
- **Risk**: MED — recovery must not revive a session intentionally cleared on logout.
- **Confidence**: LOW — investigate storage write ordering and failure behavior; no crash window was verified.
- **Fix sketch**: Fault-inject each nested and root write, then restart from the resulting disk state. If the window is confirmed, retain a migration fallback until both nested writes are durable, with an explicit signed-out marker taking precedence.

### [CORRECTNESS-19] Reject web links to inaccessible accounts instead of opening the current account

- **Evidence**: `src/navigation/index.tsx:78–95` — the native-card route rejects inaccessible accounts. `src/navigation/index.tsx:97–132` — the regular web route resolves the requested account but opens `ChatScreen` even when no switch is resolved. `src/utils/accountUtils.ts:66–79` — “already active” and “not accessible” both resolve to `null`.
- **Impact**: An old or shared web link for an inaccessible account can open a different conversation with the same display ID in the agent's current account, or show a misleading not-found error.
- **Effort**: S.
- **Risk**: LOW — preserve valid same-account links and the call veto.
- **Confidence**: HIGH.
- **Fix sketch**: Validate explicit account membership on web links before navigating. Distinguish absent account, already active, and inaccessible account.

> **Scope restriction for APP-CORRECTNESS-02**: For contact caches (contactLabelSlice, contactConversationSlice), only dispatch a reset from the account-switch path; if those slices lack a reset reducer you may add one minimal `reset` reducer to each (plan 012 also edits contactConversationSlice — keep your change to an added reducer only).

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
- `src/services/APIService.ts`
- `src/services/specs/**`
- `src/store/auth/**`
- `src/store/settings/**`
- `src/store/inbox/inboxSlice.ts`
- `src/store/team/teamSlice.ts`
- `src/store/label/**`
- `src/store/contact/contactLabelSlice.ts`
- `src/store/contact/contactConversationSlice.ts`
- `src/utils/accountUtils.ts`
- `src/utils/specs/**`
- `src/screens/settings/**`
- `src/screens/conversations/components/conversation-actions/UpdateLabels.tsx`
- `src/hooks/useAndroidPushRegistration.ts`
- `src/hooks/specs/**`
- `src/navigation/index.tsx`
- `src/navigation/specs/**`
- `src/navigation/tabs/Tabs.tsx`
- `src/store/index.ts`
- `src/store/persistConfig.ts`
- `src/store/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/013-sessao-conta-push`.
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
