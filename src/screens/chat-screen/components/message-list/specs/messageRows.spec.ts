import { MESSAGE_TYPES } from '@/constants';
import type { Message } from '@/types';
import { createMessageRowBuilder } from '../messageRows';

jest.mock('@/utils/dateTimeUtils', () => ({
  formatDate: (timestamp: number) => `day-${Math.floor(timestamp / 86400)}`,
}));

const message = (id: number, createdAt: number, senderId = 1): Message =>
  ({
    id,
    createdAt,
    messageType: MESSAGE_TYPES.INCOMING,
    sender: { id: senderId },
  }) as unknown as Message;

describe('createMessageRowBuilder', () => {
  it('puts each day separator after that day messages and flags neighbours', () => {
    const build = createMessageRowBuilder();
    const rows = build([message(3, 86400 + 10), message(2, 86400 + 5), message(1, 10)]);

    expect(rows.map(row => ('date' in row ? row.date : row.id))).toEqual([
      3,
      2,
      'day-1',
      1,
      'day-0',
    ]);
    expect(rows[0]).toMatchObject({ groupWithNext: true, groupWithPrevious: false });
    expect(rows[1]).toMatchObject({ groupWithNext: false, groupWithPrevious: true });
  });

  it('splits a WhatsApp group run when the participant changes', () => {
    const build = createMessageRowBuilder();
    const said = (id: number, content: string) =>
      ({ ...message(id, 20), content }) as unknown as Message;
    const list = [said(3, 'Ana: tchau'), said(2, 'Ana: oi'), said(1, 'Beto: bom dia')];

    const rows = build(list, true);
    expect(rows[1]).toMatchObject({ groupWithPrevious: true, groupWithNext: false });
    expect(rows[2]).toMatchObject({ groupWithPrevious: false });
    expect(build(list)[1]).toMatchObject({ groupWithNext: true });
  });

  it('keeps unchanged rows and separators when one message arrives', () => {
    const build = createMessageRowBuilder();
    const older = [message(2, 86400 + 70, 2), message(1, 10)];
    const before = build(older);
    const after = build([message(3, 86400 + 130, 3), ...older]);

    // Message 2 keeps its neighbour flags (new sender above), so its row object is reused.
    expect(after.find(row => 'id' in row && row.id === 2)).toBe(
      before.find(row => 'id' in row && row.id === 2),
    );
    expect(after.find(row => 'date' in row && row.date === 'day-0')).toBe(
      before.find(row => 'date' in row && row.date === 'day-0'),
    );
  });

  it('replaces only the rows whose neighbours changed', () => {
    const build = createMessageRowBuilder();
    const first = message(1, 10);
    const before = build([first]);
    const after = build([message(2, 20), first]);

    expect(after[1]).not.toBe(before[0]);
    expect(after[1]).toMatchObject({ id: 1, groupWithPrevious: true });
  });
});
