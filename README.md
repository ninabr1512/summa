# Summa

All your upcoming payments in one place: subscriptions, loans and instalments, invoices.
A mobile-first web app (PWA) you add to your home screen. Your payments are stored only on your device.

Live (prod, branch `prod`, Cloudflare Pages): https://yoursumma.app/ (landing) and https://yoursumma.app/app/ (the app).
Dev (branch `main`, GitHub Pages): https://ninabr1512.github.io/summa/ — every change lands here first, then `main` is pushed to `prod`.

## Files

- `index.html`, `landing.css`, `landing.js`, `img/`: the landing page with install steps
- `boot.js`, `manifest.webmanifest`: opened from the home screen, the landing page goes straight to the app
- `app/index.html`, `app/style.css`: the app's screens and styles
- `app/logic.js`: dates, totals and validation, pure functions with no screen code
- `app/app.js`: storage on the device, forms, tabs, paying
- `app/pet.js`: the pixel pup, drawn from text grids
- `app/sw.js`, `app/manifest.webmanifest`, icons: installing and working offline
- `app/fonts/`: Manrope (SIL Open Font License)
- `tests.js`: automated tests for `app/logic.js`
- `tools/`: scripts that generate the pup grids and the icons

## Run the tests

```
node tests.js
```

## Release a new version

1. Change the version in `app/app.js` (`APP_VERSION`), in `app/sw.js` (`VERSION`) and in the `?v=` links in `app/index.html`.
2. Upload the changed files to GitHub.
3. Open the app and check the version in the footer.
