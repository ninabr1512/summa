// Temporary push test: sends 6 notifications, one every 5 minutes, to one phone.
// Runs in GitHub Actions (see .github/workflows/push-test.yml). Needs two repository secrets:
//   VAPID_PRIVATE_KEY  the private half of the key pair (the public half is in app/app.js)
//   PUSH_SUBSCRIPTION  the text copied from Summa, Settings, Notification test
const webpush = require('web-push');

const PUBLIC_KEY = 'BC8SMeYPBSvpXFnEPmy6WKHEQ--7gcH4cEM8-qCrpGit5YgiaTLxeEFPBLgHGckeFrI2gW-HMQOJwDMkNVg4Plc';
const sub = JSON.parse(process.env.PUSH_SUBSCRIPTION);
webpush.setVapidDetails('mailto:summa-test@example.com', PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);

// The phone writes the text itself from its own data, so these payloads carry nothing personal.
const MESSAGES = Array.from({ length: 6 }, (_, i) => ({ n: i + 1 }));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  for (let i = 0; i < MESSAGES.length; i++) {
    if (i) await sleep(5 * 60 * 1000);
    const m = MESSAGES[i];
    try {
      const res = await webpush.sendNotification(sub, JSON.stringify(m), { TTL: 600 });
      console.log(new Date().toISOString(), 'sent', i + 1, 'of', MESSAGES.length, 'status', res.statusCode);
    } catch (e) {
      console.log(new Date().toISOString(), 'failed', i + 1, e.statusCode, e.body);
      if (e.statusCode === 404 || e.statusCode === 410) process.exit(1);   // subscription is gone
    }
  }
})();
