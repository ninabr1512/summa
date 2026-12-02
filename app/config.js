// Where Summa's small notification server lives (Supabase). Both values are public by design:
// the key only lets anyone call the two functions, and the table is closed to it.
// Leave them empty and the app works fully offline, just without pushes from the server.
window.SUMMA_SERVER = {
  url: '',   // e.g. https://abcdefgh.supabase.co
  key: ''    // the project's publishable (anon) key
};
