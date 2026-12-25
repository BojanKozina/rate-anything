/**
 * Mute, block and report. The database holds the same rules (see
 * supabase/db-2026-12-14-block-mute-report.sql): what is checked here is checked
 * there too, so the form can say why before the server has to refuse.
 */
import { supabase } from '@/lib/supabaseClient';
import { forgetFriends, forgetTwins } from '@/features/home/widgets/data';

export type Reason = 'spam' | 'harass' | 'profile' | 'spoiler' | 'other';
export const NOTE_MAX = 300;

/** The reasons each report form offers, in order. Mirrors reports_* checks. */
export const REASONS: Record<'person' | 'review', [Reason, string][]> = {
  person: [['spam', 'Spam or a fake account'], ['harass', 'Harassment or hate'], ['profile', 'Offensive name, photo or bio'], ['other', 'Something else']],
  review: [['spoiler', 'Spoilers without a warning'], ['harass', 'Harassment or hate'], ['spam', 'Spam'], ['other', 'Something else']]
};

/** Why a report can't be sent yet, or '' when it can. */
export function reportProblem(on: 'person' | 'review', reason: Reason | null, note: string): string {
  if (!reason) return 'Pick a reason.';
  if (!REASONS[on].some(([r]) => r === reason)) return 'Pick a reason.';
  if (note.length > NOTE_MAX) return `Keep it under ${NOTE_MAX} characters.`;
  if (reason === 'other' && !note.trim()) return 'Tell us a bit more.';
  return '';
}

const me = async () => (await supabase.auth.getSession()).data.session?.user.id ?? '';
const check = ({ error }: { error: unknown }) => {
  if (error) throw error;
};
/** What Home remembers was asked with the old list of who to hide. */
const changed = async (answer: { error: unknown }) => {
  check(answer);
  forgetFriends(await me());
  forgetTwins();
};

export const mute = async (target: string) => changed(await supabase.from('mutes').insert({ user_id: await me(), target_id: target }));
export const unmute = async (target: string) => changed(await supabase.from('mutes').delete().eq('user_id', await me()).eq('target_id', target));
export const block = async (target: string) => changed(await supabase.rpc('block_user', { target }));
/** Puts back the friendship and mute a block just ended. Works for 10 minutes. */
export const undoBlock = async (target: string) => changed(await supabase.rpc('undo_block', { target }));
export const unblock = async (target: string) => changed(await supabase.rpc('unblock_user', { target }));

export async function report(r: { target: string; review?: number | null; reason: Reason; note: string }) {
  const on = r.review ? 'review' : 'person';
  const why = reportProblem(on, r.reason, r.note);
  if (why) throw new Error(why);
  // no .select(): reports are write-only, there is nothing to read back
  check(await supabase.from('reports').insert({
    target_user_id: r.target,
    target_review_id: r.review ?? null,
    reason: r.reason,
    note: r.note.trim() || null
  }));
}

export type Hidden = { kind: 'mute' | 'block'; id: string; username: string; colour: string | null; photo: string | null; since: string };

export async function fetchHidden(): Promise<Hidden[]> {
  const { data, error } = await supabase.rpc('my_hidden');
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    kind: r.kind as Hidden['kind'],
    id: r.id as string,
    username: r.username as string,
    colour: (r.avatar_color as string | null) ?? null,
    photo: (r.profile_image_url as string | null) ?? null,
    since: r.since as string
  }));
}

/** Who you muted, for filtering feeds that read friends' rows directly. */
export async function mutedIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from('mutes').select('target_id');
  if (error) throw error;
  return new Set((data ?? []).map(r => r.target_id as string));
}
