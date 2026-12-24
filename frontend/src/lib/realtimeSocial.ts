import { useEffect } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { forgetCommunity, forgetFriends, forgetTwins } from '@/features/home/widgets/data';
import { FEED_CHANGED } from '@/features/notifications/api';
import { clearProfileCache } from '@/features/profile/api';
import { supabase } from './supabaseClient';

type Row = Record<string, unknown>;

const involvesUser = (row: Row | undefined, userId: string) =>
  row?.follower_id === userId || row?.followee_id === userId;

/**
 * Single top-level Supabase Realtime subscription for social & shelf events
 * (`follows` + `user_media`), mounted once in the authenticated app shell.
 */
export function useRealtimeSocial(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn || typeof supabase.channel !== 'function') return;
    let alive = true;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // shelf writes are global; only friends' writes can change what this user sees
    const friendIds = new Set<string>();
    let friendIdsLoaded = false;

    const notifyFeed = () => window.dispatchEvent(new Event(FEED_CHANGED));
    const notifyFriends = () => window.dispatchEvent(new Event('ra-friends-changed'));
    const notifyActivity = () => window.dispatchEvent(new Event('ra-friends-activity'));

    void supabase.auth.getUser().then(({ data }) => {
      const userId = data.user?.id;
      if (!alive || !userId) return;

      const loadFriends = () => {
        if (typeof supabase.from !== 'function') return;
        void Promise.resolve(
          supabase
            .from('follows')
            .select('follower_id, followee_id')
            .eq('accepted', true)
            .or(`follower_id.eq.${userId},followee_id.eq.${userId}`),
        ).then(({ data, error }) => {
          if (!alive || error) return;
          friendIds.clear();
          for (const f of (data ?? []) as Row[]) {
            friendIds.add((f.follower_id === userId ? f.followee_id : f.follower_id) as string);
          }
          friendIdsLoaded = true;
        });
      };
      loadFriends();
      const refreshShelves = () => {
        clearTimeout(timer);
        // a burst of shelf writes becomes one refresh
        timer = setTimeout(() => {
          forgetFriends(userId);
          forgetCommunity();
          notifyFeed();
          notifyActivity();
        }, 250);
      };

      channel = supabase
        .channel(`social:${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follows' }, payload => {
          const next = payload.new as Row | undefined;
          const prev = payload.old as Row | undefined;
          if (!involvesUser(next, userId) && !involvesUser(prev, userId)) return;
          const other = ((next?.follower_id ?? prev?.follower_id) === userId
            ? (next?.followee_id ?? prev?.followee_id)
            : (next?.follower_id ?? prev?.follower_id)) as string | undefined;
          if (other) {
            if (next?.accepted) friendIds.add(other);
            else friendIds.delete(other);
          }
          loadFriends();
          clearProfileCache();
          forgetFriends(userId);
          forgetTwins();
          forgetCommunity();
          notifyFeed();
          notifyFriends();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_media' }, payload => {
          const next = payload.new as Row | undefined;
          const prev = payload.old as Row | undefined;
          const actor = (next?.user_id ?? prev?.user_id) as string | undefined;
          if (!actor) return;
          if (actor !== userId && friendIdsLoaded && !friendIds.has(actor)) return;
          if (actor === userId) {
            // your own shelf: the pages showing it already follow the library itself
            clearProfileCache();
            forgetCommunity();
            return;
          }
          refreshShelves();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, payload => {
          const next = payload.new as Row | undefined;
          const prev = payload.old as Row | undefined;
          const recipient = (next?.user_id ?? prev?.user_id) as string | undefined;
          if (recipient === userId) notifyFeed();
        })
        .subscribe();
    });

    return () => {
      alive = false;
      clearTimeout(timer);
      if (channel && typeof supabase.removeChannel === 'function') {
        void supabase.removeChannel(channel);
      }
    };
  }, [signedIn]);
}
