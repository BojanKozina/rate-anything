/** shortcut: the public web host, which does not exist yet. One place to change. */
const HOST = 'rateanything.app';

export const profileUrl = (username: string) => `https://${HOST}/@${username}`;

export const copyProfile = (username: string, say: (text: string) => void) =>
  navigator.clipboard.writeText(profileUrl(username)).then(() => say('Link copied'), () => say('Could not copy the link.'));
