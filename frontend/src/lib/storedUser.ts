/**
 * Who is signed in on this computer, read from what supabase-js keeps. After an hour without
 * internet the login can't be renewed and getSession() answers "nobody", although the login
 * is still kept and works again as soon as there is a connection. A real sign-out, or a
 * server that refuses the login, removes it from here too.
 */
export function storedUserId(): string | null {
  for (const s of [localStorage, sessionStorage]) {
    const key = Object.keys(s).find(k => /^sb-.*-auth-token$/.test(k));
    if (!key) continue;
    try {
      const id: unknown = (JSON.parse(s.getItem(key) ?? 'null') as { user?: { id?: unknown } } | null)?.user?.id;
      if (typeof id === 'string') return id;
    } catch { /* not a login we can read */ }
  }
  return null;
}
