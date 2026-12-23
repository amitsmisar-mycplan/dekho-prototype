import { describe, expect, it } from 'vitest';
import { defaultPollName, newPollDraft, selectPollPurpose, editPollName, pollNotePlaceholder } from '../lib/polls/purpose';
import { decodePoll, encodePoll } from '../lib/polls/share';

describe('poll purpose draft', () => {
  it('starts solo, switches default title and placeholder both ways', () => {
    const solo = newPollDraft();
    expect(solo).toEqual({ purpose: 'solo', name: 'Help me pick what to watch', nameEdited: false, note: '' });
    expect(pollNotePlaceholder(solo.purpose)).toBe("e.g. Something light, I've had a long day");
    const together = selectPollPurpose(solo, 'together');
    expect(together.name).toBe('What should we watch together?');
    expect(pollNotePlaceholder(together.purpose)).toBe('e.g. Snacks are sorted, just need a film');
    expect(selectPollPurpose(together, 'solo')).toEqual(solo);
    expect(defaultPollName('together')).toBe(together.name);
  });

  it('keeps even an empty or previously suggested name once a user edits it', () => {
    for (const name of ['Saturday picks', '', defaultPollName()]) {
      const edited = editPollName(newPollDraft(), name);
      expect(selectPollPurpose(edited, 'together')).toMatchObject({ purpose: 'together', name, nameEdited: true });
      expect(selectPollPurpose(selectPollPurpose(edited, 'together'), 'solo').name).toBe(name);
    }
  });

  it('keeps typed notes while switching, never populates them with placeholders, and encodes only the saved name and note', () => {
    const draft = { ...newPollDraft(), note: 'A real note' };
    expect(selectPollPurpose(selectPollPurpose(draft, 'together'), 'solo').note).toBe('A real note');
    const empty = selectPollPurpose(newPollDraft(), 'together');
    expect(empty.note).toBe('');
    const snapshot = { id: 'abcd1234', name: empty.name, note: empty.note, titleIds: ['vikram', 'kaithi'], deadline: '2030-01-01T00:00:00.000Z' };
    const decoded = decodePoll(encodePoll(snapshot), snapshot.id);
    expect(decoded).toEqual(snapshot);
    expect(decoded).not.toHaveProperty('purpose');
  });
});
