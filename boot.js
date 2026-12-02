/*
 * Opened from the home screen? Go straight to the app, not the landing page.
 * People often tap "Add to Home Screen" right on the landing page, so the icon points here.
 * Runs in <head>, before the landing page draws, so there's no flash.
 */
(function () {
  var standalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (standalone) location.replace('app/');
})();
