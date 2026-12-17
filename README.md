# LinkedIn Network Tools

A Chrome extension (Manifest V3) for linkedin.com that helps you tidy up who you follow and size up people before connecting. It does four things:

1. **Bulk unfollow.** On [Following](https://www.linkedin.com/mynetwork/network-manager/people-follow/following/) it marks each person as **Connection**, **Not connected** or **Request pending**. It then unfollows the ones you tick, with a delay between each.
2. **Network size on cards.** On [Grow](https://www.linkedin.com/mynetwork/grow/), other My Network pages and people search, each card gets a 👥 follower-count badge. The colour shows the size: grey under 1K, blue from 1K, orange from 10K.
3. **Followers page tags.** On [Followers](https://www.linkedin.com/mynetwork/network-manager/people-follow/followers/) each row is tagged **Connection**, **Not connected** or **Request pending**. Your connections list downloads automatically the first time and is then cached for a day.
4. **Hover card.** Hover over any link to a profile to see that person's network size, connection degree, recent jobs, total years of experience, and education.

## Install

1. Download this repo: `git clone https://github.com/Mysterious-Owl/linkedin-network-tools.git`, or use **Code → Download ZIP** and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder.
4. Reload any LinkedIn tabs that were already open.

## Bulk unfollow workflow

1. Open the Following page. A **Bulk unfollow** panel appears at the bottom right. Drag it by its header to move it; it stays where you put it.
2. Click **⬇ Load all** to scroll through the whole list.
3. Click **🔍 Check connections**. This downloads your connections list and your sent connection requests, then tags everyone loaded as **Connection**, **Not connected** or **Request pending**. Both lists are cached for a day.
4. Choose who to unfollow:
   - **All loaded**: everyone on the page, connections included.
   - **Not connected**: people you aren't connected to and haven't sent a request to.
   - **Pending**: people whose connection request is still waiting. If they accept later, LinkedIn follows them again.
   - **Not conn. + pending**: both of the above.
   - **Invert** or **None**.
   - Shift-click a checkbox to select or clear a range.
5. Click **Unfollow N selected**. It clicks LinkedIn's own *Following → Unfollow* buttons, waits a random 3–7 s between people, and stops at **Max** (50 by default) per run.

Keep batches small. Fast mass unfollowing is the kind of thing that gets LinkedIn accounts temporarily restricted.

## How it works

- Everything runs inside your LinkedIn tab, using your own session and LinkedIn's internal web API (`/voyager/api/...`). No data goes anywhere except linkedin.com. It never opens or downloads anyone's profile page (that is what records a profile view), and only uses the data API.
- Requests are throttled to 2 at a time with at least 0.7 s between them. If LinkedIn returns HTTP 429, requests pause for 90 s.
- Counts are cached for 3 days and profiles for 14 days, in `chrome.storage.local`.
- LinkedIn changes its internal API often (`networkinfo` and `profileView` now return 410 Gone). Each lookup lists a few URL variants and remembers whichever one last worked, so normally it costs a single request.

## Troubleshooting

- Click the extension icon, then **Test on this tab** (with a LinkedIn tab active). It shows which data sources work right now.
- Open DevTools and filter the console for `[LI Tools]` to see failures.
- If the unfollow step stops with "Following button not found" or "Unfollow dialog not found", LinkedIn has changed its markup. Update `followingBtn()` in `src/shared.js` or `findConfirm()` in `src/unfollow.js`.

## Files

| File | Purpose |
| --- | --- |
| `src/api.js` | LinkedIn API requests (one throttled queue), cache, response parsing, connections / sent-requests lists, self-test |
| `src/shared.js` | Settings, page detection, formatting and DOM helpers, small event bus |
| `src/cards.js` | Finds people on the page; tags on Following/Followers, follower badges elsewhere |
| `src/hover.js` | Hover card with followers, degree, experience and education |
| `src/unfollow.js` | Bulk-unfollow panel on the Following page |
| `src/content.css` | Styles for everything injected into the page (all classes are prefixed `lit-`) |
| `popup.html/js` | Settings toggles, self-test, clear cache |

Scripts load in that order (see `manifest.json`) and share the global `LIT` object.

## Disclaimer

This is an unofficial personal project. It is not affiliated with, endorsed by, or supported by LinkedIn. It relies on LinkedIn's undocumented internal API and page markup, which can change at any time. LinkedIn's User Agreement restricts automated activity, so use the bulk-unfollow feature sparingly and at your own risk.
