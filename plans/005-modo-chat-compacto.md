# Plan 005: Add an optional compact chat mode that looks closer to WhatsApp

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 1db5295e..HEAD -- src/store/settings src/screens/settings/SettingsScreen.tsx src/screens/conversations/components/conversation-item/ConversationItemDetail.tsx src/screens/chat-screen/components/chat-header/ChatHeader.tsx src/screens/chat-screen/components/message-item/Message.tsx src/i18n/en.json src/i18n/pt_BR.json`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `1db5295e`, 2026-12-10

## Why this matters

The owner's agents use this app on Android phones and a 7" Android tablet (600×1024 dp, so always the
single-pane Android layout, never the iOS/split branches). They asked for a chat UI closer to WhatsApp
with the visual excess removed, as an **optional setting, off by default**. With the setting off,
nothing may change. With it on: the conversation list drops the `#id`, label names and assignee
avatar; the chat header becomes one row (contact + inbox subtitle + status icon); and message bubbles
use WhatsApp-like colors (neutral incoming, green own replies), no avatar/name for the contact, and a
tighter time/ticks footer. Private notes (amber), failed messages (red), email, bot, template and
unsupported bubbles keep their current look.

## Current state

Stack: React Native 0.86 + Expo 57, TypeScript strict, Redux Toolkit, redux-persist, Tailwind through
`const tailwind = useTailwind()` (`tailwind.style('...')`, `tailwind.color('...')`, `tailwind.isDark`).
Android is the target. `IOS_DESIGN` (from `@/utils`) is `Platform.OS === 'ios'`.

### Settings slice (where the flag lives)

`src/store/settings/settingsSlice.ts` — the whole slice is persisted to AsyncStorage key
`persist:settings` (`src/store/persistConfig.ts`), installation-local, survives logout. Today:

```ts
// settingsSlice.ts:7-21
interface SettingsState {
  baseUrl: string;
  ...
  theme: Theme;
  version: string;
  pushToken: string;
}
// :41-43
  theme: 'system',
  version: '',
  pushToken: '',
// :56-58
    setTheme: (state, action: PayloadAction<Theme>) => {
      state.theme = action.payload;
    },
// :108
export const { resetSettings, setLocale, setTheme, setPushToken } = settingsSlice.actions;
```

`src/store/settings/settingsSelectors.ts:34`:
`export const selectTheme = createSelector(selectSettings, settings => settings.theme);`
Older persisted state will not contain the new key, so the selector must coerce `undefined` to `false`.

### Settings screen (where the toggle goes)

`src/screens/settings/SettingsScreen.tsx:309-354` builds `preferencesList: GenericListType[]`
(Appearance, Notifications, Change language, Switch account). Boolean rows elsewhere use this exact
contract (`:290-298`):

```tsx
    {
      title: i18n.t('SETTINGS.RECEIVE_CONVERSATIONS'),
      icon: <ChatIcon />,
      checked: workPreferences.accepts_conversations,
      ...
      onPressListItem: () => toggleWorkPreference('accepts_conversations'),
    },
```

`SettingsList` (`src/components-next/list-components/SettingsList.tsx`) renders `checked` as a
checkbox with accessibility state. Reuse `ChatIcon` (already imported in SettingsScreen.tsx).

### i18n

`src/i18n/en.json` has the `"SETTINGS"` block (`"PREFERENCES": "Preferences"` at ~line 470);
`src/i18n/pt_BR.json` has its `"SETTINGS"` block (`"PREFERENCES": "Preferências"` at ~line 265).
Add the key to BOTH files explicitly.

### Conversation list row

`src/screens/conversations/components/conversation-item/ConversationItemDetail.tsx` —
`ConversationItemDetailContent` is a `memo(..., isEqual)` component. Relevant code:

```tsx
// :83
  const hasLabels = labels.length > 0;
// :87
  const hasSLA = !!slaPolicyId && !!appliedSla && shouldShowSLA;
// :120-122
          <NativeView style={tailwind.style('flex-shrink-0')}>
            <ConversationId id={conversationId} />
          </NativeView>
// :131  {hasLabels || hasSLA ? ( ...third line with SLA, labels and `assignee` avatar (:174-182) )
// :185-206 else-branch: preview (2 lines) + `assignee` avatar (:194-202) + unread badge
```

### Chat header (Android branch)

`src/screens/chat-screen/components/chat-header/ChatHeader.tsx` — on Android `actionsInToolbar` is
false, and the component returns the inline branch at `:419-543`:
- Row 1 (`:421-475`): back chevron, `Pressable` with `Avatar` + name `Animated.Text` (`:430-446`),
  optional call button, optional dashboards overflow.
- Row 2 (`:477-538`, only when `showDetailsRow`): bordered inbox pill (`inboxName` + `channelIcon`,
  `:482-498`), SLA pill when `hasSla` (`:501-519`), status button with icon + `statusLabel`
  (`:520-535`, `onToggleChatStatus`, icon `isOpen ? <StatusResolvedIcon /> : <StatusOpenIcon />`).
`statusLabel` is computed at `:95-99`. `showDetailsRow` is false on the conversation-actions page;
keep that rule (status control only when `showDetailsRow`).

### Message bubbles

`src/screens/chat-screen/components/message-item/Message.tsx`:
- `variant()` (`:368-395`) picks `PRIVATE`, `EMAIL`, `ERROR`, `UNSUPPORTED`, `BOT`, else by type:
  INCOMING→`USER`, OUTGOING→`AGENT`, TEMPLATE→`TEMPLATE`, ACTIVITY→`ACTIVITY`.
  The variant is passed to the wrapper AND to child bubbles (`TextBubble`, `FileBubble`,
  `MarkdownBubble`, `AudioBubble`, `LocationBubble`, `CallBubble`, `ReplyMessageBubble`), which pick
  **white text for `USER`** and dark text for `AGENT`. Therefore a light background for contact
  messages requires presenting them with the `AGENT` variant, not just recoloring the bubble.
- `shouldShowAvatar()` (`:500-504`): false for activity and for right-aligned messages on Android.
- `MessageWrapper` (`:147-345`):
  ```tsx
  // :191-197
  const hasAvatar = IOS_DESIGN
    ? shouldShowAvatar && !item.sameSenderAsBelow
    : !shouldGroupWithPrevious && shouldShowAvatar;
  const isIndented = IOS_DESIGN
    ? shouldShowAvatar && !!item.sameSenderAsBelow
    : shouldGroupWithPrevious && orientation === ORIENTATION.LEFT;
  const isRight = orientation === ORIENTATION.RIGHT;
  const bubbleClass = tailwind.isDark ? ( ...darkVariantBaseMap... ) : variantBaseMap[variant];
  // :212
  const shouldShowTail = hasAvatar && !isRight && variant !== MESSAGE_VARIANTS.UNSUPPORTED;
  // :283-288 footer
              {(IOS_DESIGN || !shouldGroupWithPrevious) && (
                <View
                  style={tailwind.style(
                    'h-[27px] pt-[11px] pb-0.5 flex flex-row items-baseline',
  // :322
            {shouldShowTail ? <BubbleTail color={tailwind.color(bubbleClass) as string} /> : null}
  ```
  Note `isIndented` on Android does not depend on the avatar: if the avatar is hidden, the indent
  must be dropped too or grouped bubbles shift 32px right.

## Commands you will need

The main checkout has no `node_modules`. In your worktree root run once:
`ln -s /home/anderson/.cache/chatwoot-notifications.hnCG94/node_modules node_modules`
(git-ignored; do not commit it).

| Purpose | Command | Expected on success |
|---|---|---|
| Tests (scoped) | `node_modules/.bin/jest src/store/settings src/screens/conversations src/screens/chat-screen` | all suites pass |
| Lint (scoped) | `node_modules/.bin/eslint <changed .ts/.tsx files>` | exit 0 |
| Typecheck (scoped) | `node_modules/.bin/tsc --noEmit -p . 2>&1 \| grep -E '<changed file basenames>'` | no output (the repo has ~113 pre-existing diagnostics elsewhere caused by the dependency cache; ignore files you did not touch) |
| Format | `node_modules/.bin/prettier --write <changed files>` | exit 0 |

## Scope

**In scope** (the only files you should modify):
- `src/store/settings/settingsSlice.ts`
- `src/store/settings/settingsSelectors.ts`
- `src/screens/settings/SettingsScreen.tsx`
- `src/i18n/en.json`, `src/i18n/pt_BR.json` (add one key each)
- `src/screens/conversations/components/conversation-item/ConversationItemDetail.tsx`
- `src/screens/chat-screen/components/chat-header/ChatHeader.tsx`
- `src/screens/chat-screen/components/message-item/Message.tsx`
- `src/store/settings/specs/compactChat.spec.ts` (create)

**Out of scope** (do NOT touch):
- Child bubble components under `message-components/` — the variant swap in Step 5 makes them
  render dark text without edits.
- iOS and side-toolbar branches of `ChatHeader.tsx` (`:101-417`) — not used on Android.
- Reply box, Copilot, swipe actions, unread badge, typing indicator, delivery ticks logic.
- `persistConfig.ts` — no migration needed; the selector default covers old state.
- Other locale JSON files.

## Git workflow

- Branch: `advisor/005-modo-chat-compacto`
- Conventional commits, e.g. `feat(chat): Add optional compact chat mode` (repo style:
  `fix(chat): Follow new messages while at the bottom`).
- Do NOT push.

## Steps

### Step 1: Add the persisted flag

In `settingsSlice.ts`: add `compactChat: boolean;` to `SettingsState`, `compactChat: false` to
`initialState`, a reducer `setCompactChat: (state, action: PayloadAction<boolean>) => { state.compactChat = action.payload; }`,
and export it with the other actions. In `settingsSelectors.ts` add
`export const selectCompactChat = createSelector(selectSettings, settings => settings.compactChat === true);`

**Verify**: `node_modules/.bin/tsc --noEmit -p . 2>&1 | grep -E 'settingsSlice|settingsSelectors'` → no output.

### Step 2: Toggle row in Settings

In `SettingsScreen.tsx` read `const compactChat = useAppSelector(selectCompactChat);` next to the
other selectors and append to `preferencesList` (after the Appearance row):

```tsx
    {
      title: i18n.t('SETTINGS.COMPACT_CHAT'),
      icon: <ChatIcon />,
      checked: compactChat,
      onPressListItem: () => dispatch(setCompactChat(!compactChat)),
    },
```

Use the component's existing `dispatch`. Add `"COMPACT_CHAT": "Compact chat (WhatsApp style)"` to the
`SETTINGS` block of `en.json` and `"COMPACT_CHAT": "Chat compacto (estilo WhatsApp)"` to the
`SETTINGS` block of `pt_BR.json`.

**Verify**: `node -e "for (const f of ['src/i18n/en.json','src/i18n/pt_BR.json']) { const j=require('./'+f); if(!j.SETTINGS.COMPACT_CHAT) throw f }"` → exit 0.

### Step 3: Compact conversation row

In `ConversationItemDetailContent` read `const compact = useAppSelector(selectCompactChat);`
(import `useAppSelector` from `@/hooks`). Then:
- `const hasLabels = !compact && labels.length > 0;`
- Render `<ConversationId …/>` (`:120-122`) only when `!compact`.
- Render both assignee avatars (`:174-182` and `:194-202`) only when `!compact`.
Leave SLA, priority, channel icon, time, typing, preview and unread badge unchanged. With compact on
and no SLA, the row falls into the existing 2-line branch automatically.

**Verify**: `node_modules/.bin/jest src/screens/conversations` → all pass.

### Step 4: One-row Android header

In `ChatHeader.tsx` read `const compact = useAppSelector(selectCompactChat);` and change only the
inline branch (`:419-543`), only when `compact`:
- Inside the contact `Pressable` (`:430-446`) wrap the name in a column and, when `inboxName` is set,
  render a second line: `channelIcon` (size 14) + `inboxName`, `numberOfLines={1}`, style
  `text-[13px] font-inter-normal-20 text-gray-700`.
- In row 1, after the call button and before the overflow, when `showDetailsRow` render a
  `Pressable` with `hitSlop={8}`, `accessibilityRole="button"`, `accessibilityLabel={statusLabel}`,
  `onPress={onToggleChatStatus}`, style `h-8 w-8 items-center justify-center`, containing
  `<Icon icon={isOpen ? <StatusResolvedIcon /> : <StatusOpenIcon />} size={20} />`.
- Render row 2 only when `showDetailsRow && hasSla`, and inside it render only the SLA pill (no inbox
  pill, no status button).
With `compact` false the JSX must be exactly as before.

**Verify**: `node_modules/.bin/eslint src/screens/chat-screen/components/chat-header/ChatHeader.tsx` → exit 0.

### Step 5: WhatsApp-like bubbles

In `MessageComponent` (`Message.tsx`) read `const compact = useAppSelector(selectCompactChat);`.
1. In `variant()`, replace the final type mapping so that when `compact` is true an INCOMING message
   maps to `MESSAGE_VARIANTS.AGENT` instead of `USER` (only that one line of the mapping changes;
   private/email/error/unsupported/bot branches above it stay first).
2. `shouldShowAvatar()`: when `compact` and `messageType === MESSAGE_TYPES.INCOMING`, return false.
3. Pass `compact` to `MessageWrapper` as a new optional prop `compact?: boolean` (default false).

In `MessageWrapper`, when `compact`:
- `isIndented` (Android branch) must also require `shouldShowAvatar`:
  `shouldGroupWithPrevious && orientation === ORIENTATION.LEFT && (!compact || shouldShowAvatar)`.
- Bubble color: only when `!item.private` and `variant === MESSAGE_VARIANTS.AGENT`, override
  `bubbleClass`: right-aligned → light `bg-[#D9FDD3]`, dark `bg-[#005C4B]`; left-aligned → light
  `bg-gray-100` (unchanged), dark `bg-[#202C33]`. All other variants keep the existing maps.
  `BubbleTail` already reads `bubbleClass`, so it follows.
- Footer (`:285-288`): use `'pt-1 pb-0.5 flex flex-row items-baseline'` instead of
  `'h-[27px] pt-[11px] pb-0.5 flex flex-row items-baseline'`.
With `compact` false every class string must be identical to today.

**Verify**: `node_modules/.bin/jest src/screens/chat-screen` → all pass.

### Step 6: Regression test for the setting

Create `src/store/settings/specs/compactChat.spec.ts` (model on the plain reducer tests in
`src/store/settings/specs/`): reducer default is `false`; `setCompactChat(true)` sets it;
`selectCompactChat` returns `false` for a settings object without the key (old persisted state) and
`true` after the action.

**Verify**: `node_modules/.bin/jest src/store/settings` → all pass, including the new file.

## Test plan

- New: `src/store/settings/specs/compactChat.spec.ts` (3 cases above).
- Existing suites that must stay green: `src/screens/chat-screen/**/specs`, `src/screens/conversations/**/specs`, `src/store/settings/specs`.
- Visual check is done by the reviewer on the Android tablet; not required from the executor.

## Done criteria

- [ ] `node_modules/.bin/jest src/store/settings src/screens/conversations src/screens/chat-screen` exits 0
- [ ] `node_modules/.bin/eslint` on every changed .ts/.tsx file exits 0
- [ ] `tsc` shows no diagnostic in any changed file
- [ ] `git diff --stat 1db5295e..HEAD` lists only in-scope files
- [ ] `grep -c COMPACT_CHAT src/i18n/en.json src/i18n/pt_BR.json` → 1 each

## STOP conditions

- Excerpts above do not match the live code.
- `MessageWrapper` or a child bubble turns out to read the message type directly to choose white
  text for incoming messages (so the variant swap would leave white text on a light bubble).
- A change seems to require editing an out-of-scope file.
- A verification fails twice after a reasonable fix attempt.

## Maintenance notes

- Upstream merges touching `Message.tsx` color maps or `ChatHeader.tsx` inline branch will conflict;
  keep every compact change behind `compact` so the non-compact path stays byte-identical to upstream.
- Deferred: hiding Copilot in the composer and the iOS header branches (not used by this team).
