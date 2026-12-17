import { useEffect } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { forgetCommunity, forgetFriends } from '@/features/home/widgets/data';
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

    const notifyFeed = () => window.dispatchEvent(new Event(FEED_CHANGED));
    const notifyFriends = () => window.dispatchEvent(new Event('ra-friends-changed'));
    const notifyActivity = () => window.dispatchEvent(new Event('ra-friends-activity'));

    void supabase.auth.getUser().then(({ data }) => {
      const userId = data.user?.id;
      if (!alive || !userId) return;

      channel = supabase
        .channel(`social:${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follows' }, payload => {
          const next = payload.new as Row | undefined;
          const prev = payload.old as Row | undefined;
          if (!involvesUser(next, userId) && !involvesUser(prev, userId)) return;
          clearProfileCache();
          forgetFriends(userId);
          forgetCommunity();
          notifyFeed();
          notifyFriends();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_media' }, payload => {
          const next = payload.new as Row | undefined;
          const prev = payload.old as Row | undefined;
          const actor = (next?.user_id ?? prev?.user_id) as string | undefined;
          forgetFriends(userId);
          forgetCommunity();
          notifyFeed();
          notifyActivity();
          if (actor === userId) {
            clearProfileCache();
            notifyFriends();
          }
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
      if (channel && typeof supabase.removeChannel === 'function') {
        void supabase.removeChannel(channel);
      }
    };
  }, [signedIn]);
}
