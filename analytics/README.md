# Notebook counters (staged, off by default)

Use a dedicated Workers Free account with no paid Workers subscription. Do not upgrade. Cloudflare can process IPs as part of delivery. Public tallies can be spoofed or exhausted. They have no billing fallback or Firebase writes.

1. Create a D1 database called hummingbird-counts, preferably EU jurisdiction. No import needed.
2. Create a Hello World Worker called hummingbird-counts. Disable Workers Logs, tracing and any persistent request exports before connecting the notebook. Leave production routes alone. Use its dedicated HTTPS workers.dev address.
3. Replace the Worker editor contents with cloudflare-worker.txt and deploy. This bundles worker.mjs with jose. To rebuild use npm ci and npx esbuild worker.mjs --bundle --format=esm --minify --outfile=worker.txt and prepend the included jose MIT licence as a comment.
4. Bind the D1 database as DB under Worker Bindings. Add a daily cron trigger (15 3 * * *) for cleanup. Check /health shows bound true and enabled false. Review Cloudflare processing terms and privacy notice before activation.
5. Set endpoint in app/engagement.js to the exact verified HTTPS Worker origin without a trailing slash. Never use a user-supplied query parameter. The report sends a Firebase ID token only to this trusted service. Owner email digests are for matching and are not secrets. Authorisation requires a signed verified email claim.
6. Review the patch against current main. Test report access for both editors and denial for a non-editor. Publish the notice with the notebook changes. Open engagement.html on the notebook domain after signing in. Finally add Worker text variable ENABLED set to yes. Remove this variable to pause collection. Keep the cleanup schedule active.

The dashboard shows public contributions separately. Private totals cover 30 London calendar dates including today. Each action counts once per story per loaded page. A reflection count here means opening at least one voice on a story. Reloading resets the in-memory set. No per-reader history, referrer URL, destination, preview slug or reflection text is stored. Signed-out editors cannot be distinguished. Totals stop increasing at 10,000 per day/action/story/audience. This limit does not block requests or guarantee availability.
