import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PollShareControls } from '../components/poll-share-controls';
import { pollPath, pollShareLinks, type PollSnapshot } from '../lib/polls/share';
import { copyVotingLink } from '../lib/polls/copy-link';

const poll: PollSnapshot = { id: 'abcd1234', name: 'Movie night', groupName: 'Friends & परिवार', titleIds: ['vikram', 'kaithi'], note: '', deadline: '2030-01-01T00:00:00.000Z' };
const origin = 'https://example.test';
const link = `${origin}${pollPath(poll)}`;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('poll share links', () => {
  it('encodes the message and the voting link, not the results link', () => {
    const { votingLink, whatsappHref } = pollShareLinks(poll, origin);
    const url = new URL(whatsappHref);
    expect(url.origin + url.pathname).toBe('https://wa.me/');
    expect(votingLink).toBe(link);
    expect(url.searchParams.get('text')).toBe(`Movie night. Vote here 🎬 ${link}`);
    expect(whatsappHref).toContain(encodeURIComponent(link));
    expect(whatsappHref).not.toContain(encodeURIComponent(pollPath(poll, true)));
    for (const groupName of [undefined, '', '   ', 'College gang']) {
      const unnamed = pollShareLinks({ ...poll, groupName }, origin);
      expect(new URL(unnamed.whatsappHref).searchParams.get('text')).toBe(`Movie night. Vote here 🎬 ${unnamed.votingLink}`);
    }
  });

  it.each([
    ['Help me pick what to watch', 'Help me pick what to watch.'],
    ['What should we watch together?', 'What should we watch together?'],
    ['Friday picks!', 'Friday picks!'],
    ['Something light.', 'Something light.'],
    ['Any ideas…', 'Any ideas…'],
    ['“What next?”', '“What next?”'],
    ['Custom & clever', 'Custom & clever.'],
  ])('uses the saved title %s and only adds missing terminal punctuation', (name, punctuated) => {
    const edited = pollShareLinks({ ...poll, name, note: 'A private typed note' }, origin);
    expect(new URL(edited.whatsappHref).searchParams.get('text')).toBe(`${punctuated} Vote here 🎬 ${edited.votingLink}`);
  });

  it('renders a real WhatsApp anchor and the entire voting URL before the tap', () => {
    const markup = renderToStaticMarkup(createElement(PollShareControls, { poll, origin }));
    expect(markup).toContain(`href="${pollShareLinks(poll, origin).whatsappHref}"`);
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('Send to WhatsApp');
    expect(markup).toContain('Copy link');
    expect(markup).toContain(link);
    expect(markup).not.toContain('Copied');
  });
});

describe('copy voting link', () => {
  function browser(copy: (() => Promise<void>) | undefined, exec: () => boolean) {
    const element = {} as HTMLElement;
    const range = { selectNodeContents: vi.fn() };
    const selection = { removeAllRanges: vi.fn(), addRange: vi.fn() };
    const execCommand = vi.fn(exec);
    vi.stubGlobal('navigator', copy ? { clipboard: { writeText: copy } } : {});
    vi.stubGlobal('window', { getSelection: () => selection });
    vi.stubGlobal('document', { createRange: () => range, execCommand });
    return { element, range, selection, execCommand };
  }

  it('calls the clipboard synchronously and reports success only after it resolves', async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { element, execCommand } = browser(writeText, () => true);
    const result = copyVotingLink(link, element);
    expect(writeText).toHaveBeenCalledWith(link);
    expect(execCommand).not.toHaveBeenCalled();
    finish();
    await expect(result).resolves.toBe(true);
  });

  it('uses selected text when clipboard access is denied', async () => {
    const { element, range, selection, execCommand } = browser(vi.fn().mockRejectedValue(new Error('denied')), () => true);
    await expect(copyVotingLink(link, element)).resolves.toBe(true);
    expect(range.selectNodeContents).toHaveBeenCalledWith(element);
    expect(selection.addRange).toHaveBeenCalledWith(range);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('tries the fallback if the Clipboard API is unavailable', async () => {
    const { element, execCommand } = browser(undefined, () => true);
    await expect(copyVotingLink(link, element)).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it.each([() => false, () => { throw new Error('unsupported'); }])('reports failure and reselects the visible link if both copy methods fail', async (fallback) => {
    const { element, range, selection } = browser(vi.fn().mockRejectedValue(new Error('denied')), fallback);
    await expect(copyVotingLink(link, element)).resolves.toBe(false);
    expect(range.selectNodeContents).toHaveBeenCalledTimes(2);
    expect(selection.addRange).toHaveBeenLastCalledWith(range);
  });
});
