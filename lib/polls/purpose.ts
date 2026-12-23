import { formatCopy } from '@/lib/copy';
import { pollCreateCopy } from '@/.generated/copy/pollCreate';

export const pollPurposes = ['solo', 'together'] as const;
export type PollPurpose = typeof pollPurposes[number];

export function defaultPollName(purpose: PollPurpose = 'solo') {
  return formatCopy(purpose === 'together' ? pollCreateCopy.together_poll_name : pollCreateCopy.movie_night);
}

export function pollNotePlaceholder(purpose: PollPurpose) {
  return formatCopy(purpose === 'together' ? pollCreateCopy.together_note_placeholder : pollCreateCopy.solo_note_placeholder);
}

/** Purpose is form state only. Only the chosen name and typed note get saved. */
export interface PollDraft {
  purpose: PollPurpose;
  name: string;
  nameEdited: boolean;
  note: string;
}

export function newPollDraft(): PollDraft {
  return { purpose: 'solo', name: defaultPollName(), nameEdited: false, note: '' };
}

export function selectPollPurpose(draft: PollDraft, purpose: PollPurpose): PollDraft {
  return { ...draft, purpose, name: draft.nameEdited ? draft.name : defaultPollName(purpose) };
}

export function editPollName(draft: PollDraft, name: string): PollDraft {
  return { ...draft, name, nameEdited: true };
}
