# Plan 006: Add "Clear read" to the Inbox and stop false success toasts

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 1db5295e..HEAD -- src/store/notification src/screens/inbox src/i18n/en.json src/i18n/pt_BR.json`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (destructive server action)
- **Depends on**: none
- **Category**: direction + bug
- **Planned at**: commit `1db5295e`, 2026-12-10

## Why this matters

The Inbox lists read and unread notifications together forever (the list request explicitly asks for
`includes[]=read`), so agents scroll through already-handled items. The only removal today is a
per-row swipe delete. Chatwoot's server already offers a bulk "delete read notifications" endpoint
(used by the web dashboard); the mobile app never wired it. Separately, Mark all as read, Mark as
unread and Delete show a success toast even when the request failed.

## Current state

### Server contract (verified in Chatwoot 4.15.1 server source)

- Route: `POST /api/v1/accounts/:account_id/notifications/destroy_all` with JSON body `{ "type": "read" }`.
- Server: `Notification::DeleteNotificationJob.perform_later(user, account, type: :read)`, which runs
  `notifications.where.not(read_at: nil).destroy_all` — **asynchronously**, for the current user and
  account. A notification marked unread meanwhile (`read_at` back to nil) is not deleted.
- The web dashboard calls it as `axios.post(`${url}/destroy_all`, { type })`.

### Mobile code

`src/store/notification/notificationService.ts` — account-scoped calls through `apiService`
(the `notifications/...` path is prefixed with the account automatically):

```ts
  static async markAllAsRead(): Promise<void> {
    await apiService.post(`notifications/read_all`);
  }
  ...
  static async delete(notificationId: number): Promise<void> {
    await apiService.delete(`notifications/${notificationId}`);
  }
```

`src/store/notification/notificationAction.ts:64-73` — thunk pattern to copy:

```ts
  markAllAsRead: createAsyncThunk<void, void>(
    'notifications/markAllAsRead',
    async (_, { rejectWithValue }) => {
      try {
        await NotificationService.markAllAsRead();
      } catch (error) {
        return rejectWithValue(error);
      }
    },
  ),
```

`src/store/notification/notificationSlice.ts` — entity adapter state with `revision` and per-row
`versions`. A fetch that started before a local change drops rows whose
`versions[id] > fetchRequest.revision` (`:106-117`). The per-row delete reducer (`:144-148`):

```ts
      .addCase(notificationActions.delete.fulfilled, (state, action: PayloadAction<number>) => {
        state.revision += 1;
        state.versions[action.payload] = state.revision;
        notificationsAdapter.removeOne(state, action.payload);
      })
```

A row is read when `notification.readAt` is truthy (see `selectUnreadNotifications` in
`notificationSelectors.ts:23-25`: `notifications.filter(notification => !notification.readAt)`).

`src/store/notification/notificationSelectors.ts:45-58` — `getFilteredNotifications` sorts the
memoized `selectAll` array **in place**: `return notifications.sort(comparator[sortOrder]);`.

`src/screens/inbox/InboxScreen.tsx:268-274` — false success toast:

```tsx
  const markAllAsRead = useCallback(async () => {
    await dispatch(notificationActions.markAllAsRead());
    showToast({
      message: i18n.t('NOTIFICATION.ALERTS.MARK_ALL_READ'),
    });
  }, [dispatch]);
```

It passes `markAllAsRead` to `<InboxHeader markAllAsRead={markAllAsRead} />` twice (`:315`, `:320`).

`src/screens/inbox/components/InboxItemContainer.tsx:89-111` — mark-one already checks the result;
unread and delete do not:

```tsx
      const result = await dispatch(notificationActions.markOneAsRead(item.id));
      if (shouldShowToast && notificationActions.markOneAsRead.fulfilled.match(result)) {
  ...
  const markNotificationAsUnread = async () => {
    await dispatch(notificationActions.markAsUnread(item.id));
    showToast({ message: i18n.t('NOTIFICATION.ALERTS.MARK_AS_UNREAD') });
  };
  const onSwipeRightAction = async () => {
    await dispatch(notificationActions.delete(item.id));
    showToast({ message: i18n.t('NOTIFICATION.ALERTS.DELETE') });
  };
```

`src/screens/inbox/components/InboxHeader.tsx` — props `{ markAllAsRead: () => void }`; three layouts:
1. `actionItems` (`useMemo`, side toolbar, iOS) with a `SideToolbarButton` for mark-all;
2. split/iOS inline row with `GlassCircleButton` for mark-all inside `w-24 flex-row items-center`;
3. **Android** (last branch) — left cell:
   ```tsx
          <Animated.View style={tailwind.style('flex-1')}>
            <Pressable hitSlop={16} onPress={markAllAsRead}>
              <Icon icon={<DoubleCheckIcon />} size={24} />
            </Pressable>
          </Animated.View>
   ```
Icons come from `@/svg-icons`; `Trash` is exported there (`svg-icons/common/Trash.tsx`).

i18n: `NOTIFICATION.ALERTS.DELETE_ALL_READ` already exists in `en.json` ("All read notifications
deleted") and `pt_BR.json` ("Todas as notificações lidas foram excluídas"). `NOTIFICATION.CANCEL`
and `NOTIFICATION.DELETE` exist in both.

Confirmation dialogs elsewhere use React Native `Alert.alert` (e.g.
`src/screens/chat-screen/components/audio-recorder/AudioRecorder.tsx:125`).

## Commands you will need

The main checkout has no `node_modules`. In your worktree root run once:
`ln -s /home/anderson/.cache/chatwoot-notifications.hnCG94/node_modules node_modules`
(git-ignored; do not commit it).

| Purpose | Command | Expected on success |
|---|---|---|
| Tests (scoped) | `node_modules/.bin/jest src/store/notification src/screens/inbox` | all suites pass |
| Lint | `node_modules/.bin/eslint <changed .ts/.tsx files>` | exit 0 |
| Typecheck (scoped) | `node_modules/.bin/tsc --noEmit -p . 2>&1 \| grep -E '<changed file basenames>'` | no output (~113 unrelated pre-existing diagnostics exist elsewhere) |
| Format | `node_modules/.bin/prettier --write <changed files>` | exit 0 |

## Scope

**In scope**:
- `src/store/notification/notificationService.ts`
- `src/store/notification/notificationAction.ts`
- `src/store/notification/notificationSlice.ts`
- `src/store/notification/notificationSelectors.ts`
- `src/screens/inbox/InboxScreen.tsx`
- `src/screens/inbox/components/InboxHeader.tsx`
- `src/screens/inbox/components/InboxItemContainer.tsx`
- `src/i18n/en.json`, `src/i18n/pt_BR.json`
- `src/store/notification/specs/deleteAllRead.spec.ts` (create)

**Out of scope**:
- Inbox pagination/refresh logic (`clearAndFetchNotifications`, `revalidateNotifications`,
  `fetchNotifications` reducers) — separate known issues, separate plan.
- "Delete all" (including unread) — not requested.
- `InboxSortMenu.tsx`, `InboxFilters.tsx`, ActionCable handlers.

## Git workflow

- Branch: `advisor/006-inbox-limpar-lidas`
- Conventional commits, e.g. `feat(inbox): Clear read notifications`.
- Do NOT push.

## Steps

### Step 1: Service + thunk

`NotificationService.deleteAllRead()` → `await apiService.post('notifications/destroy_all', { type: 'read' });`
`notificationActions.deleteAllRead` → `createAsyncThunk<void, void>('notifications/deleteAllRead', …)`
copying the `markAllAsRead` try/catch/`rejectWithValue` pattern.

**Verify**: `node_modules/.bin/tsc --noEmit -p . 2>&1 | grep -E 'notification(Service|Action)'` → no output.

### Step 2: Reducer

On `deleteAllRead.fulfilled`: `state.revision += 1`; for every entity with a truthy `readAt`, set
`state.versions[id] = state.revision` and collect its id; `notificationsAdapter.removeMany(state, ids)`;
`state.totalCount = Math.max(0, state.totalCount - ids.length)`. Do not touch `unreadCount`.
(Bumping `versions` makes an in-flight page fetch drop these rows instead of re-adding them.)

**Verify**: covered by Step 5 tests.

### Step 3: Stop mutating the selector cache

In `getFilteredNotifications` return `[...notifications].sort(comparator[sortOrder])`.

**Verify**: `node_modules/.bin/jest src/store/notification` → all pass.

### Step 4: UI

- `InboxScreen.tsx`: make `markAllAsRead` show its toast only when
  `notificationActions.markAllAsRead.fulfilled.match(result)`. Add `clearRead` with `useCallback`:
  `Alert.alert(i18n.t('NOTIFICATION.CLEAR_READ_CONFIRM_TITLE'), i18n.t('NOTIFICATION.CLEAR_READ_CONFIRM_MESSAGE'), [{ text: i18n.t('NOTIFICATION.CANCEL'), style: 'cancel' }, { text: i18n.t('NOTIFICATION.DELETE'), style: 'destructive', onPress: async () => { const result = await dispatch(notificationActions.deleteAllRead()); showToast({ message: i18n.t(notificationActions.deleteAllRead.fulfilled.match(result) ? 'NOTIFICATION.ALERTS.DELETE_ALL_READ' : 'NOTIFICATION.ALERTS.DELETE_ALL_READ_FAILED') }); } }])`.
  Pass `clearRead={clearRead}` to both `<InboxHeader …/>` usages.
- `InboxHeader.tsx`: add prop `clearRead: () => void`; render a Trash button right after each
  mark-all button in all three layouts, with `accessibilityLabel={i18n.t('NOTIFICATION.CLEAR_READ')}`:
  `SideToolbarButton icon={<Trash />}` in `actionItems` (add `clearRead` to the memo deps);
  `GlassCircleButton icon={<Trash />}` in the split/iOS row; in the Android left cell wrap the two
  `Pressable`s in `<Animated.View style={tailwind.style('flex-row items-center gap-4')}>` and add
  `<Pressable hitSlop={16} onPress={clearRead} accessibilityRole="button" accessibilityLabel={…}><Icon icon={<Trash />} size={24} /></Pressable>`.
- `InboxItemContainer.tsx`: show the unread/delete toasts only when the corresponding
  `.fulfilled.match(result)` is true.
- i18n, both files, inside `NOTIFICATION`:
  en: `"CLEAR_READ": "Clear read"`, `"CLEAR_READ_CONFIRM_TITLE": "Clear read notifications?"`,
  `"CLEAR_READ_CONFIRM_MESSAGE": "Every read notification will be deleted. Unread ones stay."`;
  inside `NOTIFICATION.ALERTS`: `"DELETE_ALL_READ_FAILED": "Could not delete read notifications"`.
  pt_BR: `"CLEAR_READ": "Limpar lidas"`, `"CLEAR_READ_CONFIRM_TITLE": "Limpar notificações lidas?"`,
  `"CLEAR_READ_CONFIRM_MESSAGE": "Todas as notificações lidas serão excluídas. As não lidas continuam."`,
  `"DELETE_ALL_READ_FAILED": "Não foi possível excluir as notificações lidas"`.

**Verify**: `node_modules/.bin/jest src/screens/inbox` → all pass (update `InboxItemContainer.spec.tsx`
only if it asserts a toast after a rejected action — then assert no success toast).

### Step 5: Tests

Create `src/store/notification/specs/deleteAllRead.spec.ts`, modelled on
`src/store/notification/specs/notificationReadSync.spec.ts` (reducer + thunk with mocked service;
mock `@/utils/pushUtils` like that file does). Cases:
1. Thunk posts `notifications/destroy_all` with `{ type: 'read' }` (mock `apiService.post` or the
   service method and assert the call).
2. Fulfilled removes only rows with `readAt`, keeps unread rows, lowers `totalCount` by the removed
   count, leaves `unreadCount` unchanged.
3. A fetch started before the clear and fulfilled after it does not re-add the removed read rows
   (dispatch `fetchNotifications.pending` with a requestId, then `deleteAllRead.fulfilled`, then
   `fetchNotifications.fulfilled` for that requestId with page 1 containing a removed row).
4. Rejected leaves state unchanged.

**Verify**: `node_modules/.bin/jest src/store/notification src/screens/inbox` → all pass incl. 4 new tests.

### Step 6 (revision): Reload pagination after the server applies the clear

**Problem**: the Inbox uses offset pagination (`page=N`, local `pageNumber` in
`InboxScreen.tsx:55,136-139`). After a bulk clear, the read rows vanish server-side, so unread rows
that sat on page N+1 shift into pages the client already loaded. The next load-more then requests
page N+1 and skips them; socket delete events cannot bring them back. The server deletes in one
transaction inside an async job, and each destroyed row broadcasts `notification.deleted`
(`src/utils/actionCable.ts:93,294` → `removeNotification`) after commit. So the first
`removeNotification` after a successful clear means the server state has flipped.

Implement:
- `notificationSlice.ts`: add to state `clearReadPending: boolean` (initial `false`) and
  `reloadToken: number` (initial `0`). On `deleteAllRead.fulfilled` (in addition to Step 2) set
  `clearReadPending = true`. In `removeNotification`, when `clearReadPending` is true, set it false and
  `reloadToken += 1`. Add a plain reducer `requestNotificationsReload` that does the same (used by the
  timeout fallback). `resetNotifications` sets `clearReadPending = false` (do NOT reset `reloadToken`).
  Export selectors `selectClearReadPending` and `selectNotificationsReloadToken` from
  `notificationSelectors.ts`.
- `notificationPersistUtils.ts` is out of scope; if it lists persisted fields explicitly and the new
  fields break rehydration types, add them there with `false`/`0` (document as deviation).
- `InboxScreen.tsx` (`InboxList`):
  - `handleOnEndReached` must not load more while `clearReadPending` is true.
  - `useEffect` on `reloadToken`: skip the initial value (keep a ref of the first value); on change
    call `clearAndFetchNotifications(sortOrder)`.
  - Fallback when no socket event arrives (socket down, or the server had nothing to delete): when
    `clearReadPending` becomes true start a 5 s `setTimeout` that dispatches
    `requestNotificationsReload()` if still pending; clear the timer in the effect cleanup.

**Test** (extend `src/store/notification/specs/deleteAllRead.spec.ts`), multi-page mixed inbox:
state built from page 1 `[r1, u1, r2]` + page 2 `[u2, r3]` (r = readAt set, u = unread);
`deleteAllRead.fulfilled` → rows `[u1, u2]`, `clearReadPending` true, `reloadToken` unchanged;
`removeNotification` for `r1` → `clearReadPending` false, `reloadToken` +1; a second
`removeNotification` does not bump it again; `requestNotificationsReload` while not pending does not
bump; then `resetNotifications` + fresh page-1 fetch returning `[u1, u2, u3]` (u3 formerly on page 3)
→ all three present. Add one `InboxScreen`-free check that `resetNotifications` clears the pending flag.

**Verify**: `node_modules/.bin/jest src/store/notification src/screens/inbox` → all pass.

In-scope files for this step: `notificationSlice.ts`, `notificationSelectors.ts`, `InboxScreen.tsx`,
`specs/deleteAllRead.spec.ts` (and `notificationPersistUtils.ts` only under the condition above).

## Done criteria

- [ ] `node_modules/.bin/jest src/store/notification src/screens/inbox` exits 0, new spec present
- [ ] eslint exits 0 on changed files; tsc shows nothing for changed files
- [ ] `git diff --stat 1db5295e..HEAD` lists only in-scope files
- [ ] `grep -c '"CLEAR_READ"' src/i18n/en.json src/i18n/pt_BR.json` → 1 each

## STOP conditions

- Excerpts above do not match the live code.
- `apiService.post` does not prefix the account for `notifications/...` paths the way it does for
  `notifications/read_all`.
- Test 3 cannot pass without changing the fetch reducers (out of scope).
- A verification fails twice after a reasonable fix attempt.

## Maintenance notes

- The server deletes asynchronously; a page-1 refresh in the first seconds can briefly return rows
  the job has not deleted yet. The socket `notification.deleted` events remove them afterwards.
- If "Delete all" is wanted later, the same endpoint takes `{ type: 'all' }`.
