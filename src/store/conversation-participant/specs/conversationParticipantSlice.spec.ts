import reducer from '../conversationParticipantSlice';
import { conversationParticipantActions } from '../conversationParticipantActions';
import type { Agent } from '@/types';

const agent = (id: number) => ({ id, name: `A${id}` }) as Agent;
const run = (state: ReturnType<typeof reducer>, ...actions: Parameters<typeof reducer>[1][]) =>
  actions.reduce((acc, action) => reducer(acc, action), state);

const indexPending = (requestId: string) =>
  conversationParticipantActions.index.pending(requestId, { conversationId: 1 });
const indexDone = (requestId: string, participants: Agent[]) =>
  conversationParticipantActions.index.fulfilled({ participants, conversationId: 1 }, requestId, {
    conversationId: 1,
  });
const updatePending = (requestId: string) =>
  conversationParticipantActions.update.pending(requestId, { conversationId: 1, userIds: [1, 2] });
const updateDone = (requestId: string, participants: Agent[]) =>
  conversationParticipantActions.update.fulfilled({ participants, conversationId: 1 }, requestId, {
    conversationId: 1,
    userIds: [1, 2],
  });

describe('conversationParticipant slice', () => {
  it('ignores an index response that started before an accepted update finished', () => {
    const state = run(
      reducer(undefined, { type: '' }),
      indexPending('i1'),
      updatePending('u1'),
      updateDone('u1', [agent(1), agent(2)]),
      indexDone('i1', [agent(1)]),
    );
    expect(state.records[1]).toEqual([agent(1), agent(2)]);
    expect(state.uiFlags.loading).toBe(false);
  });

  it('ignores an index response that lands while an update is in flight', () => {
    const state = run(
      reducer(undefined, { type: '' }),
      updatePending('u1'),
      indexPending('i1'),
      indexDone('i1', [agent(1)]),
    );
    expect(state.records[1]).toBeUndefined();
  });

  it('applies an index response that started after the update was accepted', () => {
    const state = run(
      reducer(undefined, { type: '' }),
      updatePending('u1'),
      updateDone('u1', [agent(1), agent(2)]),
      indexPending('i2'),
      indexDone('i2', [agent(1), agent(2), agent(3)]),
    );
    expect(state.records[1]).toEqual([agent(1), agent(2), agent(3)]);
  });

  it('skips a second update while one is in flight without clearing its flag', () => {
    const skipped = conversationParticipantActions.update.rejected(
      null,
      'u2',
      { conversationId: 1, userIds: [1, 2, 3] },
      undefined,
      undefined,
    );
    const state = run(reducer(undefined, { type: '' }), updatePending('u1'), {
      ...skipped,
      meta: { ...skipped.meta, condition: true },
    });
    expect(state.pendingWrites[1]).toBe(true);
    expect(state.uiFlags.updating).toBe(true);
  });
});
