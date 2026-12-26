/**
 * What an add-on is and what it may send. The core knows this file and nothing about any
 * one add-on; an add-on knows nothing about the core. Everything an add-on hands over comes
 * from a stranger, so all of it passes through here before it is shown or saved.
 */
export const ICONS = [
  'puzzle', 'car', 'cards', 'dice', 'sword', 'podcast', 'music', 'tv', 'coffee', 'food', 'drink', 'ticket', 'building', 'mountain'
] as const;
export const SHAPES = ['portrait', 'square', 'wide'] as const;
export const BACKDROPS = ['silk', 'waves', 'lines', 'rings'] as const;

/** How a version of a title can shine, drawn by the app over its picture. */
export const SHINES = ['shimmer', 'gilded', 'prism', 'rainbow', 'ghost', 'gold'] as const;
export type Shine = (typeof SHINES)[number];
/** Which printing of it someone has. */
export type Version = { name: string; shine: Shine | null };

/** A picture to browse by: a click searches for `find`. */
export type Group = { name: string; find: string; picture: string | null };

/** addon.json */
export type Addon = {
  /** From the list "cars"; from a link "someone.cars", so it can never pass for a listed one. */
  id: string;
  name: string;
  about: string;
  icon: (typeof ICONS)[number];
  /** Of its pictures. */
  shape: (typeof SHAPES)[number];
  /** Tints page backgrounds, nothing else. */
  color: string | null;
  statuses: string[];
  /** The only websites it can reach. None at all means it has no script and no search. */
  hosts: string[];
  /** Titles can be typed in by hand, with these details. */
  manual: boolean;
  fields: string[];
  /** What one title is called and what several are: "car", "cars". */
  word: [string, string] | null;
  /** Titles to begin with, offered on an empty shelf. */
  starters: string[];
  /** The detail whose most common values are counted above the shelf. */
  countBy: string | null;
  groups: Group[];
  /** Beside its name in the list of add-ons: links, or files that lie next to addon.json. */
  showcase: string[];
  /** What moves behind its page, in its colour. */
  backdrop: (typeof BACKDROPS)[number];
  /** Where the art sits inside a card's picture, in percent: left, top, width, height. */
  art: [number, number, number, number] | null;
  /** A number to add up over everything with one status, such as what a collection is worth. */
  total: { word: string; fact: string; status: string } | null;
  credits: string;
  privacy: string;
  /** An email address or an https link. */
  contact: string | null;
};

export type Fact = { label: string; value: string };
/** One search result. */
export type Hit = { id: string; title: string; subtitle: string; picture: string | null };
/** Everything the page of one title can show. */
export type Page = Omit<Hit, 'id'> & {
  url: string | null;
  facts: Fact[];
  tags: string[];
  sections: { title: string; text: string }[];
  lists: {
    title: string;
    /** Its rows are versions of this title: having one of them gives it this status. */
    versions: number | null;
    /** `find`: what a click on the row searches for. `id`: the title of this add-on it opens instead. */
    rows: { title: string; meta: string; text: string; find: string; shine: Shine | null; id: string; picture: string | null }[];
  }[];
  gallery: { picture: string; caption: string }[];
  credit: string;
};
/** What someone thinks of it. */
export type Mine = {
  /** Which of the add-on's statuses, by position. */
  status: number | null;
  /** 0.5 to 5 in halves, 0 for none. */
  rating: number;
  /** YYYY-MM-DD */
  day: string | null;
  fav: boolean;
  note: string;
  version: Version | null;
};
/** What is kept on this computer: enough to show the shelf without asking anyone. */
export type Item = Hit & Pick<Page, 'url' | 'facts'> & Mine & {
  /** The last change. */
  at: number;
  /** When it came onto the shelf. Older ones only know their last change. */
  added: number;
};

export const NOTHING: Mine = { status: null, rating: 0, day: null, fav: false, note: '', version: null };
export const TITLE_MAX = 200;
export const FIELD_MAX = 100;
export const NOTE_MAX = 2000;
export const HITS_MAX = 500;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const exact = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max;
const exacts = (v: unknown, most: number, max: number): v is string[] =>
  Array.isArray(v) && v.length <= most && v.every(x => exact(x, max)) && new Set(v).size === v.length;

/** Backed-up ids go to the database, so they are kept too plain to carry a message. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,99}$/;
/** Typed in by hand on this computer: never backed up, and no add-on can hand one out. */
export const isTyped = (id: string) => id.startsWith('own:');
/** Plain on purpose: nothing that could add a subject or a second address to a mailto link. */
const EMAIL = /^[A-Za-z0-9._+-]{1,64}@([a-z0-9-]+\.)+[a-z]{2,}$/;
const HOST = /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** In the add-on's own folder, or one folder down. */
const PICTURE_FILE = /^([\w-][\w.-]*\/)?[\w-][\w.-]*\.(png|jpe?g|webp)$/i;
const KEYS = ['id', 'name', 'about', 'icon', 'shape', 'color', 'statuses', 'hosts', 'manual', 'fields', 'word', 'starters', 'countBy', 'groups', 'showcase', 'backdrop', 'art', 'total', 'credits', 'privacy', 'contact'];
/** What the app itself already rates. */
const TAKEN = ['game', 'games', 'movie', 'movies', 'book', 'books'];

/**
 * The add-on, or an error its author can act on. What only a newer app knows is skipped, or
 * every new setting would break the add-on for whoever hasn't updated yet; `strict` is for
 * its author, to whom the same thing is a typing mistake.
 */
export function checkAddon(raw: unknown, strict = false): Addon {
  const no = (why: string): never => { throw new Error(why); };
  if (!isObject(raw)) return no('This is not an add-on file.');
  const extra = Object.keys(raw).find(k => !KEYS.includes(k));
  if (extra && strict) no(`"${extra}" is not something an add-on can have.`);
  const { id, name, about, shape: rawShape = 'square', icon: rawIcon, color = null, statuses = [], hosts = [], manual = false, fields = [], word = null, starters = [], countBy = null, groups = [], showcase = [], backdrop: rawBackdrop = 'silk', art = null, total = null, credits = '', privacy = '', contact: rawContact = null } = raw;
  const known = <T extends string>(v: unknown, all: readonly T[], instead: T) => (strict || typeof v !== 'string' || all.includes(v as T) ? v : instead);
  const [icon, shape, backdrop] = [known(rawIcon, ICONS, 'puzzle'), known(rawShape, SHAPES, 'square'), known(rawBackdrop, BACKDROPS, 'silk')];
  if (typeof id !== 'string' || !/^([a-z0-9][a-z0-9-]{0,38}\.)?[a-z0-9][a-z0-9-]{1,29}$/.test(id)) return no('The id needs 2 to 30 small letters, numbers or dashes.');
  if (TAKEN.includes(id)) no(`"${id}" is already part of the app.`);
  if (!exact(name, 24)) no('The name needs 1 to 24 characters.');
  if (!exact(about, 120)) no('The description (about) needs 1 to 120 characters.');
  if (!ICONS.includes(icon as Addon['icon'])) no(`The icon has to be one of: ${ICONS.join(', ')}.`);
  if (!SHAPES.includes(shape as Addon['shape'])) no(`The shape has to be one of: ${SHAPES.join(', ')}.`);
  if (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) no('The color has to look like #5b9bff.');
  if (!exacts(statuses, 5, 20)) no('It can have up to 5 different statuses of up to 20 characters.');
  if (!exacts(hosts, 8, 100) || !hosts.every(h => HOST.test(h))) return no('The hosts are up to 8 plain names such as "api.example.com".');
  if (typeof manual !== 'boolean') no('"manual" is true or false.');
  if (!exacts(fields, 6, 20)) no('It can have up to 6 different fields of up to 20 characters.');
  if (word !== null && !(Array.isArray(word) && word.length === 2 && word.every(w => exact(w, 20)))) no('The word is what one is called and what several are, such as ["car", "cars"].');
  if (!exacts(starters, 5, 60)) no('It can have up to 5 different starters of up to 60 characters.');
  if (countBy !== null && !exact(countBy, 40)) no('"countBy" is the name of one detail, such as "Country".');
  if (!BACKDROPS.includes(backdrop as Addon['backdrop'])) no(`The backdrop has to be one of: ${BACKDROPS.join(', ')}.`);
  if (!Array.isArray(groups) || groups.length > 60 || (groups.length > 0 && !hosts.length)) return no('It can have up to 60 groups, and only when it can search.');
  const doors = groups.map((g: unknown): Group => {
    if (!isObject(g) || (strict && Object.keys(g).some(k => !['name', 'find', 'picture'].includes(k))) || !exact(g.name, 30) || (g.find !== undefined && !exact(g.find, 60))) return no('A group is a name of up to 30 characters, and if you like a picture and what to find.');
    // null is how an installed one was stored
    if (g.picture != null && !safePicture(g.picture, hosts)) no(`The picture of "${g.name}" has to be an https link to one of the hosts.`);
    return { name: g.name, find: (g.find as string | undefined) ?? g.name, picture: safePicture(g.picture, hosts) };
  });
  if (!Array.isArray(showcase) || showcase.length > 8 || new Set(showcase).size < showcase.length) return no('The showcase is a list of up to 8 different pictures.');
  const wall = showcase.map((p: unknown) => (typeof p === 'string' && p.length <= 100 && PICTURE_FILE.test(p) ? p : safePicture(p, hosts) ?? no(`"${String(p).slice(0, 80)}" in the showcase has to be a png, jpg or webp file in your folder, or an https link to one of the hosts.`)));
  if (new Set(doors.map(d => d.name)).size < doors.length) no('Two groups have the same name.');
  if (art !== null && !(Array.isArray(art) && art.length === 4 && art.every(n => typeof n === 'number' && n >= 0 && n <= 100) && art[2] > 0 && art[3] > 0 && art[0] + art[2] <= 100 && art[1] + art[3] <= 100)) no('"art" is four percentages: left, top, width and height.');
  if (total !== null && !(isObject(total) && exact(total.word, 20) && exact(total.fact, 40) && (statuses as string[]).includes(total.status as string))) no('"total" needs a word, the name of a detail (fact) and one of the statuses.');
  if (!hosts.length && !manual) no('It needs hosts to search, or manual: true.');
  if (typeof credits !== 'string' || credits.length > 2000 || typeof privacy !== 'string' || privacy.length > 2000) no('Credits and privacy can have up to 2000 characters each.');
  const contact = typeof rawContact === 'string' && EMAIL.test(rawContact) ? rawContact : link(rawContact);
  if (rawContact !== null && !contact && strict) no('The contact has to be an email address or an https link.');
  return { id, name, about, icon, shape, color, statuses, hosts, manual, fields, word, starters, countBy, groups: doors, showcase: wall, backdrop, art, total, credits, privacy, contact } as Addon;
}

const link = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > 1000 || !URL.canParse(v)) return null;
  const u = new URL(v);
  // no name:password@ in front, which is how a link pretends to lead somewhere else
  return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
};
/** Only from the listed websites: an address is also a way to send something out. */
export const safePicture = (v: unknown, hosts: string[]): string | null => {
  const l = link(v);
  return l && hosts.includes(new URL(l).hostname) && !new URL(l).port ? l : null;
};
// invisible characters, including the ones that turn text around
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu;
/** One line. Numbers are fine too: an API's level 7 needn't be quoted first. */
const line = (v: unknown, max: number): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max * 4).replace(/\s+/g, ' ').replace(HIDDEN, '').trim().slice(0, max) : '';
const prose = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.slice(0, max * 2).replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+/g, ' ').replace(HIDDEN, '').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '';
const list = <T>(v: unknown, most: number, one: (x: Record<string, unknown>) => T | null): T[] =>
  Array.isArray(v) ? v.slice(0, most).flatMap(x => (isObject(x) ? one(x) ?? [] : [])) : [];

const facts = (v: unknown, most = 24): Fact[] => list(v, most, f => {
  const [label, value] = [line(f.label, 40), line(f.value, 300)];
  return label && value ? { label, value } : null;
});

const shineOf = (v: unknown): Shine | null => (SHINES.includes(v as Shine) ? v as Shine : null);
const versionOf = (v: unknown): Version | null => {
  const name = isObject(v) ? line(v.name, 300) : '';
  return name ? { name, shine: shineOf((v as Record<string, unknown>).shine) } : null;
};

export function cleanHits(raw: unknown, addon: Addon): Hit[] {
  if (!Array.isArray(raw)) throw new Error('search() has to give back a list.');
  const seen = new Set<string>();
  return list(raw, HITS_MAX, h => {
    const id = String(h.id ?? '');
    const title = line(h.title, TITLE_MAX);
    if (!ID.test(id) || isTyped(id) || !title || seen.has(id)) return null;
    seen.add(id);
    return { id, title, subtitle: line(h.subtitle, 120), picture: safePicture(h.picture, addon.hosts) };
  });
}

export function cleanPage(raw: unknown, addon: Addon): Page {
  const title = isObject(raw) ? line(raw.title, TITLE_MAX) : '';
  if (!isObject(raw) || !title) throw new Error('open() has to give back an object with a title.');
  return {
    title,
    subtitle: line(raw.subtitle, 200),
    picture: safePicture(raw.picture, addon.hosts),
    url: link(raw.url),
    facts: facts(raw.facts),
    tags: Array.isArray(raw.tags) ? [...new Set(raw.tags.slice(0, 20).map(t => line(t, 40)).filter(Boolean))] : [],
    sections: list(raw.sections, 20, s => {
      const text = prose(s.text, 8000);
      return text ? { title: line(s.title, 60) || 'About', text } : null;
    }),
    lists: list(raw.lists, 8, l => {
      const rows = list(l.rows, 200, r => {
        const t = line(r.title, 200);
        const id = String(r.id ?? '');
        return t ? { title: t, meta: line(r.meta, 80), text: prose(r.text, 1500), find: addon.hosts.length ? line(r.find, 100) : '', shine: shineOf(r.shine), id: ID.test(id) && !isTyped(id) ? id : '', picture: safePicture(r.picture, addon.hosts) } : null;
      });
      const has = addon.statuses.indexOf(String(l.versions ?? ''));
      return rows.length ? { title: line(l.title, 60) || 'More', versions: has < 0 ? null : has, rows } : null;
    }),
    gallery: list(raw.gallery, 24, g => {
      const p = safePicture(g.picture, addon.hosts);
      return p ? { picture: p, caption: line(g.caption, 200) } : null;
    }),
    credit: line(raw.credit, 400)
  };
}

/** A day that exists: the 31st of February is thrown out. */
const realDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || v < '1900' || v > '2200') return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

export function cleanMine(raw: Record<string, unknown>, addon: Addon): Mine {
  const rating = Number(raw.rating);
  return {
    status: Number.isInteger(raw.status) && (raw.status as number) >= 0 && (raw.status as number) < addon.statuses.length ? raw.status as number : null,
    rating: rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2) ? rating : 0,
    day: realDay(raw.day) ? raw.day : null,
    fav: raw.fav === true,
    note: typeof raw.note === 'string' ? raw.note.trim().slice(0, NOTE_MAX) : '',
    version: versionOf(raw.version)
  };
}

/** A saved title with anything it can't have dropped, or null when there is no saving it. */
export function checkItem(raw: unknown, addon: Addon): Item | null {
  if (!isObject(raw)) return null;
  const id = String(raw.id ?? '');
  const title = line(raw.title, TITLE_MAX);
  if (!ID.test(id) || !title) return null;
  const time = (v: unknown, instead: number) => (typeof v === 'number' && v > 0 && v <= Date.now() ? v : instead);
  const at = time(raw.at, Date.now());
  return {
    id,
    title,
    subtitle: line(raw.subtitle, 200),
    picture: safePicture(raw.picture, addon.hosts),
    url: link(raw.url),
    facts: facts(raw.facts),
    ...cleanMine(raw, addon),
    at,
    added: time(raw.added, at)
  };
}

/** Whether there is anything to remember about it: opening a title is not saving it. */
export const worthSaving = (m: Mine) => m.rating > 0 || m.status !== null || m.note !== '' || m.fav || m.day !== null || m.version !== null;

const FORMAT = 'rateanything-addon';
export const toFile = (addon: Addon, items: Item[]) => JSON.stringify({ format: FORMAT, addon: addon.id, items }, null, 2);

/** What an exported file holds for this add-on, and how many of its rows were unusable. */
export function fromFile(file: string, addon: Addon): { items: Item[]; skipped: number } {
  let raw: unknown;
  try { raw = JSON.parse(file); } catch { /* said below */ }
  if (!isObject(raw) || raw.format !== FORMAT || !Array.isArray(raw.items)) throw new Error('This is not a file exported from RateAnything.');
  if (raw.addon !== addon.id) throw new Error(`This file is for another add-on, not ${addon.name}.`);
  const items = raw.items.map(i => checkItem(i, addon)).filter(i => i !== null && (worthSaving(i) || isTyped(i.id))) as Item[];
  return { items, skipped: raw.items.length - items.length };
}

/** An import never undoes something newer. */
export const newerOf = (mine: Item[], theirs: Item[]) => {
  const at = new Map(mine.map(i => [i.id, i.at]));
  return theirs.filter(i => i.at > (at.get(i.id) ?? 0));
};
