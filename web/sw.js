// The Service Worker that hands a page's requests to the VM: a fetch whose
// path starts with one of the prefixes (sw.js?prefix=/api/,/guide) goes to
// the page that holds the VM (web/host.js) and its answer comes back as the
// Response. The page under the VM's page is an iframe whose URL carries
// ?vm=TOKEN; a request from it (or a window it opened, by its referrer)
// names the token, and every window of this origin is asked with it -- the
// one holding that VM answers. Nothing is kept here between requests (a
// Service Worker may be stopped at any time), and the VM is never here.
//
// Besides the decoded path and the query as a map, the request carries raw:
// the path as in the URL (%XX kept), the query string, the part of the URL's
// path in front of the path (the site's top) and the scheme, for what needs
// them as they came (a Rack env: web/ruby/lib/fmrb_web/rack_app.rb).
//
// Its scope is the site's top (host.js registers it so), which may be under
// any path. A prefix is matched as it is ("/api/x", what the app's page asks
// its fetch for) and under the top ("<top>api/x", a window the page opened,
// moved there by host.js); the VM sees "/api/x" either way.
const PREFIXES = (new URL(self.location.href).searchParams.get("prefix") || "/api/")
  .split(",").filter(Boolean);
const ACK_MS = 5000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));

function tokenOf(url) {
  try { return new URL(url).searchParams.get("vm"); } catch (e) { return null; }
}

// The VM's token: of the window that asked, else of the page that linked
// here, else of the URL itself (a frame opened on a prefix, ?vm=TOKEN: its
// own navigation has neither of the others). In the last case the URL's vm
// is taken out of what the VM sees (own: true).
async function findToken(ev) {
  if (ev.clientId) {
    const c = await self.clients.get(ev.clientId);
    const t = c && tokenOf(c.url);
    if (t) return { token: t };
  }
  const r = tokenOf(ev.request.referrer);
  if (r) return { token: r };
  const u = tokenOf(ev.request.url);
  return u ? { token: u, own: true } : null;
}

const TOP = new URL(self.registration.scope).pathname;

// The app's path of a URL of this origin, or null when no prefix matches.
function appPath(url) {
  const p = url.pathname;
  if (PREFIXES.some((x) => p.startsWith(x))) return p;
  if (TOP !== "/" && p.startsWith(TOP)) {
    const q = "/" + p.slice(TOP.length);
    if (PREFIXES.some((x) => q.startsWith(x))) return q;
  }
  return null;
}

// The Location of a redirect (relative or of this origin, to a path the VM
// answers) with ?vm=TOKEN added
function keepToken(headers, url, token) {
  const name = Object.keys(headers).find((k) => k.toLowerCase() === "location");
  if (!name) return;
  let to;
  try { to = new URL(headers[name], url); } catch (e) { return; }
  if (to.origin !== url.origin || !appPath(to) || to.searchParams.has("vm")) return;
  to.searchParams.set("vm", token);
  headers[name] = to.href;
}

async function relay(ev, path) {
  const found = await findToken(ev);
  if (!found) return new Response("no VM for this page (open it from the editor's page)", { status: 503 });
  const token = found.token;
  const req = ev.request;
  const url = new URL(req.url);
  let rawQuery = url.search.slice(1);
  if (found.own) rawQuery = rawQuery.split("&").filter((p) => !p.startsWith("vm=")).join("&");
  const query = {};
  for (const [k, v] of new URLSearchParams(rawQuery)) query[k] = v;
  const headers = {};
  for (const [k, v] of req.headers) headers[k.toLowerCase()] = v;
  headers.host = url.host;
  const body = req.method === "GET" || req.method === "HEAD" ? new Uint8Array(0) : new Uint8Array(await req.arrayBuffer());
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The holder answers {ack} at once and {mine, status, ..} when done; the
  // other pages of the VM's kind answer {mine: false}, the rest stay quiet.
  const answer = await new Promise((resolve) => {
    let left = wins.length;
    let acked = false;
    const end = (v) => { clearTimeout(timer); resolve(v); };
    const timer = setTimeout(() => { if (!acked) resolve(null); }, ACK_MS);
    if (!left) { end(null); return; }
    for (const w of wins) {
      const ch = new MessageChannel();
      ch.port1.onmessage = (m) => {
        const d = m.data || {};
        if (d.ack) { acked = true; clearTimeout(timer); return; }
        if (d.mine) { end(d); return; }
        if (--left === 0 && !acked) end(null);
      };
      w.postMessage({ t: "fmrb-web-fetch", token, req: { method: req.method, path: decodeURIComponent(path), query, headers, body,
        raw: { path, query: rawQuery, base: url.pathname.slice(0, url.pathname.length - path.length),
               scheme: url.protocol.replace(/:$/, "") } } }, [ch.port2]);
    }
  });
  if (!answer) return new Response("the page holding the VM did not answer (is it still open?)", { status: 503 });
  // A redirect of a page (a navigation) carries the token on in its URL: the
  // page it leads to is the client of its own requests (CSS, fetch), and
  // only the URL can tell them the token
  if (req.mode === "navigate" && answer.status >= 300 && answer.status < 400) keepToken(answer.headers, url, token);
  return new Response(answer.status === 204 ? null : answer.body, { status: answer.status, headers: answer.headers });
}

self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (url.origin !== self.location.origin) return;
  const path = appPath(url);
  if (!path) return;
  ev.respondWith(relay(ev, path));
});
