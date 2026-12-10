# Plan 009: Fix reply composer, attachments and participant edits

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. Do NOT update `plans/README.md`; the reviewer maintains it.
>
> **Drift check (run first)**: `git diff --stat 43eb5f90..HEAD -- src/screens/chat-screen/components/message-components/AttachedMedia.tsx src/screens/chat-screen/components/message-components/CommandOptionsMenu.tsx src/screens/chat-screen/components/reply-box src/screens/chat-screen/conversation-actions/components/UpdateParticipant.tsx src/store/conversation-participant src/store/conversation/sendMessageSlice.ts src/store/conversation/specs/sendMessageSlice.spec.ts src/utils/messageUtils.ts src/utils/specs/messageUtils.spec.ts`
> Then, for EVERY finding below, open each cited `file:line` and confirm the described code is
> still there. Line numbers came from an audit at commit 1db5295e; plans 005/006 shifted some
> lines in Message.tsx, ChatHeader.tsx, ConversationItemDetail.tsx, SettingsScreen.tsx and the
> notification store/Inbox — locate by symbol, not by line.

## Status

- **Priority**: P1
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

Finding IDs: CHAT-CORRECTNESS-01, CHAT-CORRECTNESS-02, CHAT-CORRECTNESS-11, CHAT-CORRECTNESS-12, CHAT-CORRECTNESS-13, CHAT-CORRECTNESS-16

### [CORRECTNESS-01] Preserve private-note mode when reply availability changes

- **Evidence**: `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:253–281` — when `canSendReply` changes to true, the effect writes `!!opensOnCall` to the private flag, regardless of the agent’s current choice.
- **Evidence**: `src/store/conversation/conversationSlice.ts:161–164` — an incoming message can set `canReply` to true. `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:419–429` — send takes the current private flag without requiring the agent to confirm a mode change.
- **Impact**: An incoming message can reopen a conversation while an agent is drafting an internal note. In a non-call chat, that draft silently becomes a public reply.
- **Effort**: S.
- **Risk**: MED — initial defaults and forced-note behavior must still work.
- **Confidence**: HIGH.
- **Fix sketch**: Keep reply availability separate from the chosen send mode. Reopening the public reply window should re-enable the toggle without changing the mode of an existing note.

### [CORRECTNESS-02] Include the selected To recipients in text-only email replies

- **Evidence**: `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:451–463` — the composer adds the selected To, CC, and BCC values to the send payload.
- **Evidence**: `src/utils/messageUtils.ts:94–121` — multipart serialization includes `to_emails`; JSON serialization drops it while retaining CC and BCC.
- **Impact**: A text-only reply silently ignores an explicitly selected To address, including the third-party sender the composer can populate automatically. Adding an attachment changes recipient behavior.
- **Effort**: S.
- **Risk**: LOW — keep the existing omission behavior when To is empty.
- **Confidence**: HIGH for the omitted request field; server fallback determines the final recipient.
- **Fix sketch**: Serialize To consistently across JSON and multipart. Test one text-only reply and one with an attachment using the same explicit recipients.

### [CORRECTNESS-11] Prevent the composer from silently dropping selected attachments

- **Evidence**: `src/screens/chat-screen/components/message-components/CommandOptionsMenu.tsx:36–68,194–201` — the photo picker advertises up to four selections but accepts only the first returned asset.
- **Evidence**: `src/store/conversation/sendMessageSlice.ts:80–96` — successive picks accumulate; send reset clears the whole array. `src/screens/chat-screen/components/message-components/AttachedMedia.tsx:244–270` — the preview displays all accumulated files.
- **Evidence**: `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:434–449,506–511,638–673` — the expanded composer can add more files, but send uses only `attachedFiles[0]` and clears the draft.
- **Impact**: The agent can select or preview multiple attachments, get a successful send, and unknowingly omit all but one.
- **Effort**: S to enforce the existing single-file contract.
- **Risk**: LOW — make replacement or rejection of a second file explicit.
- **Confidence**: HIGH.
- **Fix sketch**: Limit the picker to one asset and enforce one staged attachment throughout the composer until multiple uploads are implemented end to end.

### [CORRECTNESS-12] Bind attachment picker completions to the initiating draft

- **Evidence**: `src/screens/chat-screen/components/message-components/CommandOptionsMenu.tsx:36–105,128–154,194–201` — native picker results dispatch attachments without identifying the originating conversation or composer.
- **Evidence**: `src/store/conversation/sendMessageSlice.ts:22–35,80–88` — attachments use one global array. `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:284–295,434–449` — mount/unmount clears that array, but a later picker completion can repopulate it and be sent by another chat.
- **Impact**: If navigation, account switching, or tablet layout changes while a picker is open, its late result can appear in a different conversation’s draft. Sending it risks disclosing the wrong file.
- **Effort**: M.
- **Risk**: MED — the inline composer and its expanded version intentionally share a draft.
- **Confidence**: MED — the state path is unguarded; interruption depends on native picker and navigation behavior.
- **Fix sketch**: Capture the owning draft and session when opening the picker. Apply its result only to that owner and discard stale completions after logout or draft replacement.

### [CORRECTNESS-13] Serialize whole-set participant edits

- **Evidence**: `src/screens/chat-screen/conversation-actions/components/UpdateParticipant.tsx:81–135` — each tap builds a replacement from the currently rendered participants; rows remain enabled during updates.
- **Evidence**: `src/store/conversation-participant/conversationParticipantService.ts:22–33` — the PUT sends the complete `user_ids` list. `src/store/conversation-participant/conversationParticipantSlice.ts:33–51` — both index and update responses replace cached participants without a freshness check.
- **Impact**: Rapidly adding two agents can lose one addition because both requests start from the same list. An older index response can also make a completed edit disappear from the UI and become the base for the next write.
- **Effort**: S.
- **Risk**: LOW — disable conflicting edits only for the affected conversation.
- **Confidence**: HIGH.
- **Fix sketch**: Share a per-conversation write gate across add/remove controls and ignore index results begun before an accepted mutation. Build each replacement from the latest accepted participant set.

### [CORRECTNESS-16] Initialize email recipients from the newest qualifying message

- **Evidence**: `src/store/conversation/conversationSelectors.ts:133–150` — the “last email” selector reverses stored insertion order instead of comparing timestamps.
- **Evidence**: `src/store/conversation/conversationSlice.ts:272–298` — recovery and search explicitly store messages newest-first. `src/screens/chat-screen/components/reply-box/ReplyBoxContainer.tsx:209–247` — a changed source message rebuilds the To/CC/BCC draft.
- **Impact**: Recovery or history navigation can select an older email from another sender and overwrite manually edited recipients while the agent is composing.
- **Effort**: S.
- **Risk**: MED — recipient defaults and user edits must remain distinct.
- **Confidence**: HIGH.
- **Fix sketch**: Choose the newest qualifying email by timestamp with a stable tie-breaker. Apply defaults without overwriting explicitly edited fields in a live draft.

> **Scope restriction for CHAT-CORRECTNESS-16**: ONLY the composer part: applying recipient defaults must not overwrite To/CC/BCC fields the agent already edited in the live draft. The selector part (newest email) is done by plan 007; do not edit conversationSelectors.ts.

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
- `src/screens/chat-screen/components/reply-box/**`
- `src/screens/chat-screen/components/message-components/CommandOptionsMenu.tsx`
- `src/screens/chat-screen/components/message-components/AttachedMedia.tsx`
- `src/utils/messageUtils.ts`
- `src/utils/specs/messageUtils.spec.ts`
- `src/store/conversation/sendMessageSlice.ts`
- `src/store/conversation/specs/sendMessageSlice.spec.ts`
- `src/screens/chat-screen/conversation-actions/components/UpdateParticipant.tsx`
- `src/store/conversation-participant/**`

**Out of scope**: everything else, in particular files owned by sibling plans 007–014 running in
parallel (shared store files are listed in exactly one plan). If a fix truly needs an
out-of-scope file, do NOT edit it: implement what you can, and list the needed change under
NOTES as "NEEDS <file>: <what>".

## Git workflow

- Your worktree is already on branch `advisor/009-chat-composer`.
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
