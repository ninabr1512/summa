// Summa: which copy of the site is this?
//   prod = yoursumma.app (Cloudflare Pages, branch prod): what real people use
//   dev  = anything else (GitHub Pages, branch main; localhost): where changes are checked first
// On dev: a small DEV label in the corner and no search indexing, so the two never get mixed up.
(function () {
  'use strict';
  var PROD_HOSTS = ['yoursumma.app', 'www.yoursumma.app'];
  var env = PROD_HOSTS.indexOf(location.hostname) >= 0 ? 'prod' : 'dev';
  window.SUMMA_ENV = env;
  if (env === 'prod') return;

  var robots = document.createElement('meta');
  robots.name = 'robots'; robots.content = 'noindex, nofollow';
  document.head.appendChild(robots);

  function badge() {
    var b = document.createElement('div');
    b.textContent = 'DEV';
    b.setAttribute('aria-hidden', 'true');
    var s = b.style;
    s.position = 'absolute'; s.left = '50%'; s.transform = 'translateX(-50%)'; s.top = 'calc(6px + env(safe-area-inset-top))'; s.zIndex = '50';
    s.padding = '2px 7px'; s.borderRadius = '999px'; s.background = '#f2c94c'; s.color = '#3a2e00';
    s.font = '800 10px/1.4 Manrope, -apple-system, sans-serif'; s.letterSpacing = '.08em'; s.pointerEvents = 'none';
    document.body.appendChild(b);
  }
  if (document.body) badge(); else document.addEventListener('DOMContentLoaded', badge);
})();
