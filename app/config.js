// Where Summa's small notification server lives (Supabase). Both values are public by design:
// the key only lets anyone call the two functions, and the table is closed to it.
// Leave them empty and the app works fully offline, just without pushes from the server.
window.SUMMA_SERVER = {
  url: 'https://sipijgjiaghtddxjcesv.supabase.co',
  key: 'sb_publishable_dIkTpyulc1BcIQ4I41ByAA_-VP-hWpO',   // publishable key: public by design
  feedbackFn: 'feedback', waitlistFn: 'waitlist'   // the Edge Function that saves feedback (its code: supabase/functions/feedback/index.ts)
};
