// Talks to a WLED controller over its web server, for npm run push and npm run pull. The endpoints, from WLED
// 16.0.1's wled_server.cpp:
//   GET  /edit?func=list                  the files on the controller (WLED leaves wsec.json out)
//   GET  /edit?func=edit&path=/<file>     a file's text (404 if missing, 403 for wsec.json, 401 if the settings PIN locks it)
//   POST /upload                          a multipart form; the file part's filename is where it's saved ("/ledmap.json")
//   POST /json/cfg                        part of cfg.json: only what's sent changes (cfg.cpp deserializeConfig)
// wsec.json holds WLED's passwords: this client refuses to read or write it, whatever WLED would allow.
const TIMEOUT_MS = 8000;
const NEVER = 'wsec.json';

/** "192.168.1.50", "wled.local" or "http://…" → "http://192.168.1.50" (no trailing slash) */
function baseUrl(address) {
  const a = String(address || '').trim();
  if (!a) throw new Error('give the controller\'s address, e.g. npm run pull -- 192.168.1.50');
  return (/^https?:\/\//i.test(a) ? a : 'http://' + a).replace(/\/+$/, '');
}

const refuse = name => { if (String(name).replace(/^\//, '') === NEVER) throw new Error(`${NEVER} holds WLED's passwords; it's never read or written`); };

async function request(base, path, opts = {}) {
  let res;
  try {
    res = await fetch(base + path, Object.assign({ signal: AbortSignal.timeout(TIMEOUT_MS) }, opts));
  } catch (e) {
    const why = e.name === 'TimeoutError' ? `no answer within ${TIMEOUT_MS / 1000} s` : (e.cause && (e.cause.code || e.cause.message)) || e.message;
    throw new Error(`can't reach the controller at ${base} (${why}): check the address and that this computer is on its network`);
  }
  if (res.status === 401) throw new Error(`the controller at ${base} refused (401): its settings are locked with a PIN; unlock them in WLED (Config, Security & Updates) and try again`);
  return res;
}

/** @param {string} address */
function connect(address) {
  const base = baseUrl(address);
  return {
    base,
    /** the files on the controller: [{ name, size }] */
    async list() {
      const res = await request(base, '/edit?func=list');
      if (!res.ok) throw new Error(`listing the controller's files failed (${res.status})`);
      return (await res.json()).map(f => ({ name: String(f.name).replace(/^\//, ''), size: f.size }));
    },
    /** a file's text, or null if the controller doesn't have it */
    async read(name) {
      refuse(name);
      const res = await request(base, `/edit?func=edit&path=${encodeURIComponent('/' + name)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`reading ${name} from the controller failed (${res.status})`);
      return res.text();
    },
    /** saves a file on the controller, replacing any with that name */
    async upload(name, text) {
      refuse(name);
      const form = new FormData();
      form.append('data', new Blob([text], { type: 'application/json' }), '/' + name);
      const res = await request(base, '/upload', { method: 'POST', body: form });
      if (!res.ok) throw new Error(`uploading ${name} failed: the controller answered ${res.status} ${(await res.text()).trim()}`);
    },
    /** sets part of cfg.json (only what's in `part` changes) */
    async setConfig(part) {
      const res = await request(base, '/json/cfg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(part) });
      const body = await res.text();
      if (!res.ok || !/"success"\s*:\s*true/.test(body)) throw new Error(`setting the LED settings failed: the controller answered ${res.status} ${body.trim()}`);
    }
  };
}

module.exports = { connect, baseUrl, NEVER };
