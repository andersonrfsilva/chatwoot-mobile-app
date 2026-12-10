import {
  filterGroupParticipants,
  readGroupParticipants,
  replacePhoneMentions,
  sanitizeMentionName,
  serializeParticipantMentions,
} from '../groupParticipants';

const people = [
  { phone: '5511999990000', name: 'José *Silva*' },
  { phone: '5521988887777', name: 'Ana' },
];

describe('readGroupParticipants', () => {
  it('reads camelCased and raw keys and drops malformed entries', () => {
    const list = [
      { phone: '5511999990000', name: 'Ana' },
      { phone: '55 11', name: 'bad phone' },
      { phone: 5511, name: 'number phone' },
      { phone: '5511999990000', name: 'duplicate' },
      { phone: '5521988887777' },
      null,
      'x',
    ];
    const expected = [
      { phone: '5511999990000', name: 'Ana' },
      { phone: '5521988887777', name: '5521988887777' },
    ];
    expect(readGroupParticipants({ gowaGroupParticipants: list })).toEqual(expected);
    expect(readGroupParticipants({ gowa_group_participants: list })).toEqual(expected);
  });

  it('returns an empty list for missing or non-array values', () => {
    expect(readGroupParticipants(undefined)).toEqual([]);
    expect(readGroupParticipants({ gowaGroupParticipants: '[{"phone":"5511999990000"}]' })).toEqual(
      [],
    );
  });
});

describe('filterGroupParticipants', () => {
  it('matches name ignoring case and accents, or phone digits', () => {
    expect(filterGroupParticipants(people, 'jose')).toEqual([people[0]]);
    expect(filterGroupParticipants(people, 'ANA')).toEqual([people[1]]);
    expect(filterGroupParticipants(people, '2198')).toEqual([people[1]]);
    expect(filterGroupParticipants(people, '')).toEqual(people);
    expect(filterGroupParticipants(people, 'zzz')).toEqual([]);
  });
});

describe('outgoing serialization', () => {
  it('turns picker mentions into @phone and keeps the rest', () => {
    expect(
      serializeParticipantMentions('oi @[José Silva](5511999990000) e @[Ana](5521988887777) ok'),
    ).toBe('oi @5511999990000 e @5521988887777 ok');
  });

  it('leaves plain text and agent-style non-numeric ids untouched', () => {
    expect(serializeParticipantMentions('mail a@b.com @[Bob](abc)')).toBe(
      'mail a@b.com @[Bob](abc)',
    );
  });

  it('strips characters that would break the mention syntax from names', () => {
    expect(sanitizeMentionName('Ana [PJ] (x)')).toBe('Ana PJ x');
  });
});

describe('replacePhoneMentions', () => {
  it('shows known phones as escaped names', () => {
    expect(replacePhoneMentions('oi @5511999990000, tudo bem?', people)).toBe(
      'oi @José \\*Silva\\*, tudo bem?',
    );
  });

  it('keeps unknown phones, emails and longer numbers', () => {
    const text = 'x@5511999990000 @5599000000000 @55119999900001';
    expect(replacePhoneMentions(text, people)).toBe(text);
  });
});
