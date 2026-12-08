import { describe, expect, it } from 'vitest';
import { matches, searchKey } from './search';

/** The three rows from the books shelf that made this worth changing. */
const dust = searchKey('Dust', 'Silo', 'Hugh Howey');
const shift = searchKey('Shift', 'Silo', 'Hugh Howey');
const stranger = searchKey('The Stranger', null, 'Albert Camus');
const dcc = searchKey('Dungeon Crawler Carl', 'Dungeon Crawler Carl', 'Matt Dinniman');

describe('searchKey', () => {
  it('lower-cases once, so the filter never has to', () => {
    expect(searchKey('Dust', 'Silo', 'Hugh Howey')).toBe('dust\nsilo\nhugh howey');
  });

  it('skips the fields an item does not have', () => {
    // a standalone has no series, and an empty slot must not leave a blank gap that
    // a one-space query would match
    expect(searchKey('The Stranger', null, 'Albert Camus')).toBe('the stranger\nalbert camus');
    expect(searchKey('Title', undefined, '')).toBe('title');
  });

  it('survives an item with nothing but a title', () => {
    expect(searchKey('Untitled')).toBe('untitled');
  });
});

describe('matches', () => {
  it('still finds things by their title', () => {
    expect(matches(dust, 'dust')).toBe(true);
    expect(matches(stranger, 'stranger')).toBe(true);
  });

  it('finds a book by its author, which was the whole point', () => {
    // "howey" used to return nothing at all
    expect(matches(dust, 'howey')).toBe(true);
    expect(matches(shift, 'hugh')).toBe(true);
    expect(matches(stranger, 'camus')).toBe(true);
  });

  it('finds a book by its series when the title says nothing about it', () => {
    // neither Dust nor Shift has "Silo" in its name
    expect(matches(dust, 'silo')).toBe(true);
    expect(matches(shift, 'silo')).toBe(true);
    expect(matches(stranger, 'silo')).toBe(false);
  });

  it('matches a phrase inside one field', () => {
    expect(matches(dust, 'hugh howey')).toBe(true);
    expect(matches(dcc, 'crawler carl')).toBe(true);
  });

  it('does not match a phrase that spans two fields', () => {
    // joined on a newline for exactly this: "dust hugh" is not a thing anyone owns
    expect(matches(dust, 'dust hugh')).toBe(false);
    expect(matches(dust, 'silo hugh')).toBe(false);
  });

  it('keeps everything when nothing is typed', () => {
    expect(matches(dust, '')).toBe(true);
    expect(matches(stranger, '')).toBe(true);
  });

  it('does not match what is not there', () => {
    expect(matches(stranger, 'tolkien')).toBe(false);
    expect(matches(dcc, 'howey')).toBe(false);
  });
});
