# Plan 010: Fix message rendering, audio lifecycle and media performance

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/hooks/specs src/hooks/useImageDimensions.ts src/screens/chat-screen/ChatScreen.tsx src/screens/chat-screen/components/audio-recorder src/screens/chat-screen/components/message-components/AudioBubble.tsx src/screens/chat-screen/components/message-components/ComposedBubble.tsx src/screens/chat-screen/components/message-components/EmailBubble.tsx src/screens/chat-screen/components/message-components/ImageBubble.tsx src/screens/chat-screen/components/message-components/MessageAttachments.tsx src/screens/chat-screen/components/message-components/VideoBubble.tsx src/screens/chat-screen/components/message-components/specs src/screens/chat-screen/components/message-item`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P2
- **Effort**: M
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

Finding IDs: CHAT-CORRECTNESS-03, CHAT-CORRECTNESS-09, CHAT-CORRECTNESS-10, PERF-03, PERF-04, PERF-11, PERF-12, PERF-14

### [CORRECTNESS-03] Stop reporting failed deletions as successful

- **Evidence**: `src/screens/chat-screen/components/message-item/Message.tsx:404–412` — delete awaits the thunk dispatch without `.unwrap()` or action matching, then always shows a success toast.
- **Evidence**: `src/screens/chat-screen/components/message-item/Message.tsx:437–487` — Delete and Translate are available for rows with content, including local pending or failed rows with temporary IDs. `src/utils/messageUtils.ts:16–31` — optimistic IDs are strings generated on-device.
- **Impact**: Permission errors, network errors, and attempts to delete an unsent row can all look successful. An agent may believe a message was removed when it remains visible.
- **Effort**: S.
- **Risk**: LOW — distinguish local discard from server deletion.
- **Confidence**: HIGH.
- **Fix sketch**: Show success only after a fulfilled delete. Require a persisted message ID for server actions; handle local failed-row removal separately if the UI offers it.

### [CORRECTNESS-09] Stop audio playback only from the owning row

- **Evidence**: `src/screens/chat-screen/components/message-components/AudioBubble.tsx:116–166` — every row’s unmount calls global `stopPlayer()` and then clears the global source, whether or not it owns playback. Start publishes playing state after an unguarded promise and has no rejection handler.
- **Evidence**: `src/screens/chat-screen/components/audio-recorder/AudioManager.ts:18–22,28–56,105–113` — playback state is global; stopping awaits native work before touching the global player and callback.
- **Impact**: Unmounting an unrelated audio row can cut off the current recording. Overlapping stop/start can reset the newer playback session, and a rejected start leaves the row showing its loading spinner indefinitely.
- **Effort**: M.
- **Risk**: MED — keep pause, seek, and interrupted-playback recovery working on Android and iOS.
- **Confidence**: HIGH.
- **Fix sketch**: Give each playback session an owner/generation. Stop and clear only the owned session, ignore late callbacks, and settle loading on startup failure.

### [CORRECTNESS-10] Stop and detach recording when the composer leaves

- **Evidence**: `src/screens/chat-screen/components/audio-recorder/AudioRecorder.tsx:25,78–136` — a module-level recorder starts after asynchronous permission, registers a callback, and has no effect cleanup. Permission denial does not exit recorder mode.
- **Evidence**: `src/screens/chat-screen/components/audio-recorder/AudioRecorder.tsx:175–202` — a late stop/conversion completion can still call `onRecordingComplete`; the trash control is not gated by the send operation.
- **Impact**: Leaving the chat can leave a recording running or let a permission result start one after unmount. A late completion can dispatch a send from a composer the agent already left. Denial leaves recorder controls open without an active recording.
- **Effort**: M.
- **Risk**: MED — teardown must not stop a newer recording or discard a valid send already committed.
- **Confidence**: HIGH.
- **Fix sketch**: Give recording one lifecycle owner. Fence permission, start, and conversion completions; remove the listener and stop on teardown. Make send and discard mutually exclusive.

### [PERF-03] Stop subscribing every message row to the entire conversation

- **Evidence**: `src/screens/chat-screen/components/message-item/Message.tsx:345–365,411–415` — each rendered row selects the entire conversation but uses its channel, inbox ID, and reply permission. `src/screens/chat-screen/ChatScreen.tsx:92–109,121–136` — the wrapper and screen also subscribe to the whole entity for narrower needs.
- **Impact**: Message insertion, delivery updates, and metadata changes can rerender unchanged visible rows and the chat shell. Row memoization alone cannot block a changed selector result.
- **Effort**: S.
- **Risk**: LOW — retain channel fallback, reply permission, and the missing-conversation state.
- **Confidence**: HIGH.
- **Fix sketch**: Select the fields each subscriber actually reads, or pass stable shared fields into memoized rows. Keep message history subscribed at the list boundary.

### [PERF-04] Resolve quoted replies without subscribing to the whole history per bubble

- **Evidence**: `src/screens/chat-screen/components/message-components/ComposedBubble.tsx:25–42` — every composed bubble subscribes to the full sorted message array, including attachment-only bubbles; quoted bubbles run `messages.find` when that array changes. `src/screens/chat-screen/components/message-item/Message.tsx:574–608` — attachments and replies both take this path.
- **Impact**: One history change invalidates composed bubbles even if they have no quote or their quote is unchanged. With \(r\) mounted quote bubbles and \(n\) loaded messages, quote resolution can perform \(O(rn)\) work on that update.
- **Effort**: M.
- **Risk**: LOW — preserve unloaded-quote behavior and updates when the quoted message changes.
- **Confidence**: HIGH.
- **Fix sketch**: Build one lookup keyed by message-array identity, preserving displayed duplicate precedence. Have only quote previews subscribe to the referenced message rather than the whole array.

### [PERF-11] Bound and coalesce attachment dimension probes

- **Evidence**: `src/hooks/useImageDimensions.ts:13–47` — the module-level URL map has no eviction or in-flight sharing; a cache miss calls `RNImage.getSize`, and the result is cached only while the consumer remains mounted. `src/screens/chat-screen/components/message-components/ImageBubble.tsx:8–19` — the row probes dimensions and independently renders the same URI with `expo-image`.
- **Impact**: A cold attachment can trigger multiple dimension probes during rapid recycling or concurrent rendering. The URI map grows for the life of the process, and a reused row can briefly calculate layout using dimensions from its previous URI. Static review does not establish that the two native image paths issue separate HTTP transfers.
- **Effort**: M.
- **Risk**: MED — preserve aspect ratio, fallback layout, and stale-result protection.
- **Confidence**: HIGH for cache and state behavior; MED for network impact.
- **Fix sketch**: Use server-provided dimensions when available. Otherwise associate results with their URI, coalesce misses, and bound the cache. Do not replace `expo-image` on the assumption it lacks caching.

### [PERF-12] Investigate native players created before a video is opened

- **Evidence**: `src/screens/chat-screen/components/message-components/VideoBubble.tsx:17–41,86–106,114–135` — both the full bubble and 72-pixel thumbnail instantiate a player with a remote URI and mount a `VideoView` before user interaction. `src/screens/chat-screen/components/message-components/MessageAttachments.tsx:86–95` — both are used directly as attachment previews.
- **Impact**: Scrolling through video-heavy history can initialize multiple players without playback intent. Network reads, decoder allocation, and memory cost on Android are unmeasured.
- **Effort**: M.
- **Risk**: MED — preview availability, fullscreen entry, and playback teardown could regress.
- **Confidence**: MED.
- **Fix sketch**: Measure player count and transfer volume in a media-heavy thread. If material, render a cached poster or play affordance first and create the player on demand.

### [PERF-14] Investigate full-size email WebViews on the chat scrolling path

- **Evidence**: `src/screens/chat-screen/components/message-components/EmailBubble.tsx:53–70,76–121` — each applicable email row splits quoted content and computes HTML/style inputs, then mounts a height-measuring WebView for non-Markdown email. `src/screens/chat-screen/components/message-list/MessagesList.tsx:151–153` — the list pools all non-date rows under one item type.
- **Impact**: An email-heavy chat can mount multiple native WebViews while scrolling. Parent renders also repeat preprocessing even when the HTML source memo hits. Whether specialized pools or a lighter preview would save more than they cost is unknown.
- **Effort**: M.
- **Risk**: MED — preserve HTML fidelity, quote behavior, measured height, and link routing.
- **Confidence**: LOW — investigate native allocation and render time before planning a fix.
- **Fix sketch**: Profile mixed and email-heavy threads on Android; separate WebView construction cost from JS preprocessing. Use the result to choose between tighter row memoization, a distinct recycler type, or a lighter inline preview.

> **Scope restriction for PERF-14**: Only EmailBubble.tsx is yours; do not edit MessagesList.tsx (owned by plan 008).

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
- `src/screens/chat-screen/components/message-item/**`
- `src/screens/chat-screen/components/message-components/AudioBubble.tsx`
- `src/screens/chat-screen/components/message-components/ComposedBubble.tsx`
- `src/screens/chat-screen/components/message-components/ImageBubble.tsx`
- `src/screens/chat-screen/components/message-components/VideoBubble.tsx`
- `src/screens/chat-screen/components/message-components/MessageAttachments.tsx`
- `src/screens/chat-screen/components/message-components/EmailBubble.tsx`
- `src/screens/chat-screen/components/message-components/specs/**`
- `src/screens/chat-screen/components/audio-recorder/**`
- `src/screens/chat-screen/ChatScreen.tsx`
- `src/hooks/useImageDimensions.ts`
- `src/hooks/specs/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/010-chat-media-render`.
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
