import { describe, expect, it } from 'vitest';
import { TextDraft } from './draft';

describe('room text drafts', () => {
  it('a blur without typing writes nothing, even for multi-line notes', () => {
    const d = new TextDraft('line 1\nline 2');
    d.focus();
    expect(d.commit('line 1\nline 2')).toBeNull();
    expect(d.value).toBe('line 1\nline 2');
  });
  it('typed text is written exactly, line breaks kept', () => {
    const d = new TextDraft('a');
    d.focus(); d.change('a\nb\n');
    expect(d.commit('a')).toBe('a\nb\n');
  });
  it('follows the stored value after an undo while not typing', () => {
    const d = new TextDraft('new');
    d.sync('old');
    expect(d.value).toBe('old');
    d.focus(); d.change('typing'); d.sync('other');
    expect(d.value).toBe('typing');
  });
});
