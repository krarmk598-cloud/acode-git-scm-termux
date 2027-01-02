#!/usr/bin/env node
/*
 * Git bridge v7 — runs in Termux, zero dependencies.
 *   node gitbridge.js                 start (prints the token)
 *   node gitbridge.js --new-token     create a fresh token, then start
 *   node gitbridge.js --allow <dir>   only work inside the folders you allow (can be repeated)
 *   node gitbridge.js --roots         show which folders are allowed
 *   node gitbridge.js --unrestrict    go back to: home + shared storage
 *
 * Listens on 127.0.0.1 only. Every request needs the X-Token header, except:
 *   /health    reveals the version only
 *   /identity  proves to the plugin that this really is your bridge (it knows the token, and the proof is tied to this port)
 *              without revealing the token
 * Git is started with execFile (no shell), from an allow-listed folder. Each sub-command has its own
 * list of allowed options; everything else is refused. Every command is written to ~/.minigit-audit.log.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile, execFileSync } = require("child_process");

const VERSION = 7;
const PORT = parseInt(process.env.MINIGIT_PORT || "8765", 10);
const HOME = os.homedir();
const TOKEN_FILE = path.join(HOME, ".minigit-token");
const MAX_BODY = 2 * 1024 * 1024;

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
// A folder holding HEAD, config, objects and refs is a repository to git, and its config can run commands.
// Refuse such repositories unless they are named explicitly (which the bridge never does). Needs Git 2.38+.
const SAFE_GIT = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.bareRepository", GIT_CONFIG_VALUE_0: "explicit" };
const ROOTS_FILE = path.join(HOME, ".minigit-roots");
const AUDIT_FILE = path.join(HOME, ".minigit-audit.log");
const expandHome = (p) => (p === "~" ? HOME : p.startsWith("~/") ? path.join(HOME, p.slice(2)) : p);
const readRootsFile = () => { try { return fs.readFileSync(ROOTS_FILE, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")); } catch { return []; } };
const ROOTS_CONFIGURED = [...(process.env.MINIGIT_ROOTS || "").split(":").map((x) => x.trim()).filter(Boolean), ...readRootsFile()].map(expandHome);
// If you list folders, ONLY those are allowed (a typo means "nothing", never "everything").
const RESTRICTED = ROOTS_CONFIGURED.length > 0;
const ALLOWED_ROOTS = [...new Set((RESTRICTED ? ROOTS_CONFIGURED.filter((p) => path.isAbsolute(p) && fs.existsSync(p)) : [HOME, "/storage/emulated/0", "/sdcard"]).map(real))];
// Secrets that live in the home folder are never reachable, even when the whole home folder is allowed.
const SENSITIVE = [".ssh", ".gnupg", ".aws", ".kube", ".config/gh", ".git-credentials", ".netrc",
  ".minigit-token", ".minigit-roots", ".minigit-audit.log", ".minigit-audit.log.1"].map((n) => real(path.join(HOME, n)));

(function cli() {
  const a = process.argv.slice(2);
  const i = a.indexOf("--allow");
  if (i >= 0) {
    if (!a[i + 1]) { console.error("Usage: node gitbridge.js --allow <folder>"); process.exit(1); }
    const dir = real(path.resolve(expandHome(a[i + 1])));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { console.error("Not a folder: " + dir); process.exit(1); }
    const cur = readRootsFile();
    if (!cur.includes(dir)) fs.writeFileSync(ROOTS_FILE, cur.concat(dir).join("\n") + "\n", { mode: 0o600 });
    console.log((cur.includes(dir) ? "Already allowed: " : "Allowed: ") + dir);
    console.log("The bridge now works only inside the folders in " + ROOTS_FILE + ". Restart it.");
    process.exit(0);
  }
  if (a.includes("--roots")) {
    console.log(RESTRICTED ? "Restricted. Allowed folders:" : "Not restricted. Allowed: your home folder and shared storage.");
    (RESTRICTED ? ALLOWED_ROOTS : []).forEach((r) => console.log("  " + r));
    if (!RESTRICTED) console.log("Tip: node gitbridge.js --allow ~/projects   (then only that folder is reachable)");
    process.exit(0);
  }
  if (a.includes("--unrestrict")) { try { fs.unlinkSync(ROOTS_FILE); } catch {} console.log("Back to home + shared storage (MINIGIT_ROOTS, if set, still applies)."); process.exit(0); }
})();

/* ---------- command policy ---------- */
// Allow list, per command. An option must match EXACTLY: git also accepts shortened long names
// (--upload-pac) and attached short values (-F<file>), so anything not spelled out here is refused.
//   f: flags without a value   v: options whose value is the NEXT argument   p: "--name=value" prefixes
const opt = (f = "", v = "", p = "") => ({ f: f.split(" ").filter(Boolean), v: v.split(" ").filter(Boolean), p: p.split(" ").filter(Boolean) });
const POLICY = {
  "rev-parse": opt("-q --verify --show-toplevel"),
  status: opt("--porcelain=v1 -z -b -uall --ignored=matching"),
  diff: opt("--no-ext-diff --cached --no-index -U0 --no-color"),
  log: opt("--topo-order --all -i -F --follow -g -1", "-n", "--format= --skip= --grep= --author="),
  show: opt("-s --name-status -M -m --first-parent --no-ext-diff", "", "--format="),
  branch: opt("-d -D -m"),
  switch: opt("--track --detach", "-c"),
  checkout: opt("--ours --theirs"),
  add: opt("-A"),
  restore: opt("--staged"),
  reset: opt("--soft --mixed --hard"),
  commit: opt("--amend --no-edit", "-m"),
  push: opt("-u --delete"),
  pull: opt("--no-rebase --rebase --ff-only"),
  fetch: opt("--all --prune"),
  stash: opt("-u -p", "-m", "--format="),
  remote: opt("-v"),
  merge: opt("--no-edit --abort"),
  tag: opt("-l -a -d --sort=-creatordate", "-m", "--format="),
  config: opt("--global --local --get --get-all --list -l --unset --add --show-origin --null -z --get-regexp"),
  clone: opt(),
  init: opt(),
  rm: opt("--cached -r -q"),
  clean: opt("-f -fd"),
  "for-each-ref": opt("", "", "--format="),
  blame: opt("--line-porcelain"),
  revert: opt("--no-edit --abort"),
  "cherry-pick": opt("--abort"),
  apply: opt("--cached -R --reverse --whitespace=nowarn --recount --unidiff-zero --check -"),
};
const NETWORK = new Set(["push", "pull", "fetch", "clone"]);
const SLOW = new Set(["clone"]);
// Allowed to write with `git config`.
const CONFIG_WRITE_KEYS = new Set(["user.name", "user.email", "pull.rebase", "init.defaultbranch", "safe.directory"]);

function fail(msg) { const e = new Error(msg); e.policy = true; throw e; }

const within = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
// Real path, also for files that do not exist yet: resolve the nearest existing parent.
function realDeep(p) {
  try { return fs.realpathSync(p); } catch { const d = path.dirname(p); return d === p ? p : path.join(realDeep(d), path.basename(p)); }
}
// Hidden folders directly in the home folder (~/.config, ~/.termux, ...) hold settings that can run commands.
const hiddenInHome = (r) => {
  const first = path.relative(real(HOME), r).split(path.sep)[0];
  return first.startsWith(".") && first !== "..";
};
// ".." after a symlink means one thing to path.resolve and another to the system, so it is never accepted.
const hasDotDot = (p) => p.split("/").includes("..");
// Nothing may be cloned into, or run from inside, a ".git" folder: whatever lands there is git's own configuration.
const inDotGit = (p) => realDeep(p).split(path.sep).some((s) => s.toLowerCase() === ".git");
const allowedReal = (r) => !hiddenInHome(r) && !SENSITIVE.some((s) => within(r, s)) && ALLOWED_ROOTS.some((root) => within(r, root));
const inRoots = (p) => allowedReal(realDeep(p));

// A file or ref argument. A final symlink is not followed (git treats it as a link), every parent is.
function checkPathArg(arg, cwd) {
  if (arg.startsWith(":")) fail("Pathspec magic is not allowed: " + arg);
  if (arg.split("/").includes("..")) fail("\"..\" is not allowed in paths: " + arg);
  const abs = path.resolve(cwd, arg);
  const r = path.join(realDeep(path.dirname(abs)), path.basename(abs));
  if (!allowedReal(r)) fail("Path outside allowed folders: " + arg);
  return r;
}

// Only network addresses. A local path or file:// would read repositories outside the allowed folders.
function checkUrl(u) {
  const url = /^(https?|ssh|git):\/\/[^-\/]/i.test(u);
  const scp = /^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9.-]*:(?!:|\/\/)/.test(u);
  if (!url && !scp) fail("Only https, ssh and git addresses are allowed: " + u);
}

/** Splits the arguments by the command's allow list. */
function parseArgs(cmd, rest) {
  const rule = POLICY[cmd];
  const out = { flags: [], pos: [], paths: [], dashdash: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--") { out.dashdash = true; out.paths = rest.slice(i + 1); break; }
    if (!a.startsWith("-") || (a === "-" && cmd === "apply")) { if (a === "-") out.flags.push(a); else out.pos.push(a); continue; }
    if (rule.v.includes(a)) {
      if (++i >= rest.length) fail("Missing value for " + a);
      if (a === "-n" && !/^[0-9]+$/.test(rest[i])) fail("-n needs a number");
      out.flags.push(a);
    } else if (rule.f.includes(a) || rule.p.some((p) => a.startsWith(p))) out.flags.push(a);
    else fail("Option not allowed for " + cmd + ": " + a);
  }
  return out;
}

function validate(args, cwd) {
  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === "string" && !a.includes("\0")))
    fail("Bad arguments");
  const cmd = args[0];
  if (!Object.prototype.hasOwnProperty.call(POLICY, cmd)) fail("Command not allowed: " + cmd);
  const parsed = parseArgs(cmd, args.slice(1));
  const { flags, pos, paths } = parsed;
  // After "--", git still reads config values and push/pull/fetch addresses, which would skip the checks below.
  if (parsed.dashdash && ["config", "push", "pull", "fetch"].includes(cmd)) fail(cmd + ": \"--\" is not allowed");

  // A repository in (or above) the Termux home folder would expose ~/.ssh and the token through `add -A`.
  const here = realDeep(cwd);
  if (!["rev-parse", "clone", "config"].includes(cmd) && SENSITIVE.some((s) => within(s, here)))
    fail("Git cannot work directly in a folder that holds secrets (such as your home folder). Use a project folder.");

  if (cmd === "config") { validateConfig(args.slice(1)); return parsed; }
  if (cmd === "clone") {
    if (pos.length !== 2 || paths.length) fail("clone: an address and a folder name are required");
    checkUrl(pos[0]);
    if (hasDotDot(pos[1])) fail("\"..\" is not allowed in the clone folder: " + pos[1]);
    if (inDotGit(path.resolve(cwd, pos[1]))) fail("Cloning into a \".git\" folder is not allowed: " + pos[1]);
    if (!inRoots(path.resolve(cwd, pos[1]))) fail("Path outside allowed folders: " + pos[1]);
    return parsed;
  }
  if (cmd === "init") { if (pos.length || paths.length) fail("init: no arguments allowed"); return parsed; }
  if (cmd === "remote") {
    const sub = pos[0];
    if (![undefined, "add", "remove", "rm", "rename", "set-url", "get-url", "show", "prune"].includes(sub)) fail("remote: sub-command not allowed");
    if (paths.length) fail("remote: \"--\" is not allowed");
    if (sub === "add" || sub === "set-url") {
      if (pos.length !== 3) fail("remote: a name and an address are required");
      checkUrl(pos[2]);
    }
    return parsed;
  }
  if (cmd === "stash" && !["push", "pop", "apply", "drop", "list", "show"].includes(pos[0])) fail("stash: sub-command not allowed");

  // No "rev:path" (reads any committed file) and no refspecs with ":".
  for (const a of pos) { if (a.includes(":")) fail("Argument not allowed: " + a); checkPathArg(a, cwd); }

  if (cmd === "diff") {
    // Outside a repository, or with outside paths, git silently compares arbitrary files.
    if (!fs.existsSync(path.join(cwd, ".git"))) fail("diff: only in the top folder of a repository");
    if (pos.some((a) => a !== "HEAD")) fail("diff: file names must come after \"--\"");
    const noIndex = flags.includes("--no-index");
    if (noIndex && (paths.length !== 2 || paths[0] !== "/dev/null")) fail("diff --no-index: only /dev/null and one file");
    for (const p of noIndex ? paths.slice(1) : paths) {
      if (!within(checkPathArg(p, cwd), here)) fail("diff: files must be inside the repository folder");
      let st; try { st = fs.lstatSync(path.resolve(cwd, p)); } catch {}
      if (noIndex && (!st || st.isDirectory() || p.split("/").includes(".git"))) fail("diff --no-index: one normal file is required");
    }
    return parsed;
  }
  paths.forEach((p) => checkPathArg(p, cwd));

  if (cmd === "apply") {
    if (!flags.includes("-") || pos.length || paths.length) fail("apply: the patch must be sent as input");
    if (!fs.existsSync(path.join(cwd, ".git"))) fail("apply: only in the top folder of a repository");
  }
  if (cmd === "clean" && (!flags.length || !paths.length || pos.length)) fail("clean: only -f / -fd with explicit paths after \"--\"");
  return parsed;
}

function validateConfig(rest) {
  const flags = rest.filter((a) => a.startsWith("-"));
  const vals = rest.filter((a) => !a.startsWith("-"));
  const writing = flags.includes("--unset") || flags.includes("--add");
  const reading = flags.some((f) => ["--get", "--get-all", "--list", "-l", "--get-regexp"].includes(f)) || vals.length < 2;
  if (reading && !writing) return;
  const key = (vals[0] || "").toLowerCase();
  if (!CONFIG_WRITE_KEYS.has(key)) fail("config: key not allowed: " + vals[0]);
  if (key === "safe.directory" && !inRoots(vals[1] || "/")) fail("config: safe.directory outside allowed folders");
}

/* ---------- token ---------- */
function loadToken(forceNew) {
  if (!forceNew) {
    try { const t = fs.readFileSync(TOKEN_FILE, "utf8").trim(); if (t.length >= 16) { try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {} return t; } } catch {}
  }
  const t = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(TOKEN_FILE, t + "\n", { mode: 0o600 });
  try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {}
  return t;
}
const TOKEN = loadToken(process.argv.includes("--new-token"));
const SELF_SHA = (() => { try { return crypto.createHash("sha256").update(fs.readFileSync(__filename)).digest("hex"); } catch { return "unknown"; } })();

/* ---------- audit log + wrong-token handling ---------- */
function audit(ev) {
  try {
    let st; try { st = fs.statSync(AUDIT_FILE); } catch {}
    if (st && st.size > 1024 * 1024) { try { fs.renameSync(AUDIT_FILE, AUDIT_FILE + ".1"); } catch {} }
    fs.appendFileSync(AUDIT_FILE, JSON.stringify({ t: new Date().toISOString(), ...ev }) + "\n", { mode: 0o600 });
  } catch {}
}
function readAudit(n) {
  try {
    return fs.readFileSync(AUDIT_FILE, "utf8").trim().split("\n").slice(-n)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}
const fails = [];
// Wrong tokens are logged and slowed down (a right token is never delayed), and you are told in Termux.
function badToken(res, what) {
  const now = Date.now();
  fails.push(now);
  while (fails.length && now - fails[0] > 60000) fails.shift();
  const n = fails.length;
  audit({ ev: "badtoken", what, n });
  if (n === 5 || (n > 5 && n % 10 === 0)) console.warn(`! ${n} wrong-token attempts in the last minute. Another app on this phone may be probing the bridge.`);
  setTimeout(() => send(res, 401, { error: "Bad token" }), n >= 3 ? Math.min(5000, (n - 2) * 1000) : 0);
}
const hostOf = (u) => { try { return new URL(u).host.replace(/^.*@/, ""); } catch { const m = /^[^@\s]+@([^:/]+)[:/]/.exec(u || ""); return m ? m[1] : ""; } };
function detail(args) {
  const pos = args.slice(1).filter((x) => !x.startsWith("-"));
  if (args[0] === "remote") return { sub: pos[0] || "list", ...(["add", "set-url"].includes(pos[0]) ? { host: hostOf(pos[2]) } : {}) };
  if (args[0] === "clone") return { host: hostOf(pos[0]) };
  if (args[0] === "config" && pos.length > 1) return { key: pos[0] };
  return {};
}

/* ---------- network commands may only name a configured remote (never a URL or a path) ---------- */
const REMOTE_CMDS = new Set(["push", "pull", "fetch"]);
function remoteNames(cwd) {
  return new Promise((resolve) => execFile("git", ["remote"], { cwd, timeout: 5000, env: { ...process.env, ...SAFE_GIT, GIT_OPTIONAL_LOCKS: "0" } },
    (err, out) => resolve(err ? [] : out.split("\n").map((x) => x.trim()).filter(Boolean))));
}
function tokenOk(given) {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- HTTPS credentials (askpass) ---------- */
let askpassDir = null;
function askpassPath() {
  if (askpassPath.file) return askpassPath.file;
  askpassDir = fs.mkdtempSync(path.join(os.tmpdir(), "minigit-"));
  const file = path.join(askpassDir, "askpass.js");
  fs.writeFileSync(file, `#!${process.execPath}
const prompt = process.argv[2] || "";
let auths = [];
try { auths = JSON.parse(process.env.MINIGIT_AUTHS || "[]"); } catch {}
// Compare the exact host of the https address git asks about ("github.com.evil.example" is not "github.com").
const m = /'(https:[^']+)'/.exec(prompt);
let host = "";
try { if (m) host = new URL(m[1]).host; } catch {}
const a = host && auths.find((x) => String(x.host).toLowerCase() === host);
if (a) process.stdout.write(/username/i.test(prompt) ? a.username : a.password);
`, { mode: 0o700 });
  askpassPath.file = file;
  return file;
}
process.on("exit", () => { try { if (askpassDir) fs.rmSync(askpassDir, { recursive: true, force: true }); } catch {} });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));

/* ---------- http ---------- */
function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Token",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function hostOk(req) {
  const h = String(req.headers.host || "").replace(/:\d+$/, "");
  return h === "127.0.0.1" || h === "localhost";
}

// At most MAX_PARALLEL git processes at once; a short queue behind them, then "busy".
const MAX_PARALLEL = 8, MAX_QUEUE = 64;
let running = 0;
const waiting = [];
function acquire() {
  if (running < MAX_PARALLEL) { running++; return Promise.resolve(); }
  if (waiting.length >= MAX_QUEUE) return Promise.reject(new Error("busy"));
  return new Promise((resolve) => waiting.push(resolve));
}
function release() { const next = waiting.shift(); if (next) next(); else running--; }

async function runGit(data, res) {
  if (!data || typeof data !== "object") return send(res, 400, { error: "Bad request" });
  const { cwd, args } = data;
  const input = data.input;
  try {
    if (typeof cwd !== "string" || !path.isAbsolute(cwd)) fail("cwd must be an absolute path");
    if (hasDotDot(cwd)) fail("\"..\" is not allowed in the working folder");
    if (!fs.existsSync(cwd) || !inRoots(cwd)) {
      fail("Folder not allowed: " + cwd + (RESTRICTED ? `\nAllow it in Termux with: node gitbridge.js --allow "${cwd}" (then restart the bridge)` : "\nOnly your home folder and shared storage are allowed, and never folders that hold secrets."));
    }
    if (inDotGit(cwd)) fail("Git cannot work inside a \".git\" folder");
    const parsed = validate(args, cwd);
    // stdin is only used by `apply`, and then it is required.
    if (args[0] === "apply") {
      if (typeof input !== "string" || !input.length || input.length > MAX_BODY) fail("apply: missing or oversized patch");
    } else if (input !== undefined) {
      fail("input is not allowed for " + args[0]);
    }
    if (REMOTE_CMDS.has(args[0])) {
      const first = parsed.pos[0];
      if (first !== undefined) {
        const names = await remoteNames(cwd);
        if (!names.includes(first)) fail(`${args[0]}: use the name of a configured remote (${names.join(", ") || "none yet"}), not a URL or a path: ${first}`);
      }
    }
  } catch (e) {
    audit({ ev: "denied", cmd: Array.isArray(args) ? String(args[0]).slice(0, 20) : "?", cwd: typeof cwd === "string" ? cwd.slice(0, 200) : "?", why: String(e.message).split("\n")[0].slice(0, 200) });
    return send(res, 400, { error: e.message });
  }

  const cmd = args[0];
  const env = {
    ...process.env,
    ...SAFE_GIT,
    GIT_PAGER: "cat", PAGER: "cat", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0",
    GIT_EDITOR: "true", GIT_MERGE_AUTOEDIT: "no",
    GIT_ALLOW_PROTOCOL: "http:https:ssh:git:file",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    LC_ALL: "C.UTF-8",
  };
  // File names are taken literally (no wildcards). `stash` takes no paths here and needs git's own pathspecs.
  if (cmd !== "stash") env.GIT_LITERAL_PATHSPECS = "1";
  if (NETWORK.has(cmd) && Array.isArray(data.auths) && data.auths.length) {
    const auths = data.auths
      .filter((a) => a && typeof a.host === "string" && typeof a.username === "string" && typeof a.password === "string")
      .slice(0, 5);
    env.GIT_ASKPASS = askpassPath();
    env.MINIGIT_AUTHS = JSON.stringify(auths);
  }

  acquire().then(() => start(), () => send(res, 503, { error: "The bridge is busy. Try again in a moment." }));

  function start() {
  const child = execFile("git", args, {
    cwd,
    env,
    timeout: SLOW.has(cmd) ? 300000 : NETWORK.has(cmd) ? 120000 : 30000,
    maxBuffer: 20 * 1024 * 1024,
  }, (err, stdout, stderr) => {
    release();
    if (err && err.code === "ENOENT") return send(res, 500, { error: "git is not installed. Run: pkg install git" });
    const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
    audit({ ev: "run", cmd, cwd, code, ...detail(args) });
    const extra = err && typeof err.code !== "number" ? (err.killed ? "Timed out" : err.message) : "";
    send(res, 200, { code, stdout: stdout || "", stderr: (stderr || "") + (extra && !stderr ? extra : "") });
  });
  if (child.stdin) {
    child.stdin.on("error", () => {});
    child.stdin.end(typeof input === "string" ? input : undefined);
  }
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (!hostOk(req)) return send(res, 403, { error: "Bad host" });
  let u;
  try { u = new URL(req.url, "http://127.0.0.1"); } catch { return send(res, 400, { error: "Bad URL" }); }

  if (req.method === "GET" && u.pathname === "/health") return send(res, 200, { ok: true, version: VERSION });

  // The plugin sends a random nonce; only a bridge that knows the token can answer with the matching proof.
  if (req.method === "GET" && u.pathname === "/identity") {
    const nonce = u.searchParams.get("nonce") || "";
    if (!/^[0-9a-f]{16,64}$/i.test(nonce)) return send(res, 400, { error: "Bad nonce" });
    return send(res, 200, { proof: crypto.createHmac("sha256", TOKEN).update("minigit-bridge-v1:" + PORT + ":" + nonce).digest("hex") });
  }

  if (req.method === "GET" && u.pathname === "/info") {
    if (!tokenOk(req.headers["x-token"])) return badToken(res, "info");
    return send(res, 200, { version: VERSION, home: HOME, restricted: RESTRICTED, roots: ALLOWED_ROOTS, sha256: SELF_SHA });
  }
  if (req.method === "GET" && u.pathname === "/audit") {
    if (!tokenOk(req.headers["x-token"])) return badToken(res, "audit");
    const n = Math.max(1, Math.min(500, parseInt(u.searchParams.get("n") || "100", 10) || 100));
    return send(res, 200, { lines: readAudit(n) });
  }

  if (req.method !== "POST" || u.pathname !== "/run") return send(res, 404, { error: "Not found" });
  if (!tokenOk(req.headers["x-token"])) return badToken(res, "run");

  let body = "";
  let tooBig = false;
  req.on("data", (c) => {
    body += c;
    if (body.length > MAX_BODY) { tooBig = true; req.destroy(); }
  });
  req.on("end", () => {
    if (tooBig) return;
    let data;
    try { data = JSON.parse(body); } catch { return send(res, 400, { error: "Invalid JSON" }); }
    runGit(data, res);
  });
});

// safe.bareRepository is silently ignored by older git, so the bridge does not start with it.
(function checkGit() {
  let m = null;
  try { m = /(\d+)\.(\d+)/.exec(execFileSync("git", ["--version"], { encoding: "utf8" })); } catch {}
  if (m && (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 38))) return;
  console.error((m ? "Git " + m[0] + " is too old" : "git was not found") + ". The bridge needs Git 2.38 or newer. Run: pkg install git && pkg upgrade git");
  process.exit(1);
})();

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Git bridge v${VERSION} listening on 127.0.0.1:${PORT}`);
  console.log("Token: " + TOKEN);
  console.log(`(saved in ${TOKEN_FILE}; use --new-token to replace it)`);
  console.log("File SHA-256: " + SELF_SHA);
  console.log(RESTRICTED ? "Allowed folders:\n  " + (ALLOWED_ROOTS.join("\n  ") || "(none: check your --allow folders)") : "Allowed: home + shared storage. Tip: node gitbridge.js --allow ~/projects");
  audit({ ev: "start", v: VERSION, restricted: RESTRICTED });
});
