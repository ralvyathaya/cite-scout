/**
 * Public changelog, newest first. Reviewed in pull requests like any other copy.
 * Describe only what production does today: plan sales are closed and monitoring checks are
 * paused there, so an entry must never say a visitor can buy a plan or get scheduled checks.
 */
export interface ChangelogEntry {
  /** UTC date, YYYY-MM-DD. */
  date: string;
  title: string;
  items: readonly string[];
}

export const changelog: readonly ChangelogEntry[] = [
  {
    date: '2026-12-17',
    title: 'Clearer pricing and a smoother setup',
    items: [
      'The pricing page has a side-by-side plan comparison and calmer plan cards.',
      'During setup you can search for your country by name.',
      'Suggested competitors show their logo, or a globe when there is none, with a short reason for each suggestion.',
      'The app shows your Google profile picture, and Ctrl K opens a search that jumps to any page.',
    ],
  },
  {
    date: '2026-12-16',
    title: 'Easier to find your way around',
    items: [
      'A report period with no new answer now shows the latest saved answer instead of an empty page.',
      'The app has an account menu, a notification center and a setup checklist.',
      'Markets show real country flags, and brand logos no longer sit in a frame.',
      'Pricing explains how checks are counted for each round, including the optional Claude engine.',
    ],
  },
  {
    date: '2026-12-15',
    title: 'A new look for the app',
    items: [
      'The app has a new design: a white content area, a flat sidebar and restyled pages.',
      'The sign-in security check now fits the email form on phones and desktops.',
      'Billing moved to one provider, Dodo Payments. New plan sales are still closed.',
    ],
  },
];
