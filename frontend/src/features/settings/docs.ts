/**
 * The legal pages and Credits, word for word from the settings handoff. Shown in
 * Settings → About and on the public routes /terms, /privacy, /credits, /guidelines.
 * Links: 'mail' is the contact address, 'data' is Settings → Your data, anything
 * else is another document here.
 */
import tmdb from '@/assets/credits/tmdb.svg';
import igdb from '@/assets/credits/igdb.svg';
import hardcover from '@/assets/credits/hardcover.png';
import saucer from '@/assets/credits/saucer.png';

export type DocKey = 'credits' | 'terms' | 'privacy' | 'guide';
/** An https URL opens outside the app, with ↗. */
export type DocLink = [label: string, to: DocKey | 'mail' | 'data' | `https://${string}`];
export type DocSection = [heading: string, paragraphs: string[], extra?: { links?: DocLink[]; notice?: string }];
export type Source = { name: string; logo: string; /** A narrow logo looks lost at the edge of its column. */ centred?: boolean; what: string; notice: string; url: string; host: string };
export type Doc = { title: string; meta: string; intro?: string; introLinks?: DocLink[]; summary?: string[]; sources?: Source[]; sections: DocSection[] };

export const CONTACT = 'rateanything@bojankozina.dev';
/** The public route of each document. */
export const DOC_PATH: Record<DocKey, string> = { terms: '/terms', privacy: '/privacy', credits: '/credits', guide: '/guidelines' };

export const GITHUB = 'https://github.com/BojanKozina/rate-anything';

/**
 * What the popup about new terms says, once to every account made before `id`. Changing the
 * texts below in a way people should know about means a new `id`, new sentences and new dates.
 */
export const CHANGE: { id: string; from: string; docs: ('terms' | 'privacy')[]; points: string[] } = {
  id: '2026-12-25',
  from: '1 January 2027',
  docs: ['privacy'],
  points: [
    'People who can see your reviews can like them. Everyone sees how many likes a review has, and only its writer sees who they came from.',
    'You can let friends see an add-on shelf: its titles with your stars, status and hearts, never your notes. It stays off until you turn it on in Settings.'
  ]
};

export const DOCS: Record<DocKey, Doc> = {
  credits: { title: 'Credits', meta: 'The people and projects RateAnything stands on.',
    sources: [
      { name: 'TMDB', logo: tmdb, what: 'Movie information and posters.', notice: 'This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.', url: 'https://www.themoviedb.org', host: 'themoviedb.org' },
      { name: 'IGDB', logo: igdb, what: 'Game information and cover art, via IGDB.com.', notice: '', url: 'https://www.igdb.com', host: 'igdb.com' },
      { name: 'Hardcover', logo: hardcover, what: 'Book information and covers.', notice: '', url: 'https://hardcover.app', host: 'hardcover.app' },
      { name: 'Saucer', logo: saucer, centred: true, what: 'The C++ webview library the desktop app runs on.', notice: '', url: 'https://github.com/saucer/saucer', host: 'github.com/saucer/saucer' }
    ],
    sections: [
      ['Add-ons', ['Add-ons are made by other people and credit their own sources, on the About page of each one.']],
      ['Covers and artwork', ['Covers, posters and artwork belong to their creators and publishers. They’re shown here to help you recognise what you’re rating.']],
      ['Built with', ['React, TypeScript and Vite, with a lot of help from the open-source community. Many of the icons are from Hugeicons, the handwriting is Kalam by the Indian Type Foundry, and updates run on Velopack.', 'Thank you to React Bits by David Haz, for the moving backgrounds, the rotating words and a few of the buttons.'], { links: [['React Bits', 'https://reactbits.dev']] }],
      ['Made by', ['Bojan Kozina, in Mostar. RateAnything is free and open source, so you can read the code, report bugs or send fixes. Thanks to everyone who tested early builds and rated things they probably shouldn’t admit to.', 'It is under the GNU General Public License 3.0. That licence and the ones of everything inside the app come with it, in its folder.'], { links: [['RateAnything on GitHub', GITHUB]] }]
    ] },
  terms: { title: 'Terms of service', meta: 'Last updated 15 December 2026',
    intro: 'RateAnything is a free, non-commercial, open-source project run by Bojan Kozina. By making an account you agree to these terms.',
    introLinks: [['Source code on GitHub', GITHUB], ['rateanything@bojankozina.dev', 'mail']],
    sections: [
      ['1. Using RateAnything', ['You need to be at least 16 to make an account. Keep your password to yourself; you’re responsible for what happens on your account.', 'One account per person. Don’t pretend to be someone else.']],
      ['2. Your content', ['Your ratings, reviews, shelves and diary belong to you. By posting them you let us store them and show them to the people your privacy settings allow.', 'You can download everything at any time from Settings → Your data.', 'The RateAnything code is open source on GitHub. The RateAnything name and original branding are still ours.'], { links: [['Your data', 'data']] }],
      ['3. Behaviour', ['Follow the community guidelines: don’t post illegal content, spam, or abuse others. Because this is a community-run open-source project, we may remove content, limit features or close accounts that break these rules or harm the service.', 'To report an issue or appeal a decision, email us.'], { links: [['Community guidelines', 'guide'], ['rateanything@bojankozina.dev', 'mail']] }],
      ['4. Information about games, films and books', ['Details and artwork come from TMDB, IGDB and Hardcover. We try to keep them accurate, but we can’t guarantee every date, summary or cover is correct.', 'Add-ons and what they show come from their authors, not from us. We check the ones on our list and can switch off a bad one, but we can’t answer for one you install from a link.'], { notice: 'This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.', links: [['Credits', 'credits']] }],
      ['5. Ending things', ['You can delete your account whenever you like. It happens instantly and can’t be reversed.', 'We can suspend or close accounts that break these terms or abuse the service.']],
      ['6. The legal bits', ['RateAnything is a free, open-source project provided “as is”, without warranties of any kind. We don’t promise it will always be up, that data will be kept forever, or that it will keep getting new features, so back up your data now and then from Settings → Your data.', 'As far as the law allows, we’re not liable for data loss or damages from using the service.', 'These terms are governed by the laws of Bosnia and Herzegovina, subject to any consumer protections your own country requires.'], { links: [['Privacy policy', 'privacy'], ['Your data', 'data']] }]
    ] },
  privacy: { title: 'Privacy policy', meta: 'Last updated 25 December 2026',
    summary: ['We collect only what the app needs to work.', 'We don’t sell your data and don’t show ads.', 'You choose who sees your profile: everyone, friends, or only you.', 'You can download or delete everything, any time.'],
    sections: [
      ['Who runs this', ['This copy of RateAnything is run by Bojan Kozina, who is responsible for your data (the data controller). For anything about your privacy, email us.', 'The code is open source, so you can check how it works or run your own copy.'], { links: [['rateanything@bojankozina.dev', 'mail'], ['Source code on GitHub', GITHUB]] }],
      ['What we collect', ['Your email, username and password (stored hashed). Everything you add: ratings, reviews, shelves, diary entries, favourites and the reviews you like. Your friends, requests, and who you’ve muted or blocked.', 'For security, we keep a list of signed-in devices with the browser, rough location from your IP address and when they were last used.']],
      ['What we use it for', ['To run your account, show your profile to the people you allow, build your feed and notifications, and make recommendations from what you’ve rated.', 'Under the GDPR, we process your account and library data to provide the service you signed up for, and keep basic device and IP logs only to protect accounts from people who shouldn’t be in them.', 'We never sell your data and we don’t use it for advertising.']],
      ['Who can see what', ['Your profile visibility (Public, Friends or Only me) decides who sees your diary, reviews and shelves. Your username and avatar are always visible so friends can find you.', 'People who can see your reviews can like them. Everyone sees how many likes a review has, and only its writer sees who they came from.', 'Your add-on shelves are only for you until you let friends see one in Settings → Add-ons. They then see its titles, also the ones you typed in, with your stars, status and hearts. They never see your notes, and with a profile set to Only me they see nothing.']],
      ['Who else is involved', ['Our database and sign-in run on Supabase, and we use Resend to send account emails like verification and password resets. They handle data only to run the app.', 'Searches for games, films and books go through our servers, so TMDB, IGDB and Hardcover don’t see who searched. Pictures load straight from their servers, and some book covers from Goodreads’, which means they can see your IP address when your app shows one. Trailers and their pictures come from YouTube, which belongs to Google, and it sees the same. The app also asks GitHub whether there’s a new version.', 'Add-ons work differently. They are made by other people, and the list of them is read from GitHub. An add-on’s searches and details go straight between your app and the websites it names before you install it; those can see your IP address and what you searched for. An add-on never sees your account, your library or your ratings, and its own About page says what its author does with your data.', 'What you rate in an add-on is kept on your computer. If you turn on the backup, we also store which title it was, your stars, status, date and whether it’s a favourite. Only you can read it, notes and titles you typed in are never part of it, and turning the backup off deletes it. When you take a title off, the backup keeps only which title it was, so that your other computers take it off too.', 'If you let friends see a shelf, we store its titles, the links to their pictures, your stars, status and hearts, and when you last changed each one. Turning it off deletes them. A friend’s app loads those pictures from the websites the add-on names, and only if they have that add-on themselves.']],
      ['How long we keep it', ['As long as you have an account. Deleting your account removes your data straight away, and add-on ratings on the computer you delete it from. Encrypted database backups rotate automatically and are overwritten within 30 days.']],
      ['Your rights', ['You can see, download, correct or delete your data at any time from Settings → Your data. If you’re in the EU, the GDPR gives you these rights too, plus the right to complain to your data protection authority.'], { links: [['Settings', 'data'], ['Terms of service', 'terms']] }]
    ] },
  guide: { title: 'Community guidelines', meta: 'Last updated 1 December 2026',
    summary: ['Be kind, even when you hated it.', 'Mark spoilers.', 'No harassment, hate or spam.', 'Report things that break these rules; we read every report.'],
    sections: [
      ['Disagree with the work, not the person', ['Tear a game, film or book apart if you want to. Don’t do it to the people who liked it, or the people who made it.']],
      ['Mark your spoilers', ['If your review gives away plot points, mark it as a spoiler. People who haven’t finished yet will thank you.']],
      ['Rate what you’ve actually played, watched or read', ['Ratings help friends decide what to try next. Review-bombing something you haven’t touched isn’t fair to anyone.']],
      ['Not allowed', ['Harassment, threats or hate towards anyone. Sexual content involving minors, always. Spam, scams, fake accounts or selling accounts. Sharing someone’s private information.']],
      ['What happens when you report', ['Use Report on any review or profile, or email rateanything@bojankozina.dev. Reports are anonymous. We may hide the content, warn the person, or suspend their account. Serious or repeated problems mean the account is closed.']],
      ['Appeals', ['If we remove something of yours or act on your account and you think we got it wrong, email rateanything@bojankozina.dev and we’ll take another look.']]
    ] }
};
