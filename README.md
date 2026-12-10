# Unwrapped for Ghost

Paste a public Ghost blog address, get six animated year-in-review cards. Live at https://unwrapmyblog.com

```bash
npm start            # http://localhost:3000  (PORT=xxxx to change)
```

Node 18+, no dependencies.

- `server.js`: serves the page plus `GET /api/wrapped?site=<url>&year=<yyyy>`. Reads the public Content API key from the site's HTML, pulls that year's posts, tags and public comment counts. Results are cached in memory for 6 hours; 15 requests/min per IP.
- `public/index.html`: landing form, the WebGL ink cards, story and grid views. Interface and cards in Turkish, English, German and French; cards open in the Ghost site's locale and re-render when the language is switched. `/?site=example.com` opens a site directly, so links are shareable.

Deploy anywhere that runs a long-lived Node process (Render, Railway, Fly.io, a VPS). Fetching user-supplied URLs is guarded: http/https only, ports 80/443, public IPs only (checked on every redirect), 10 s timeout, size cap.

## License

MIT, see [LICENSE](LICENSE). Bundled third-party files keep their own licenses: the Anybody font (SIL Open Font License 1.1) in `public/fonts/` and modern-screenshot (MIT) in `public/vendor/`.

---

Unwrapped for Ghost is an independent project. It is not affiliated with, endorsed or sponsored by Ghost Foundation. Ghost is a trademark of Ghost Foundation - https://ghost.org
