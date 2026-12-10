import { isGroupIdentifier, splitGroupSender } from '../groupSender';

describe('splitGroupSender', () => {
  it('takes the participant from the gowa prefix and keeps multi-line bodies', () => {
    expect(splitGroupSender({ content: 'Ana Paula: oi\ntudo bem?', attachments: [] })).toEqual({
      name: 'Ana Paula',
      body: 'oi\ntudo bem?',
    });
  });

  it('drops the media placeholder only when an attachment carries the message', () => {
    const attachments = [{}] as never;
    expect(splitGroupSender({ content: 'Ana: (media)', attachments })?.body).toBe('');
    expect(splitGroupSender({ content: 'Ana: (media)', attachments: [] })?.body).toBe('(media)');
  });

  it('ignores content without a prefix', () => {
    expect(splitGroupSender({ content: 'sem prefixo', attachments: [] })).toBeNull();
    expect(splitGroupSender({ content: 'linha\nAna: oi', attachments: [] })).toBeNull();
  });
});

it('detects WhatsApp group identifiers', () => {
  expect(isGroupIdentifier('120363000000000000@g.us')).toBe(true);
  expect(isGroupIdentifier('5511999999999')).toBe(false);
  expect(isGroupIdentifier(null)).toBe(false);
});
