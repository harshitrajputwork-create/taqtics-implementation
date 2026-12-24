The client onboarding app behind each `/start/<token>` link. Plain JavaScript, no build step.

- `engine.js` reads sheets, matches columns and checks the answers. It has no page code.
- `app.js` is the page. `client.js` loads and saves the answers for one link and keeps the original files.
- `sample.js` is the made-up example. Nobody in it is real.
- `lib/` holds third-party readers, copied unchanged from npm: xlsx 0.18.5 (Apache-2.0), mammoth 1.8.0 (BSD-2-Clause), pdfjs-dist 3.11.174 (Apache-2.0).

The page is served by `src/app/start/[token]/route.ts` and runs in a CSP sandbox (`next.config.ts`): files and answers come
from outside Taqtics, so nothing in them can act as a signed-in team member.
