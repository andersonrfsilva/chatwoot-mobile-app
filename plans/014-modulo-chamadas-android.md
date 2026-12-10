# Plan 014: Harden the Android native call/cards module error paths

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- modules/chatwoot-calls src/services/voice/callEngine.ts src/services/voice/specs`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: HIGH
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

Finding IDs: APP-CORRECTNESS-10, APP-CORRECTNESS-15, APP-CORRECTNESS-16, APP-CORRECTNESS-20

### [CORRECTNESS-10] Keep Android card cleanup failures out of Redux and FCM callbacks

- **Evidence**: `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/ConversationCards.kt:21–39` — cleanup enumerates/cancels notifications before clearing persisted identity; a failing platform call skips the preference clear, whose commit result is also ignored. `modules/chatwoot-calls/src/index.ts:41–48` — synchronous native failures can escape the JS wrapper. `src/hooks/useAndroidPushRegistration.ts:120–133` — cleanup runs from a Redux subscriber. `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt:15–20` — card receive is called without a failure boundary.
- **Impact**: A native cleanup error can escape logout dispatch and leave the previous native identity configured. A card renderer failure can abort FCM processing instead of dropping only that card.
- **Effort**: S.
- **Risk**: MED — order identity invalidation and visual cleanup without admitting the next session early.
- **Confidence**: MED — the exception paths are unguarded; device-specific failure frequency is unknown.
- **Fix sketch**: Invalidate identity independently of notification cleanup. Contain expected platform/renderer failures at the bridge and service boundaries, and keep ordinary FCM registration available when native capability setup fails.

### [CORRECTNESS-15] Release Android audio on every failed native connect

- **Evidence**: `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/ChatwootCallsModule.kt:32–43,182–195` — routing is acquired before options construction; construction is outside `try`, and the `Voice.connect` catch skips audio release on the legacy path. `src/services/voice/callEngine.ts:77–91` — the immediate JS catch clears the provider and rethrows without releasing native audio.
- **Impact**: Setup failure can leave communication mode or a routing token active. Later caller cleanup may hide the symptom, but the native error exit itself leaves state acquired.
- **Effort**: S.
- **Risk**: MED — cleanup must not release audio owned by a replacement call.
- **Confidence**: HIGH for the unbalanced exit; MED for persistent device symptoms.
- **Fix sketch**: Put options construction and connect under one native acquisition/rollback boundary. Release only the failed attempt's resources; verify both legacy and modern routing branches.

### [CORRECTNESS-16] Handle rejected Android Telecom hold and resume operations

- **Evidence**: `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/TelecomCalls.kt:158–191` — hold/resume returns `true` before the async result. Failed hold only clears `userHeld`; failed resume has no failure branch and has already cleared `userHeld`. `modules/chatwoot-calls/src/index.ts:171–177` — the wrapper documents that `true` delegates state changes to native.
- **Impact**: A rejected operation has no terminal result for the consumer. The call can stay held or unheld contrary to the tap, and a failed resume can lose the manual hold marker.
- **Effort**: M.
- **Risk**: MED — preserve system-driven hold and automatic resume behavior.
- **Confidence**: MED — inspect behavior on rejected operations on actual Telecom devices.
- **Fix sketch**: Expose the operation result or emit an explicit failure event. Change the manual hold marker only on success or restore it on failure.

### [CORRECTNESS-20] Verify that failed Android notification posts leave a usable call surface

- **Evidence**: `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt:27–40,72–89` — the service records ringing state and requests Telecom before posting the notification; it warms the JS service only after `show` returns. `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt:122–128` — deferred posting swallows errors but still reports success. `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/ChatwootCallsModule.kt:177–180` — that success causes the app ringer to stop.
- **Impact**: If notification posting fails and Telecom supplies no usable surface, a background call can be silent or unreachable. The deferred path can report a handoff that never happened.
- **Effort**: M.
- **Risk**: MED — avoid duplicate ringing and preserve lock-screen behavior.
- **Confidence**: LOW — investigate denied permission, disabled channel, and actual post failure separately on Android.
- **Fix sketch**: Verify what each surface reports under those conditions. If confirmed, stop the app ringer only after a real handoff and explicitly expire native ringing state when no surface can present the call.

Not covered: git/HEAD verification, builds, tests, typecheck, device or server execution; semantic `find` was unavailable, so file discovery used path globs and targeted reads. ActionCable internals, inbox-screen internals, generated projects, dependencies, Storybook, non-English locales, and an exhaustive line-by-line sweep outside the cited paths were not audited.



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
- `modules/chatwoot-calls/**`
- `src/services/voice/callEngine.ts`
- `src/services/voice/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/014-modulo-chamadas-android`.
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

## Native verification (this plan only)

There is no Android project build in the worktree and no `kotlinc` on PATH. Kotlin compilers are in
the Gradle cache, e.g.
`/home/anderson/.gradle/caches/modules-2/files-2.1/org.jetbrains.kotlin/kotlin-compiler-embeddable/2.1.20/*/kotlin-compiler-embeddable-2.1.20.jar`,
and the SDK is at `~/Android/Sdk/platforms/android-36/android.jar`. Before changing any `.kt` file,
try to establish a compile check for the files you will touch (plan 004 compiled
`ConversationCardPayload.kt` + its check this way). If a compile check for a given Kotlin file is not
achievable (Expo/React Native dependencies unavailable), keep Kotlin edits to self-evidently safe
shapes (wrapping existing calls in try/catch with the same types, adding `finally` releases that call
existing methods) and mark the finding `FIXED (Kotlin not compiled — needs device build)`.
Never change Android manifests, Gradle files or public JS/TS signatures of the module.
