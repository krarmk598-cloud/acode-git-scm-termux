/* Git SCM (Termux) v3 — plain JavaScript, no build step required.
 * UI layout inspired by Acode Git SCM (MIT, Diki Djatar) and VS Code (MIT, Microsoft); codicons © Microsoft, CC BY 4.0. */
(() => {
"use strict";
/* ================= 01 · core: constants, helpers, paths, bridge client ================= */
const PLUGIN_ID = "com.krar.gitscm";
const SIDEBAR_ID = "krar-scm";
const STYLE_ID = "krar-scm-style";
const KEY_TOKEN = "krarscm.token";
const KEY_PORT = "krarscm.port";
const KEY_ACTIVE = "krarscm.activeRepo";
const KEY_SMART = "krarscm.smartCommit";
const KEY_DECO = "krarscm.treeDeco";
const KEY_DIFF = "krarscm.diffMode";
const KEY_AUTO = "krarscm.autoRefresh";
const KEY_VIEW = "krarscm.changesView";
const KEY_SWIPE = "krarscm.swipe";
const KEY_MARKS = "krarscm.editorMarks";
const REQUIRED_BRIDGE = 7;
const MIN_SECURE_BRIDGE = 7;   // older bridges have security holes, so the plugin never sends them the token

/* ===== bridge source: BEGIN (generated from gitbridge.js, do not edit by hand) ===== */
const BRIDGE_SOURCE = "#!/usr/bin/env node\n/*\n * Git bridge v7 \u2014 runs in Termux, zero dependencies.\n *   node gitbridge.js                 start (prints the token)\n *   node gitbridge.js --new-token     create a fresh token, then start\n *   node gitbridge.js --allow <dir>   only work inside the folders you allow (can be repeated)\n *   node gitbridge.js --roots         show which folders are allowed\n *   node gitbridge.js --unrestrict    go back to: home + shared storage\n *\n * Listens on 127.0.0.1 only. Every request needs the X-Token header, except:\n *   /health    reveals the version only\n *   /identity  proves to the plugin that this really is your bridge (it knows the token, and the proof is tied to this port)\n *              without revealing the token\n * Git is started with execFile (no shell), from an allow-listed folder. Each sub-command has its own\n * list of allowed options; everything else is refused. Every command is written to ~/.minigit-audit.log.\n */\n\"use strict\";\nconst http = require(\"http\");\nconst fs = require(\"fs\");\nconst os = require(\"os\");\nconst path = require(\"path\");\nconst crypto = require(\"crypto\");\nconst { execFile, execFileSync } = require(\"child_process\");\n\nconst VERSION = 7;\nconst PORT = parseInt(process.env.MINIGIT_PORT || \"8765\", 10);\nconst HOME = os.homedir();\nconst TOKEN_FILE = path.join(HOME, \".minigit-token\");\nconst MAX_BODY = 2 * 1024 * 1024;\n\nconst real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };\n// A folder holding HEAD, config, objects and refs is a repository to git, and its config can run commands.\n// Refuse such repositories unless they are named explicitly (which the bridge never does). Needs Git 2.38+.\nconst SAFE_GIT = { GIT_CONFIG_COUNT: \"1\", GIT_CONFIG_KEY_0: \"safe.bareRepository\", GIT_CONFIG_VALUE_0: \"explicit\" };\nconst ROOTS_FILE = path.join(HOME, \".minigit-roots\");\nconst AUDIT_FILE = path.join(HOME, \".minigit-audit.log\");\nconst expandHome = (p) => (p === \"~\" ? HOME : p.startsWith(\"~/\") ? path.join(HOME, p.slice(2)) : p);\nconst readRootsFile = () => { try { return fs.readFileSync(ROOTS_FILE, \"utf8\").split(\"\\n\").map((l) => l.trim()).filter((l) => l && !l.startsWith(\"#\")); } catch { return []; } };\nconst ROOTS_CONFIGURED = [...(process.env.MINIGIT_ROOTS || \"\").split(\":\").map((x) => x.trim()).filter(Boolean), ...readRootsFile()].map(expandHome);\n// If you list folders, ONLY those are allowed (a typo means \"nothing\", never \"everything\").\nconst RESTRICTED = ROOTS_CONFIGURED.length > 0;\nconst ALLOWED_ROOTS = [...new Set((RESTRICTED ? ROOTS_CONFIGURED.filter((p) => path.isAbsolute(p) && fs.existsSync(p)) : [HOME, \"/storage/emulated/0\", \"/sdcard\"]).map(real))];\n// Secrets that live in the home folder are never reachable, even when the whole home folder is allowed.\nconst SENSITIVE = [\".ssh\", \".gnupg\", \".aws\", \".kube\", \".config/gh\", \".git-credentials\", \".netrc\",\n  \".minigit-token\", \".minigit-roots\", \".minigit-audit.log\", \".minigit-audit.log.1\"].map((n) => real(path.join(HOME, n)));\n\n(function cli() {\n  const a = process.argv.slice(2);\n  const i = a.indexOf(\"--allow\");\n  if (i >= 0) {\n    if (!a[i + 1]) { console.error(\"Usage: node gitbridge.js --allow <folder>\"); process.exit(1); }\n    const dir = real(path.resolve(expandHome(a[i + 1])));\n    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { console.error(\"Not a folder: \" + dir); process.exit(1); }\n    const cur = readRootsFile();\n    if (!cur.includes(dir)) fs.writeFileSync(ROOTS_FILE, cur.concat(dir).join(\"\\n\") + \"\\n\", { mode: 0o600 });\n    console.log((cur.includes(dir) ? \"Already allowed: \" : \"Allowed: \") + dir);\n    console.log(\"The bridge now works only inside the folders in \" + ROOTS_FILE + \". Restart it.\");\n    process.exit(0);\n  }\n  if (a.includes(\"--roots\")) {\n    console.log(RESTRICTED ? \"Restricted. Allowed folders:\" : \"Not restricted. Allowed: your home folder and shared storage.\");\n    (RESTRICTED ? ALLOWED_ROOTS : []).forEach((r) => console.log(\"  \" + r));\n    if (!RESTRICTED) console.log(\"Tip: node gitbridge.js --allow ~/projects   (then only that folder is reachable)\");\n    process.exit(0);\n  }\n  if (a.includes(\"--unrestrict\")) { try { fs.unlinkSync(ROOTS_FILE); } catch {} console.log(\"Back to home + shared storage (MINIGIT_ROOTS, if set, still applies).\"); process.exit(0); }\n})();\n\n/* ---------- command policy ---------- */\n// Allow list, per command. An option must match EXACTLY: git also accepts shortened long names\n// (--upload-pac) and attached short values (-F<file>), so anything not spelled out here is refused.\n//   f: flags without a value   v: options whose value is the NEXT argument   p: \"--name=value\" prefixes\nconst opt = (f = \"\", v = \"\", p = \"\") => ({ f: f.split(\" \").filter(Boolean), v: v.split(\" \").filter(Boolean), p: p.split(\" \").filter(Boolean) });\nconst POLICY = {\n  \"rev-parse\": opt(\"-q --verify --show-toplevel\"),\n  status: opt(\"--porcelain=v1 -z -b -uall --ignored=matching\"),\n  diff: opt(\"--no-ext-diff --cached --no-index -U0 --no-color\"),\n  log: opt(\"--topo-order --all -i -F --follow -g -1\", \"-n\", \"--format= --skip= --grep= --author=\"),\n  show: opt(\"-s --name-status -M -m --first-parent --no-ext-diff\", \"\", \"--format=\"),\n  branch: opt(\"-d -D -m\"),\n  switch: opt(\"--track --detach\", \"-c\"),\n  checkout: opt(\"--ours --theirs\"),\n  add: opt(\"-A\"),\n  restore: opt(\"--staged\"),\n  reset: opt(\"--soft --mixed --hard\"),\n  commit: opt(\"--amend --no-edit\", \"-m\"),\n  push: opt(\"-u --delete\"),\n  pull: opt(\"--no-rebase --rebase --ff-only\"),\n  fetch: opt(\"--all --prune\"),\n  stash: opt(\"-u -p\", \"-m\", \"--format=\"),\n  remote: opt(\"-v\"),\n  merge: opt(\"--no-edit --abort\"),\n  tag: opt(\"-l -a -d --sort=-creatordate\", \"-m\", \"--format=\"),\n  config: opt(\"--global --local --get --get-all --list -l --unset --add --show-origin --null -z --get-regexp\"),\n  clone: opt(),\n  init: opt(),\n  rm: opt(\"--cached -r -q\"),\n  clean: opt(\"-f -fd\"),\n  \"for-each-ref\": opt(\"\", \"\", \"--format=\"),\n  blame: opt(\"--line-porcelain\"),\n  revert: opt(\"--no-edit --abort\"),\n  \"cherry-pick\": opt(\"--abort\"),\n  apply: opt(\"--cached -R --reverse --whitespace=nowarn --recount --unidiff-zero --check -\"),\n};\nconst NETWORK = new Set([\"push\", \"pull\", \"fetch\", \"clone\"]);\nconst SLOW = new Set([\"clone\"]);\n// Allowed to write with `git config`.\nconst CONFIG_WRITE_KEYS = new Set([\"user.name\", \"user.email\", \"pull.rebase\", \"init.defaultbranch\", \"safe.directory\"]);\n\nfunction fail(msg) { const e = new Error(msg); e.policy = true; throw e; }\n\nconst within = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);\n// Real path, also for files that do not exist yet: resolve the nearest existing parent.\nfunction realDeep(p) {\n  try { return fs.realpathSync(p); } catch { const d = path.dirname(p); return d === p ? p : path.join(realDeep(d), path.basename(p)); }\n}\n// Hidden folders directly in the home folder (~/.config, ~/.termux, ...) hold settings that can run commands.\nconst hiddenInHome = (r) => {\n  const first = path.relative(real(HOME), r).split(path.sep)[0];\n  return first.startsWith(\".\") && first !== \"..\";\n};\n// \"..\" after a symlink means one thing to path.resolve and another to the system, so it is never accepted.\nconst hasDotDot = (p) => p.split(\"/\").includes(\"..\");\n// Nothing may be cloned into, or run from inside, a \".git\" folder: whatever lands there is git's own configuration.\nconst inDotGit = (p) => realDeep(p).split(path.sep).some((s) => s.toLowerCase() === \".git\");\nconst allowedReal = (r) => !hiddenInHome(r) && !SENSITIVE.some((s) => within(r, s)) && ALLOWED_ROOTS.some((root) => within(r, root));\nconst inRoots = (p) => allowedReal(realDeep(p));\n\n// A file or ref argument. A final symlink is not followed (git treats it as a link), every parent is.\nfunction checkPathArg(arg, cwd) {\n  if (arg.startsWith(\":\")) fail(\"Pathspec magic is not allowed: \" + arg);\n  if (arg.split(\"/\").includes(\"..\")) fail(\"\\\"..\\\" is not allowed in paths: \" + arg);\n  const abs = path.resolve(cwd, arg);\n  const r = path.join(realDeep(path.dirname(abs)), path.basename(abs));\n  if (!allowedReal(r)) fail(\"Path outside allowed folders: \" + arg);\n  return r;\n}\n\n// Only network addresses. A local path or file:// would read repositories outside the allowed folders.\nfunction checkUrl(u) {\n  const url = /^(https?|ssh|git):\\/\\/[^-\\/]/i.test(u);\n  const scp = /^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9.-]*:(?!:|\\/\\/)/.test(u);\n  if (!url && !scp) fail(\"Only https, ssh and git addresses are allowed: \" + u);\n}\n\n/** Splits the arguments by the command's allow list. */\nfunction parseArgs(cmd, rest) {\n  const rule = POLICY[cmd];\n  const out = { flags: [], pos: [], paths: [], dashdash: false };\n  for (let i = 0; i < rest.length; i++) {\n    const a = rest[i];\n    if (a === \"--\") { out.dashdash = true; out.paths = rest.slice(i + 1); break; }\n    if (!a.startsWith(\"-\") || (a === \"-\" && cmd === \"apply\")) { if (a === \"-\") out.flags.push(a); else out.pos.push(a); continue; }\n    if (rule.v.includes(a)) {\n      if (++i >= rest.length) fail(\"Missing value for \" + a);\n      if (a === \"-n\" && !/^[0-9]+$/.test(rest[i])) fail(\"-n needs a number\");\n      out.flags.push(a);\n    } else if (rule.f.includes(a) || rule.p.some((p) => a.startsWith(p))) out.flags.push(a);\n    else fail(\"Option not allowed for \" + cmd + \": \" + a);\n  }\n  return out;\n}\n\nfunction validate(args, cwd) {\n  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === \"string\" && !a.includes(\"\\0\")))\n    fail(\"Bad arguments\");\n  const cmd = args[0];\n  if (!Object.prototype.hasOwnProperty.call(POLICY, cmd)) fail(\"Command not allowed: \" + cmd);\n  const parsed = parseArgs(cmd, args.slice(1));\n  const { flags, pos, paths } = parsed;\n  // After \"--\", git still reads config values and push/pull/fetch addresses, which would skip the checks below.\n  if (parsed.dashdash && [\"config\", \"push\", \"pull\", \"fetch\"].includes(cmd)) fail(cmd + \": \\\"--\\\" is not allowed\");\n\n  // A repository in (or above) the Termux home folder would expose ~/.ssh and the token through `add -A`.\n  const here = realDeep(cwd);\n  if (![\"rev-parse\", \"clone\", \"config\"].includes(cmd) && SENSITIVE.some((s) => within(s, here)))\n    fail(\"Git cannot work directly in a folder that holds secrets (such as your home folder). Use a project folder.\");\n\n  if (cmd === \"config\") { validateConfig(args.slice(1)); return parsed; }\n  if (cmd === \"clone\") {\n    if (pos.length !== 2 || paths.length) fail(\"clone: an address and a folder name are required\");\n    checkUrl(pos[0]);\n    if (hasDotDot(pos[1])) fail(\"\\\"..\\\" is not allowed in the clone folder: \" + pos[1]);\n    if (inDotGit(path.resolve(cwd, pos[1]))) fail(\"Cloning into a \\\".git\\\" folder is not allowed: \" + pos[1]);\n    if (!inRoots(path.resolve(cwd, pos[1]))) fail(\"Path outside allowed folders: \" + pos[1]);\n    return parsed;\n  }\n  if (cmd === \"init\") { if (pos.length || paths.length) fail(\"init: no arguments allowed\"); return parsed; }\n  if (cmd === \"remote\") {\n    const sub = pos[0];\n    if (![undefined, \"add\", \"remove\", \"rm\", \"rename\", \"set-url\", \"get-url\", \"show\", \"prune\"].includes(sub)) fail(\"remote: sub-command not allowed\");\n    if (paths.length) fail(\"remote: \\\"--\\\" is not allowed\");\n    if (sub === \"add\" || sub === \"set-url\") {\n      if (pos.length !== 3) fail(\"remote: a name and an address are required\");\n      checkUrl(pos[2]);\n    }\n    return parsed;\n  }\n  if (cmd === \"stash\" && ![\"push\", \"pop\", \"apply\", \"drop\", \"list\", \"show\"].includes(pos[0])) fail(\"stash: sub-command not allowed\");\n\n  // No \"rev:path\" (reads any committed file) and no refspecs with \":\".\n  for (const a of pos) { if (a.includes(\":\")) fail(\"Argument not allowed: \" + a); checkPathArg(a, cwd); }\n\n  if (cmd === \"diff\") {\n    // Outside a repository, or with outside paths, git silently compares arbitrary files.\n    if (!fs.existsSync(path.join(cwd, \".git\"))) fail(\"diff: only in the top folder of a repository\");\n    if (pos.some((a) => a !== \"HEAD\")) fail(\"diff: file names must come after \\\"--\\\"\");\n    const noIndex = flags.includes(\"--no-index\");\n    if (noIndex && (paths.length !== 2 || paths[0] !== \"/dev/null\")) fail(\"diff --no-index: only /dev/null and one file\");\n    for (const p of noIndex ? paths.slice(1) : paths) {\n      if (!within(checkPathArg(p, cwd), here)) fail(\"diff: files must be inside the repository folder\");\n      let st; try { st = fs.lstatSync(path.resolve(cwd, p)); } catch {}\n      if (noIndex && (!st || st.isDirectory() || p.split(\"/\").includes(\".git\"))) fail(\"diff --no-index: one normal file is required\");\n    }\n    return parsed;\n  }\n  paths.forEach((p) => checkPathArg(p, cwd));\n\n  if (cmd === \"apply\") {\n    if (!flags.includes(\"-\") || pos.length || paths.length) fail(\"apply: the patch must be sent as input\");\n    if (!fs.existsSync(path.join(cwd, \".git\"))) fail(\"apply: only in the top folder of a repository\");\n  }\n  if (cmd === \"clean\" && (!flags.length || !paths.length || pos.length)) fail(\"clean: only -f / -fd with explicit paths after \\\"--\\\"\");\n  return parsed;\n}\n\nfunction validateConfig(rest) {\n  const flags = rest.filter((a) => a.startsWith(\"-\"));\n  const vals = rest.filter((a) => !a.startsWith(\"-\"));\n  const writing = flags.includes(\"--unset\") || flags.includes(\"--add\");\n  const reading = flags.some((f) => [\"--get\", \"--get-all\", \"--list\", \"-l\", \"--get-regexp\"].includes(f)) || vals.length < 2;\n  if (reading && !writing) return;\n  const key = (vals[0] || \"\").toLowerCase();\n  if (!CONFIG_WRITE_KEYS.has(key)) fail(\"config: key not allowed: \" + vals[0]);\n  if (key === \"safe.directory\" && !inRoots(vals[1] || \"/\")) fail(\"config: safe.directory outside allowed folders\");\n}\n\n/* ---------- token ---------- */\nfunction loadToken(forceNew) {\n  if (!forceNew) {\n    try { const t = fs.readFileSync(TOKEN_FILE, \"utf8\").trim(); if (t.length >= 16) { try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {} return t; } } catch {}\n  }\n  const t = crypto.randomBytes(16).toString(\"hex\");\n  fs.writeFileSync(TOKEN_FILE, t + \"\\n\", { mode: 0o600 });\n  try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {}\n  return t;\n}\nconst TOKEN = loadToken(process.argv.includes(\"--new-token\"));\nconst SELF_SHA = (() => { try { return crypto.createHash(\"sha256\").update(fs.readFileSync(__filename)).digest(\"hex\"); } catch { return \"unknown\"; } })();\n\n/* ---------- audit log + wrong-token handling ---------- */\nfunction audit(ev) {\n  try {\n    let st; try { st = fs.statSync(AUDIT_FILE); } catch {}\n    if (st && st.size > 1024 * 1024) { try { fs.renameSync(AUDIT_FILE, AUDIT_FILE + \".1\"); } catch {} }\n    fs.appendFileSync(AUDIT_FILE, JSON.stringify({ t: new Date().toISOString(), ...ev }) + \"\\n\", { mode: 0o600 });\n  } catch {}\n}\nfunction readAudit(n) {\n  try {\n    return fs.readFileSync(AUDIT_FILE, \"utf8\").trim().split(\"\\n\").slice(-n)\n      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();\n  } catch { return []; }\n}\nconst fails = [];\n// Wrong tokens are logged and slowed down (a right token is never delayed), and you are told in Termux.\nfunction badToken(res, what) {\n  const now = Date.now();\n  fails.push(now);\n  while (fails.length && now - fails[0] > 60000) fails.shift();\n  const n = fails.length;\n  audit({ ev: \"badtoken\", what, n });\n  if (n === 5 || (n > 5 && n % 10 === 0)) console.warn(`! ${n} wrong-token attempts in the last minute. Another app on this phone may be probing the bridge.`);\n  setTimeout(() => send(res, 401, { error: \"Bad token\" }), n >= 3 ? Math.min(5000, (n - 2) * 1000) : 0);\n}\nconst hostOf = (u) => { try { return new URL(u).host.replace(/^.*@/, \"\"); } catch { const m = /^[^@\\s]+@([^:/]+)[:/]/.exec(u || \"\"); return m ? m[1] : \"\"; } };\nfunction detail(args) {\n  const pos = args.slice(1).filter((x) => !x.startsWith(\"-\"));\n  if (args[0] === \"remote\") return { sub: pos[0] || \"list\", ...([\"add\", \"set-url\"].includes(pos[0]) ? { host: hostOf(pos[2]) } : {}) };\n  if (args[0] === \"clone\") return { host: hostOf(pos[0]) };\n  if (args[0] === \"config\" && pos.length > 1) return { key: pos[0] };\n  return {};\n}\n\n/* ---------- network commands may only name a configured remote (never a URL or a path) ---------- */\nconst REMOTE_CMDS = new Set([\"push\", \"pull\", \"fetch\"]);\nfunction remoteNames(cwd) {\n  return new Promise((resolve) => execFile(\"git\", [\"remote\"], { cwd, timeout: 5000, env: { ...process.env, ...SAFE_GIT, GIT_OPTIONAL_LOCKS: \"0\" } },\n    (err, out) => resolve(err ? [] : out.split(\"\\n\").map((x) => x.trim()).filter(Boolean))));\n}\nfunction tokenOk(given) {\n  const a = Buffer.from(String(given || \"\"));\n  const b = Buffer.from(TOKEN);\n  return a.length === b.length && crypto.timingSafeEqual(a, b);\n}\n\n/* ---------- HTTPS credentials (askpass) ---------- */\nlet askpassDir = null;\nfunction askpassPath() {\n  if (askpassPath.file) return askpassPath.file;\n  askpassDir = fs.mkdtempSync(path.join(os.tmpdir(), \"minigit-\"));\n  const file = path.join(askpassDir, \"askpass.js\");\n  fs.writeFileSync(file, `#!${process.execPath}\nconst prompt = process.argv[2] || \"\";\nlet auths = [];\ntry { auths = JSON.parse(process.env.MINIGIT_AUTHS || \"[]\"); } catch {}\n// Compare the exact host of the https address git asks about (\"github.com.evil.example\" is not \"github.com\").\nconst m = /'(https:[^']+)'/.exec(prompt);\nlet host = \"\";\ntry { if (m) host = new URL(m[1]).host; } catch {}\nconst a = host && auths.find((x) => String(x.host).toLowerCase() === host);\nif (a) process.stdout.write(/username/i.test(prompt) ? a.username : a.password);\n`, { mode: 0o700 });\n  askpassPath.file = file;\n  return file;\n}\nprocess.on(\"exit\", () => { try { if (askpassDir) fs.rmSync(askpassDir, { recursive: true, force: true }); } catch {} });\nfor (const s of [\"SIGINT\", \"SIGTERM\"]) process.on(s, () => process.exit(0));\n\n/* ---------- http ---------- */\nfunction send(res, status, body) {\n  res.writeHead(status, {\n    \"Content-Type\": \"application/json\",\n    \"Access-Control-Allow-Origin\": \"*\",\n    \"Access-Control-Allow-Headers\": \"Content-Type, X-Token\",\n    \"Access-Control-Allow-Methods\": \"POST, GET, OPTIONS\",\n  });\n  res.end(JSON.stringify(body));\n}\n\nfunction hostOk(req) {\n  const h = String(req.headers.host || \"\").replace(/:\\d+$/, \"\");\n  return h === \"127.0.0.1\" || h === \"localhost\";\n}\n\n// At most MAX_PARALLEL git processes at once; a short queue behind them, then \"busy\".\nconst MAX_PARALLEL = 8, MAX_QUEUE = 64;\nlet running = 0;\nconst waiting = [];\nfunction acquire() {\n  if (running < MAX_PARALLEL) { running++; return Promise.resolve(); }\n  if (waiting.length >= MAX_QUEUE) return Promise.reject(new Error(\"busy\"));\n  return new Promise((resolve) => waiting.push(resolve));\n}\nfunction release() { const next = waiting.shift(); if (next) next(); else running--; }\n\nasync function runGit(data, res) {\n  if (!data || typeof data !== \"object\") return send(res, 400, { error: \"Bad request\" });\n  const { cwd, args } = data;\n  const input = data.input;\n  try {\n    if (typeof cwd !== \"string\" || !path.isAbsolute(cwd)) fail(\"cwd must be an absolute path\");\n    if (hasDotDot(cwd)) fail(\"\\\"..\\\" is not allowed in the working folder\");\n    if (!fs.existsSync(cwd) || !inRoots(cwd)) {\n      fail(\"Folder not allowed: \" + cwd + (RESTRICTED ? `\\nAllow it in Termux with: node gitbridge.js --allow \"${cwd}\" (then restart the bridge)` : \"\\nOnly your home folder and shared storage are allowed, and never folders that hold secrets.\"));\n    }\n    if (inDotGit(cwd)) fail(\"Git cannot work inside a \\\".git\\\" folder\");\n    const parsed = validate(args, cwd);\n    // stdin is only used by `apply`, and then it is required.\n    if (args[0] === \"apply\") {\n      if (typeof input !== \"string\" || !input.length || input.length > MAX_BODY) fail(\"apply: missing or oversized patch\");\n    } else if (input !== undefined) {\n      fail(\"input is not allowed for \" + args[0]);\n    }\n    if (REMOTE_CMDS.has(args[0])) {\n      const first = parsed.pos[0];\n      if (first !== undefined) {\n        const names = await remoteNames(cwd);\n        if (!names.includes(first)) fail(`${args[0]}: use the name of a configured remote (${names.join(\", \") || \"none yet\"}), not a URL or a path: ${first}`);\n      }\n    }\n  } catch (e) {\n    audit({ ev: \"denied\", cmd: Array.isArray(args) ? String(args[0]).slice(0, 20) : \"?\", cwd: typeof cwd === \"string\" ? cwd.slice(0, 200) : \"?\", why: String(e.message).split(\"\\n\")[0].slice(0, 200) });\n    return send(res, 400, { error: e.message });\n  }\n\n  const cmd = args[0];\n  const env = {\n    ...process.env,\n    ...SAFE_GIT,\n    GIT_PAGER: \"cat\", PAGER: \"cat\", GIT_TERMINAL_PROMPT: \"0\", GIT_OPTIONAL_LOCKS: \"0\",\n    GIT_EDITOR: \"true\", GIT_MERGE_AUTOEDIT: \"no\",\n    GIT_ALLOW_PROTOCOL: \"http:https:ssh:git:file\",\n    GIT_SSH_COMMAND: \"ssh -o BatchMode=yes\",\n    LC_ALL: \"C.UTF-8\",\n  };\n  // File names are taken literally (no wildcards). `stash` takes no paths here and needs git's own pathspecs.\n  if (cmd !== \"stash\") env.GIT_LITERAL_PATHSPECS = \"1\";\n  if (NETWORK.has(cmd) && Array.isArray(data.auths) && data.auths.length) {\n    const auths = data.auths\n      .filter((a) => a && typeof a.host === \"string\" && typeof a.username === \"string\" && typeof a.password === \"string\")\n      .slice(0, 5);\n    env.GIT_ASKPASS = askpassPath();\n    env.MINIGIT_AUTHS = JSON.stringify(auths);\n  }\n\n  acquire().then(() => start(), () => send(res, 503, { error: \"The bridge is busy. Try again in a moment.\" }));\n\n  function start() {\n  const child = execFile(\"git\", args, {\n    cwd,\n    env,\n    timeout: SLOW.has(cmd) ? 300000 : NETWORK.has(cmd) ? 120000 : 30000,\n    maxBuffer: 20 * 1024 * 1024,\n  }, (err, stdout, stderr) => {\n    release();\n    if (err && err.code === \"ENOENT\") return send(res, 500, { error: \"git is not installed. Run: pkg install git\" });\n    const code = err ? (typeof err.code === \"number\" ? err.code : 1) : 0;\n    audit({ ev: \"run\", cmd, cwd, code, ...detail(args) });\n    const extra = err && typeof err.code !== \"number\" ? (err.killed ? \"Timed out\" : err.message) : \"\";\n    send(res, 200, { code, stdout: stdout || \"\", stderr: (stderr || \"\") + (extra && !stderr ? extra : \"\") });\n  });\n  if (child.stdin) {\n    child.stdin.on(\"error\", () => {});\n    child.stdin.end(typeof input === \"string\" ? input : undefined);\n  }\n  }\n}\n\nconst server = http.createServer((req, res) => {\n  if (req.method === \"OPTIONS\") return send(res, 204, {});\n  if (!hostOk(req)) return send(res, 403, { error: \"Bad host\" });\n  let u;\n  try { u = new URL(req.url, \"http://127.0.0.1\"); } catch { return send(res, 400, { error: \"Bad URL\" }); }\n\n  if (req.method === \"GET\" && u.pathname === \"/health\") return send(res, 200, { ok: true, version: VERSION });\n\n  // The plugin sends a random nonce; only a bridge that knows the token can answer with the matching proof.\n  if (req.method === \"GET\" && u.pathname === \"/identity\") {\n    const nonce = u.searchParams.get(\"nonce\") || \"\";\n    if (!/^[0-9a-f]{16,64}$/i.test(nonce)) return send(res, 400, { error: \"Bad nonce\" });\n    return send(res, 200, { proof: crypto.createHmac(\"sha256\", TOKEN).update(\"minigit-bridge-v1:\" + PORT + \":\" + nonce).digest(\"hex\") });\n  }\n\n  if (req.method === \"GET\" && u.pathname === \"/info\") {\n    if (!tokenOk(req.headers[\"x-token\"])) return badToken(res, \"info\");\n    return send(res, 200, { version: VERSION, home: HOME, restricted: RESTRICTED, roots: ALLOWED_ROOTS, sha256: SELF_SHA });\n  }\n  if (req.method === \"GET\" && u.pathname === \"/audit\") {\n    if (!tokenOk(req.headers[\"x-token\"])) return badToken(res, \"audit\");\n    const n = Math.max(1, Math.min(500, parseInt(u.searchParams.get(\"n\") || \"100\", 10) || 100));\n    return send(res, 200, { lines: readAudit(n) });\n  }\n\n  if (req.method !== \"POST\" || u.pathname !== \"/run\") return send(res, 404, { error: \"Not found\" });\n  if (!tokenOk(req.headers[\"x-token\"])) return badToken(res, \"run\");\n\n  let body = \"\";\n  let tooBig = false;\n  req.on(\"data\", (c) => {\n    body += c;\n    if (body.length > MAX_BODY) { tooBig = true; req.destroy(); }\n  });\n  req.on(\"end\", () => {\n    if (tooBig) return;\n    let data;\n    try { data = JSON.parse(body); } catch { return send(res, 400, { error: \"Invalid JSON\" }); }\n    runGit(data, res);\n  });\n});\n\n// safe.bareRepository is silently ignored by older git, so the bridge does not start with it.\n(function checkGit() {\n  let m = null;\n  try { m = /(\\d+)\\.(\\d+)/.exec(execFileSync(\"git\", [\"--version\"], { encoding: \"utf8\" })); } catch {}\n  if (m && (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 38))) return;\n  console.error((m ? \"Git \" + m[0] + \" is too old\" : \"git was not found\") + \". The bridge needs Git 2.38 or newer. Run: pkg install git && pkg upgrade git\");\n  process.exit(1);\n})();\n\nserver.listen(PORT, \"127.0.0.1\", () => {\n  console.log(`Git bridge v${VERSION} listening on 127.0.0.1:${PORT}`);\n  console.log(\"Token: \" + TOKEN);\n  console.log(`(saved in ${TOKEN_FILE}; use --new-token to replace it)`);\n  console.log(\"File SHA-256: \" + SELF_SHA);\n  console.log(RESTRICTED ? \"Allowed folders:\\n  \" + (ALLOWED_ROOTS.join(\"\\n  \") || \"(none: check your --allow folders)\") : \"Allowed: home + shared storage. Tip: node gitbridge.js --allow ~/projects\");\n  audit({ ev: \"start\", v: VERSION, restricted: RESTRICTED });\n});";
const BRIDGE_B64 = "H4sIAAAAAAACA6187XrbtvLn91zFhCebkrFIyenrX67i4yZu461jZ23n9Jx13AQmIYk1BbAAaNl1\n3WcvYq9wr2SfGQAkKMlpu8/2Q2ORIDAYDOblNwP84/Gw0Wp4WYohF9cgZMEfDZ89gmfwQ2ngUpXF\njMP11/B//tf/BtUIDaWAM64Wzc0AfuNKQsFrLgou8pLrDL8D6gRmpbFfZ79oWP1PG6YMxLUqhdFg\n5hyMvOIieej7NBV8mVIb+j5XnBkODKaK67n9eID9CNv1w/2wqpJL+LYo1QsAkKK6haVUV1AKXRac\nSJnKquBKw61swDaPcybgkoPiNY5bfIJOJaXp5qvncgnLeZnP216Z4rZXXjzcSyMU10aVucFeZhIu\nWX4FRo5hLhcctkDPmeIFaCMVm/FHQCt2WGrDhQYpYPv519koG2XbNMUM9q+5ugXFf224NiA4Lyzb\n/52eEVPnnBVcDYDf5Lw2Y0vZcM5ZZeZIguLXnFX2m2uudCkF9ewalgUXpjS3ALWS11yDkdS0rppZ\nKcDMmQEzLzUozqrqFkrirvLyFZcGroRcBqIwACYK24eScopfmJIXtuNSQy2VccsQ/LcszVw2xpFb\nilnXoRfpUlsR4QW1Bn7D8+/LikMsJOg5r6pkAFMlF8CEXai0Qr4WbgUz2Gf5HHRzmeZysUAq50xD\naTTIJY2CzUFO/SqDrE0phd4Bjotg5kgWrzQH4se00bzwC+R7LDUsVWkMFzjhP4bZohTlrDQpa4rS\nZJWc4VYbPooazcEKSrTzKJdCG5gbU8OE1rpUPI7wd5T4t1Mdvpvq7o3svZHBm5qZefgOf3dvc3Vb\nGxm+t0+6FnctkwftX6e3Iof73lfzsio+1ErmXNPg7ut/7Z+cHhwfwQS+9h2+PT45gwnUTGl+IEzs\nPsq4uM7eHBwd/HBw9oHa/P47RN98/dWX0QC2Ry09r4/f7MMEpM5wNxWlittXZ8c/7h99+P7gcJ/6\nN/PsF1mKGL8YQNQuA0lUN8E3e//+8N3xq//ABJ7DM9gePf/C/dPOAgUfJhDXCUxewB0YdQt3oLhp\nlICpzvA9jod8ietkB+4hZyafd41qfHa/82g4hD0nizCXVYHi9Hp/79UAcimm5WwA8vIXnhtNO0jx\nqUZxYqi8pC6NVLcoU7PS2C2Ggms/BNRyqhFeCnWGY52QhIJu8nnXRck1NKLimnbsLSk1wRa8AH5T\nV2VemuoWYqv4cAe6fS5wB0AhuU4yOCIlhFvyefb5N1uZY9Tp3vf7H344wPW9A1zIl8dH3x/88OHl\n8bujszFE29EgfPzj/n8+jMYQaTbl2SVT/KSdZr/hv/YO3+1TU09ihNy0g54cH5+d/vmyk3Lvln3v\n3auDsz//qt2z3Zf8pmaieI26vJWJuIbJZALRHxHsWhEdQ52RrtI/lWYeR38MowR210aqM12VOY+f\nJwl+0g6iOCtOkGJSbxOIHxa9wm/JuOPEAKLGTL+JkkzXVWni6L2IkmzB6jiuqKcqM6pcxEmSTcvK\ncNU+h6dP4XHVI/0fUbJJps8vnFCHy2AX7N3J/iuYwHmWZRv3N7WlDd5ROPYE3hAhN6sEfidlxZlI\nBpBlWY89cXJBX3YLk9BOO5iSG0Aq3VnwARwfHf4HzFxqHlpziBmY21rCgjOhIRKSVH00cGIfdeo/\nSry0n+yfnp0cvDyjua5OP6u4mJk5vIBRK3KHh8c/7b9ys7fsEXwJp9zEcdDZ7npnfpGstJEQlXrv\nUsuqMRyfPn2K0sBvSm20U0MoUOdOnofO2RjyRVOhFzQcRfS4yJkqogvLetRjSXJBzDvlueLk3zED\nVXnNgXwBbp0Yp8JIdRCDFGf5nF2SlbjmApbozmHz5VxW/Y9QoVmut2pj/+j04OzgX7gVz6NM6zkS\nl81EU8/oL7bU9O9Vc8npD6v0hjPXsDRprjj5MayyTQU3Ko8Gj2BN868rhc0bfuPTbDuywhYLWgpk\nWby6qUWSoAmMp43I0X2AvCrjBO4eAdgJM9Q5bl8wNbtulcBO26SECbCsFAW/OZ7GkXN+I2pRTiEu\n4cUERrZT++QxOy9hC7YvErijTmTFM66UVHH0TrMZH3/KqbaL8yJKdlrK+E1p4m3c+jSGpasoFRl+\nP23FtayuebD54paOhKh11PXFsyhVggoAH2vDTPswK/WrUvEcjUCcbJjKkUT+WXLHEMEWkvRnVOeN\nozrUGgFxeaOyUuRVU3BNZCS4ndCN4xu1K7bPpciZsUTT4pOShS3AfwdwBwtZ8DGM5FejEdy70fxk\nKjmL47VRYReivQrJvPV7BKc4xqf+V+JnvNZfdBZYa4xdpLrSNkzaECGVgpgXWM8tiDI44Ta+K00W\nuTF6nB3Rw3snhayjP0q9ifVCGdLWU2/RiQuQ0Hl2M/N0jWm6uMhqvdHYRh49FSSKlYCqpbs/aF/7\njuH8IsmmUmFAEMeKNnOPmUDsUT0Z7jpMVjhf1p/aXX8MayWtXwcQU6hLy0LKtVOLrRJN/jbru6CT\n+O/8hKnOGlGV4mpFgENzft+fyXc2WN0cq0Lcs+ADJERzMwBtyqoCVtdVif7hmhYZ0X68T3DTPRo+\ng7T9rw2balmV+W345tmQ/GXiIBrxAdRc+fYZ7AkXncGi0QYWNJ39f++9PDv8zxjXAVilJbAco2KN\n4bwyXPACKilm5PFq7D9O06auJCvSmuUJyRMzhuVznDZ+A9esariGOP3+22lZ8RfJALBf4cJBIQ3o\nmlcVhouNgTlXvfAQBwGYjmFasZluw1xm+wWA67EPM9Faau5elDaiPtr/9xkwNWsWXCCiUI8hSlMk\nf0LtIqgVn5Y3XPtYsDboME5hAlE0gGv3b03/Wm/1jsjxnhdEG5ys6zFcf7JBTR7ugw1I4/mI7/Dg\nJcZXqBYixa9TCv4imnYcpb9Cml5zVU5x9RF1SY2sK37NqyhBA472odG+dVpLlfOKlWJyvQ3pb5Be\nQtqwqoI0LWdCKl5MSBbIV8Pvi3I6bb8WMuU3JsVnkKa5XWd6TLYW0ncj+zOXlVS2g0rO2u+NrGUq\nFe5Y2t2QlpB+D2k6lSSo6QxSDHOilDwNfK4WzExwaldljf/OFKd/WWPmUk3cJOdy6QchzIwteGpn\nDukbSBc4RKm0QeahJPSmgkP1hrOdXiom8rnvtoD0FaQLN96yNN2r1Cjc92lacBR96iq3DfM5z69k\nY9qmslFIoJnzUmnbhhWFf71nn6A2koq3H2nDZrxo3/GuOy2nOJlFeUMLMUd/1A4sF4uya8cWXLiV\n4kVpiEQ3l7rR7UwamkTFDffvqipcfMUvmeYI9vk/ptMUlbFtPuUhV6xU1aoRvBXF3lC1I2Od9Yov\npGnnf20fLria8Z4oFiVOnl1KZWwTw1pZqyBlgKuWaqnMJCXgVKqCGf7gsNYxboeYVfKS4RwqmdO/\nM27s/93cKDjCkdJGaHrHisJvQ6lKRADTVDTY+Df3peIzflO78Sop3Izodyn8klkuLFpS/FZTkP7q\nv+VM+PdTSKdu4aOpVCmawlTxqdcSD0l4xRYdR6tS8E4/+IW45sp8mulRPudK3aZ1mV9F3ep3DdCy\n3a5N5YTECCFVlKPlvDRc1yznEyGXTAl6m8uGNmsjStyoKeHuaUq7ClLsvY2gj/bPfjo++REm4KPC\n8whFG6eNYoz/knziH8T46KJVsqeHxz/1vuwaeCNqEVhyai18+hGNpJWYjz4Wc4jLTycHZ/sI0Jz2\nOm00VxmqJiSBfvAFKytPYWY3Ff5EQcgKPmVNZawawqeE9BTevyfqHrVR0pSVVbzQM+/0G+Bu8H1y\n/fHVDvDMeQoTMKrhO2DmSi6Bo4Ph5oCTKwWhMwPylSloJoQGw5fff+9jM0WpMi4K+4OCGs1r9MWx\n8Zj+vwXt8x0LrLGKHg2skzGVCtA3cPFyIckroHgHblHZuTCJLLrgDNWjfY0ehNXoWccJDK9ecV5j\nZI9G828Aji5K86BWUSpcLmrkvi+IETWCUQg5tbFrO2iB1h0f41q6r63/hlN/XRYFF20YYReTQow1\neCD+Y5h5XPOPYWZc6inLsoTQT/QdkQGOa+sQpgPFacQD4SE3u55dNE1m0U9Y8YqZ8prTdCgeTwag\nPMrUruL56GKHlINlKfbQw7yyyGIq1PVjhPayLNp5ZCFc/BvY1GD4Afp2gR62Q46kwDWm5IWEMEC2\njiXiSlz5DIu+1YYvyJu0yQ2LpViPtYNH5ky/kuaVNB3e2HpewygJ4oCMYp/hEI4sfgULdou5L9IF\nBZTCyAFIRVymNImNCwfALIoStXH1cs4MEVPhSiC11qmdleYzSpY4vdEohhLrSS3FK2kQFm4pDUR5\ndQ0yjWhBrKmdzow8lEuuXjLNEe0kniNNrYpzEfGJQ+OtGDwOpQOfIX7ZAkq9IaxaiNUAdELteiGh\na4ox7EpretRSUQqCELoZBmTFwWwp0iG4HxFcZDqftn58Rs8Fq1rxwdWXFAw6QBJ1s0GLj/kpYJgF\nwIbJwKainNKAUgd6g6zKW2bme2oWMzUbQL4srAqhkFHNekI+xliRtG6EH+ma57BgszL31AQYxBbS\n3qJP1NNDEuj7fB9l2ftopS/UEygBut+pW+FL3e1jiyvly2Kw0kr1EPuO5aG+Y5c6WVNj9NBP4XFv\n3XqMwDCO8BK2gk30SHa6Q+08uqeVPsaIXnBDKWlWFIprzTWutHW+KBPn7MR4OISlbKqCMKl+bsYP\njhpihYDVpX6nqrgJgcVG4dYY/hxj4lDv/q71/PdZaZLx++H74fnP6fvhxbDMDNcmbgKO6ry2n53v\npf+Tpb+N0v/6cNH9nX1IL579M9l94G168Wwc7z4e/46DJMOwe2I0EoW7Uue15zLximgcgNZzUo4U\nsXu2heC8ZTt2iIx+9gxOUfJsdOw3lIbLW3rgjMdnDmQm4CBDKKHlHAWfe2qm43xRDChSCVmoGkq4\n2KD1PF8UFx2fMG7H1BZF8gghDaCW/g8r1PhnwfS8oEBhyjBXfI89oIsQV9wiu6MdKOFbGtslCnag\n3NoKkTOLEmOL8/Kiw6CY1YxpGqGbJBuT+dFahwgfEjXue4cuEyib7MCl4uzKw6N2J/S0Avb8++/d\nSBEuXr6wbkNEnrDFmEJyooSGJcZk6LTGDH01nD2RI4OnuRSmFA0PaUCuZ9edImEtimjfb20R4B0w\nzIvSm1JrNHUWNEEu0yZ1AFqfaYLm8nj48/ko/a+LrSdOVh2TWx2QCldlwUA0i0uuora39UnSi3tX\nFOBnMg1ngtykp7WzMc5uhFyvkyR5qHPq2u0bC3iF+tTPGFdoC6JxMP37TkvJxtD2aXfBNatKjCRR\nlesVO/F4Tyl2ixkm/JdaWLAe//KJrfY3maMY5zl5gUk0juUTluGISIqZZXqIV74fRUmS0OTsvL5j\nRbeVo0AzkdzhK+08NqLvmJLkWa2kkThiNmf6eCneKllzZW6znFVVbHfwALtoV/alAxvXjBs26kYl\nFVH4KoVOV9B87W7aToL2TiOQNnCagOojbD/YDj0Bchhx5w5I11nMFPV/m8R3SCPBoY2eDzGmGlLI\n12nGgatJsuYDMSWr99AeaLjklVxmjk92+E5BPH0K55EdykZsm2LLi26dAs610vU+StM1o04VH3aS\nYalCKSCWCtilvOYJUWmrz3pBgp0Hv6kR+fxjmHlz0Bb/UIDXzObwkaCJvY9Zy3fySiedj4lS3ArJ\neQA1tgEz/mEZsDJPZM4n3UY9oOH6couubs4EsoLMfhgN+SSVDW4w3tGgXVY1ppIMptfyGUkG7zA1\nDS5h4AuXHIdxYq0qdhNBVex380t6FK/IaVuFYsWxTSF0PRFvwmQiKmy30TH6eU5BM8r1ivZ1+A+W\nW1kBtXGOnzq6XWTKXaVQ4TVp677UEnd2kGRpox16tX3x5+4kiT/S0csKuq+7jn1sEq/7l36kVk1U\nUqBNwYAJGLynQOR9FKRq1hTI2nCPXaDwF4b7c5+z13t/NYOUULueCL5E3kQHS/nAIlrQTsjAm+o2\n9p8Kj0U6o77voptL1H/Sq22/JxtR8GkpeDGAiBUF7kf8/pp2plrY3x5g0tykjSLdNOv+RGiS1BbB\nssE21s1ly1IPv4alfisKqxX1DRzxnz+o7fzHNE/yi4oiQv62DzzxfT9mZV99vjogc1uGwIJuT23Y\nQSt76LmXjvu/KCMEZVvTHMCMkhBt6+QNICqUfYBedMv7gOVu9/pZOHj8E0y3VuJIUh5oTMWIEFsb\nyMStw/ypYLOsuM3GCUmFcDXPbfIMonGUeYfae8pyisLWeqWBrxEEuXs+i7Ye26Jb2guerUtEoOIK\n4yjf4lcV4z6/cQPTRygLEeu3NUmZM/xlxQUaiVwuMIrH9b0sjWLq1oKI2UNVE13US3rE4SPt/Fyi\nS3RonJG1V1rklXUU9naA1M7iWSeOWcQLCxOjlc4JzKDcqc265mi6LBRm90oUFCYgow8oqzaxDlIv\nZe1TbiElvv3Tp/19uWKEzkcXlsRhwa+HmJ3o0xkk9Bw/2oYkUmQryor7oQNRqpFRnoxdpy69KXV4\nqe7v6cfOQ+gJUG0FyDsNa0x0/LvkYW1G4DvZVes2O0aO2uw4KJjwzqnOqrZ2ZoOV6VXt3QcEh1x+\nrA2pLdMvvHEg+UaIZ13oVviN5SdqwSorLZQK7+uuT+goy/C2MMOGSps4u8EhcrFpWBO1JnY2uP1z\nm+gyPlTEThz0y6VRgWDRuKgbEz1c4fQne9VnlP7GZt3gtnFmQ1o/0SA2622f3pSTznmzCTikIZ3C\nEFNwvrDeltm6WGZ9g6+s3abI0vmiq/iKrYJwobyva2TrETEuVRBiXeMJho1fPf7UZ5jtQk9ukwKi\njKeVh/WXaM9DzJGzIuzHqsspEXAeUV7UZiddatX+8GYzrbqXLnsaGNFpQjTgDP16fQvPfRzjR0ZD\n7WaTOPZ35F1xzIfF2AXqRldZ20PU27hoLcOH0XN8xW87uXBJZOx1zVS6Mdr+aGhyKPq5PSLY+8D0\n0bYlbBitDdT/9CFXOPIIYFgkZEPEftVQK4pY1kNnZOIpJoWP+DIAOfqPfJLN8tOp1151dXe8oKuu\ntjXKO9ShaUt+J7D9Va8IK58vZLHWCVUG9kux3LYyVFkdqu77dqmRNHtII1NMFHLx3a3hOt7+Ctf7\nlACXOJp7s7pWxRgSYD5ZrPi3qe/UAmFNwaEMmARL0St87TkE/phY1GVbTvcPv/9w+noPpXtjDbxj\nhT1U9prpeRzpOXv+5VdRkjU1IVyrC/nhA9oldGKSJCvKGUKAjmPrVe5RI/B0k4hoSTYVsFFtMNYI\nwRYslRQzd9ZtzkRBx5geEE76LubXQYr30cOWvjX03cGFdfNOEYnBnYeob/kbhxfhgZaeTNowa6XL\nQXguAutBt6O+gNpxpjpjNR4dbHkadvHfT4+PMgv9ldPb+A4wuORLeIWLgVJ6cHrsBNVW8/NruP90\n4Wwwz/temrzYIy6KVSY+cEIiJLO/h3sHJay/l4rEOU3hyYkV+aPJkhmMq03ygz6nFZ3VCrnMlY7E\n/Rn2jle02wj1Jdq/c1ud/xPKmdV9Njqs5GzGC1sNa5VmgUnamIEqZ3Pj1GSbYi54xW45uqf4BR2W\nVOiAVEV3RjRINl36vass/sh6Fh1rjSe0upmQSzsdotfC2EIu6dFyTif17BunKp8+pa9T2x5N1wv4\najQajRLXg56XUxMHhhjLOsIu8I3dSXfAr8cQXbLC1/kjoQMQTobI8yVT9SXlNwS8gC+JAvhvsD2i\nN6OkK+zFEp7442N4cifuexubGcMXWFLq/LaKYflpKRrDsSrVpvhZXeNZTnvecY4+scvF10pe+sON\nrlL4I9GnuTkrF1w2xmk6zUVhOf7FaBv3BVXAj4HQcjtHuE9wgi8m8Dnswht0OReliL8cjUYDnGEK\nzxPa/MjRMYySTjHPpTbHWCSKGcR1ucYN++7kMG6SDFtmitcVy3k8/Dl79s8hFmNtKDtZUBbx/Od/\nvtcXW/+Mz38eDy+2kvPx8GKY4eHBuHGuSYsqLWAXFugZjCGK3HmiVuywGLGsXP6hk7eaTjv2MM7W\nJbSHhx7fbHQJXeaa5KwPXTlq7hC6GDvYikh1HhweZDr3gJVHdtZxENiFO2Ls2LHXQzNwD2O4u09s\nKnCNDo+/tmSs9YGdP/CtRYFRkIOo5gVsB91d8dt2VveB+353v8Gj8ilsX4ZDgksxgoWm2soPXrgq\nR4hd4QpKDCIfjOKGZMXy+VNTb47P9j+8fPPq9C9UuqGfGeh7HO0I0Ye4TVgF8vpWyUWpsYjDxsEk\nC/7QahzNqGr03K/6BW4pis2M3XZjsPuGi+sx3OGaB2fXSAb8+UZ7OPH47dnB8dHe4YfD45c/no4h\nGkUowAN7+IArNUBP1lXBuFMySsEunKO4Y7Jv7XDen5x9oxM1gQEkJXB8Fc/Kay5WDxh910ynXGVY\n5xM7c0vt3BYMdOrlSmvy2cIwj3mxQom7DJS3875MuSjF7JRN+f6vDasQPbvc5Ky/Pjt7ewrBUS2I\nmb6qmdarsoJOkHv1ik4ckR0NnCf7DjGBOChw6Z5mFkD0E1h5QVYj7H6qs8VVgXp9JXiXOjOLms4Z\nDyDy58F67JvaI5rdN13PiKXaH9kv+gGPfEpnqz/+4/GTu+7MBM+RVq+rayUXVNUf+s7nz12gt2O5\n1diMP3oIVpP7J4GLsukw5t67s9f2MOb5Rd/bQ0/jpcUoyVzxG5Zbw4EABVX7YQlHC1NTBYe+0pjx\nawzQjps3l1kuFxm/LquM37BFXfEWUA8adMcqyYh8ZitYxuc/f3axlXzmzIflQ2InTHRMaP52vigB\ni8Q/9wYMrYu1Yb2pdfuE2j99atmVTUtR+H3ods0NfZ1sKFCj5zuPSPSSdnG0KXBz0yrHQ6ySRcXp\n627cHGAXWObfwRhYhlKylAozmB9DL/jr1gtelWKUWyfMbSEj/rx/5EmRIo7wAE40WDlBHOyWV1gg\ni47ygsQxFF70BvJG6fKaj6m4ZAAUNdsfSFUvNkBd3SGpGoXkPDo9+OHg6Aw1+unBD2f7J2+ii45V\nkvKqlrSVA0PrgRZdjvBAMNX5SvbMxAAuZXHrLYTbcq85K2L/3sYJ0UspDBcmPbut8UQK4XJlTkWN\nw1+0FJFV59FejsSl2FzJKqWC6vSYCuTxs2efbPeabujQ2DAcb+Cv8Pjkx2+4mcuCPn57fIq2Z/9s\nANb4nNKX905X474u4pXwi/iQ9CE6ciyuYsV/DY0GVhA5kVf818xeK6JJ+D2i1HqB4/fF1hPnBnbi\nZw1E1F5gQhkx95CK4LCvyBfM7RlYSHcDw9u9k73Dw/1D0iFOEjAxYkCKnO9gnS2dxfq14Q2HSz4v\nbYnAwt0cE102+jbKgjsd2h4n8M2AnvyPd/vv8IjxV19YBaIaISym1x7RXjIPF6Ia7axNbu+56CyN\n//bb3lgYYLs3W1utj+vckhadT7okqhsvQI5aQpP1z7EgIO7q4e2ck3ABHvSC/EAUkfkXfWdC8Ypb\n1ebdecFvUJP6b30sZiMpfmMSahH7Qi838zSlrBnTeEtI13sjMPdeMMOo5i4A4vAZCoqrHaKflN2x\nd2F0fnEYEI1WAyJ3P07kdoMvzPH1o7YgB/sOzlgjhO+eZvRjpwciEKpnicqXhaXJlzR5iD08h09p\nCQ9tLos2ZYCZXNcG/P0r6+UO4defrHVA7xxlr58i2pCCIB8ZCfUwrB3C567sUN+7So21iqglVvz0\nz9B+fC/scUwsV/c4AWUMPnX6NXpyly+L+8idfFXuhHEXACcfMfx7L6gq9C+c8A2LQy2CYeMPfyah\nLbjx9TZZlPQyT71ykJDvq/U8Lje3VgLSz3K25WIbiup2fJpYm6IkBIZCKTwZiiWrHykP9LG9MUm4\nkwA+Y9algntBXz/T1ZNUK9RrskqPg3RQ7/eL9haclfTUwhVXSgWSro76jRc2HxatVz52I7dVHqvC\nZpusiHVbs2lnuLZSQcRIqQrfrut89RwIlb2FxSe2o+40xwYCW4CJktsTYKj21kLOnbY17TdqHGRy\ncAAvTB+f3DlK78e43vbsD3p7lN3bEEU/ubP92dsEBmBzU5FA9OiWm4jAHrr+oBdnj+HJHY18/7Gl\n777loXfQYu7n2oPLCi5KjrBGvijGsKnwc9c7BZ7vDnUZDeA5oUrRbkSyPoZAWfbqP3fxUfhZ991y\nfjv2A/BswTXeVNFDY89HFyuf3vcLoR4yC213HkR+9HBZqTtvJq7dMWVYDf/9sxYCoAd0WdXeD/sn\nY4hyhm52/xe+R5/3AGGCtyfHb96eEU7wIIDQdbv/6uDsGHtCV9t98Gb/5Id9DNiO8e0YRSP4go6z\n4Chnxy+PD8dAt4eNbRyl9Xw8K82Yqh66T05PX394efzmzd7RK7yHSc8hlfAdyssbWfDJLdeu8eFL\n7B791+zd2ffpN9bvdJWt33dFIRQqMkRJq9JwRRfG4eVsy7Kiq2bw8qiPVCb0kdqhJnBJZirmtMoc\na6+7k0a1O5uisyAB/rirYUpw3TKczuHB2f4Jcnrv7PXp2/2XiDBF25HHzdwBS1IivuazL/HkCVAg\nSC+7n211QK9A3wXYXTOfL1jJa2NfvjLa+tOr5dHt2zYkfLCFjxN7LdpMRbtTvvTV4443e6c/vt07\nRY70sJOuUR8PmKymcSxX2n3UusQZWi2PWKNhR6BkFcD+cvR56K8FF5WUGtCNzeBM3QKbMbSRWDu7\nkHROCt05W+nRhXp2kCBwodvnYLIG9Vkr7FZsWQz8VO0fLeqHR2c7mdiFzzEBMYIxrMnLLmw/d++o\nke1owW4sejaG56P+FXK0SwYODLS4AP3LVXeIETrPu/PkECh8+hQZluXoWNFa7x8d7x+dbfKHv+z7\nw7OyNbKl0Ibh3RQZnDRiDPXVzD8DOvF333Nl7GBgcUrvUvSpcEciYLd7PgaqjRrtrNsX1QhrXAbW\nFcf2hKX2wP0+EfzGKOao6CS/He1xnwrkVXZV0v0buxBhDoUu4sCLZPCVtyk2xUDDdIx7bhlnqbIL\nNHb/2pjXL9cYM6v4hwuF0Te2dNLRJvtq15E+phbO6rSpBxLTjPzAVo90jyxWgwvYgTUtW4JmSHrP\n1VuxtPbhOHBxfO0QZhNdnKu5Qod5QpiKS56f0jMMG391EZoTUFuF8mu2ICDCjufhhw2y+Hz0xcCT\nTk5SgDZsDOU+Xw3lCCVwjMNAvenKEZoA2UOaGlUNnKEbDjvcYVMm9pPR47uTw8jiWY8emPEP+2ek\nhxs6W9WpaHfR6mZO0DjyyoNn7vbVcXsv5n1bEnvW3biKHdClj1TeAcIiIBQ2MK82KcRZuXaVDlAz\noZfc1Z7iG38Vir2KNfu7k/OXw66UdxNNMIEm05ypfP6WKbbQ2YybOKJ3znWNgtjUnrpi6fTibvur\nwVdf3D/xkCh9kfy1MN/2/rAL6HhOsx2vVIcsWN5WhwxsZUpbJNJC+5bB6fX2GGMSuokUD77gD0tn\nv2Qk9C3/HmfFVPZrFX02JwDfzqMbVxJz0fGnn42PbEefZseq4A0owh6Dva+uu2lrHFxqaA8+63H/\nmPQALAPHXWnOfa868S8zgMzE/xcOuJ56hccwcelwdhNvD3qp8UF3+exG+XWyuz0a2atn8df2aJT8\nCY/x8hE97helPCwcZMQQz6XwPGCOrWtGs7lxQ3wRbogjOjHeiCIKzMz/KxdpSFJHqHMRNnbZFfvA\nSPldSQWQeKbVYo6/ktFC9xdtVh64NPT51gTyTgHgo02Aw13XtT2/iv0WKJLy1mOlHuG2A3JRdDay\nQ+qol7A20hLuMT9vQghf7GXFCCL/OxbjQBDSQ314s0GisQpyegfg3t0GsOGmW7rU2p8IcBdYITJk\nwS+66lfL8CJevILXXjpGMBpp+tJk4XWTWC6NhNjNhUxYtClUzwZKs8Xvi63kfUb/uBxbeMlzlzOn\nG7pQhdi0ORe5xKrUsauiIi+9X41G2TiqTd6iAo8Xtn7f/ZpQPf/Tp7C1wDwmFrB8kySrha3dtY8x\nFooQPIeKeIFA2BYQQGqkRF7RtYHo9y6Zv0kB90VibzUMb0bsXV2MKIrgS7wafJN7TFUVVzNo6pli\nFt+0emb1tkl/t511rDK6dVzEaD0GYT4klNrw2r2P4YX9T+6clr4H2w8hcMG98OMnd9izg3v6FxHi\nhrYAbpfF740Ua3ZtseQnd1095/0OQVThXf0Gz91QugdKk2wYi8L+09d7KZkDHNKbhLW2/esfV698\nfC/sZYtx/0IOf6kmeCAMHQU+tuJtcWIPMbuekijpXZa58RLDDP7ybY12rXvxDG26iO7Ha23pZvvZ\nbvz/CyolDiKnYQAA";
/* ===== bridge source: END ===== */
/** One paste into Termux writes ~/gitbridge.js, checks it is complete (SHA-256) and only then starts it. */
const bridgeSha = () => toHex(sha256(new TextEncoder().encode(BRIDGE_SOURCE + "\n")));
const setupCommand = () => "base64 -d << 'GB' | gunzip > ~/gitbridge.js\n" + BRIDGE_B64 + "\nGB\necho \"" + bridgeSha() + "  $HOME/gitbridge.js\" | sha256sum -c && node ~/gitbridge.js";

/** No clipboard needed: write gitbridge.js straight into an open folder, then read it back to be sure it is whole. */
async function saveBridge() {
  const folders = addedFolders();
  if (!folders.length) return ui.alert("Save gitbridge.js", "First open a folder in Acode (Add folder), for example your Termux home folder. Then try again.");
  const url = folders.length === 1 ? folders[0].url : await ui.select("Save gitbridge.js into", folders.map((f) => [f.url, f.title || basename(f.path)]));
  if (!url) return;
  const folder = folders.find((f) => f.url === url);
  const target = folder.path.replace(/\/$/, "") + "/gitbridge.js";
  const text = BRIDGE_SOURCE + "\n";
  try {
    const fsOp = acode.require("fsOperation");
    // Use the addresses Acode itself hands back; build one only if it returns none.
    let existing = null;
    try { existing = (await fsOp(url).lsDir()).find((x) => x.name === "gitbridge.js") || null; } catch {}
    let fileUri;
    if (existing) {
      if (!(await ui.confirm("Replace gitbridge.js", `There is already a gitbridge.js in ${folder.path}. Replace it?`))) return;
      fileUri = existing.url;
      await fsOp(fileUri).writeFile(text);
    } else fileUri = (await fsOp(url).createFile("gitbridge.js", text)) || pathToUri(target);
    if (String(await fsOp(fileUri).readFile("utf8")) !== text) throw new Error("The saved file is not complete. Try again, or use Copy setup command.");
  } catch (e) { return ui.alert("Could not save gitbridge.js", e.message || String(e)); }
  const cmd = `node "${target}"`;
  const copied = await copyText(cmd);
  ui.alert("gitbridge.js saved", `The whole file is saved in ${folder.path}\n\nNow run in Termux${copied ? " (already copied)" : ""}:\n${cmd}`);
}
const INSTALL_COMMAND = "pkg update -y && pkg install -y git nodejs";
async function copyCommand(text, done) { ui.toast((await copyText(text)) ? done : "Could not copy"); }
const copySetup = () => copyCommand(setupCommand(), "Copied. Paste it into Termux and press Enter.");


/* ---------- storage ---------- */
const store = {
  get(k, d = "") { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

/* ---------- tiny DOM helper ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

/* ---------- icons ---------- */
const CODICONS = {"git_branch": "<path d=\"M14 5.5C14 4.121 12.879 3 11.5 3C10.121 3 9 4.121 9 5.5C9 6.682 9.826 7.669 10.93 7.928C10.744 8.546 10.177 9 9.5 9H6.5C5.935 9 5.419 9.195 5 9.512V4.949C6.14 4.717 7 3.707 7 2.5C7 1.121 5.879 0 4.5 0C3.121 0 2 1.121 2 2.5C2 3.708 2.86 4.717 4 4.949V11.05C2.86 11.282 2 12.292 2 13.499C2 14.878 3.121 15.999 4.5 15.999C5.879 15.999 7 14.878 7 13.499C7 12.317 6.174 11.33 5.07 11.071C5.256 10.453 5.823 9.999 6.5 9.999H9.5C10.723 9.999 11.74 9.115 11.954 7.953C13.116 7.738 14 6.723 14 5.5ZM3 2.5C3 1.673 3.673 1 4.5 1C5.327 1 6 1.673 6 2.5C6 3.327 5.327 4 4.5 4C3.673 4 3 3.327 3 2.5ZM6 13.5C6 14.327 5.327 15 4.5 15C3.673 15 3 14.327 3 13.5C3 12.673 3.673 12 4.5 12C5.327 12 6 12.673 6 13.5ZM11.5 7C10.673 7 10 6.327 10 5.5C10 4.673 10.673 4 11.5 4C12.327 4 13 4.673 13 5.5C13 6.327 12.327 7 11.5 7Z\"/>", "sync": "<path d=\"M14 3.5V6.5C14 6.78 13.78 7 13.5 7H10.5C10.22 7 9.99999 6.78 9.99999 6.5C9.99999 6.22 10.22 6 10.5 6H12.58C11.78 4.17 10.01 3 7.99999 3C5.77999 3 3.79999 4.5 3.18999 6.64C3.12999 6.86 2.92999 7 2.70999 7C2.65999 7 2.61999 7 2.56999 6.98C2.29999 6.9 2.14999 6.63 2.22999 6.36C2.95999 3.79 5.32999 2 7.99999 2C10.05 2 11.91 3.02 13 4.69V3.5C13 3.22 13.22 3 13.5 3C13.78 3 14 3.22 14 3.5ZM13.42 9.02C13.16 8.95 12.88 9.1 12.8 9.37C12.19 11.51 10.22 13.01 7.98999 13.01C5.97999 13.01 4.20999 11.84 3.40999 10.01H5.48999C5.76999 10.01 5.98999 9.79 5.98999 9.51C5.98999 9.23 5.76999 9.01 5.48999 9.01H2.48999C2.20999 9.01 1.98999 9.23 1.98999 9.51V12.51C1.98999 12.79 2.20999 13.01 2.48999 13.01C2.76999 13.01 2.98999 12.79 2.98999 12.51V11.32C4.07999 12.98 5.93999 14.01 7.98999 14.01C10.66 14.01 13.03 12.22 13.76 9.65C13.84 9.38 13.68 9.11 13.41 9.03L13.42 9.02Z\"/>", "cloud_upload": "<path d=\"M11.5 7C9.015 7 7 9.015 7 11.5C7 13.985 9.015 16 11.5 16C13.985 16 16 13.985 16 11.5C16 9.015 13.985 7 11.5 7ZM13.854 11.854C13.659 12.049 13.342 12.049 13.147 11.854L12.001 10.708V14.001C12.001 14.277 11.777 14.501 11.501 14.501C11.225 14.501 11.001 14.277 11.001 14.001V10.708L9.855 11.854C9.66 12.049 9.343 12.049 9.148 11.854C8.953 11.659 8.953 11.342 9.148 11.147L11.148 9.147C11.196 9.099 11.251 9.063 11.31 9.039C11.368 9.015 11.432 9.001 11.498 9.001H11.504C11.571 9.001 11.634 9.015 11.692 9.039C11.75 9.063 11.805 9.099 11.852 9.145L11.855 9.148L13.855 11.148C14.05 11.343 14.05 11.66 13.855 11.855L13.854 11.854ZM4.25 12H6V13H4.25C2.455 13 1 11.545 1 9.75C1 8.029 2.338 6.62 4.03 6.507C4.273 4.53 5.958 3 8 3C9.862 3 11.411 4.278 11.857 6H10.811C10.397 4.838 9.303 4 8 4C6.343 4 5 5.343 5 7C5 7.276 4.776 7.5 4.5 7.5H4.25C3.007 7.5 2 8.507 2 9.75C2 10.993 3.007 12 4.25 12Z\"/>", "git_commit": "<path d=\"M11.5 8C11.5 6.24 10.194 4.779 8.5 4.536V1.5C8.5 1.224 8.276 1 8 1C7.724 1 7.5 1.224 7.5 1.5V4.536C5.806 4.779 4.5 6.24 4.5 8C4.5 9.76 5.806 11.221 7.5 11.464V14.5C7.5 14.776 7.724 15 8 15C8.276 15 8.5 14.776 8.5 14.5V11.464C10.194 11.221 11.5 9.76 11.5 8ZM8 10.5C6.621 10.5 5.5 9.378 5.5 8C5.5 6.622 6.621 5.5 8 5.5C9.379 5.5 10.5 6.622 10.5 8C10.5 9.378 9.379 10.5 8 10.5Z\"/>", "archive": "<path d=\"M6.5 8C6.22386 8 6 8.22386 6 8.5C6 8.77614 6.22386 9 6.5 9H9.5C9.77614 9 10 8.77614 10 8.5C10 8.22386 9.77614 8 9.5 8H6.5ZM1 3.5C1 2.67157 1.67157 2 2.5 2H13.5C14.3284 2 15 2.67157 15 3.5V4.5C15 5.15311 14.5826 5.70873 14 5.91465V11.5C14 12.8807 12.8807 14 11.5 14H4.5C3.11929 14 2 12.8807 2 11.5V5.91465C1.4174 5.70873 1 5.15311 1 4.5V3.5ZM2.5 3C2.22386 3 2 3.22386 2 3.5V4.5C2 4.77614 2.22386 5 2.5 5H13.5C13.7761 5 14 4.77614 14 4.5V3.5C14 3.22386 13.7761 3 13.5 3H2.5ZM3 6V11.5C3 12.3284 3.67157 13 4.5 13H11.5C12.3284 13 13 12.3284 13 11.5V6H3Z\"/>", "repo": "<path d=\"M12.5 12C12.776 12 13 11.776 13 11.5V3C13 1.895 12.105 1 11 1H5C3.895 1 3 1.895 3 3V13C3 14.105 3.895 15 5 15V15.5C5 15.702 5.122 15.885 5.309 15.962C5.495 16.039 5.711 15.997 5.854 15.854L6.5 15.208L7.146 15.854C7.242 15.95 7.37 16 7.5 16C7.564 16 7.63 15.987 7.691 15.962C7.878 15.885 8 15.702 8 15.5V15H12.5C12.776 15 13 14.776 13 14.5C13 14.224 12.776 14 12.5 14H8V13.5C8 13.224 7.776 13 7.5 13H5.5C5.224 13 5 13.224 5 13.5V14C4.448 14 4 13.552 4 13V12H12.5ZM4 3C4 2.448 4.448 2 5 2H11C11.552 2 12 2.448 12 3V11H4V3Z\"/>", "tag": "<path d=\"M11 6C10.4477 6 10 5.55228 10 5C10 4.44772 10.4477 4 11 4C11.5523 4 12 4.44772 12 5C12 5.55228 11.5523 6 11 6ZM2.58722 10.1357C1.80426 9.3566 1.80426 8.0934 2.58722 7.31428L7.32688 2.59785C7.70082 2.22574 8.20735 2.01572 8.73617 2.01353L11.9867 2.00002C13.1029 1.99538 14.008 2.89877 13.9999 4.00947L13.9755 7.3725C13.9717 7.89662 13.7608 8.3982 13.3884 8.76882L8.71865 13.4157C7.93569 14.1948 6.66627 14.1948 5.88331 13.4157L2.58722 10.1357ZM3.29605 8.01964C2.90458 8.4092 2.90458 9.0408 3.29606 9.43036L6.59214 12.7103C6.98362 13.0999 7.61834 13.0999 8.00982 12.7103L12.6795 8.06346C12.8658 7.87815 12.9712 7.62736 12.9731 7.3653L12.9975 4.00227C13.0016 3.44692 12.549 2.99522 11.9909 2.99754L8.74036 3.01105C8.47595 3.01215 8.22268 3.11716 8.03571 3.30321L3.29605 8.01964Z\"/>"};
const STROKE = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const ICONS = {
  ...CODICONS,
  check: STROKE("M3 8.5l3.2 3.2L13 4.8"),
  plus: STROKE("M8 3v10M3 8h10"),
  minus: STROKE("M3 8h10"),
  chevron: STROKE("M4 6l4 4 4-4"),
  more: '<circle cx="8" cy="3" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="8" cy="13" r="1.3"/>',
  refresh: STROKE("M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"),
  undo: STROKE("M3.5 6.5h6a3 3 0 0 1 0 6H6M3.5 6.5l2.6-2.6M3.5 6.5l2.6 2.6"),
  close: STROKE("M4 4l8 8M12 4l-8 8"),
  back: STROKE("M10 3L5 8l5 5"),
  file: STROKE("M4 2h5l3 3v9H4zM9 2v3h3"),
  folder: STROKE("M2 4.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"),
  search: STROKE("M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM11 11l3.5 3.5"),
  tag: STROKE("M2.5 8.3V3a.5.5 0 0 1 .5-.5h5.3l5.2 5.2-5.8 5.8zM5.6 5.6h.01"),
};
const iconProto = new Map();   // each icon is parsed once, every later use is a cheap clone
const maskUri = (inner) => `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>${inner}</svg>`)}")`;
const AB_CSS = [["plus", "stage"], ["minus", "unstage"], ["undo", "discard"]]
  .map(([ic, a]) => `.ks-ab[data-a=${a}]{-webkit-mask-image:${maskUri(ICONS[ic])};mask-image:${maskUri(ICONS[ic])}}`).join("\n");
function icon(name, cls = "") {
  let proto = iconProto.get(name);
  if (!proto) {
    proto = h("span", { class: "ks-i" });
    proto.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">${ICONS[name] || ""}</svg>`;
    iconProto.set(name, proto);
  }
  const s = proto.cloneNode(true);
  s.className = "ks-i " + cls;
  return s;
}

/* ---------- dialogs (Acode built-ins, with safe fallbacks) ---------- */
/** Acode may render dialog text as HTML. File names, branch names and git output come from other people's
    repositories, so angle brackets are swapped for look-alikes: nothing can ever turn into a tag. */
/** Bottom-sheet picker (replaces Acode's centred select dialog). Labels go in through textContent, so they can never become markup. */
function sheetSelect(title, items, opts = {}) {
  return new Promise((resolve) => {
    const rows = items.map((it) => (Array.isArray(it) ? { value: it[0], label: String(it[1] == null ? it[0] : it[1]) } : { value: it, label: String(it) }));
    const id = "ks-sheet-" + Date.now();
    let done = false;
    const mask = h("div", { class: "ks-sheet-mask" });
    const list = h("div", { class: "ks-sheet-list" });
    const search = rows.length > 20 ? h("input", { class: "ks-sheet-search", type: "text", placeholder: "Filter…", autocomplete: "off" }) : null;
    const sheet = h("div", { class: "ks-sheet", role: "dialog" }, h("div", { class: "ks-sheet-grab" }),
      title ? h("div", { class: "ks-sheet-title", text: String(title) }) : null, search, list);
    const dismiss = () => finish(null);
    openScreens.add(dismiss);
    function finish(v) {
      if (done) return;
      done = true;
      openScreens.delete(dismiss);
      try { acode.require("actionStack").remove(id); } catch {}
      sheet.classList.add("out"); mask.classList.add("out");
      setTimeout(() => { sheet.remove(); mask.remove(); }, 170);
      resolve(v);
    }
    function fill(q) {
      list.replaceChildren();
      const shown = q ? rows.filter((r) => r.label.toLowerCase().includes(q)) : rows;
      shown.forEach((r) => {
        const cur = opts.default !== undefined && opts.default === r.value;
        list.append(h("button", { class: "ks-sheet-item" + (cur ? " cur" : ""), "data-v": String(r.value), onclick: () => finish(r.value) },
          h("span", { class: "t", text: r.label }), cur ? icon("check") : null));
      });
      if (!shown.length) list.append(h("div", { class: "ks-sheet-empty", text: "No matches" }));
    }
    mask.addEventListener("click", () => finish(null));
    if (search) search.addEventListener("input", () => fill(search.value.trim().toLowerCase()));
    fill("");
    document.body.append(mask, sheet);
    try {
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(sheet).color);
      if (m && 0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3] < 120) sheet.classList.add("ks-light");
    } catch {}
    try { acode.require("actionStack").push({ id, action: () => finish(null) }); } catch {}
  });
}

const openScreens = new Set(); // close functions of our sheets and full screens, for unmount
const defang = (s) => String(s == null ? "" : s).replace(/</g, "\u2039").replace(/>/g, "\u203A");
const ui = {
  toast(msg) { try { acode.require("toast")(defang(msg), 3000); } catch { console.log("[Git]", msg); } },
  alert(title, msg) { try { return acode.require("alert")(defang(title), defang(msg)); } catch { ui.toast(msg); } },
  async confirm(title, msg) { try { return !!(await acode.require("confirm")(defang(title), defang(msg))); } catch { return false; } },
  async prompt(msg, def = "", type = "text", opts = {}) {
    try {
      const v = await acode.require("prompt")(defang(msg), def, type, opts);
      return v === null || v === undefined ? null : String(v);
    } catch { return null; }
  },
  async select(title, items, opts = {}) {
    try { return await sheetSelect(title, items, opts); } catch {}
    try {   // fallback: Acode's own dialog
      const safe = items.map((it) => (Array.isArray(it) ? [it[0], defang(it[1]), ...it.slice(2)] : [it, defang(it)]));
      const v = await acode.require("select")(defang(title), safe, opts);
      return v === undefined ? null : v;
    } catch { return null; }
  },
};

/* ---------- misc helpers ---------- */
async function copyText(text) {
  try { const c = window.cordova && cordova.plugins && cordova.plugins.clipboard; if (c) { c.copy(text); return true; } } catch {}
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = h("textarea", { style: { position: "fixed", opacity: "0" } });
    ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}

function relTime(sec) {
  const d = Math.max(0, Date.now() / 1000 - sec);
  const units = [["y", 31536000], ["mo", 2592000], ["d", 86400], ["h", 3600], ["m", 60]];
  for (const [u, n] of units) if (d >= n) return `${Math.floor(d / n)}${u} ago`;
  return "just now";
}

/* ---------- paths ---------- */
const basename = (p) => (p || "").replace(/\/+$/, "").split("/").pop() || p;
const dirname = (p) => { const i = (p || "").lastIndexOf("/"); return i > 0 ? p.slice(0, i) : i === 0 ? "/" : ""; };

/** Acode URI (content:// or file://) → real Android/Termux path. */
function uriToPath(uri) {
  if (!uri || typeof uri !== "string") return null;
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/]*(\/[^?#]*)/i.exec(uri);
  if (!m) return uri.startsWith("/") ? uri.replace(/\/+$/, "") || "/" : null;
  let p = m[1];
  try { p = decodeURIComponent(p); } catch {}
  if (p.startsWith("/tree/")) {
    p = p.slice(6);
    if (p.includes("::")) p = p.split("::").pop();
  } else if (p.startsWith("/document/")) {
    p = p.slice(10);
  }
  if (p.startsWith("primary:")) p = "/storage/emulated/0/" + p.slice(8);
  p = p.replace(/\/+$/, "") || "/";
  return p.startsWith("/") ? p : null;
}

function addedFolders() {
  return (window.addedFolder || []).map((f) => ({ url: f.url, title: f.title, path: uriToPath(f.url) })).filter((f) => f.path);
}

/** Real path → Acode URI, using the added folder it lives in (best effort). */
function pathToUri(p) {
  const f = addedFolders()
    .filter((x) => p === x.path || p.startsWith(x.path + "/"))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (f && /^content:\/\/[^/]+\/tree\//.test(f.url)) {
    const base = f.url.split("::")[0];
    let docPath = p;
    if (/externalstorage/.test(f.url) && p.startsWith("/storage/emulated/0/")) docPath = "primary:" + p.slice(20);
    return `${base}::${docPath}`;   // Acode wants the document id as it is: encoding it makes Android refuse the file
  }
  return "file://" + p;
}

/* ---------- git output log (for "Show Git Output") ---------- */
const outputLog = [];
function logOutput(entry) {
  outputLog.push(entry);
  if (outputLog.length > 200) outputLog.shift();
}

/* ---------- bridge client ---------- */
function randomHex(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return toHex(a);
}
class BridgeError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}
class GitError extends Error {
  constructor(args, code, stderr, stdout) {
    super((stderr || stdout || "git failed").trim());
    this.args = args; this.exitCode = code; this.stderr = stderr || ""; this.stdout = stdout || "";
  }
}

const bridge = {
  get port() { return store.get(KEY_PORT, "8765"); },
  get token() { return store.get(KEY_TOKEN, ""); },
  get base() { return `http://127.0.0.1:${this.port}`; },

  _ok: "", _at: 0, _pending: null, _pendingKey: "",

  /** Version only. No token is sent, so a fake bridge learns nothing from it. */
  async health() {
    let res;
    try { res = await fetch(this.base + "/health"); } catch { throw new BridgeError("BRIDGE_DOWN"); }
    try { return await res.json(); } catch { throw new BridgeError("NOT_BRIDGE"); }
  },

  /** Before the token or any credentials leave the plugin, whatever answers on the port must prove it knows the token
      (HMAC of a fresh random nonce). A program that merely grabbed the port cannot, so it receives nothing. */
  verify(force = false) {
    if (!this.token) return Promise.reject(new BridgeError("NO_TOKEN"));
    const key = this.port + ":" + this.token;
    if (!force && this._ok === key && Date.now() - this._at < 30000) return Promise.resolve();
    if (this._pending && this._pendingKey === key) return this._pending;
    this._pendingKey = key;
    const p = (async () => {
      try {
        const hl = await this.health();
        if (!hl || typeof hl.version !== "number") throw new BridgeError("NOT_BRIDGE");
        bridgeInfo.version = hl.version;
        if (hl.version < MIN_SECURE_BRIDGE) throw new BridgeError("BRIDGE_OLD");
        const nonce = randomHex(16);
        let res;
        try { res = await fetch(this.base + "/identity?nonce=" + nonce); } catch { throw new BridgeError("BRIDGE_DOWN"); }
        let j = {};
        try { j = await res.json(); } catch {}
        if (!res.ok || !timingEq(String(j.proof || ""), hmacSha256Hex(this.token, "minigit-bridge-v1:" + parseInt(this.port, 10) + ":" + nonce))) throw new BridgeError("BRIDGE_UNVERIFIED");
        this._ok = key; this._at = Date.now();
      } catch (e) { this._ok = ""; throw e; }
    })();
    this._pending = p;
    const clear = () => { if (this._pending === p) this._pending = null; };
    p.then(clear, clear);
    return p;
  },

  async _get(path) {
    await this.verify();
    let res;
    try { res = await fetch(this.base + path, { headers: { "X-Token": this.token } }); } catch { throw new BridgeError("BRIDGE_DOWN"); }
    if (res.status === 401) throw new BridgeError("BAD_TOKEN");
    try { return await res.json(); } catch { throw new BridgeError("BAD_RESPONSE", "Bridge returned an unreadable response"); }
  },
  info() { return this._get("/info"); },
  audit(n = 150) { return this._get("/audit?n=" + n); },

  async run(cwd, args, extra = {}) {
    await this.verify();
    const t0 = Date.now();
    let res;
    try {
      res = await fetch(this.base + "/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Token": this.token },
        body: JSON.stringify({ cwd, args, ...extra }),
      });
    } catch {
      throw new BridgeError("BRIDGE_DOWN");
    }
    if (res.status === 401) throw new BridgeError("BAD_TOKEN");
    let data;
    try { data = await res.json(); } catch { throw new BridgeError("BAD_RESPONSE", "Bridge returned an unreadable response"); }
    if (!res.ok) {
      logOutput({ cwd, args, code: -1, ms: Date.now() - t0, err: data.error });
      throw new BridgeError("REFUSED", data.error || "Bridge refused the request");
    }
    logOutput({ cwd, args, code: data.code, ms: Date.now() - t0, err: data.code ? data.stderr : "" });
    return data;
  },
};

function bridgeMessage(e) {
  switch (e.code) {
    case "BRIDGE_DOWN": return "The Git bridge is not running. In Termux, run: node gitbridge.js";
    case "BAD_TOKEN": return "The bridge rejected the token. Set the token again from the ⋮ menu → Bridge settings.";
    case "NO_TOKEN": return "No bridge token saved yet.";
    case "BRIDGE_OLD": return `Your gitbridge.js is too old for this plugin (it needs v${MIN_SECURE_BRIDGE}). Replace it with the new file and restart it in Termux. Nothing was sent to it.`;
    case "BRIDGE_UNVERIFIED": return `The program on port ${bridge.port} did not prove that it knows your token, so nothing was sent to it. Either the token is wrong (copy it again from Termux) or another app is using this port.`;
    case "NOT_BRIDGE": return `Port ${bridge.port} is answered by a program that is not the Git bridge. Nothing was sent to it.`;
    default: return e.message;
  }
}


/* ================= 02 · git model: parsing + Repo class ================= */

const CONFLICT_CODES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
const NETWORK_CMDS = new Set(["push", "pull", "fetch", "clone"]);
const session = { auths: [] }; // HTTPS credentials live in memory only
const bridgeInfo = { version: 0 }; // filled in by the first health check

/* ---------- parsers ---------- */
function parseStatus(out) {
  const parts = out.split("\0").filter((s) => s.length);
  const info = { branch: "", upstream: "", ahead: 0, behind: 0, gone: false, detached: false, unborn: false };
  const entries = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith("## ")) {
      let head = p.slice(3);
      const track = /\s\[(.+)\]$/.exec(head);
      if (track) {
        head = head.slice(0, track.index);
        const a = /ahead (\d+)/.exec(track[1]); const b = /behind (\d+)/.exec(track[1]);
        info.ahead = a ? +a[1] : 0; info.behind = b ? +b[1] : 0; info.gone = /gone/.test(track[1]);
      }
      const unborn = /^(?:No commits yet on|Initial commit on) (.+)$/.exec(head);
      if (unborn) { info.unborn = true; info.branch = unborn[1]; continue; }
      if (/^HEAD \(no branch\)/.test(head)) { info.detached = true; info.branch = "HEAD"; continue; }
      const idx = head.indexOf("...");
      if (idx >= 0) { info.branch = head.slice(0, idx); info.upstream = head.slice(idx + 3); } else info.branch = head;
      continue;
    }
    const x = p[0], y = p[1], file = p.slice(3);
    let orig = "";
    if (x === "R" || x === "C") orig = parts[++i] || "";
    entries.push({ x, y, path: file, orig });
  }
  return { info, entries };
}

function groupEntries(entries) {
  const merge = [], staged = [], changes = [];
  for (const e of entries) {
    const xy = e.x + e.y;
    if (CONFLICT_CODES.has(xy)) { merge.push({ ...e, letter: "C", group: "merge" }); continue; }
    if (xy === "??") { changes.push({ ...e, letter: "U", group: "changes" }); continue; }
    if (xy === "!!") continue;
    if (e.x !== " ") staged.push({ ...e, letter: e.x, group: "staged" });
    if (e.y !== " ") changes.push({ ...e, letter: e.y, group: "changes" });
  }
  const by = (a, b) => a.path.localeCompare(b.path);
  return { merge: merge.sort(by), staged: staged.sort(by), changes: changes.sort(by) };
}

function parseRefs(out) {
  const local = [], remote = [];
  for (const line of out.split("\n")) {
    if (!line) continue;
    const [ref, upstream, sha, head] = line.split("\0");
    if (ref.startsWith("refs/heads/")) local.push({ name: ref.slice(11), upstream, sha, current: head === "*" });
    else if (ref.startsWith("refs/remotes/")) {
      const name = ref.slice(13);
      if (!name.endsWith("/HEAD")) remote.push({ name, sha });
    }
  }
  return { local, remote };
}

/** Unified diff → rows [{t, text, o, n}] */
function parseDiff(text) {
  const rows = [];
  let inHunk = false, o = 0, n = 0;
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  for (const l of lines) {
    if (l.startsWith("diff ")) { inHunk = false; rows.push({ t: "meta", text: l }); continue; }
    if (l.startsWith("@@")) {
      const m = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      if (m) { o = +m[1]; n = +m[2]; }
      inHunk = true;
      rows.push({ t: "hunk", text: l });
      continue;
    }
    if (!inHunk) { rows.push({ t: "meta", text: l }); continue; }
    const c = l[0];
    if (c === "+") rows.push({ t: "add", text: l.slice(1), n: n++ });
    else if (c === "-") rows.push({ t: "del", text: l.slice(1), o: o++ });
    else if (c === "\\") rows.push({ t: "meta", text: l });
    else rows.push({ t: "ctx", text: l.slice(1), o: o++, n: n++ });
  }
  return rows;
}

function parseLog(out) {
  return out.split("\x1e").map((r) => r.replace(/^\n/, "")).filter((r) => r.trim()).map((rec) => {
    const [hash, short, author, at, refs, subject, parents] = rec.split("\0");
    return { hash, short, author, time: +at, refs: refs ? refs.split(", ").filter(Boolean) : [], subject, parents: (parents || "").split(" ").filter(Boolean) };
  });
}

function parseNameStatus(out) {
  return out.split("\n").filter(Boolean).map((l) => {
    const p = l.split("\t");
    const code = p[0][0];
    return code === "R" || code === "C" ? { letter: code, path: p[2], orig: p[1] } : { letter: code, path: p[1], orig: "" };
  });
}

function parseRemotes(out) {
  const map = new Map();
  for (const l of out.split("\n")) {
    const m = /^(\S+)\t(.+) \((fetch|push)\)$/.exec(l);
    if (!m) continue;
    if (!map.has(m[1])) map.set(m[1], { name: m[1], fetch: "", push: "" });
    map.get(m[1])[m[3]] = m[2];
  }
  return [...map.values()];
}


/* ===== v3 pure helpers: BEGIN (no DOM, no Acode: unit-tested outside the app) ===== */
const splitLines = (t) => String(t || "").match(/[^\n]*\n|[^\n]+$/g) || [];

/** File text → [{t:"text", s} | {t:"conflict", ours, theirs, base, oursLabel, theirsLabel, raw}] */
function parseConflicts(text) {
  const lines = splitLines(text);
  const segs = [];
  let buf = [];
  const flush = () => { if (buf.length) { segs.push({ t: "text", s: buf.join("") }); buf = []; } };
  const is = (l, re) => re.test(l.replace(/\r?\n$/, ""));
  for (let i = 0; i < lines.length;) {
    if (!is(lines[i], /^<{7}(?: .*)?$/)) { buf.push(lines[i++]); continue; }
    let base = -1, sep = -1, end = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (sep < 0 && base < 0 && is(l, /^\|{7}(?: .*)?$/)) base = j;
      else if (sep < 0 && is(l, /^={7}$/)) sep = j;
      else if (sep >= 0 && is(l, /^>{7}(?: .*)?$/)) { end = j; break; }
      else if (sep < 0 && is(l, /^<{7}(?: .*)?$/)) break;   // another start: this block is garbled
    }
    if (sep < 0 || end < 0) { buf.push(lines[i++]); continue; }
    flush();
    segs.push({
      t: "conflict",
      oursLabel: lines[i].replace(/^<{7}\s*/, "").trim(),
      theirsLabel: lines[end].replace(/^>{7}\s*/, "").trim(),
      ours: lines.slice(i + 1, base >= 0 ? base : sep).join(""),
      base: base >= 0 ? lines.slice(base + 1, sep).join("") : null,
      theirs: lines.slice(sep + 1, end).join(""),
      raw: lines.slice(i, end + 1).join(""),
    });
    i = end + 1;
  }
  flush();
  return segs;
}

/** which = conflict number (0-based) or -1 for all; choice = "ours" | "theirs" | "both" */
function resolveConflicts(text, which, choice) {
  let n = -1;
  return parseConflicts(text).map((sg) => {
    if (sg.t !== "conflict") return sg.s;
    n++;
    if (which !== -1 && n !== which) return sg.raw;
    if (choice === "ours") return sg.ours;
    if (choice === "theirs") return sg.theirs;
    return sg.ours + (sg.ours && !/\n$/.test(sg.ours) ? "\n" : "") + sg.theirs;
  }).join("");
}

/** A single-file diff → { header, hunks:[{header, lines}] } so one hunk can be sent to `git apply`. */
function splitPatch(text) {
  const header = [], hunks = [];
  let cur = null;
  for (const l of splitLines(text)) {
    if (l.startsWith("@@")) { cur = { header: l, lines: [] }; hunks.push(cur); continue; }
    if (cur) cur.lines.push(l); else header.push(l);
  }
  return { header: header.join(""), hunks };
}
function hunkPatch(parts, k) {
  const hk = parts.hunks[k];
  if (!hk) return "";
  const p = parts.header + hk.header + hk.lines.join("");
  return p.endsWith("\n") ? p : p + "\n";
}

/** `git blame --line-porcelain` → [{hash, line, author, time, summary, text}] */
function parseBlame(out) {
  const rows = [];
  let cur = null;
  for (const l of String(out || "").split("\n")) {
    if (l.startsWith("\t")) { if (cur) { cur.text = l.slice(1); rows.push(cur); cur = null; } continue; }
    const m = /^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/.exec(l);
    if (m) { cur = { hash: m[1], line: +m[2], author: "", time: 0, summary: "", text: "" }; continue; }
    if (!cur) continue;
    if (l.startsWith("author ")) cur.author = l.slice(7);
    else if (l.startsWith("author-time ")) cur.time = +l.slice(12);
    else if (l.startsWith("summary ")) cur.summary = l.slice(8);
  }
  return rows;
}

function parseReflog(out) {
  return out.split("\x1e").map((r) => r.replace(/^\n/, "")).filter((r) => r.trim()).map((rec) => {
    const [hash, short, sel, subject, at] = rec.split("\0");
    return { hash, short, sel, subject, time: +at };
  });
}

function parseTags(out) {
  return out.split("\n").filter(Boolean).map((l) => {
    const [name, short, target, subject, at] = l.split("\0");
    return { name, short, annotated: !!target, subject: subject || "", time: +at || 0 };
  });
}

/** "Today", "Yesterday", weekday, "March 4", "March 2025" */
function dayLabel(sec, now = Date.now()) {
  const d = new Date(sec * 1000), n = new Date(now);
  const day = (x) => Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86400000);
  const diff = day(n) - day(d);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** Returns the new .gitignore text, or null when the pattern is already listed. */
function addIgnoreLine(text, pattern) {
  const cur = String(text || "");
  if (cur.split(/\r?\n/).some((l) => l.trim() === pattern)) return null;
  const eol = /\r\n/.test(cur) ? "\r\n" : "\n";
  return (cur && !/\n$/.test(cur) ? cur + eol : cur) + pattern + eol;
}

/** "author:ann" → {author:"ann"}, anything else → {grep:text} */
function parseHistoryQuery(q) {
  const t = String(q || "").trim();
  if (!t) return {};
  const m = /^author:\s*(.+)$/i.exec(t);
  return m ? { author: m[1].trim() } : { grep: t };
}
/** `git diff -U0` → [{line, kind}] with kind "add" | "mod" | "del" (1-based lines of the new file). */
function parseDiffMarks(out) {
  const marks = [];
  for (const l of String(out || "").split("\n")) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m) continue;
    const oldN = m[2] === undefined ? 1 : +m[2];
    const start = +m[3];
    const newN = m[4] === undefined ? 1 : +m[4];
    if (newN === 0) { marks.push({ line: start + 1, kind: "del" }); continue; }   // lines were removed after `start`
    const common = Math.min(oldN, newN);
    for (let i = 0; i < newN; i++) marks.push({ line: start + i, kind: i < common ? "mod" : "add" });
  }
  return marks;
}
/** Lane layout for a commit graph. Commits must come newest first with parents after children (git log --topo-order).
    `st.lanes` carries over between pages. Returns one row per commit: which lane its dot is in, which lanes pass straight
    through, which end here, and which lanes its parents continue in. */
function graphRows(commits, st) {
  const lanes = st.lanes;
  const rows = [];
  for (const c of commits) {
    const top = lanes.slice();
    const converge = [];
    top.forEach((hh, i) => { if (hh === c.hash) converge.push(i); });
    let col = converge.length ? converge[0] : lanes.indexOf(null);
    if (col === -1) col = lanes.length;
    for (const i of converge) lanes[i] = null;
    while (lanes.length <= col) lanes.push(null);
    const bottom = [];
    (c.parents || []).forEach((par, k) => {
      let to = lanes.indexOf(par);
      if (to === -1) {
        if (k === 0 && lanes[col] === null) to = col;
        else { to = lanes.indexOf(null); if (to === -1) { to = lanes.length; lanes.push(null); } }
        lanes[to] = par;
      }
      if (!bottom.includes(to)) bottom.push(to);
    });
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    const pass = [];
    top.forEach((hh, i) => { if (hh !== null && hh !== c.hash) pass.push(i); });
    rows.push({ hash: c.hash, col, top: top.map((hh) => hh !== null), converge, pass, bottom, width: Math.max(top.length, lanes.length, col + 1) });
  }
  return rows;
}
/** SHA-256 and HMAC-SHA-256 in plain JavaScript (the bridge proves it knows the token with one; no secure context needed). */
const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
function sha256(bytes) {
  const len = bytes.length;
  const buf = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(buf.length - 8, Math.floor((len * 8) / 0x100000000));
  dv.setUint32(buf.length - 4, (len * 8) >>> 0);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (hh + S1 + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  H.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v));
  return out;
}
const toHex = (u8) => Array.from(u8, (x) => x.toString(16).padStart(2, "0")).join("");
function hmacSha256Hex(key, msg) {
  const enc = new TextEncoder();
  let k = enc.encode(key);
  if (k.length > 64) k = sha256(k);
  const ipad = new Uint8Array(64), opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { ipad[i] = (k[i] || 0) ^ 0x36; opad[i] = (k[i] || 0) ^ 0x5c; }
  const m = enc.encode(msg);
  const inner = new Uint8Array(64 + m.length); inner.set(ipad); inner.set(m, 64);
  const outer = new Uint8Array(96); outer.set(opad); outer.set(sha256(inner), 64);
  return toHex(sha256(outer));
}
const timingEq = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
/* ===== v3 pure helpers: END ===== */

const CHECKOUT_RE = /would be overwritten by checkout|Please commit your changes or stash them before you switch|Your local changes to the following files would be overwritten/i;
const PULL_RE = /would be overwritten by merge|Please commit your changes or stash them before you merge|cannot pull with rebase|You have unstaged changes/i;
const hooks = { afterRefresh: null };

/* ---------- Repo ---------- */
class Repo {
  constructor(root) {
    this.root = root;
    this.name = basename(root);
    this.info = { branch: "", upstream: "", ahead: 0, behind: 0, gone: false, detached: false, unborn: false };
    this.groups = { merge: [], staged: [], changes: [] };
    this.remotes = [];
    this.merging = false;
    this.op = null; // merge | cherry-pick | revert
    this.ignored = [];
    this.busy = 0;
    this.queue = Promise.resolve();
    this.listeners = new Set();
    this.rev = 0; this._sig = "";   // rev goes up whenever a refresh finds something different
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of [...this.listeners]) try { fn(this); } catch (e) { console.warn(e); } }

  /* --- low level --- */
  async exec(args, opts = {}) {
    const ok = opts.ok || [0];
    const network = NETWORK_CMDS.has(args[0]);
    const extra = network && session.auths.length ? { auths: session.auths } : {};
    if (opts.input !== undefined) extra.input = opts.input;
    let r = await bridge.run(this.root, args, extra);

    if (r.code !== 0 && !ok.includes(r.code)) {
      // 1) "dubious ownership" → offer to trust the folder, retry once
      if (/dubious ownership|safe\.directory/.test(r.stderr) && !opts._retriedSafe) {
        if (await ui.confirm("Trust this folder?", `Git refuses to work in "${this.root}" because of file ownership.\nAdd it to Git's safe directories?`)) {
          await bridge.run(this.root, ["config", "--global", "--add", "safe.directory", this.root]);
          return this.exec(args, { ...opts, _retriedSafe: true });
        }
      }
      // 2) HTTPS authentication → ask once, keep in memory, retry once
      if (network && !opts._retriedAuth && /Authentication failed|could not read (Username|Password)|terminal prompts disabled|Invalid username or password|HTTP Basic: Access denied/i.test(r.stderr)) {
        const host = ((/https?:\/\/(?:[^\/'"\s@]*@)?([^\/'"\s]+)/.exec(r.stderr) || [])[1] || "github.com").toLowerCase();
        const username = await ui.prompt(`Username for ${host}`, "", "text", { required: true });
        if (username) {
          const password = await ui.prompt(`Password or access token for ${host}\n(kept in memory until Acode restarts)`, "", "password", { required: true });
          if (password) {
            session.auths = session.auths.filter((a) => a.host !== host).concat({ host, username, password });
            return this.exec(args, { ...opts, _retriedAuth: true });
          }
        }
      }
      throw new GitError(args, r.code, r.stderr, r.stdout);
    }
    return opts.full ? r : r.stdout;
  }

  /** Serialise mutating operations and show the busy spinner. */
  run(label, fn) {
    const job = this.queue.then(async () => {
      this.busy++; this.emit();
      try { return await fn(); }
      catch (e) { this.reportError(label, e); return undefined; }
      finally { this.busy--; try { await this.refresh(true); } catch {} this.emit(); }
    });
    this.queue = job.catch(() => {});
    return job;
  }

  reportError(label, e) {
    if (e instanceof BridgeError) return ui.alert("Git bridge", bridgeMessage(e));
    if (e instanceof GitError) return ui.alert(label + " failed", e.message.slice(0, 1500));
    console.error(e);
    return ui.alert(label + " failed", e.message || String(e));
  }

  /* --- state --- */
  async refresh(quiet) {
    const [status, mergeHead, remotes] = await Promise.all([
      this.exec(["status", "--porcelain=v1", "-z", "-b", "-uall", "--ignored=matching"]),
      bridge.run(this.root, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]).then((r) => r.code === 0),
      this.exec(["remote"], { ok: [0, 1] }).catch(() => ""),
    ]);
    const { info, entries } = parseStatus(status);
    this.info = info;
    this.groups = groupEntries(entries);
    this.ignored = entries.filter((e) => e.x === "!").map((e) => e.path);
    let op = mergeHead ? "merge" : null;
    if (!op && (this.groups.merge.length || this.op)) {
      const [cp, rv] = await Promise.all(["CHERRY_PICK_HEAD", "REVERT_HEAD"].map((n) => bridge.run(this.root, ["rev-parse", "-q", "--verify", n]).then((r) => r.code === 0)));
      op = cp ? "cherry-pick" : rv ? "revert" : null;
    }
    this.op = op;
    this.merging = !!op;
    this.remotes = remotes.split("\n").map((s) => s.trim()).filter(Boolean);
    const sig = JSON.stringify([this.info, this.groups, this.op, this.remotes]);
    if (sig !== this._sig) { this._sig = sig; this.rev++; }
    if (hooks.afterRefresh) try { hooks.afterRefresh(this); } catch (e) { console.warn(e); }
    if (!quiet) this.emit();
  }

  async hasHead() { return (await bridge.run(this.root, ["rev-parse", "-q", "--verify", "HEAD"])).code === 0; }

  async branches() {
    const out = await this.exec(["for-each-ref", "--format=%(refname)%00%(upstream:short)%00%(objectname:short)%00%(HEAD)", "refs/heads", "refs/remotes"]);
    return parseRefs(out);
  }

  /* --- staging --- */
  stage(entries) { return this.run("Stage", () => this.exec(["add", "--", ...entries.map((e) => e.path)])); }
  stageAll() { return this.run("Stage all", () => this.exec(["add", "-A"])); }

  unstage(entries) {
    return this.run("Unstage", async () => {
      const paths = entries.flatMap((e) => (e.orig ? [e.path, e.orig] : [e.path]));
      if (await this.hasHead()) await this.exec(["restore", "--staged", "--", ...paths]);
      else await this.exec(["rm", "--cached", "-r", "-q", "--", ...paths]);
    });
  }
  unstageAll() { return this.unstage(this.groups.staged); }

  discard(entries) {
    return this.run("Discard", async () => {
      const untracked = entries.filter((e) => e.x === "?").map((e) => e.path);
      const tracked = entries.filter((e) => e.x !== "?").map((e) => e.path);
      if (tracked.length) await this.exec(["restore", "--", ...tracked]);
      if (untracked.length) await this.exec(["clean", "-f", "--", ...untracked]);
    });
  }

  /* --- commit --- */
  commit(message, { amend = false, all = false } = {}) {
    return this.run("Commit", async () => {
      if (all) await this.exec(["add", "-A"]);
      const args = ["commit"];
      if (amend) args.push("--amend");
      if (message) args.push("-m", message); else args.push("--no-edit");
      try {
        await this.exec(args);
      } catch (e) {
        if (e instanceof GitError && /Author identity unknown|Please tell me who you are|unable to auto-detect/i.test(e.message)) {
          if (await this.setIdentity()) { await this.exec(args); } else throw e;
        } else throw e;
      }
      this.lastCommitOk = true;
    });
  }

  async setIdentity() {
    const cur = async (k) => (await bridge.run(this.root, ["config", "--get", k])).stdout.trim();
    const name = await ui.prompt("Your name for commits", await cur("user.name"), "text", { required: true });
    if (!name) return false;
    const email = await ui.prompt("Your email for commits", await cur("user.email"), "text", { required: true });
    if (!email) return false;
    await this.exec(["config", "--global", "user.name", name.trim()]);
    await this.exec(["config", "--global", "user.email", email.trim()]);
    ui.toast("Saved Git identity");
    return true;
  }

  /* --- auto-stash --- */
  async withAutoStash(label, fn, pattern) {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof GitError) || !pattern.test(e.message)) throw e;
      const c = await ui.select("Local changes are in the way", [
        ["pop", `Stash, ${label}, then re-apply`],
        ["keep", `Stash and ${label} (keep the stash)`],
      ]);
      if (!c) return undefined;
      await this.exec(["stash", "push", "-u", "-m", `auto-stash before ${label}`]);
      try { await fn(); }
      catch (e2) { await this.exec(["stash", "pop"], { ok: [0, 1] }).catch(() => {}); throw e2; }
      if (c === "pop") await this.stashApplyLike(["stash", "pop"]);
      else ui.toast("Changes kept in the stash");
      return undefined;
    }
  }

  async stashApplyLike(args) {
    const r = await this.exec(args, { ok: [0, 1], full: true });
    if (r.code === 1 && /CONFLICT/.test(r.stdout)) ui.toast("Applied with conflicts. Resolve them in Merge Changes.");
    else if (r.code === 1) throw new GitError(args, 1, r.stderr, r.stdout);
  }

  /* --- branches --- */
  checkout(ref, isRemote) {
    return this.run("Checkout", () => this.withAutoStash("switch", async () => {
      if (!isRemote) return this.exec(["switch", ref]);
      const short = ref.slice(ref.indexOf("/") + 1);
      const { local } = await this.branches();
      if (local.some((b) => b.name === short)) return this.exec(["switch", short]);
      return this.exec(["switch", "--track", ref]);
    }, CHECKOUT_RE));
  }
  createBranch(name, from) {
    return this.run("Create branch", () => this.exec(["switch", "-c", name, ...(from ? [from] : [])]));
  }
  renameBranch(oldName, newName) {
    return this.run("Rename branch", () => this.exec(["branch", "-m", oldName, newName]));
  }
  deleteBranch(name) {
    return this.run("Delete branch", async () => {
      const r = await bridge.run(this.root, ["branch", "-d", name]);
      if (r.code === 0) return;
      if (/not fully merged/.test(r.stderr) && (await ui.confirm("Delete branch", `"${name}" has unmerged commits. Delete it anyway?`))) {
        await this.exec(["branch", "-D", name]);
      } else if (!/not fully merged/.test(r.stderr)) throw new GitError(["branch", "-d", name], r.code, r.stderr, r.stdout);
    });
  }
  merge(ref) {
    return this.run("Merge", () => this.withAutoStash("merge", async () => {
      const r = await this.exec(["merge", "--no-edit", ref], { ok: [0, 1], full: true });
      if (r.code === 1 && /CONFLICT/.test(r.stdout)) ui.toast("Merge conflicts: resolve them, stage, then commit");
      else if (r.code === 1) throw new GitError(["merge", ref], 1, r.stderr, r.stdout);
    }, PULL_RE));
  }
  abortOperation() {
    const op = this.op || "merge";
    return this.run("Abort " + op, () => this.exec([op, "--abort"]));
  }

  /* --- remotes --- */
  async pickRemote(title = "Remote") {
    if (!this.remotes.length) { ui.alert("No remote", "This repository has no remote. Add one with: git remote add origin <url>"); return null; }
    if (this.remotes.length === 1) return this.remotes[0];
    return ui.select(title, this.remotes);
  }

  fetch() { return this.run("Fetch", () => this.exec(["fetch", "--all", "--prune"])); }

  async pullInner() {
    try { await this.exec(["pull"]); }
    catch (e) {
      if (!(e instanceof GitError) || !/divergent branches|reconcile/.test(e.message)) throw e;
      const mode = await ui.select("Branches have diverged", [["--no-rebase", "Merge"], ["--rebase", "Rebase"], ["--ff-only", "Fast-forward only"]]);
      if (!mode) throw new Error("Pull cancelled");
      await this.exec(["pull", mode]);
    }
  }

  pull() { return this.run("Pull", () => this.withAutoStash("pull", () => this.pullInner(), PULL_RE)); }

  push() {
    return this.run("Push", async () => {
      if (!this.info.upstream) return this.publishInner();
      await this.exec(["push"]);
    });
  }

  publish() { return this.run("Publish branch", () => this.publishInner()); }
  async publishInner() {
    if (this.info.detached) throw new Error("You are not on a branch.");
    const remote = await this.pickRemote("Publish to which remote?");
    if (!remote) return;
    await this.exec(["push", "-u", remote, this.info.branch]);
    ui.toast(`Published ${this.info.branch} to ${remote}`);
  }

  sync() {
    return this.run("Sync", async () => {
      await this.withAutoStash("pull", () => this.pullInner(), PULL_RE);
      await this.refresh(true);
      if (this.info.ahead > 0) await this.exec(["push"]);
    });
  }

  pushTo(remote) {
    return this.run("Push", async () => {
      const args = this.info.upstream ? ["push", remote, this.info.branch] : ["push", "-u", remote, this.info.branch];
      await this.exec(args);
      ui.toast("Pushed to " + remote);
    });
  }

  /* --- remotes --- */
  async remotesDetail() { return parseRemotes(await this.exec(["remote", "-v"])); }
  addRemote(name, url) { return this.run("Add remote", () => this.exec(["remote", "add", name, url])); }
  removeRemote(name) { return this.run("Remove remote", () => this.exec(["remote", "remove", name])); }
  renameRemote(a, b) { return this.run("Rename remote", () => this.exec(["remote", "rename", a, b])); }
  setRemoteUrl(name, url) { return this.run("Change remote URL", () => this.exec(["remote", "set-url", name, url])); }
  fetchRemote(name) { return this.run("Fetch", () => this.exec(["fetch", name, "--prune"])); }

  /* --- stash --- */
  async stashList() {
    const out = await this.exec(["stash", "list", "--format=%gd%x00%gs%x00%cr"]);
    return out.split("\n").filter(Boolean).map((l) => { const [ref, msg, when] = l.split("\0"); return { ref, msg, when }; });
  }
  stashPush({ untracked = false, message = "" } = {}) {
    return this.run("Stash", async () => {
      const r = await this.exec(["stash", "push", ...(untracked ? ["-u"] : []), ...(message ? ["-m", message] : [])]);
      if (/No local changes/.test(r)) ui.toast("No local changes to stash"); else ui.toast("Changes stashed");
    });
  }
  stashPop(ref) { return this.run("Pop stash", () => this.stashApplyLike(["stash", "pop", ref])); }
  stashApply(ref) { return this.run("Apply stash", () => this.stashApplyLike(["stash", "apply", ref])); }
  stashDrop(ref) { return this.run("Drop stash", () => this.exec(["stash", "drop", ref])); }
  stashShow(ref) { return this.exec(["stash", "show", "-p", ref]); }

  /* --- history --- */
  async log({ skip = 0, n = 40, all = false, path = "", grep = "", author = "", graph = false } = {}) {
    const args = ["log", "--format=%H%x00%h%x00%an%x00%at%x00%D%x00%s%x00%P%x1e", "-n", String(n), "--skip=" + skip];
    if (graph) args.push("--topo-order");       // keeps every branch together so the lanes stay tidy
    if (all) args.push("--all");
    if (grep) args.push("-i", "-F", "--grep=" + grep);
    if (author) args.push("-i", "--author=" + author);
    if (path) args.push("--follow", "--", path);
    return parseLog(await this.exec(args, { ok: [0, 128] }));
  }

  async commitInfo(hash) {
    const out = await this.exec(["show", "-s", "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%B", hash]);
    const [full, parents, author, email, at, refs, ...rest] = out.split("\0");
    const message = rest.join("\0").trim();
    const nl = message.indexOf("\n");
    const files = parseNameStatus(await this.exec(["show", "--name-status", "--format=", "-M", "-m", "--first-parent", hash]));
    return {
      hash: full.trim(), parents: parents.split(" ").filter(Boolean), author, email, time: +at,
      refs: refs ? refs.split(", ").filter(Boolean) : [],
      subject: nl < 0 ? message : message.slice(0, nl), body: nl < 0 ? "" : message.slice(nl + 1).trim(), files,
    };
  }
  commitDiff(hash, file) {
    const args = ["show", "--format=", "--no-ext-diff", "-m", "--first-parent", hash];
    if (file) args.push("--", ...(file.orig ? [file.orig] : []), file.path);
    return this.exec(args);
  }

  checkoutCommit(hash) { return this.run("Checkout", () => this.withAutoStash("switch", () => this.exec(["switch", "--detach", hash]), CHECKOUT_RE)); }
  resetTo(hash, mode) { return this.run("Reset", () => this.exec(["reset", "--" + mode, hash])); }
  cherryPick(hash) { return this.sequencer(["cherry-pick", hash], "Cherry-pick"); }
  revert(hash) { return this.sequencer(["revert", "--no-edit", hash], "Revert"); }
  sequencer(args, label) {
    return this.run(label, async () => {
      const r = await this.exec(args, { ok: [0, 1], full: true });
      if (r.code === 1 && /CONFLICT|conflict/.test(r.stdout + r.stderr)) ui.toast(label + " has conflicts: resolve, stage, then commit");
      else if (r.code === 1) throw new GitError(args, 1, r.stderr, r.stdout);
    });
  }

  init() { return this.run("Initialize", () => this.exec(["init"])); }

  /* --- v3: hunks, undo, reflog, tags, blame, conflicts --- */
  /** Sends one patch to `git apply`. Resolves true when it applied. */
  applyPatch(patch, { cached = false, reverse = false } = {}) {
    let ok = false;
    const args = ["apply", ...(cached ? ["--cached"] : []), ...(reverse ? ["-R"] : []), "--whitespace=nowarn", "-"];
    return this.run("Apply change", async () => { await this.exec(args, { input: patch }); ok = true; }).then(() => ok);
  }

  async lastCommit() {
    const out = await this.exec(["log", "-1", "--format=%h%x00%s"], { ok: [0, 128] });
    const [short, subject] = out.trim().split("\0");
    return short ? { short, subject: subject || "" } : null;
  }

  undoLastCommit() {
    return this.run("Undo commit", async () => {
      const r = await bridge.run(this.root, ["rev-parse", "-q", "--verify", "HEAD~1"]);
      if (r.code !== 0) throw new Error("This is the first commit, so there is no earlier state to go back to.");
      await this.exec(["reset", "--soft", "HEAD~1"]);
      ui.toast("Last commit undone. Its changes are staged again.");
    });
  }

  async reflog(n = 80) {
    return parseReflog(await this.exec(["log", "-g", "--format=%H%x00%h%x00%gd%x00%gs%x00%ct%x1e", "-n", String(n)], { ok: [0, 128] }));
  }

  async tags() {
    return parseTags(await this.exec(["tag", "-l", "--sort=-creatordate",
      "--format=%(refname:short)%00%(objectname:short)%00%(*objectname:short)%00%(contents:subject)%00%(creatordate:unix)"], { ok: [0, 128] }));
  }
  createTag(name, { ref = "", message = "" } = {}) {
    const args = ["tag", ...(message ? ["-a", "-m", message] : []), name, ...(ref ? [ref] : [])];
    return this.run("Create tag", async () => {
      try { await this.exec(args); }
      catch (e) {
        if (message && e instanceof GitError && /Author identity unknown|Please tell me who you are|unable to auto-detect/i.test(e.message) && (await this.setIdentity())) await this.exec(args);
        else throw e;
      }
      ui.toast(`Tag ${name} created`);
    });
  }
  deleteTag(name) { return this.run("Delete tag", async () => { await this.exec(["tag", "-d", name]); ui.toast(`Tag ${name} deleted`); }); }
  pushTag(name, remote) { return this.run("Push tag", async () => { await this.exec(["push", remote, "refs/tags/" + name]); ui.toast(`Pushed ${name} to ${remote}`); }); }
  deleteRemoteTag(name, remote) { return this.run("Delete remote tag", async () => { await this.exec(["push", remote, "--delete", "refs/tags/" + name]); ui.toast(`Deleted ${name} on ${remote}`); }); }

  async blame(path) { return parseBlame(await this.exec(["blame", "--line-porcelain", "--", path])); }

  /** Changed lines of one file against HEAD, for the editor gutter. */
  async lineMarks(rel) {
    const st = await bridge.run(this.root, ["status", "--porcelain=v1", "--", rel]);
    const first = (st.stdout || "").split("\n").find(Boolean) || "";
    if (st.code !== 0 || !first) return { marks: [], all: false };       // clean, ignored or not a repo file
    if (first.startsWith("??")) return { marks: [], all: true };          // untracked: every line is new
    const base = ["diff", "-U0", "--no-color", "--no-ext-diff"];
    let r = await bridge.run(this.root, [...base, "HEAD", "--", rel]);
    if (r.code !== 0) r = await bridge.run(this.root, [...base, "--", rel]);   // no commits yet
    return { marks: r.code === 0 ? parseDiffMarks(r.stdout) : [], all: false };
  }

  /** Whole-file conflict resolution with git itself (no text editing). */
  resolveWith(entry, side) {
    return this.run("Resolve", async () => {
      await this.exec(["checkout", "--" + side, "--", entry.path]);
      await this.exec(["add", "--", entry.path]);
      ui.toast(`${basename(entry.path)}: took the ${side === "ours" ? "current" : "incoming"} version`);
    });
  }
  removeFile(entry) { return this.run("Delete file", () => this.exec(["rm", "-q", "--", entry.path])); }

  /* --- diff --- */
  async diffFor(entry) {
    const base = ["diff", "--no-ext-diff"];
    if (entry.group === "staged") return this.exec([...base, "--cached", "--", ...(entry.orig ? [entry.orig] : []), entry.path]);
    if (entry.x === "?") return this.exec([...base, "--no-index", "--", "/dev/null", entry.path], { ok: [0, 1] });
    return this.exec([...base, "--", entry.path]);
  }
}

/* ---------- repo discovery (one Repo per workspace folder) ---------- */
const repoCache = new Map(); // root → Repo
async function discoverRepos() {
  const folders = addedFolders();
  const found = [];
  const seen = new Set();
  let notRepo = null;
  const blocked = [];
  for (const f of folders) {
    let r;
    try { r = await bridge.run(f.path, ["rev-parse", "--show-toplevel"]); }
    catch (e) {
      if (e instanceof BridgeError && e.code === "REFUSED" && /not allowed/i.test(e.message)) { blocked.push(f); continue; }
      throw e;
    }
    if (r.code !== 0) { notRepo = notRepo || f; continue; }
    const root = r.stdout.trim();
    if (seen.has(root)) continue;
    seen.add(root);
    if (!repoCache.has(root)) repoCache.set(root, new Repo(root));
    found.push(repoCache.get(root));
  }
  return { repos: found, notRepo, folders, blocked };
}


/* ================= 03 · styles ================= */
const CSS = `
.krar-scm{--ks-border:var(--border-color,rgba(127,127,127,.28));--ks-dim:var(--secondary-text-color,rgba(127,127,127,.95));
  --ks-btn:var(--button-background-color,#3794ff);--ks-btn-t:var(--button-text-color,#fff);--ks-btn-a:var(--button-active-color,#2b7fd8);
  --ks-bg2:var(--secondary-color,rgba(127,127,127,.14));--ks-sel:rgba(127,127,127,.2);
  display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;color:var(--primary-text-color,#ddd);
  font:13px/1.3 system-ui,-apple-system,sans-serif;-webkit-tap-highlight-color:transparent}
.krar-scm *{box-sizing:border-box}
:where(.krar-scm) button{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0}

/* header: one compact line */
.ks-head{display:flex;align-items:center;height:36px;padding:0 10px;border-bottom:1px solid var(--ks-border);flex:none;position:relative;overflow:hidden}
.krar-scm.busy .ks-head::after{content:"";position:absolute;bottom:0;left:-30%;height:2px;width:30%;background:var(--ks-btn);animation:ks-bar 1s linear infinite}
@keyframes ks-bar{to{left:100%}}
.ks-title{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.ks-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;padding-bottom:28px}

/* collapsible section headers (REPOSITORIES / CHANGES) */
.ks-sec{display:flex;align-items:center;gap:4px;height:28px;padding:0 8px 0 6px;font-size:11px;font-weight:700;letter-spacing:.05em;
  text-transform:uppercase;border-top:1px solid var(--ks-border);background:rgba(127,127,127,.07)}
.ks-sec:first-child{border-top:0}
.ks-sec .chev,.ks-group-h .chev{transition:transform .12s}
.ks-sec.closed .chev,.ks-group-h.closed .chev{transform:rotate(-90deg)}
.ks-sec .nm{flex:1}

/* icons / buttons */
.ks-i{display:inline-flex;align-items:center;justify-content:center;flex:none}
.ks-i svg{display:block}
.ks-ib{width:28px;height:30px;display:inline-flex;align-items:center;justify-content:center;border-radius:5px;flex:none;position:relative}
.ks-ib:active{background:var(--ks-sel)}
.ks-ib .ks-i svg{width:14px;height:14px}
.krar-scm.busy .ks-spin svg{animation:ks-rot 1s linear infinite}
@keyframes ks-rot{to{transform:rotate(360deg)}}

/* repository row: name, branch, sync, more — all on one line */
.ks-rrow{display:flex;align-items:center;gap:2px;height:34px;padding:0 0 0 8px}
.ks-rrow.sel{background:var(--ks-sel)}
.ks-rrow>.ks-i svg{width:15px;height:15px}
.ks-rname{flex:1 4 auto;min-width:30px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;padding:6px 4px 6px 2px}
.ks-bchip{display:flex;align-items:center;gap:3px;flex:0 1 auto;min-width:0;max-width:50%;height:30px;padding:0 3px;border-radius:5px;font-size:12px}
.ks-bchip:active{background:var(--ks-sel)}
.ks-bchip .t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ks-bchip .ks-i svg{width:14px;height:14px}
.ks-syncb{width:auto;min-width:28px;padding:0 3px;gap:2px;font-size:11px;font-weight:600}
.ks-syncb.hot{color:var(--link-text-color,#4da3ff)}

/* commit box */
.ks-commit{padding:2px 10px 6px}
.ks-commit textarea{width:100%;min-height:34px;max-height:150px;resize:none;padding:7px 9px;border-radius:5px;background:transparent;color:inherit;
  border:1px solid var(--ks-border);font:inherit;outline:none;display:block;line-height:1.35}
.ks-commit textarea:focus{border-color:var(--ks-btn)}
.ks-cbtn{display:flex;margin-top:6px;border-radius:5px;overflow:hidden;background:var(--ks-btn);color:var(--ks-btn-t);height:32px}
.ks-cbtn button{display:flex;align-items:center;justify-content:center;gap:6px;height:100%;font-weight:500}
.ks-cbtn button:active{background:var(--ks-btn-a)}
.ks-cbtn .main{flex:1}
.ks-cbtn .main.empty{opacity:.55}
.ks-cbtn .more{width:36px;border-left:1px solid rgba(255,255,255,.35)}
.ks-cbtn .ks-i svg{width:14px;height:14px}

/* groups + files */
.ks-group-h{display:flex;align-items:center;gap:4px;height:30px;padding:0 6px 0 6px;font-weight:600}
.ks-group-h .nm{flex:1;min-width:0}
.ks-group-h .ks-ib{width:26px;height:26px}
.ks-badge{font-size:11px;font-weight:600;min-width:18px;padding:1px 5px;border-radius:8px;background:#616161;color:#f8f8f8;text-align:center}
.ks-row{display:flex;align-items:center;gap:6px;min-height:32px;padding:0 4px 0 10px}
.ks-row:active{background:var(--ks-sel)}
.ks-row.del .ks-fn{text-decoration:line-through;opacity:.8}
.ks-ext{flex:none;width:18px;height:14px;border-radius:3px;font:700 7.5px/14px ui-monospace,monospace;text-align:center;color:#111;overflow:hidden}
.ks-fileicon.icon{flex:none;width:18px;min-width:18px;height:20px;background-size:16px !important}
.ks-fileicon.icon::before{display:flex !important;justify-content:center !important;align-items:center !important;width:16px !important;height:16px !important}
.ks-name{flex:1 1 auto;min-width:0;display:flex;align-items:baseline;gap:6px;overflow:hidden;white-space:nowrap}
.ks-fn{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.ks-dir{flex:1 9999 0;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--ks-dim);font-size:11px}
.ks-letter{flex:none;width:16px;text-align:center;font-weight:600}
.ks-more-row{padding:8px 14px;color:var(--link-text-color,#4da3ff)}
.ks-welcome{padding:12px 12px}
.ks-welcome p{margin:0 0 10px;color:var(--ks-dim)}
.ks-welcome b{color:var(--primary-text-color,#ddd)}
.ks-welcome code{background:var(--ks-bg2);padding:1px 5px;border-radius:4px;font-family:ui-monospace,monospace;font-size:12px}
.ks-btn{display:block;width:100%;height:34px;margin:0 0 8px;border-radius:5px;background:var(--ks-btn);color:var(--ks-btn-t);font-weight:500;text-align:center}
.ks-btn:active{background:var(--ks-btn-a)}
.ks-btn.alt{background:var(--ks-bg2);color:inherit}
.ks-merge{margin:4px 10px 6px;padding:7px 9px;border-radius:5px;background:rgba(255,105,97,.14);color:#ff8d86;font-size:12px}

/* overlays */
.ks-overlay{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;background:var(--primary-color,#1e1e24);color:var(--primary-text-color,#ddd);
  font:13px/1.35 system-ui,sans-serif;padding-top:env(safe-area-inset-top,0)}
:where(.ks-overlay) button{font:inherit;color:inherit;background:none;border:0;padding:0}
.ks-ohead{display:flex;align-items:center;gap:2px;padding:4px 4px;border-bottom:1px solid var(--border-color,rgba(127,127,127,.3));flex:none}
.ks-ohead .ks-ib{width:38px;height:38px}
.ks-ohead .ks-ib .ks-i svg{width:16px;height:16px}
.ks-ohead .t{flex:1;min-width:0;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:14px}
.ks-ohead .t small{display:block;font-weight:400;opacity:.65;font-size:11px;overflow:hidden;text-overflow:ellipsis}
.ks-tbtn{width:auto !important;padding:0 9px !important;font-weight:600;font-size:12px}
.ks-obody{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch}
.ks-pre{margin:0;padding:10px;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}

/* diff */
.kd{display:inline-block;min-width:100%;font:12px/1.55 ui-monospace,Menlo,monospace}
.kd-row{display:flex;white-space:pre}
.kd.wrap .kd-row,.kd.wrap .kd-half{white-space:pre-wrap;word-break:break-all}
.kd-n{flex:none;width:38px;padding-right:6px;text-align:right;opacity:.5;user-select:none}
.kd-s{flex:none;width:14px;text-align:center;user-select:none}
.kd-t{flex:1;padding-right:10px;min-width:0}
.kd-row.add{background:rgba(46,160,67,.22)}
.kd-row.del{background:rgba(248,81,73,.22)}
.kd-row.hunk{background:rgba(56,139,253,.16);color:#79c0ff;padding:3px 10px}
.kd-row.meta{opacity:.6;padding:0 10px}
.kd.split .kd-half{flex:1 0 50%;min-width:300px;display:flex;white-space:pre}
.kd.split .kd-half+.kd-half{border-left:1px solid rgba(127,127,127,.35)}
.kd-half.add{background:rgba(46,160,67,.22)}
.kd-half.del{background:rgba(248,81,73,.22)}
.kd-half.empty{background:rgba(127,127,127,.08)}
.kd-w{border-radius:2px}
.kd-row.del .kd-w,.kd-half.del .kd-w{background:rgba(248,81,73,.55)}
.kd-row.add .kd-w,.kd-half.add .kd-w{background:rgba(46,160,67,.6)}

/* syntax tokens (VS Code Dark+ / Light+); they only set color, so .add/.del backgrounds stay visible */
.hl-kw{color:#569CD6}.hl-ctl{color:#C586C0}.hl-str{color:#CE9178}.hl-num{color:#B5CEA8}
.hl-com{color:#6A9955;font-style:italic}.hl-fn{color:#DCDCAA}.hl-type{color:#4EC9B0}
.hl-var,.hl-prop,.hl-attr{color:#9CDCFE}.hl-tag{color:#569CD6}.hl-punc{color:#808080}
.hl-sel{color:#D7BA7D}.hl-val{color:#CE9178}
.ks-light .hl-kw{color:#0000FF}.ks-light .hl-ctl{color:#AF00DB}.ks-light .hl-str,.ks-light .hl-val{color:#A31515}
.ks-light .hl-num{color:#098658}.ks-light .hl-com{color:#008000}.ks-light .hl-fn{color:#795E26}
.ks-light .hl-type{color:#267F99}.ks-light .hl-var,.ks-light .hl-prop,.ks-light .hl-attr{color:#001080}
.ks-light .hl-tag{color:#800000}.ks-light .hl-punc{color:#6b6b6b}.ks-light .hl-sel{color:#800000}
.kd-empty{padding:30px 16px;text-align:center;opacity:.7}

/* history */
.ks-crow{display:flex;gap:10px;padding:8px 12px;border-bottom:1px solid rgba(127,127,127,.12)}
.ks-crow:active{background:var(--ks-sel,rgba(127,127,127,.2))}
.ks-crow>.ks-i{margin-top:2px;color:var(--link-text-color,#4da3ff)}
.ks-crow>.ks-i svg{width:15px;height:15px}
.ks-cmain{flex:1;min-width:0}
.ks-csub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ks-cmeta{display:flex;align-items:center;gap:8px;margin-top:2px;font-size:11px;opacity:.75;overflow:hidden;white-space:nowrap}
.ks-cmeta .hash{font-family:ui-monospace,monospace}
.ks-chip{flex:none;padding:0 6px;border-radius:8px;font-size:10px;line-height:15px;background:rgba(55,148,255,.25);color:#7fb8ff;max-width:130px;overflow:hidden;text-overflow:ellipsis}
.ks-chip.remote{background:rgba(115,201,145,.2);color:#73c991}
.ks-chip.tag{background:rgba(226,192,141,.2);color:#e2c08d}
.ks-detail{padding:12px 14px;border-bottom:1px solid var(--border-color,rgba(127,127,127,.25))}
.ks-detail h2{margin:0 0 6px;font-size:15px;font-weight:600;line-height:1.3;word-break:break-word}
.ks-detail .body{white-space:pre-wrap;opacity:.85;margin:0 0 8px;word-break:break-word}
.ks-detail .meta{font-size:12px;opacity:.7;line-height:1.6;word-break:break-all}
.ks-detail .meta code{font-family:ui-monospace,monospace}
.ks-frow{display:flex;align-items:center;gap:8px;min-height:34px;padding:0 12px}
.ks-frow:active{background:var(--ks-sel,rgba(127,127,127,.2))}
.ks-frow .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ks-frow .ks-dir{flex:none}
.ks-lbl{padding:8px 12px 4px;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;opacity:.7}

/* ===== v3 ===== */
${AB_CSS}
.ks-ab{display:inline-block;width:26px;height:28px;background:currentColor;opacity:.7;cursor:pointer;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center;-webkit-mask-size:16px;mask-size:16px}
.ks-ab:active{opacity:1}
.ks-sec{background:rgba(127,127,127,.09)}
.ks-rrow.sel{box-shadow:inset 3px 0 0 var(--ks-btn)}
.ks-bchip{border:1px solid var(--ks-border);border-radius:12px;padding:0 7px;height:26px}
.ks-commit textarea{border-radius:8px;padding:8px 10px}
.ks-commit textarea.long{border-color:#e2c08d}
.ks-cbtn{border-radius:8px;height:34px}
.ks-letter{width:18px;height:18px;line-height:18px;border-radius:5px;background:rgba(127,127,127,.16);font-size:11px;margin-right:2px}
.ks-ract{display:flex;flex:none;align-items:center}
.ks-ract .ks-ib{width:26px;height:28px;opacity:.7}
.ks-ract .ks-ib:active{opacity:1}
.g-staged .ks-badge{background:rgba(115,201,145,.25);color:#73c991}
.g-changes .ks-badge{background:rgba(226,192,141,.22);color:#e2c08d}
.g-merge .ks-badge{background:rgba(255,105,97,.25);color:#ff8d86}
.ks-clean{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 16px;color:var(--ks-dim)}
.ks-clean .ks-i{width:34px;height:34px;border-radius:50%;background:rgba(115,201,145,.16);color:#73c991}
.ks-clean .ks-i svg{width:18px;height:18px}
.ks-ib.on{color:var(--link-text-color,#4da3ff)}
.icon.krar-scm{transform:scale(1.14);transform-origin:center}
.kal-row{padding:8px 14px;border-bottom:1px solid rgba(127,127,127,.15)}
.kal-row.bad{background:rgba(255,105,97,.12)}
.kal-t{font-size:11px;opacity:.6}.kal-m{font-size:13px;word-break:break-word}.kal-c{font-size:11px;opacity:.55;word-break:break-all}
.ks-crow.graph{padding:0 12px 0 6px;gap:6px}
.ks-crow.graph::before{display:none}
.ks-crow.graph .ks-cmain{padding:8px 0}
.ks-gslot{position:relative;flex:none;width:var(--gw,18px);align-self:stretch}
.ks-gcell{position:absolute;inset:0}
.ks-gcell svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.ks-gcell svg line{stroke-width:2;stroke-linecap:round;vector-effect:non-scaling-stroke}
.ks-node{position:absolute;top:50%;width:10px;height:10px;margin-top:-5px;border-radius:50%;box-sizing:border-box;border:2px solid #4da3ff;background:var(--primary-color,#1e1e24)}
.ks-day{display:flex;align-items:center;gap:6px}
.ks-day .ks-gslot{width:var(--gw,18px);align-self:stretch;margin:-6px 0 -6px -8px}
.ks-row{position:relative;touch-action:pan-y}
.ks-row.swiping{transition:none}
.ks-row.settle{transition:transform .18s cubic-bezier(.22,1,.36,1)}
.ks-swh{position:absolute;top:50%;transform:translateY(-50%);padding:3px 10px;border-radius:12px;font-size:11px;font-weight:700;pointer-events:none;opacity:0;background:rgba(127,127,127,.35);color:#fff}
.ks-swh.l{left:8px}.ks-swh.r{right:8px}.ks-swh.on{opacity:1}
.ks-swh.stage{background:#2ea043}.ks-swh.discard{background:#d1453b}.ks-swh.unstage{background:#8a63d2}
.ks-sheet-mask{position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.5);animation:ks-fade .15s ease-out}
.ks-sheet-mask.out{opacity:0;transition:opacity .15s}
.ks-sheet{position:fixed;left:0;right:0;bottom:0;z-index:99999;max-height:72vh;display:flex;flex-direction:column;background:var(--popup-background-color,#2a2a33);
  color:var(--popup-text-color,var(--primary-text-color,#e6e6ea));border-radius:18px 18px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.5);
  padding-bottom:env(safe-area-inset-bottom,0px);animation:ks-up .2s cubic-bezier(.22,1,.36,1);font:14px/1.35 system-ui,sans-serif;box-sizing:border-box}
.ks-sheet *{box-sizing:border-box}
:where(.ks-sheet) button{appearance:none;-webkit-appearance:none;font:inherit;color:inherit;background:none;border:0;border-radius:0;padding:0;margin:0;text-align:left;box-shadow:none;outline:none}
:where(.ks-sheet) input{appearance:none;-webkit-appearance:none;font:inherit;color:inherit;margin:0;outline:none}
.ks-sheet.out{transform:translateY(100%);transition:transform .16s ease-in}
.ks-sheet-grab{width:36px;height:4px;border-radius:2px;background:rgba(127,127,127,.5);margin:8px auto 4px;flex:none}
.ks-sheet-title{padding:6px 20px 8px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;opacity:.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:none}
.ks-sheet-search{margin:2px 16px 8px;padding:10px 14px;border-radius:12px;border:1px solid rgba(127,127,127,.3);background:rgba(127,127,127,.1);font-size:14px;flex:none;width:calc(100% - 32px)}
.ks-sheet-list{overflow:auto;padding:0 8px 12px;-webkit-overflow-scrolling:touch}
.ks-sheet-item{display:flex;align-items:center;gap:10px;width:100%;padding:0 14px;min-height:46px;font-size:15px;border-radius:12px;background:none}
.ks-sheet-item+.ks-sheet-item{margin-top:1px}
.ks-sheet-item .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ks-sheet-item.cur{font-weight:700;color:var(--link-text-color,#4da3ff)}
.ks-sheet-item:active{background:rgba(127,127,127,.2)}
.ks-sheet-empty{padding:16px 18px;opacity:.6}
.ks-sheet.ks-light .ks-sheet-item.cur{color:#0b66d6}
@keyframes ks-up{from{transform:translateY(100%)}to{transform:none}}
@keyframes ks-fade{from{opacity:0}to{opacity:1}}
.ks-dir-h{display:flex;align-items:center;gap:6px;padding:0 10px 0 12px;height:30px;cursor:pointer;font-size:12px;font-weight:600;opacity:.92}
.ks-dir-h:active{background:rgba(127,127,127,.14)}
.ks-dir-h .chev{transition:transform .15s}
.ks-dir-h.closed .chev{transform:rotate(-90deg)}
.ks-dir-h .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ks-dir-h .ks-ib{width:26px;height:26px;opacity:.75}
.ks-dir-h .ks-badge{font-weight:600}
.ks-dir-h+.ks-row,.ks-dir-h~.ks-row{padding-left:26px}
.ks-light .g-staged .ks-badge{background:rgba(26,127,55,.14);color:#1a7f37}
.ks-light .g-changes .ks-badge{background:rgba(138,100,0,.14);color:#8a6400}
.ks-light .g-merge .ks-badge{background:rgba(198,38,46,.12);color:#c6262e}
.ks-light .ks-clean .ks-i{color:#1a7f37}
.ks-light .kd-hb.danger{color:#cf222e}
.ks-light .ks-merge{color:#a4141c}
.ks-light .ks-chip{filter:brightness(.62) saturate(1.3)}
.ks-light .kr-pane.ours .kr-pl{background:rgba(9,105,218,.12);color:#0b5cad}
.ks-light .kr-pane.theirs .kr-pl{background:rgba(26,127,55,.14);color:#1a7f37}
.ks-light .ks-commit textarea.long{border-color:#bf8700}

/* diff: per-hunk actions */
.kd-row.hunk{align-items:center}
.kd-ht{flex:1 0 auto}
.kd-ha{position:sticky;right:8px;margin-left:auto;display:flex;gap:6px;padding-left:12px}
.kd-hb{padding:1px 10px;border-radius:10px;font:600 11px/19px system-ui,sans-serif;background:rgba(127,127,127,.3);color:var(--primary-text-color,#ddd)}
.kd-hb:active{background:var(--ks-btn,#3794ff);color:var(--ks-btn-t,#fff)}
.kd-hb.danger{color:#ff8d86}

/* history: day headers + commit rail */
.ks-day{position:sticky;top:0;z-index:2;padding:6px 14px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;
  background:var(--primary-color,#1e1e24);border-bottom:1px solid rgba(127,127,127,.15);opacity:.95}
.ks-crow{position:relative}
.ks-crow::before{content:"";position:absolute;left:18px;top:0;bottom:0;width:2px;background:rgba(127,127,127,.28)}
.ks-crow:last-child::before{bottom:50%}
.ks-crow.norail::before{display:none}
.ks-crow>.ks-i{position:relative;z-index:1;flex:none;align-self:center;height:18px;background:var(--primary-color,#1e1e24);border-radius:50%}

/* blame */
.kb{display:inline-block;min-width:100%;font:12px/1.5 ui-monospace,Menlo,monospace}
.kb-row{display:flex;white-space:pre;border-left:3px solid var(--bc,transparent)}
.kb-row.first{border-top:1px solid rgba(127,127,127,.16)}
.kb-row:active{background:rgba(127,127,127,.14)}
.kb-m{flex:none;position:sticky;left:0;width:176px;padding:0 8px;overflow:hidden;text-overflow:ellipsis;font:11px/18px system-ui,sans-serif;opacity:.9;
  background:var(--primary-color,#1e1e24)}
.kb-n{flex:none;width:40px;padding-right:8px;text-align:right;opacity:.45;user-select:none}
.kb-t{flex:1;padding-right:12px}

/* conflict resolver */
.kr{padding:10px 12px 40px}
.kr-sum{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.kr-sum .t{flex:1;min-width:130px;font-weight:600}
.kr-pill{padding:6px 12px;border-radius:14px;background:var(--ks-bg2,rgba(127,127,127,.18));font-weight:600;font-size:12px}
.kr-pill:active{opacity:.7}
.kr-card{border:1px solid var(--border-color,rgba(127,127,127,.3));border-radius:10px;margin:0 0 14px;overflow:hidden}
.kr-ch{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;background:rgba(127,127,127,.1);font-size:12px}
.kr-ctx{margin:0;padding:4px 10px;font:12px/1.5 ui-monospace,monospace;opacity:.5;white-space:pre-wrap;word-break:break-word}
.kr-pane{border-top:1px solid rgba(127,127,127,.2)}
.kr-pl{padding:4px 10px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kr-pane.ours .kr-pl{background:rgba(56,139,253,.18);color:#79c0ff}
.kr-pane.theirs .kr-pl{background:rgba(46,160,67,.2);color:#7ee787}
.kr-pane pre{margin:0;padding:6px 10px;font:12px/1.5 ui-monospace,monospace;white-space:pre;overflow:auto;max-height:38vh}
.kr-pane.ours pre{background:rgba(56,139,253,.07)}
.kr-pane.theirs pre{background:rgba(46,160,67,.08)}
.kr-pane pre.empty{opacity:.55;font-style:italic}
.kr-btns{display:flex;border-top:1px solid rgba(127,127,127,.2)}
.kr-btns button{flex:1;padding:11px 4px;font-weight:600;font-size:12px;border-right:1px solid rgba(127,127,127,.2)}
.kr-btns button:last-child{border-right:0}
.kr-btns button:active{background:rgba(127,127,127,.2)}
.kr-ok{padding:20px 4px;text-align:center}
.kr-note{padding:10px 12px;border-radius:8px;background:rgba(127,127,127,.12);margin:0 0 12px}
`;


/* ================= 04 · overlays: diff, history, commit details, output, settings ================= */

let overlayCount = 0;
function openOverlay({ title, subtitle, body, actions = [] }) {
  const id = "krar-scm-overlay-" + ++overlayCount;
  const root = h("div", { class: "ks-overlay" });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    openScreens.delete(close);
    try { acode.require("actionStack").remove(id); } catch {}
    root.remove();
  };
  root.append(
    h("div", { class: "ks-ohead" },
      h("button", { class: "ks-ib", "aria-label": "Back", onclick: close }, icon("back")),
      h("div", { class: "t" }, title, subtitle ? h("small", { text: subtitle }) : null),
      actions),
    h("div", { class: "ks-obody" }, body));
  document.body.append(root);
  openScreens.add(close);
  try {   // light themes get the Light+ token palette
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(root).backgroundColor);
    if (m && (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 160) root.classList.add("ks-light");
  } catch {}
  try { acode.require("actionStack").push({ id, action: close }); } catch {}
  return { close, root };
}

function iconBtn(name, label, onclick, extraClass = "") {
  return h("button", { class: "ks-ib " + extraClass, "aria-label": label, title: label, onclick }, icon(name));
}

function onLongPress(el, fn, ms = 480) {
  let timer = null, fired = false, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener("touchstart", (ev) => {
    fired = false; const t = ev.touches[0]; sx = t.clientX; sy = t.clientY;
    timer = setTimeout(() => { fired = true; fn(); }, ms);
  }, { passive: true });
  el.addEventListener("touchmove", (ev) => {
    const t = ev.touches[0];
    if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) cancel();
  }, { passive: true });
  el.addEventListener("touchend", cancel);
  el.addEventListener("touchcancel", cancel);
  el.addEventListener("contextmenu", (ev) => { ev.preventDefault(); fn(); });
  el.addEventListener("click", (ev) => { if (fired) { ev.stopImmediatePropagation(); ev.preventDefault(); fired = false; } }, true);
}

/* ---------- colors, file icons ---------- */
const LETTER_COLORS_LIGHT = { M: "#8a6400", T: "#8a6400", A: "#1a7f37", U: "#1a7f37", R: "#1a7f37", C: "#c6262e", D: "#a03a20", "!": "#c6262e" };
const LETTER_COLORS = { M: "#E2C08D", T: "#E2C08D", A: "#73C991", U: "#73C991", R: "#73C991", C: "#FF6961", D: "#C74E39", "!": "#FF6961" };
const EXT_COLORS = {
  js: "#e5c07b", mjs: "#e5c07b", ts: "#4f9bd9", tsx: "#4f9bd9", jsx: "#61afef", json: "#cbcb41", md: "#7aa7c7", css: "#56b6c2", scss: "#d17ba6",
  html: "#e8704f", py: "#6aa0d6", java: "#d9833b", kt: "#b08bf0", c: "#7aa7d9", cpp: "#7aa7d9", h: "#9db8d9", cs: "#8fbf6a", go: "#5fc9d6",
  rs: "#d9a07a", sh: "#9ccc65", yml: "#cb7a7a", yaml: "#cb7a7a", xml: "#d9a05a", svg: "#e0b050", png: "#b58fd9", jpg: "#b58fd9", txt: "#b0b0b0",
};
function extBadge(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  const ext = m ? m[1].toLowerCase() : "";
  let bg = EXT_COLORS[ext];
  if (!bg) { let hash = 0; for (const ch of ext || name) hash = (hash * 31 + ch.charCodeAt(0)) % 360; bg = `hsl(${hash} 40% 65%)`; }
  return h("span", { class: "ks-ext", style: { background: bg }, text: (ext || "·").slice(0, 3).toUpperCase() });
}
/** Acode's own file-type icon when available, otherwise a small colored badge. */
function fileIcon(name) {
  try {
    const cls = acode.require("helpers").getIconForFile(name);
    if (cls) return h("span", { class: "icon ks-fileicon " + cls });
  } catch {}
  return extBadge(name);
}

/* ---------- diff viewer (unified / side-by-side) ---------- */
/* ---------- word-level highlighting (like VS Code's inline changes) ---------- */
const TOKEN_RE = /\s+|[A-Za-z0-9_$]+|[^\sA-Za-z0-9_$]/g;

/** Returns [oldSegs, newSegs]; each seg is {t: text, c: changed?}. */
function wordDiff(a, b) {
  const x = a.match(TOKEN_RE) || [], y = b.match(TOKEN_RE) || [];
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && x[x.length - 1 - suf] === y[y.length - 1 - suf]) suf++;
  const xm = x.slice(pre, x.length - suf), ym = y.slice(pre, y.length - suf);
  let xf = xm.map(() => true), yf = ym.map(() => true);
  if (xm.length && ym.length && xm.length * ym.length <= 160000) {
    const n = xm.length, m = ym.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      dp[i][j] = xm[i] === ym[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (xm[i] === ym[j]) { xf[i] = false; yf[j] = false; i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
  }
  const build = (toks, pre, mid, flags, suf) => {
    const segs = [];
    const push = (t, c) => { if (!t) return; const last = segs[segs.length - 1]; if (last && last.c === c) last.t += t; else segs.push({ t, c }); };
    push(toks.slice(0, pre).join(""), false);
    mid.forEach((tok, i) => push(tok, flags[i]));
    push(toks.slice(toks.length - suf).join(""), false);
    return segs;
  };
  return [build(x, pre, xm, xf, suf), build(y, pre, ym, yf, suf)];
}

/** Pairs removed/added lines inside each change block and attaches word segments. */
function annotateWords(rows) {
  for (let i = 0; i < rows.length;) {
    if (rows[i].t !== "del") { i++; continue; }
    const dels = [], adds = [];
    let j = i;
    while (j < rows.length && rows[j].t === "del") dels.push(rows[j++]);
    while (j < rows.length && rows[j].t === "add") adds.push(rows[j++]);
    for (let k = 0; k < Math.min(dels.length, adds.length); k++) {
      const [a, b] = [dels[k].text, adds[k].text];
      if (!a.trim() || !b.trim() || a.length > 600 || b.length > 600) continue;
      const [sa, sb] = wordDiff(a, b);
      // when almost nothing is shared, highlighting every word is just noise
      const changed = (segs) => segs.filter((g) => g.c).reduce((n, g) => n + g.t.length, 0);
      const ratio = Math.min(1 - changed(sa) / a.length, 1 - changed(sb) / b.length);
      if (ratio < 0.25) continue;
      dels[k].segs = sa; adds[k].segs = sb;
    }
    i = j;
  }
}

/** Text cell for a diff line: syntax tokens (hl-*) combined with changed-word marks (kd-w). */
function diffText(r) {
  const text = r.text || "";
  const cell = h("span", { class: "kd-t" });
  const toks = highlightLine(text, r.lang);
  if (!toks && !r.segs) { cell.textContent = text || " "; return cell; }
  const n = text.length;
  const cls = new Array(n).fill(null);
  if (toks) for (const [s, e, c] of toks) for (let i = s; i < e; i++) cls[i] = c;
  const chg = new Uint8Array(n);
  if (r.segs) { let p = 0; for (const g of r.segs) { if (g.c) chg.fill(1, p, p + g.t.length); p += g.t.length; } }
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && cls[j] === cls[i] && chg[j] === chg[i]) j++;
    const piece = text.slice(i, j);
    if (cls[i] || chg[i]) cell.append(h("span", { class: (cls[i] ? "hl-" + cls[i] : "") + (chg[i] ? " kd-w" : ""), text: piece }));
    else cell.append(document.createTextNode(piece));
    i = j;
  }
  if (!n) cell.textContent = " ";
  return cell;
}

function toSplitRows(rows) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    const r = rows[i];
    if (r.t === "meta" || r.t === "hunk") { out.push({ full: r }); i++; continue; }
    if (r.t === "ctx") { out.push({ l: r, r: r }); i++; continue; }
    const dels = [], adds = [];
    while (i < rows.length && (rows[i].t === "del" || rows[i].t === "add")) { (rows[i].t === "del" ? dels : adds).push(rows[i]); i++; }
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) out.push({ l: dels[k] || null, r: adds[k] || null });
  }
  return out;
}

function openDiffText({ title, subtitle, text, extraActions = [], hunkActions = null, reload = null }) {
  let rows, hasText, parts, ov = null, busyHunk = false;
  const prep = () => {
    rows = parseDiff(text);
    assignLangs(rows, title);   // syntax-highlight language per row
    annotateWords(rows);
    let hi = -1;
    for (const r of rows) if (r.t === "hunk") r.hi = ++hi;
    parts = splitPatch(text);
    hasText = rows.some((r) => ["add", "del", "ctx"].includes(r.t));
  };
  prep();
  let mode = store.get(KEY_DIFF, "unified");
  let wrap = false;
  const CHUNK = 700;
  let list = [], shown = 0, container = null, moreBtn = null;
  const host = h("div", {});
  const body = h("div", {}, host);

  async function doHunk(a, hi) {
    if (busyHunk) return;
    if (a.confirm && !(await ui.confirm(a.label, a.confirm))) return;
    const patch = hunkPatch(parts, hi);
    if (!patch) return;
    busyHunk = true;
    try {
      if (!(await a.run(patch))) return;      // the error was already shown
      text = await reload();
    } catch (e) { ui.toast("Could not refresh the diff"); return; } finally { busyHunk = false; }
    if (!/^@@/m.test(text)) { if (ov) ov.close(); ui.toast("No more changes in this file"); return; }
    prep(); build();
  }
  const metaRow = (r) => {
    const row = h("div", { class: "kd-row " + r.t }, h("span", { class: "kd-ht", text: r.text || " " }));
    if (r.t === "hunk" && hunkActions && reload && r.hi !== undefined && parts.hunks[r.hi]) {
      row.append(h("span", { class: "kd-ha" }, hunkActions.map((a) => h("button", {
        class: "kd-hb" + (a.danger ? " danger" : ""), text: a.label, onclick: (ev) => { ev.stopPropagation(); doHunk(a, r.hi); } }))));
    }
    return row;
  };
  const unifiedRow = (r) => (r.t === "hunk" || r.t === "meta") ? metaRow(r) : h("div", { class: "kd-row " + r.t },
    h("span", { class: "kd-n", text: r.o !== undefined ? String(r.o) : "" }),
    h("span", { class: "kd-n", text: r.n !== undefined ? String(r.n) : "" }),
    h("span", { class: "kd-s", text: r.t === "add" ? "+" : r.t === "del" ? "−" : " " }),
    diffText(r));
  const half = (side, kind) => !side
    ? h("div", { class: "kd-half empty" }, h("span", { class: "kd-n" }), h("span", { class: "kd-t", text: " " }))
    : h("div", { class: "kd-half " + kind }, h("span", { class: "kd-n", text: String(kind === "add" ? side.n : side.o) }), diffText(side));
  const splitRow = (r) => r.full ? metaRow(r.full) : h("div", { class: "kd-row" }, half(r.l, r.l && r.l.t === "ctx" ? "ctx" : "del"), half(r.r, r.r && r.r.t === "ctx" ? "ctx" : "add"));

  function more() {
    const frag = document.createDocumentFragment();
    list.slice(shown, shown + CHUNK).forEach((r) => frag.append(mode === "split" ? splitRow(r) : unifiedRow(r)));
    shown = Math.min(list.length, shown + CHUNK);
    container.append(frag);
    if (moreBtn) { moreBtn.remove(); moreBtn = null; }
    if (shown < list.length) {
      moreBtn = h("button", { class: "ks-more-row", text: `Show more (${list.length - shown} lines left)`, onclick: more });
      host.append(moreBtn);
    }
  }
  function build() {
    host.replaceChildren(); shown = 0; moreBtn = null;
    if (!hasText) {
      const binary = /Binary files|GIT binary patch/.test(text);
      host.append(h("div", { class: "kd-empty", text: binary ? "Binary file. No text preview." : "No textual changes (for example a mode change or an empty file)." }));
      return;
    }
    list = mode === "split" ? toSplitRows(rows) : rows;
    container = h("div", { class: "kd" + (mode === "split" ? " split" : "") + (wrap ? " wrap" : "") });
    host.append(container);
    more();
  }

  const modeBtn = h("button", { class: "ks-ib ks-tbtn", onclick: () => { mode = mode === "split" ? "unified" : "split"; store.set(KEY_DIFF, mode); modeBtn.textContent = mode === "split" ? "Unified" : "Split"; build(); } });
  modeBtn.textContent = mode === "split" ? "Unified" : "Split";
  const wrapBtn = h("button", { class: "ks-ib ks-tbtn", text: "Wrap", onclick: () => { wrap = !wrap; if (container) container.classList.toggle("wrap", wrap); } });
  build();
  ov = openOverlay({ title, subtitle, body, actions: [modeBtn, wrapBtn, ...extraActions] });
  return ov;
}

async function openDiff(repo, entry) {
  let text;
  try { text = await repo.diffFor(entry); } catch (e) { return repo.reportError("Diff", e); }
  const label = entry.group === "staged" ? "Staged changes" : entry.group === "merge" ? "Merge conflict" : entry.x === "?" ? "New file (untracked)" : "Working tree changes";
  let ov = null;
  const staged = entry.group === "staged";
  const stageBtn = h("button", { class: "ks-ib ks-tbtn", text: staged ? "Unstage" : "Stage", onclick: () => { if (ov) ov.close(); staged ? repo.unstage([entry]) : repo.stage([entry]); } });
  const extra = [stageBtn];
  if (entry.letter !== "D") extra.push(iconBtn("file", "Open file", () => openFileInEditor(repo, entry)));
  // Hunk-level actions need bridge v4 and a plain (non-renamed, non-untracked, non-conflicted) file.
  const canHunk = bridgeInfo.version >= 4 && entry.group !== "merge" && entry.x !== "?" && !entry.orig;
  const hunkActions = !canHunk ? null : staged
    ? [{ label: "Unstage", run: (pt) => repo.applyPatch(pt, { cached: true, reverse: true }) }]
    : [{ label: "Stage", run: (pt) => repo.applyPatch(pt, { cached: true }) },
       { label: "Discard", danger: true, confirm: "Discard this change? This cannot be undone.", run: (pt) => repo.applyPatch(pt, { reverse: true }) }];
  ov = openDiffText({ title: basename(entry.path), subtitle: label + (dirname(entry.path) ? " · " + dirname(entry.path) : ""), text, extraActions: extra,
    hunkActions, reload: () => repo.diffFor(entry) });
}

function openFileInEditor(repo, entry) {
  const p = `${repo.root}/${entry.path}`;
  try {
    const EF = acode.require("EditorFile") || acode.require("editorFile");
    new EF(basename(p), { uri: pathToUri(p) });
  } catch (e) { ui.toast("Could not open " + basename(p)); }
}

/* ---------- commit history ---------- */
function refChip(r) {
  const cls = r.startsWith("tag: ") ? "tag" : r.includes("/") && !r.startsWith("HEAD") ? "remote" : "";
  return h("span", { class: "ks-chip " + cls, text: r.replace("tag: ", "").replace("HEAD -> ", "● ") });
}

const LANE_W = 12, MAX_LANES = 6;
const LANE_COLORS = ["#4da3ff", "#e5b567", "#73c991", "#c586c0", "#ff8d86", "#56c8d8", "#d7ba7d", "#9cdcfe"];
/** One row's slice of the graph. `lanes` = number of columns drawn (all rows share it so the text lines up). */
function graphCell(row, lanes, withNode = true) {
  const W = lanes * LANE_W;
  const x = (i) => Math.min(i, lanes - 1) * LANE_W + LANE_W / 2;
  const colr = (i) => LANE_COLORS[i % LANE_COLORS.length];
  const ln = (x1, y1, x2, y2, i) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colr(i)}"/>`;
  let svg = "";
  for (const i of row.pass) svg += ln(x(i), 0, x(i), 100, i);
  if (withNode) {
    for (const i of row.converge) svg += ln(x(i), 0, x(row.col), 50, i);
    for (const to of row.bottom) svg += ln(x(row.col), 50, x(to), 100, to);
  }
  const cell = h("span", { class: "ks-gcell" });
  cell.innerHTML = `<svg viewBox="0 0 ${W} 100" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>`;
  if (withNode) {
    const node = h("span", { class: "ks-node" });
    node.style.left = x(row.col) - 5 + "px";
    node.style.borderColor = colr(row.col);
    cell.append(node);
  }
  return cell;
}

function openHistory(repo, { path = "" } = {}) {
  let all = false, skip = 0, loading = false, done = false, query = "", lastDay = "";
  let gs = { lanes: [] }, slots = [], laneCols = 1;
  const PAGE = 40;
  const list = h("div", {});
  const moreBtn = h("button", { class: "ks-more-row", text: "Load more", onclick: () => load(false) });
  const body = h("div", {}, list, moreBtn);
  const allBtn = path ? null : h("button", { class: "ks-ib ks-tbtn", text: "This branch", onclick: () => { all = !all; allBtn.textContent = all ? "All branches" : "This branch"; load(true); } });
  const searchBtn = iconBtn("search", "Search commits", async () => {
    const q = await ui.prompt("Search commit messages.\nUse author:name to search by author.", query, "text");
    if (q === null) return;
    query = q.trim();
    searchBtn.classList.toggle("on", !!query);
    load(true);
  });
  const useGraph = () => !path && !query;           // a filtered list has gaps, so lanes would lie

  const setCols = () => { list.style.setProperty("--gw", laneCols * LANE_W + 6 + "px"); };
  const row = (c, info) => {
    const main = h("div", { class: "ks-cmain" },
      h("div", { class: "ks-csub", text: c.subject || "(no message)" }),
      h("div", { class: "ks-cmeta" }, h("span", { class: "hash", text: c.short }), h("span", { text: c.author }), h("span", { text: relTime(c.time) }), c.refs.slice(0, 3).map(refChip)));
    if (!info) return h("div", { class: "ks-crow", onclick: () => openCommit(repo, c.hash) }, icon("git_commit"), main);
    const slot = h("span", { class: "ks-gslot" }, graphCell(info, laneCols));
    slots.push({ slot, info });
    return h("div", { class: "ks-crow graph", onclick: () => openCommit(repo, c.hash) }, slot, main);
  };

  async function load(reset) {
    if (loading) return;
    loading = true;
    if (reset) { skip = 0; done = false; lastDay = ""; gs = { lanes: [] }; slots = []; laneCols = 1; list.replaceChildren(); }
    try {
      const graph = useGraph();
      const commits = await repo.log({ skip, n: PAGE, all, path, graph, ...parseHistoryQuery(query) });
      skip += commits.length;
      done = commits.length < PAGE;
      const infos = graph ? graphRows(commits, gs) : [];
      const want = Math.min(MAX_LANES, Math.max(laneCols, ...infos.map((i) => i.width), 1));
      if (want !== laneCols) {                          // more lanes appeared: redraw the rows already on screen
        laneCols = want;
        slots.forEach((sl) => sl.slot.replaceChildren(graphCell(sl.info, laneCols)));
      }
      setCols();
      commits.forEach((c, i) => {
        if (!graph) {                                   // date headers only for the plain list: in the graph the lines must run unbroken
          const lab = dayLabel(c.time);
          if (lab !== lastDay) { lastDay = lab; list.append(h("div", { class: "ks-day", text: lab })); }
        }
        list.append(row(c, infos[i]));
      });
      if (!list.children.length) list.append(h("div", { class: "kd-empty", text: query ? "No commits match your search." : "No commits yet." }));
    } catch (e) { repo.reportError("History", e); done = true; }
    moreBtn.style.display = done ? "none" : "";
    loading = false;
  }
  openOverlay({ title: path ? basename(path) : "History", subtitle: path ? "File history · " + path : repo.name + " · " + (repo.info.branch || "HEAD"), body,
    actions: [searchBtn, ...(allBtn ? [allBtn] : [])] });
  load(true);
}

async function openCommit(repo, hash) {
  let info;
  try { info = await repo.commitInfo(hash); } catch (e) { return repo.reportError("Commit", e); }
  const date = new Date(info.time * 1000).toLocaleString();
  const detail = h("div", { class: "ks-detail" },
    h("h2", { text: info.subject || "(no message)" }),
    info.body ? h("p", { class: "body", text: info.body }) : null,
    h("div", { class: "meta" },
      h("div", { text: `${info.author} <${info.email}>` }),
      h("div", { text: `${date} · ${relTime(info.time)}` }),
      h("div", {}, "commit ", h("code", { text: info.hash })),
      info.parents.length ? h("div", {}, `parent${info.parents.length > 1 ? "s" : ""} `, h("code", { text: info.parents.map((p) => p.slice(0, 8)).join(" ") })) : null),
    info.refs.length ? h("div", { style: { marginTop: "8px", display: "flex", gap: "6px", flexWrap: "wrap" } }, info.refs.map(refChip)) : null);

  const files = h("div", {});
  files.append(h("div", { class: "ks-lbl", text: `${info.files.length} changed file${info.files.length === 1 ? "" : "s"}` }));
  files.append(h("div", { class: "ks-frow", onclick: async () => {
    try { openDiffText({ title: "All changes", subtitle: info.hash.slice(0, 8) + " · " + info.subject, text: await repo.commitDiff(info.hash) }); } catch (e) { repo.reportError("Diff", e); }
  } }, icon("file"), h("span", { class: "nm", text: "View full diff" })));
  info.files.forEach((f) => files.append(h("div", { class: "ks-frow", onclick: async () => {
    try { openDiffText({ title: basename(f.path), subtitle: (dirname(f.path) || "/") + " · " + info.hash.slice(0, 8), text: await repo.commitDiff(info.hash, f) }); } catch (e) { repo.reportError("Diff", e); }
  } },
    fileIcon(basename(f.path)),
    h("span", { class: "nm" }, h("span", { text: basename(f.path) }), dirname(f.path) ? h("span", { class: "ks-dir", style: { marginLeft: "8px" }, text: dirname(f.path) }) : null),
    h("span", { class: "ks-letter", style: { color: LETTER_COLORS[f.letter] || "inherit" }, text: f.letter }))));

  const menu = iconBtn("more", "Commit actions", () => commitActions(repo, info));
  openOverlay({ title: info.subject || info.hash.slice(0, 8), subtitle: info.hash.slice(0, 8), body: h("div", {}, detail, files), actions: [menu] });
}

async function commitActions(repo, info) {
  const c = await ui.select("Commit " + info.hash.slice(0, 8), [
    ["copy", "Copy hash"], ["checkout", "Checkout (detached HEAD)"], ["branch", "Create branch here…"], ["tag", "Create tag here…"],
    ["cherry", "Cherry-pick"], ["revert", "Revert"],
    ["soft", "Reset to here: soft (keep changes staged)"], ["mixed", "Reset to here: mixed (keep changes)"], ["hard", "Reset to here: hard (discard changes)"],
  ]);
  if (!c) return;
  if (c === "copy") return ui.toast((await copyText(info.hash)) ? "Hash copied" : "Could not copy");
  if (c === "checkout") return repo.checkoutCommit(info.hash);
  if (c === "branch") {
    const n = await ui.prompt("New branch name", "", "text", { required: true });
    return n ? repo.createBranch(n.trim().replace(/\s+/g, "-"), info.hash) : undefined;
  }
  if (c === "tag") return createTagFlow(repo, info.hash);
  if (c === "cherry") return repo.cherryPick(info.hash);
  if (c === "revert") return repo.revert(info.hash);
  const warn = c === "hard" ? "This discards ALL uncommitted changes and moves the branch. It cannot be undone." : "This moves the current branch to this commit.";
  if (await ui.confirm(`Reset (${c})`, warn)) return repo.resetTo(info.hash, c);
}

/* ---------- v3: text files through Acode's own file API (used by the resolver and .gitignore) ---------- */
async function readTextFile(abs) { return String(await acode.require("fsOperation")(pathToUri(abs)).readFile("utf8")); }
async function writeTextFile(abs, text) { await acode.require("fsOperation")(pathToUri(abs)).writeFile(text); }
function openTabFor(abs) {
  try { return (editorManager.files || []).find((f) => f.uri && uriToPath(f.uri) === abs) || null; } catch { return null; }
}
async function closeTabFor(abs) {
  const f = openTabFor(abs);
  if (!f) return true;
  if (!(await ui.confirm("File is open in a tab", `Close the tab for ${basename(abs)} so the resolved version can be written? Unsaved edits in that tab are lost.`))) return false;
  try { await f.remove(true); return true; } catch { ui.alert("Close the tab first", `Close ${basename(abs)} in the editor, then try again.`); return false; }
}

/* ---------- v3: conflict resolver ---------- */
const DELETE_KINDS = { DU: "Deleted by us", UD: "Deleted by them", DD: "Deleted by both", AU: "Added by us", UA: "Added by them" };

async function openResolver(repo, entry) {
  const abs = `${repo.root}/${entry.path}`;
  const xy = entry.x + entry.y;
  let text = null;
  if (!DELETE_KINDS[xy]) { try { text = await readTextFile(abs); } catch { text = null; } }
  const body = h("div", { class: "kr" });
  let ov = null, tabHandled = false;

  const pill = (label, fn) => h("button", { class: "kr-pill", text: label, onclick: fn });
  const finish = (fn) => { if (ov) ov.close(); fn(); };

  async function write(next) {
    if (!tabHandled) { if (!(await closeTabFor(abs))) return false; tabHandled = true; }
    try { await writeTextFile(abs, next); } catch (e) { ui.alert("Could not save the file", e.message || String(e)); return false; }
    text = next;
    return true;
  }
  async function pick(k, choice) { if (await write(resolveConflicts(text, k, choice))) draw(); }

  const lang = langOf(entry.path);
  function codeBlock(content) {
    const pre = h("pre", { class: content ? "" : "empty" });
    if (!content) { pre.textContent = "(nothing: this side removed these lines)"; return pre; }
    const lines = content.replace(/\n$/, "").split("\n");
    lines.forEach((ln, i) => { pre.append(diffText({ text: ln, lang })); if (i < lines.length - 1) pre.append(document.createTextNode("\n")); });
    return pre;
  }
  function pane(kind, label, content) {
    return h("div", { class: "kr-pane " + kind }, h("div", { class: "kr-pl", text: label }), codeBlock(content));
  }

  function card(segs, si, k, total) {
    const sg = segs[si];
    const before = segs[si - 1] && segs[si - 1].t === "text" ? splitLines(segs[si - 1].s).slice(-2).join("").replace(/\n$/, "") : "";
    const after = segs[si + 1] && segs[si + 1].t === "text" ? splitLines(segs[si + 1].s).slice(0, 2).join("").replace(/\n$/, "") : "";
    const btn = (label, choice) => h("button", { text: label, onclick: () => pick(k, choice) });
    return h("div", { class: "kr-card" },
      h("div", { class: "kr-ch" }, h("b", { text: `Conflict ${k + 1} of ${total}` }), h("span", { text: sg.base !== null ? "with common ancestor" : "" })),
      before ? h("pre", { class: "kr-ctx", text: before }) : null,
      pane("ours", "Current · " + (sg.oursLabel || "ours"), sg.ours),
      pane("theirs", "Incoming · " + (sg.theirsLabel || "theirs"), sg.theirs),
      after ? h("pre", { class: "kr-ctx", text: after }) : null,
      h("div", { class: "kr-btns" }, btn("Accept current", "ours"), btn("Accept incoming", "theirs"), btn("Accept both", "both")));
  }

  function draw() {
    body.replaceChildren();
    if (DELETE_KINDS[xy] || text === null) {
      body.append(h("div", { class: "kr-note", text: DELETE_KINDS[xy] ? `${DELETE_KINDS[xy]}. Choose what to keep.` : "Could not read this file as text (it may be binary, or Acode could not open it). Choose a whole version instead." }));
      const big = (label, alt, fn) => h("button", { class: "ks-btn" + (alt ? " alt" : ""), text: label, onclick: () => finish(fn) });
      if (DELETE_KINDS[xy]) body.append(big("Keep the file", false, () => repo.stage([entry])), big("Delete the file", true, () => repo.removeFile(entry)));
      else body.append(big("Use current (ours)", false, () => repo.resolveWith(entry, "ours")), big("Use incoming (theirs)", true, () => repo.resolveWith(entry, "theirs")));
      return;
    }
    const segs = parseConflicts(text);
    const at = [];
    segs.forEach((sg, i) => { if (sg.t === "conflict") at.push(i); });
    if (!at.length) {
      body.append(h("div", { class: "kr-ok" }, h("p", { text: "No conflict markers left in this file." }),
        h("button", { class: "ks-btn", text: "Stage file (mark as resolved)", onclick: () => finish(() => repo.stage([entry])) })));
      return;
    }
    body.append(h("div", { class: "kr-sum" },
      h("span", { class: "t", text: `${at.length} conflict${at.length === 1 ? "" : "s"} left` }),
      pill("All current", () => pick(-1, "ours")), pill("All incoming", () => pick(-1, "theirs"))));
    at.forEach((si, k) => body.append(card(segs, si, k, at.length)));
  }

  draw();
  ov = openOverlay({ title: basename(entry.path), subtitle: "Resolve conflicts" + (dirname(entry.path) ? " · " + dirname(entry.path) : ""), body,
    actions: [iconBtn("file", "Open file", () => openFileInEditor(repo, entry))] });
}

/* ---------- v3: blame ---------- */
async function openBlame(repo, path) {
  let rows;
  try { rows = await repo.blame(path); } catch (e) { return repo.reportError("Blame", e); }
  const ZERO = /^0+$/;
  const hue = (hash) => { let n = 0; for (const ch of hash.slice(0, 8)) n = (n * 31 + ch.charCodeAt(0)) % 360; return `hsl(${n} 55% 58%)`; };
  const CHUNK = 400;
  const lang = langOf(path);
  let shown = 0, moreBtn = null;
  const box = h("div", { class: "kb" });
  const host = h("div", {}, box);

  function more() {
    const frag = document.createDocumentFragment();
    for (let i = shown; i < Math.min(rows.length, shown + CHUNK); i++) {
      const r = rows[i];
      const first = i === 0 || rows[i - 1].hash !== r.hash;
      const fresh = ZERO.test(r.hash);
      const row = h("div", { class: "kb-row" + (first ? " first" : "") },
        h("span", { class: "kb-m", text: first ? (fresh ? "Uncommitted" : `${r.hash.slice(0, 7)} ${r.author} · ${relTime(r.time)}`) : "" }),
        h("span", { class: "kb-n", text: String(r.line) }),
        h("span", { class: "kb-t" }, diffText({ text: r.text, lang })));
      row.style.setProperty("--bc", fresh ? "transparent" : hue(r.hash));
      if (!fresh) row.addEventListener("click", () => openCommit(repo, r.hash));
      frag.append(row);
    }
    shown = Math.min(rows.length, shown + CHUNK);
    box.append(frag);
    if (moreBtn) { moreBtn.remove(); moreBtn = null; }
    if (shown < rows.length) { moreBtn = h("button", { class: "ks-more-row", text: `Show more (${rows.length - shown} lines left)`, onclick: more }); host.append(moreBtn); }
  }
  if (!rows.length) host.append(h("div", { class: "kd-empty", text: "Nothing to blame (empty file)." })); else more();
  openOverlay({ title: basename(path), subtitle: "Blame · tap a line to open its commit", body: host });
}

/* ---------- v3: reflog (recover lost commits) ---------- */
async function openReflog(repo) {
  let items;
  try { items = await repo.reflog(); } catch (e) { return repo.reportError("Reflog", e); }
  const body = h("div", {});
  if (!items.length) body.append(h("div", { class: "kd-empty", text: "The reflog is empty." }));
  let last = "";
  items.forEach((c) => {
    const lab = dayLabel(c.time);
    if (lab !== last) { last = lab; body.append(h("div", { class: "ks-day", text: lab })); }
    body.append(h("div", { class: "ks-crow", onclick: () => openCommit(repo, c.hash) },
      icon("git_commit"),
      h("div", { class: "ks-cmain" },
        h("div", { class: "ks-csub", text: c.subject || "(no message)" }),
        h("div", { class: "ks-cmeta" }, h("span", { class: "hash", text: c.short }), h("span", { text: c.sel }), h("span", { text: relTime(c.time) })))));
  });
  openOverlay({ title: "Reflog", subtitle: "Every place HEAD has been. Tap one to restore it.", body });
}

/* ---------- v3: tags ---------- */
async function pickRemote(repo) {
  const rs = repo.remotes || [];
  if (!rs.length) { ui.toast("This repository has no remotes"); return null; }
  return rs.length === 1 ? rs[0] : ui.select("Remote", rs);
}

async function createTagFlow(repo, ref) {
  const raw = await ui.prompt(ref ? "Tag name for this commit" : "Tag name (current commit)", "", "text", { required: true });
  if (!raw) return;
  const name = raw.trim().replace(/\s+/g, "-");
  if (!/^[A-Za-z0-9._][A-Za-z0-9._\/-]*$/.test(name)) return ui.alert("Invalid tag name", "Use letters, numbers, dots, dashes, underscores and slashes.");
  const message = ((await ui.prompt("Message (optional). Add one to make an annotated tag.", "", "text")) || "").trim();
  await repo.createTag(name, { ref, message });
}

async function openTags(repo) {
  const list = h("div", {});
  async function tagMenu(t) {
    const c = await ui.select(t.name, [["view", "View commit"], ["copy", "Copy name"], ["push", "Push to remote…"], ["del", "Delete tag"], ["delremote", "Delete on remote…"]]);
    if (!c) return;
    if (c === "view") return openCommit(repo, t.name + "^{commit}");
    if (c === "copy") return ui.toast((await copyText(t.name)) ? "Name copied" : "Could not copy");
    if (c === "push") { const r = await pickRemote(repo); if (r) { await repo.pushTag(t.name, r); } }
    else if (c === "del") { if (await ui.confirm("Delete tag", `Delete the local tag "${t.name}"?`)) await repo.deleteTag(t.name); }
    else if (c === "delremote") {
      const r = await pickRemote(repo);
      if (r && (await ui.confirm("Delete remote tag", `Delete "${t.name}" on ${r}? Others lose it on their next fetch.`))) await repo.deleteRemoteTag(t.name, r);
    }
    load();
  }
  async function load() {
    let tags;
    try { tags = await repo.tags(); } catch (e) { return repo.reportError("Tags", e); }
    list.replaceChildren();
    if (!tags.length) list.append(h("div", { class: "kd-empty", text: "No tags yet. Use + to tag the current commit." }));
    tags.forEach((t) => list.append(h("div", { class: "ks-crow norail", onclick: () => tagMenu(t) },
      icon("tag"),
      h("div", { class: "ks-cmain" },
        h("div", { class: "ks-csub", text: t.name }),
        h("div", { class: "ks-cmeta" }, h("span", { class: "hash", text: t.short }), t.annotated ? h("span", { class: "ks-chip tag", text: "annotated" }) : null,
          t.subject ? h("span", { text: t.subject }) : null, t.time ? h("span", { text: relTime(t.time) }) : null)))));
  }
  openOverlay({ title: "Tags", subtitle: repo.name, body: list, actions: [iconBtn("plus", "New tag", async () => { await createTagFlow(repo, ""); load(); })] });
  load();
}

/* ---------- v3: add an untracked file to .gitignore ---------- */
async function addToGitignore(repo, e) {
  const name = basename(e.path);
  const ext = /\.[A-Za-z0-9]+$/.exec(name);
  const dir = dirname(e.path);
  const options = { path: "/" + e.path };
  if (name !== e.path) options.name = name;
  if (ext) options.ext = "*" + ext[0];
  if (dir) options.dir = "/" + dir + "/";
  const c = await ui.select("Add to .gitignore", Object.entries(options).map(([k, v]) => [k, v]));
  if (!c) return;
  const pattern = options[c];
  if (!pattern) return;
  const giPath = `${repo.root}/.gitignore`;
  let cur = null;
  try { cur = await readTextFile(giPath); } catch { cur = null; }
  const next = addIgnoreLine(cur || "", pattern);
  if (next === null) return ui.toast(`${pattern} is already in .gitignore`);
  try {
    if (cur === null) await acode.require("fsOperation")(pathToUri(repo.root)).createFile(".gitignore", next);
    else await writeTextFile(giPath, next);
  } catch (err) { return ui.alert("Could not update .gitignore", err.message || String(err)); }
  ui.toast(`Added ${pattern} to .gitignore`);
  repo.refresh(true).then(() => repo.emit()).catch(() => {});
}

/* ---------- stash viewer ---------- */
async function openStashDiff(repo, st) {
  try { openDiffText({ title: st.ref, subtitle: st.msg, text: await repo.stashShow(st.ref) }); } catch (e) { repo.reportError("Stash", e); }
}

/* ---------- git output ---------- */
function showGitOutput() {
  const lines = outputLog.slice().reverse().map((e) => {
    const cmd = "git " + e.args.map((a) => (/\s|^$/.test(a) ? JSON.stringify(a) : a)).join(" ");
    const tail = e.code ? `\n   ✗ exit ${e.code}: ${(e.err || "").trim().slice(0, 400)}` : "";
    return `$ ${cmd}   (${e.ms} ms, exit ${e.code})${tail}`;
  });
  openOverlay({ title: "Git output", body: h("pre", { class: "ks-pre", text: lines.join("\n\n") || "No commands yet." }) });
}

/* ---------- settings ---------- */
async function openAuditLog() {
  let lines;
  try { lines = (await bridge.audit(200)).lines || []; } catch (e) { return ui.alert("Security log", e instanceof BridgeError ? bridgeMessage(e) : e.message); }
  const body = h("div", {});
  if (!lines.length) body.append(h("div", { class: "kd-empty", text: "Nothing logged yet." }));
  const label = (e) => e.ev === "run" ? `${e.cmd}${e.sub ? " " + e.sub : ""}${e.host ? " → " + e.host : ""}${e.code ? "  (exit " + e.code + ")" : ""}`
    : e.ev === "denied" ? `refused ${e.cmd}: ${String(e.why || "").replace(new RegExp("^" + e.cmd + ": "), "")}` : e.ev === "badtoken" ? `wrong token on ${e.what} (${e.n} in the last minute)`
    : e.ev === "start" ? `bridge started (v${e.v}${e.restricted ? ", restricted" : ""})` : String(e.ev);
  for (const e of lines) {
    const bad = e.ev === "denied" || e.ev === "badtoken";
    body.append(h("div", { class: "kal-row" + (bad ? " bad" : "") },
      h("div", { class: "kal-t", text: new Date(e.t).toLocaleString() }), h("div", { class: "kal-m", text: label(e) }), e.cwd ? h("div", { class: "kal-c", text: e.cwd }) : null));
  }
  openOverlay({ title: "Security log", subtitle: "Newest first · kept on your phone in ~/.minigit-audit.log", body });
}

async function bridgeSettings(onDone) {
  const deco = store.get(KEY_DECO, "1") === "1";
  const auto = store.get(KEY_AUTO, "1") === "1";
  const marks = store.get(KEY_MARKS, "0") === "1";
  const swipe = store.get(KEY_SWIPE, "1") === "1";
  const choice = await ui.select("Settings", [
    ["token", "Bridge token…"], ["port", `Bridge port… (now ${bridge.port})`], ["test", "Test bridge connection"], ["setup", "Copy setup command"], ["save", "Save gitbridge.js to a folder…"],
    ["deco", deco ? "Turn off file-tree status badges" : "Turn on file-tree status badges"],
    ["auto", auto ? "Turn off auto-refresh" : "Turn on auto-refresh"],
    ["marks", marks ? "Turn off editor change markers" : "Turn on editor change markers (experimental)"],
    ["swipe", swipe ? "Turn off swipe on rows" : "Turn on swipe on rows"],
    ["roots", "Allowed folders…"], ["audit", "Security log…"],
  ]);
  if (!choice) return;
  if (choice === "token") {
    const t = await ui.prompt("Paste the token printed by gitbridge.js", "", "text", { required: true });
    if (t) { store.set(KEY_TOKEN, t.trim()); ui.toast("Token saved"); }
  } else if (choice === "port") {
    const p = await ui.prompt("Bridge port", bridge.port, "number", { required: true });
    if (p) store.set(KEY_PORT, String(parseInt(p, 10) || 8765));
  } else if (choice === "swipe") {
    store.set(KEY_SWIPE, swipe ? "0" : "1");
    ui.toast(swipe ? "Row swipe off" : "Row swipe on: right = stage, left = discard");
  } else if (choice === "marks") {
    store.set(KEY_MARKS, marks ? "0" : "1");
    editorMarks.setEnabled(!marks);
    ui.toast(marks ? "Editor change markers off" : "Editor change markers on: green = added, blue = changed, red = removed lines");
  } else if (choice === "auto") {
    store.set(KEY_AUTO, auto ? "0" : "1");
    ui.toast(auto ? "Auto-refresh off" : "Auto-refresh on (every 15 s while the panel is open)");
  } else if (choice === "deco") {
    store.set(KEY_DECO, deco ? "0" : "1");
    treeDecorations.setEnabled(!deco);
    ui.toast(deco ? "File-tree badges off" : "File-tree badges on");
  } else if (choice === "save") {
    await saveBridge();
  } else if (choice === "setup") {
    await copySetup();
  } else if (choice === "roots") {
    try {
      const i = await bridge.info();
      ui.alert("Allowed folders", (i.restricted ? "Only these folders:\n" + (i.roots.join("\n") || "(none)")
        : "Your home folder and shared storage. Secret folders such as ~/.ssh are always blocked.\n\nTo allow only your projects, run in Termux:\nnode gitbridge.js --allow ~/projects") +
        `\n\nBridge v${i.version}\nFile SHA-256 ${String(i.sha256 || "").slice(0, 16)}…`);
    } catch (e) { ui.alert("Git bridge", bridgeMessage(e)); }
  } else if (choice === "audit") {
    await openAuditLog();
  } else {
    try {
      await bridge.verify(true);
      const i = await bridge.info();
      ui.alert("Bridge connected and verified", `The bridge proved it knows your token.\nVersion ${i.version}\n${i.restricted ? `Restricted to ${i.roots.length} folder(s)` : "Home folder + shared storage"}`);
    } catch (e) { ui.alert("Git bridge", bridgeMessage(e instanceof BridgeError ? e : new BridgeError("BRIDGE_DOWN"))); }
  }
  if (onDone) onDone();
}


/* ================= 04a · syntax highlighting for diff lines (dependency-free) =================
 * highlightLine(text, lang) → [[start, end, cls], …] (sorted, non-overlapping) or null.
 * Rendering never uses innerHTML: tokens are wrapped via textContent, so &, < and > are inert.
 * Each line is tokenised on its own (a diff has no reliable multi-line context). */

const LANG_BY_EXT = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "ts", tsx: "ts", mts: "ts", cts: "ts",
  py: "py", pyw: "py", html: "xml", htm: "xml", vue: "xml", xml: "xml", svg: "xml", xhtml: "xml",
  css: "css", scss: "css", less: "css", sass: "css", json: "json", jsonc: "json",
  sh: "sh", bash: "sh", zsh: "sh", go: "go", rs: "rs", java: "java", kt: "kt", kts: "kt",
  c: "c", h: "c", cpp: "c", cc: "c", cxx: "c", hpp: "c", hh: "c",
};
const langOf = (name) => { const m = /\.([A-Za-z0-9]+)$/.exec(name || ""); return m ? LANG_BY_EXT[m[1].toLowerCase()] || null : null; };

const WORDS = (s) => new Set(s.split(" "));
const JS_KW = "const let var function class extends new this super typeof instanceof void delete in of async await yield static get set";
const JS_CTL = "if else for while do switch case default break continue return throw try catch finally import export from";
const JS_LIT = "true false null undefined NaN Infinity";
const LANGS = {
  js: { quotes: "\"'`", types: true, kw: WORDS(JS_KW), ctl: WORDS(JS_CTL), lit: WORDS(JS_LIT), bt: WORDS("") },
  ts: { quotes: "\"'`", types: true, kw: WORDS(JS_KW + " public private protected readonly abstract interface type enum implements declare namespace as is keyof infer satisfies"), ctl: WORDS(JS_CTL), lit: WORDS(JS_LIT), bt: WORDS("string number boolean any unknown never object symbol bigint") },
  go: { quotes: "\"`", charLit: true, types: true, kw: WORDS("func var const type struct interface map chan package go defer range"), ctl: WORDS("if else for switch case default break continue return select goto import fallthrough"), lit: WORDS("true false nil iota"), bt: WORDS("string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 bool byte rune error any") },
  rs: { quotes: "\"", charLit: true, types: true, macro: true, kw: WORDS("fn let mut const static struct enum impl trait pub use mod crate self Self super where as ref move dyn unsafe async await type"), ctl: WORDS("if else match for while loop break continue return in"), lit: WORDS("true false"), bt: WORDS("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str") },
  java: { quotes: "\"", charLit: true, types: true, kw: WORDS("public private protected static final abstract class interface extends implements new this super void int long double float boolean char byte short var instanceof synchronized volatile transient native enum package record"), ctl: WORDS("if else for while do switch case default break continue return throw throws try catch finally import assert"), lit: WORDS("true false null"), bt: WORDS("") },
  kt: { quotes: "\"", charLit: true, types: true, kw: WORDS("fun val var class object interface data sealed open override private public internal protected companion init constructor this super is in as by lateinit suspend inline"), ctl: WORDS("if else when for while do break continue return throw try catch finally import package"), lit: WORDS("true false null"), bt: WORDS("") },
  c: { quotes: "\"", charLit: true, types: false, preproc: true, kw: WORDS("int char float double void long short unsigned signed const static struct union enum typedef sizeof extern volatile inline register auto class public private protected virtual template typename namespace new delete this using operator bool"), ctl: WORDS("if else for while do switch case default break continue return goto try catch throw"), lit: WORDS("true false NULL nullptr"), bt: WORDS("") },
  py: { quotes: "\"'", types: true, kw: WORDS("def class lambda None True False and or not is in global nonlocal as with pass yield async await del self cls"), ctl: WORDS("if elif else for while break continue return try except finally raise import from assert match case"), lit: WORDS(""), bt: WORDS("") },
  sh: { quotes: "\"'", types: false, kw: WORDS("function local export readonly declare unset alias source"), ctl: WORDS("if then else elif fi for while until do done case esac in return exit break continue"), lit: WORDS("true false"), bt: WORDS("") },
};

const NUM_RE = /0[xX][\da-fA-F_]+n?|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?(?:[a-zA-Z%][\w%]*)?/y;
const IDENT_RE = /[A-Za-z_$\u00A0-\uFFFF][\w$\u00A0-\uFFFF]*/y;
const CHAR_RE = /'(?:\\[^']*|[^'\\])'/y;
const DEC_RE = /@[A-Za-z_][\w.]*/y;
const MAX_HL_LINE = 1500;

function stringEnd(t, i, q) {
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === "\\") { j++; continue; }
    if (t[j] === q) return j + 1;
  }
  return t.length;
}
const sticky = (re, t, i) => { re.lastIndex = i; return re.exec(t); };
const nextNonSpace = (t, i) => { while (i < t.length && (t[i] === " " || t[i] === "\t")) i++; return t[i]; };

/* C-like languages (js, ts, go, rs, java, kt, c) */
function scanC(t, L) {
  const out = [], n = t.length;
  let i = 0, prev = "";
  if (/^\s*(\*\s|\*$|\*\/)/.test(t)) return [[0, n, "com"]]; // " * doc comment" continuation line
  if (L.preproc) {
    const m = /^(\s*)(#\s*\w+)(\s*)(<[^>\n]*>)?/.exec(t);
    if (m) {
      out.push([m[1].length, m[1].length + m[2].length, "ctl"]);
      i = m[1].length + m[2].length + m[3].length;
      if (m[4]) { out.push([i, i + m[4].length, "str"]); i += m[4].length; }
    }
  }
  while (i < n) {
    const ch = t[i];
    if (ch === "/" && t[i + 1] === "/") { out.push([i, n, "com"]); break; }
    if (ch === "/" && t[i + 1] === "*") { const e = t.indexOf("*/", i + 2); const end = e < 0 ? n : e + 2; out.push([i, end, "com"]); i = end; continue; }
    if (L.quotes.includes(ch)) { const e = stringEnd(t, i, ch); out.push([i, e, "str"]); i = e; continue; }
    if (L.charLit && ch === "'") { const m = sticky(CHAR_RE, t, i); if (m) { out.push([i, i + m[0].length, "str"]); i += m[0].length; continue; } }
    if ((ch >= "0" && ch <= "9") || (ch === "." && t[i + 1] >= "0" && t[i + 1] <= "9")) {
      const m = sticky(NUM_RE, t, i); if (m && m[0]) { out.push([i, i + m[0].length, "num"]); i += m[0].length; continue; }
    }
    if (ch === "@" && (L.types || L.quotes === "\"")) { const m = sticky(DEC_RE, t, i); if (m) { out.push([i, i + m[0].length, "fn"]); i += m[0].length; continue; } }
    const m = sticky(IDENT_RE, t, i);
    if (m) {
      const w = m[0], e = i + w.length;
      let cls = null;
      if (L.ctl.has(w)) cls = "ctl";
      else if (L.kw.has(w) || L.lit.has(w)) cls = "kw";
      else if (L.bt.has(w)) cls = "type";
      else if ((L.macro && prev === "fn") || nextNonSpace(t, e) === "(" || (L.macro && t[e] === "!")) cls = "fn";
      else if (L.types && /^[A-Z]/.test(w)) cls = "type";
      if (cls) out.push([i, e, cls]);
      prev = w; i = e; continue;
    }
    i++;
  }
  return out;
}

function scanPy(t, L) {
  const out = [], n = t.length;
  let i = 0, prev = "";
  const dec = /^(\s*)(@[A-Za-z_][\w.]*)/.exec(t);
  if (dec) { out.push([dec[1].length, dec[1].length + dec[2].length, "fn"]); i = dec[0].length; }
  while (i < n) {
    const ch = t[i];
    if (ch === "#") { out.push([i, n, "com"]); break; }
    if (ch === '"' || ch === "'") {
      const tri = ch.repeat(3);
      if (t.startsWith(tri, i)) { const e = t.indexOf(tri, i + 3); const end = e < 0 ? n : e + 3; out.push([i, end, "str"]); i = end; continue; }
      const e = stringEnd(t, i, ch); out.push([i, e, "str"]); i = e; continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && t[i + 1] >= "0" && t[i + 1] <= "9")) {
      const m = sticky(NUM_RE, t, i); if (m && m[0]) { out.push([i, i + m[0].length, "num"]); i += m[0].length; continue; }
    }
    const m = sticky(IDENT_RE, t, i);
    if (m) {
      const w = m[0], e = i + w.length;
      if (w.length <= 2 && /^[rRbBuUfF]{1,2}$/.test(w) && (t[e] === '"' || t[e] === "'")) {   // f"…", r'…', rb"…"
        const q = t[e];
        const tri = q.repeat(3);
        let end;
        if (t.startsWith(tri, e)) { const x = t.indexOf(tri, e + 3); end = x < 0 ? n : x + 3; } else end = stringEnd(t, e, q);
        out.push([i, end, "str"]); i = end; continue;
      }
      let cls = null;
      if (L.ctl.has(w)) cls = "ctl"; else if (L.kw.has(w)) cls = "kw";
      else if (prev === "def") cls = "fn"; else if (prev === "class") cls = "type";
      else if (nextNonSpace(t, e) === "(") cls = /^[A-Z]/.test(w) ? "type" : "fn";
      else if (/^[A-Z]/.test(w)) cls = "type";
      if (cls) out.push([i, e, cls]);
      prev = w; i = e; continue;
    }
    i++;
  }
  return out;
}

function scanSh(t, L) {
  const out = [], n = t.length;
  let i = 0;
  while (i < n) {
    const ch = t[i];
    if (ch === "#" && (i === 0 || /[\s;]/.test(t[i - 1]))) { out.push([i, n, "com"]); break; }
    if (ch === "'") { const e = t.indexOf("'", i + 1); const end = e < 0 ? n : e + 1; out.push([i, end, "str"]); i = end; continue; }
    if (ch === '"') { const e = stringEnd(t, i, '"'); out.push([i, e, "str"]); i = e; continue; }
    if (ch === "$") {
      const m = /\$(?:\{[^}]*\}|[A-Za-z_]\w*|[0-9@#?*!$-])/y; m.lastIndex = i;
      const r = m.exec(t); if (r) { out.push([i, i + r[0].length, "var"]); i += r[0].length; continue; }
    }
    if (ch === "-" && (i === 0 || /\s/.test(t[i - 1]))) {
      const m = /--?[A-Za-z][\w-]*/y; m.lastIndex = i; const r = m.exec(t);
      if (r) { out.push([i, i + r[0].length, "prop"]); i += r[0].length; continue; }
    }
    if (ch >= "0" && ch <= "9" && (i === 0 || /[\s=]/.test(t[i - 1]))) {
      const m = sticky(NUM_RE, t, i); if (m && m[0] && !/[a-zA-Z]/.test(m[0])) { out.push([i, i + m[0].length, "num"]); i += m[0].length; continue; }
    }
    const m = sticky(IDENT_RE, t, i);
    if (m) {
      const w = m[0], e = i + w.length;
      if (L.ctl.has(w)) out.push([i, e, "ctl"]); else if (L.kw.has(w) || L.lit.has(w)) out.push([i, e, "kw"]);
      i = e; continue;
    }
    i++;
  }
  return out;
}

function scanJson(t) {
  const out = [], n = t.length;
  let i = 0;
  while (i < n) {
    const ch = t[i];
    if (ch === '"') {
      const e = stringEnd(t, i, '"');
      out.push([i, e, nextNonSpace(t, e) === ":" ? "prop" : "str"]); i = e; continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const m = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y; m.lastIndex = i; const r = m.exec(t);
      if (r && r[0]) { out.push([i, i + r[0].length, "num"]); i += r[0].length; continue; }
    }
    const m = /true|false|null/y; m.lastIndex = i; const r = m.exec(t);
    if (r && !/[\w]/.test(t[i + r[0].length] || "")) { out.push([i, i + r[0].length, "kw"]); i += r[0].length; continue; }
    i++;
  }
  return out;
}

function scanCss(t) {
  const out = [], n = t.length;
  const trimmed = t.trim();
  let mode = "value", start = 0;
  const opensBlock = /\{\s*(\/\*.*\*\/)?\s*$/.test(t);
  const listItem = /,\s*$/.test(t) && !/:/.test(t);
  const inlineRule = /^[^{}@]*\{.*\}\s*$/.test(t);
  if (/^@/.test(trimmed)) mode = "at";
  else if (inlineRule) mode = "inline";                       // .a { color: red; }
  else if ((opensBlock && !/;/.test(t.slice(0, t.indexOf("{")))) || listItem) mode = "selector";
  const prop = mode === "value" ? /^(\s*)(--[\w-]+|[-\w]+)\s*:(?!:)/.exec(t) : null;
  let i = 0;
  if (prop) { out.push([prop[1].length, prop[1].length + prop[2].length, prop[2].startsWith("--") ? "var" : "prop"]); i = prop[0].length; }
  if (mode === "selector" || mode === "inline") {
    const brace = t.indexOf("{");
    const selEnd = brace < 0 ? n : brace;
    const lead = t.length - t.trimStart().length;
    const trimEnd = t.slice(0, selEnd).trimEnd().length;
    if (trimEnd > lead) out.push([lead, trimEnd, "sel"]);
    i = selEnd;
    if (mode === "inline") mode = "value";
  }
  start = i;
  for (i = start; i < n;) {
    const ch = t[i];
    if (ch === "/" && t[i + 1] === "*") { const e = t.indexOf("*/", i + 2); const end = e < 0 ? n : e + 2; out.push([i, end, "com"]); i = end; continue; }
    if (ch === "/" && t[i + 1] === "/" && (i === 0 || /\s/.test(t[i - 1]))) { out.push([i, n, "com"]); break; }
    if (ch === '"' || ch === "'") { const e = stringEnd(t, i, ch); out.push([i, e, "str"]); i = e; continue; }
    if (ch === "@") { const m = /@[\w-]+/y; m.lastIndex = i; const r = m.exec(t); if (r) { out.push([i, i + r[0].length, "ctl"]); i += r[0].length; continue; } }
    if (ch === "$" || (ch === "-" && t[i + 1] === "-")) { const m = /(?:\$|--)[\w-]+/y; m.lastIndex = i; const r = m.exec(t); if (r) { out.push([i, i + r[0].length, "var"]); i += r[0].length; continue; } }
    if (ch === "#") { const m = /#[0-9a-fA-F]{3,8}\b/y; m.lastIndex = i; const r = m.exec(t); if (r) { out.push([i, i + r[0].length, "num"]); i += r[0].length; continue; } }
    if (ch === "!") { const m = /!\s*important/y; m.lastIndex = i; const r = m.exec(t); if (r) { out.push([i, i + r[0].length, "kw"]); i += r[0].length; continue; } }
    if ((ch >= "0" && ch <= "9") || ((ch === "." || ch === "-") && t[i + 1] >= "0" && t[i + 1] <= "9")) {
      const m = /-?(?:\d+\.?\d*|\.\d+)[a-zA-Z%]*/y; m.lastIndex = i; const r = m.exec(t); if (r && r[0]) { out.push([i, i + r[0].length, "num"]); i += r[0].length; continue; }
    }
    const m = /[A-Za-z_-][\w-]*/y; m.lastIndex = i; const r = m.exec(t);
    if (r) {
      const e = i + r[0].length;
      const before = t.slice(0, i).trimEnd().slice(-1);
      if (t[e] === "(") out.push([i, e, "fn"]);
      else if (mode === "value" && (before === ";" || before === "{") && nextNonSpace(t, e) === ":") out.push([i, e, "prop"]);   // `a: 1; b: 2` on one line
      else if (mode !== "selector") out.push([i, e, "val"]);
      i = e; continue;
    }
    i++;
  }
  return out.sort((a, b) => a[0] - b[0]);
}

function scanMarkup(t) {
  const out = [], n = t.length;
  let i = 0;
  let inTag = !t.includes("<") && /^\s*(?:[\w:@.-]+\s*=\s*["']|\/?>)/.test(t);
  while (i < n) {
    const ch = t[i];
    if (t.startsWith("<!--", i)) { const e = t.indexOf("-->", i + 4); const end = e < 0 ? n : e + 3; out.push([i, end, "com"]); i = end; continue; }
    if (!inTag) {
      if (ch === "<") {
        if (t[i + 1] === "!" || t[i + 1] === "?") { const e = t.indexOf(">", i); const end = e < 0 ? n : e + 1; out.push([i, end, "kw"]); i = end; continue; }
        const m = /<\/?/y; m.lastIndex = i; const r = m.exec(t);
        const nm = /[A-Za-z][\w:.-]*/y; nm.lastIndex = i + r[0].length; const q = nm.exec(t);
        if (q) { out.push([i, i + r[0].length, "punc"], [nm.lastIndex - q[0].length, nm.lastIndex, "tag"]); i = nm.lastIndex; inTag = true; continue; }
      }
      i++; continue;
    }
    if (ch === ">" || (ch === "/" && t[i + 1] === ">")) { const len = ch === ">" ? 1 : 2; out.push([i, i + len, "punc"]); i += len; inTag = false; continue; }
    if (ch === '"' || ch === "'") { const e = stringEnd(t, i, ch); out.push([i, e, "str"]); i = e; continue; }
    if (ch === "=") { out.push([i, i + 1, "punc"]); i++; continue; }
    const m = /[A-Za-z_:@.][\w:.-]*/y; m.lastIndex = i; const r = m.exec(t);
    if (r) { out.push([i, i + r[0].length, "attr"]); i += r[0].length; continue; }
    i++;
  }
  return out;
}

const HL_CACHE_MAX = 4000;
const hlCache = new Map();
function highlightLine(text, lang) {
  if (!lang || !text || text.length > MAX_HL_LINE) return null;
  const key = lang + "\0" + text;
  if (hlCache.has(key)) return hlCache.get(key);
  let toks = null;
  try {
    if (lang === "py") toks = scanPy(text, LANGS.py);
    else if (lang === "sh") toks = scanSh(text, LANGS.sh);
    else if (lang === "json") toks = scanJson(text);
    else if (lang === "css") toks = scanCss(text);
    else if (lang === "xml") toks = scanMarkup(text);
    else if (LANGS[lang]) toks = scanC(text, LANGS[lang]);
    if (toks) {
      toks = toks.filter((x) => x[0] < x[1] && x[1] <= text.length).sort((a, b) => a[0] - b[0]);
      let end = 0;                       // drop anything that overlaps an earlier token
      toks = toks.filter((x) => (x[0] >= end ? ((end = x[1]), true) : false));
    }
  } catch (e) { toks = null; }
  if (hlCache.size > HL_CACHE_MAX) hlCache.clear();
  hlCache.set(key, toks);
  return toks;
}

/** Gives every diff row the language of the file it belongs to (title extension first, then `diff --git` headers). */
function assignLangs(rows, titleName) {
  let lang = langOf(titleName);
  for (const r of rows) {
    if (r.t === "meta") {
      const m = /^diff --git .* b\/(.+)$/.exec(r.text) || /^diff --(?:cc|combined) (.+)$/.exec(r.text);
      if (m) lang = langOf(m[1]);
    }
    r.lang = lang;
  }
}


/* ================= 05 · the source-control panel ================= */

function buildPanel(container) {
  const state = { repos: [], repo: null, notRepo: null, blocked: [], folders: [], error: null, loading: true, closed: {}, expanded: {}, bridgeOld: false, reposTouched: false, view: store.get(KEY_VIEW, "auto"), renderedRev: -1 };
  const messages = new Map(); // repo root → unsent commit message
  const offs = [];
  const bound = new Set();

  const root = h("div", { class: "krar-scm" });
  const scroll = h("div", { class: "ks-scroll" });
  root.append(h("div", { class: "ks-head" }, h("span", { class: "ks-title", text: "Source Control" })), scroll);
  container.append(root);

  /* persistent commit box (typing and focus survive re-renders) */
  const msgEl = h("textarea", { rows: "1", placeholder: "Message", "aria-label": "Commit message" });
  const commitMain = h("button", { class: "main", onclick: () => doCommit("commit") }, icon("check"), h("span", { text: "Commit" }));
  const commitMore = h("button", { class: "more", "aria-label": "More commit actions", onclick: () => commitMenu() }, icon("chevron"));
  const commitBtn = h("div", { class: "ks-cbtn" }, commitMain, commitMore);
  const commitBox = h("div", { class: "ks-commit" }, msgEl, commitBtn);
  msgEl.addEventListener("input", () => {
    msgEl.style.height = "auto"; msgEl.style.height = Math.min(150, msgEl.scrollHeight) + "px";
    if (state.repo) messages.set(state.repo.root, msgEl.value);
    msgEl.classList.toggle("long", msgEl.value.split("\n")[0].length > 72);
  });

  /* ---------- actions ---------- */
  async function doCommit(mode) {
    const repo = state.repo; if (!repo || repo.busy) return;
    const msg = msgEl.value.trim();
    const g = repo.groups;
    if (!msg && mode !== "amend" && !repo.merging) { ui.toast("Write a commit message first"); msgEl.focus(); return; }
    let all = false;
    if (!g.staged.length && !repo.merging && mode !== "amend") {
      if (!g.changes.length) return ui.toast("Nothing to commit");
      if (!(await ui.confirm("No staged changes", "Stage all changes and commit?"))) return;
      all = true;
    }
    repo.lastCommitOk = false;
    await repo.commit(msg, { amend: mode === "amend", all });
    if (!repo.lastCommitOk) return;
    msgEl.value = ""; msgEl.style.height = ""; messages.delete(repo.root);
    ui.toast(mode === "amend" ? "Amended last commit" : "Committed");
    if (mode === "push") await repo.push();
  }

  async function commitMenu() {
    const c = await ui.select("Commit", [["commit", "Commit"], ["push", "Commit & Push"], ["amend", "Commit (Amend)"]]);
    if (c) doCommit(c);
  }

  function useRepo(repo) {
    if (state.repo !== repo) { state.repo = repo; store.set(KEY_ACTIVE, repo.root); render(); repo.refresh(true).then(render).catch(() => {}); }
  }

  /* --- branches --- */
  async function branchMenu(repo) {
    let refs;
    try { refs = await repo.branches(); } catch (e) { return repo.reportError("Branches", e); }
    const items = [["__new", "＋ Create new branch…"], ["__from", "＋ Create new branch from…"]];
    refs.local.forEach((b) => items.push(["L:" + b.name, `${b.current ? "✓ " : "   "}${b.name}${b.upstream ? "  →  " + b.upstream : ""}`]));
    refs.remote.forEach((b) => items.push(["R:" + b.name, `☁ ${b.name}`]));
    const pick = await ui.select("Checkout to…", items);
    if (!pick) return;
    if (pick === "__new") return newBranch(repo, null);
    if (pick === "__from") {
      const from = await ui.select("Create branch from…", [...refs.local.map((b) => [b.name, b.name]), ...refs.remote.map((b) => [b.name, "☁ " + b.name])]);
      return from ? newBranch(repo, from) : undefined;
    }
    const isRemote = pick.startsWith("R:"); const name = pick.slice(2);
    if (!isRemote && repo.info.branch === name) return;
    await repo.checkout(name, isRemote);
  }

  async function newBranch(repo, from) {
    const name = await ui.prompt(from ? `New branch name (from ${from})` : "New branch name", "", "text", { required: true });
    if (name && name.trim()) await repo.createBranch(name.trim().replace(/\s+/g, "-"), from);
  }

  async function pickBranchFor(repo, title, { includeRemote = false, skipCurrent = true } = {}) {
    const refs = await repo.branches();
    const items = refs.local.filter((b) => !(skipCurrent && b.current)).map((b) => [b.name, b.name]);
    if (includeRemote) refs.remote.forEach((b) => items.push([b.name, "☁ " + b.name]));
    if (!items.length) { ui.toast("No other branches"); return null; }
    return ui.select(title, items);
  }

  async function branchSubmenu(repo) {
    const items = [["checkout", "Checkout to…"], ["new", "Create branch…"], ["rename", "Rename current branch…"], ["delete", "Delete branch…"], ["merge", "Merge branch into current…"]];
    if (repo.op) items.push(["abort", `Abort ${repo.op}`]);
    const c = await ui.select("Branch", items);
    if (c === "checkout") return branchMenu(repo);
    if (c === "new") return newBranch(repo, null);
    if (c === "rename") { const n = await ui.prompt("New name for " + repo.info.branch, repo.info.branch, "text", { required: true }); return n && n.trim() !== repo.info.branch ? repo.renameBranch(repo.info.branch, n.trim().replace(/\s+/g, "-")) : undefined; }
    if (c === "delete") { const b = await pickBranchFor(repo, "Delete which branch?"); return b ? repo.deleteBranch(b) : undefined; }
    if (c === "merge") { const b = await pickBranchFor(repo, "Merge into " + repo.info.branch, { includeRemote: true }); return b ? repo.merge(b) : undefined; }
    if (c === "abort" && (await ui.confirm("Abort " + repo.op, `Discard the ${repo.op} in progress?`))) return repo.abortOperation();
  }

  /* --- stash --- */
  async function stashMenu(repo) {
    let list = [];
    try { list = await repo.stashList(); } catch (e) { return repo.reportError("Stash", e); }
    const items = [["push", "Stash changes"], ["pushu", "Stash changes (include untracked)"], ["pushm", "Stash with a message…"]];
    if (list.length) {
      items.push(["pop", `Pop latest (${list[0].ref})`]);
      list.forEach((s, i) => items.push(["s:" + i, `${s.ref}: ${s.msg} · ${s.when}`]));
    }
    const c = await ui.select("Stash", items);
    if (!c) return;
    const hasChanges = repo.groups.staged.length + repo.groups.changes.length + repo.groups.merge.length > 0;
    if (c.startsWith("push") && !hasChanges) return ui.toast("No local changes to stash");
    if (c === "push") return repo.stashPush();
    if (c === "pushu") return repo.stashPush({ untracked: true });
    if (c === "pushm") { const m = await ui.prompt("Stash message", "", "text"); return m === null ? undefined : repo.stashPush({ untracked: true, message: m.trim() }); }
    if (c === "pop") return repo.stashPop(list[0].ref);
    const st = list[parseInt(c.slice(2), 10)];
    const act = await ui.select(st.ref, [["view", "View changes"], ["apply", "Apply (keep stash)"], ["pop", "Pop (apply and remove)"], ["drop", "Drop"]]);
    if (act === "view") return openStashDiff(repo, st);
    if (act === "apply") return repo.stashApply(st.ref);
    if (act === "pop") return repo.stashPop(st.ref);
    if (act === "drop" && (await ui.confirm("Drop stash", `Delete ${st.ref} (${st.msg})? This cannot be undone.`))) return repo.stashDrop(st.ref);
  }

  /* --- remotes --- */
  async function remotesMenu(repo) {
    let list;
    try { list = await repo.remotesDetail(); } catch (e) { return repo.reportError("Remotes", e); }
    const items = list.map((r) => ["r:" + r.name, `${r.name}   ${r.fetch}`]);
    items.push(["add", "＋ Add remote…"]);
    const c = await ui.select("Remotes", items);
    if (!c) return;
    if (c === "add") {
      const name = await ui.prompt("Remote name", list.length ? "" : "origin", "text", { required: true });
      if (!name) return;
      const url = await ui.prompt("Remote URL", "", "text", { required: true });
      return url ? repo.addRemote(name.trim(), url.trim()) : undefined;
    }
    const r = list.find((x) => "r:" + x.name === c);
    const act = await ui.select(`${r.name}  ${r.fetch}`, [["fetch", "Fetch"], ["push", "Push current branch here"], ["url", "Change URL…"], ["rename", "Rename…"], ["copy", "Copy URL"], ["remove", "Remove remote"]]);
    if (act === "fetch") return repo.fetchRemote(r.name);
    if (act === "push") return repo.pushTo(r.name);
    if (act === "url") { const u = await ui.prompt("New URL for " + r.name, r.fetch, "text", { required: true }); return u ? repo.setRemoteUrl(r.name, u.trim()) : undefined; }
    if (act === "rename") { const n = await ui.prompt("New name for " + r.name, r.name, "text", { required: true }); return n && n.trim() !== r.name ? repo.renameRemote(r.name, n.trim()) : undefined; }
    if (act === "copy") return ui.toast((await copyText(r.fetch)) ? "URL copied" : "Could not copy");
    if (act === "remove" && (await ui.confirm("Remove remote", `Remove "${r.name}"?`))) return repo.removeRemote(r.name);
  }

  /* --- clone --- */
  async function cloneFlow() {
    const url = await ui.prompt("Repository URL (https:// or ssh)", "", "text", { required: true });
    if (!url) return;
    let hl;
    try { hl = await bridge.info(); } catch (e) { return ui.alert("Git bridge", bridgeMessage(e)); }
    const seen = new Set();
    const parents = [...addedFolders().map((f) => [f.path, f.title || basename(f.path)]), hl.home ? [hl.home, "Termux home"] : null]
      .filter((p) => p && !seen.has(p[0]) && seen.add(p[0]));
    const parent = parents.length === 1 ? parents[0][0] : await ui.select("Clone into…", parents.map((p) => [p[0], `${p[1]}  (${p[0]})`]));
    if (!parent) return;
    const guess = url.trim().replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).pop();
    const name = await ui.prompt("Folder name", guess, "text", { required: true });
    if (!name) return;
    root.classList.add("busy"); ui.toast("Cloning…");
    try {
      await new Repo(parent).exec(["clone", url.trim(), name.trim()]);
    } catch (e) {
      root.classList.remove("busy");
      return e instanceof GitError ? ui.alert("Clone failed", e.message.slice(0, 1500)) : ui.alert("Clone failed", bridgeMessage(e));
    }
    root.classList.remove("busy");
    ui.toast("Cloned into " + name.trim());
    if (await ui.confirm("Open repository", "Open the cloned folder in Acode?")) {
      try { acode.require("openFolder")("file://" + parent + "/" + name.trim(), { name: name.trim() }); } catch { ui.toast("Add the folder from the file browser"); }
    }
    load();
  }

  /* --- menus --- */
  async function repoMenu(repo) {
    const items = [["refresh", "Refresh"]];
    const tree = repo && (state.view === "tree" || (state.view === "auto" && repo.groups.changes.length > 150));
    if (repo) items.push(["view", tree ? "Show changes as a list" : "Show changes as a folder tree"]);
    if (repo) {
      items.push(["pull", "Pull"], ["push", "Push"], ["fetch", "Fetch"], ["sync", "Sync (pull, then push)"],
        ["branch", "Branch…"], ["stash", "Stash…"], ["remotes", "Remotes…"], ["history", "View history"], ["tags", "Tags…"], ["reflog", "Reflog (recover lost commits)"], ["undo", "Undo last commit…"], ["identity", "Set name and email…"]);
    }
    items.push(["clone", "Clone repository…"], ["settings", "Settings…"], ["output", "Show Git output"]);
    const c = await ui.select(repo ? repo.name : "Git", items);
    if (!c) return;
    try {
      switch (c) {
        case "refresh": return load();
        case "view": state.view = tree ? "list" : "tree"; store.set(KEY_VIEW, state.view); return render();
        case "pull": return repo.pull();
        case "push": return repo.push();
        case "fetch": return repo.fetch();
        case "sync": return repo.sync();
        case "branch": return branchSubmenu(repo);
        case "stash": return stashMenu(repo);
        case "remotes": return remotesMenu(repo);
        case "history": return openHistory(repo);
        case "tags": return openTags(repo);
        case "reflog": return openReflog(repo);
        case "undo": return undoFlow(repo);
        case "identity": return repo.setIdentity();
        case "clone": return cloneFlow();
        case "settings": return bridgeSettings(load);
        case "output": return showGitOutput();
      }
    } catch (e) { repo ? repo.reportError("Git", e) : ui.alert("Git", e.message); }
  }

  async function fileMenu(repo, e) {
    const merge = e.group === "merge";
    const delKind = !!DELETE_KINDS[e.x + e.y];
    const items = [];
    if (merge) items.push(["resolve", "Resolve conflicts…"]);
    items.push(["diff", "Open changes"]);
    if (e.letter !== "D") items.push(["file", "Open file"]);
    if (merge) {
      if (delKind) items.push(["keep", "Keep the file (mark as resolved)"], ["remove", "Delete the file"]);
      else items.push(["ours", "Take current version (ours)"], ["theirs", "Take incoming version (theirs)"], ["stage", "Mark as resolved (stage as is)"]);
    } else if (e.group === "staged") items.push(["unstage", "Unstage changes"]);
    else items.push(["stage", "Stage changes"]);
    if (e.group === "changes") items.push(["discard", e.x === "?" ? "Delete untracked file" : "Discard changes"]);
    if (e.x === "?") items.push(["ignore", "Add to .gitignore…"]);
    if (e.x !== "?" && !merge && e.letter !== "D" && e.letter !== "A") items.push(["blame", "Blame"]);
    if (e.x !== "?") items.push(["history", "File history"]);
    const c = await ui.select(e.path, items);
    if (c === "resolve") openResolver(repo, e);
    else if (c === "diff") openDiff(repo, e);
    else if (c === "file") openFileInEditor(repo, e);
    else if (c === "stage" || c === "keep") doStage(repo, [e]);
    else if (c === "remove") { if (await ui.confirm("Delete the file", `Resolve by deleting "${e.path}"?`)) repo.removeFile(e); }
    else if (c === "ours" || c === "theirs") {
      if (await ui.confirm("Replace the whole file", `Take the ${c === "ours" ? "current" : "incoming"} version of "${e.path}" and discard the other side's changes in this file?`)) repo.resolveWith(e, c);
    }
    else if (c === "unstage") doUnstage(repo, [e]);
    else if (c === "ignore") addToGitignore(repo, e);
    else if (c === "blame") openBlame(repo, e.path);
    else if (c === "history") openHistory(repo, { path: e.path });
    else if (c === "discard" && (await ui.confirm(e.x === "?" ? "Delete file" : "Discard changes", `${e.x === "?" ? "Delete" : "Discard changes in"} "${e.path}"? This cannot be undone.`))) repo.discard([e]);
  }

  async function undoFlow(repo) {
    const last = await repo.lastCommit().catch(() => null);
    if (!last) return ui.toast("There are no commits to undo");
    const pushed = repo.info.upstream && !repo.info.gone && !repo.info.ahead;
    const warn = `Undo "${last.subject}" (${last.short})?\nThe commit is taken off the branch and its changes become staged again.` +
      (pushed ? "\n\nThis commit looks like it is already on the remote. Undoing it means you will have to force-push to match." : "");
    if (await ui.confirm("Undo last commit", warn)) repo.undoLastCommit();
  }

  function blameActive() {
    const af = window.editorManager && editorManager.activeFile && uriToPath(editorManager.activeFile.uri);
    if (!af) return ui.toast("Open a file first");
    const repo = state.repos.find((r) => af.startsWith(r.root + "/"));
    if (!repo) return ui.toast("This file is not inside an open repository");
    return openBlame(repo, af.slice(repo.root.length + 1));
  }

  /* ---------- rendering ---------- */
  const welcome = (children) => h("div", { class: "ks-welcome" }, children);

  function renderWelcome() {
    const err = state.error;
    if (state.loading && !err) return welcome(h("p", { text: "Loading…" }));
    if (err instanceof BridgeError) {
      return welcome([
        h("p", {}, h("b", { text: "Git bridge unavailable" })),
        h("p", { text: bridgeMessage(err) }),
        h("p", { text: err.code === "BRIDGE_OLD" ? "To update: stop the old bridge (Ctrl+C), then paste the setup command into Termux." : "First time? Save gitbridge.js into a folder (your Termux home is best), then run it in Termux. Or copy one setup command." }),
        h("button", { class: "ks-btn", text: "Save gitbridge.js to a folder", onclick: saveBridge }),
        h("button", { class: "ks-btn alt", text: "Copy setup command", onclick: copySetup }),
        h("button", { class: "ks-btn alt", text: "Copy install command (git + node)", onclick: () => copyCommand(INSTALL_COMMAND, "Copied. Paste it into Termux.") }),
        h("p", {}, "Already set up? Start it in Termux:", h("br"), h("code", { text: "node ~/gitbridge.js" })),
        h("button", { class: "ks-btn alt", text: "Set token", onclick: () => bridgeSettings(load) }),
        h("button", { class: "ks-btn alt", text: "Try again", onclick: () => load() }),
      ]);
    }
    if (err) return welcome([h("p", { text: err.message }), h("button", { class: "ks-btn alt", text: "Try again", onclick: () => load() })]);
    const clone = h("button", { class: "ks-btn alt", text: "Clone Repository", onclick: cloneFlow });
    if (!state.folders.length) return welcome([h("p", { text: "Open a folder from Termux (Add folder) to see its source control." }), clone]);
    if (!state.repos.length && state.blocked.length) {
      const f = state.blocked[0];
      const cmd = `node gitbridge.js --allow "${f.path}"`;
      return welcome([
        h("p", {}, h("b", { text: basename(f.path) }), " is not in the bridge's allowed folders."),
        h("p", { text: "The bridge only works inside folders you allowed. In Termux run:" }),
        h("p", {}, h("code", { text: cmd })),
        h("p", { text: "then restart the bridge and tap Try again." }),
        h("button", { class: "ks-btn", text: "Copy command", onclick: async () => ui.toast((await copyText(cmd)) ? "Copied" : "Could not copy") }),
        h("button", { class: "ks-btn alt", text: "Try again", onclick: () => load() }),
      ]);
    }
    if (!state.repos.length && state.notRepo) {
      return welcome([
        h("p", {}, h("b", { text: basename(state.notRepo.path) }), " is not a Git repository."),
        h("button", { class: "ks-btn", text: "Initialize Repository", onclick: initRepo }), clone,
      ]);
    }
    return welcome([h("p", { text: "No repositories found in the open folders." }), clone]);
  }

  async function initRepo() {
    const f = state.notRepo; if (!f) return;
    try {
      const r = await bridge.run(f.path, ["init"]);
      if (r.code !== 0) throw new GitError(["init"], r.code, r.stderr, r.stdout);
      ui.toast("Initialized empty repository");
    } catch (e) { ui.alert("Initialize failed", e instanceof BridgeError ? bridgeMessage(e) : e.message); }
    load();
  }

  function syncButton(repo) {
    const i = repo.info;
    if (i.unborn || i.detached) return null;
    if (!i.upstream || i.gone) {
      return repo.remotes.length ? h("button", { class: "ks-ib ks-syncb", title: "Publish branch", "aria-label": "Publish branch", onclick: (ev) => { ev.stopPropagation(); useRepo(repo); repo.publish(); } }, icon("cloud_upload")) : null;
    }
    const n = i.ahead || i.behind;
    return h("button", { class: "ks-ib ks-syncb" + (n ? " hot" : ""), title: "Sync changes", "aria-label": "Sync changes", onclick: (ev) => { ev.stopPropagation(); useRepo(repo); repo.sync(); } },
      icon("sync", "ks-spin"), n ? h("span", { text: `${i.behind}↓${i.ahead}↑` }) : null);
  }

  /** name · branch · sync/publish · (refresh) · more — one compact line */
  function repoRow(repo, { selected, withRefresh }) {
    const i = repo.info;
    const chip = h("button", { class: "ks-bchip", "aria-label": "Switch branch", onclick: (ev) => { ev.stopPropagation(); useRepo(repo); branchMenu(repo); } },
      icon("git_branch"), h("span", { class: "t", text: i.detached ? "HEAD (detached)" : i.branch || "…" }));
    const row = h("div", { class: "ks-rrow" + (selected ? " sel" : ""), onclick: () => useRepo(repo) },
      icon("repo"), h("div", { class: "ks-rname", text: repo.name }), chip, syncButton(repo),
      iconBtn("more", "More actions", (ev) => { ev.stopPropagation(); useRepo(repo); repoMenu(repo); }));
    return row;
  }

  function sectionHead(key, title, closed) {
    const head = h("div", { class: "ks-sec" + (closed ? " closed" : "") }, icon("chevron", "chev"), h("span", { class: "nm", text: title }));
    head.addEventListener("click", () => { state.closed[key] = !closed; if (key === "sec:repos") state.reposTouched = true; render(); });
    return head;
  }

  const revSum = () => state.repos.reduce((a, r) => a + r.rev, 0);

  /** The list moves at once; the real git result replaces it a moment later (and fixes it if the command failed). */
  function optimistic(repo, mode, entries) {
    const g = repo.groups;
    const raw = new Map();
    for (const e of [...g.merge, ...g.staged, ...g.changes]) raw.set(e.path, { x: e.x, y: e.y, path: e.path, orig: e.orig });
    for (const e of entries) {
      const r = raw.get(e.path);
      if (!r || CONFLICT_CODES.has(r.x + r.y)) continue;
      if (mode === "stage") {
        if (r.x === "?") { r.x = "A"; r.y = " "; }
        else if (r.y !== " ") { if (r.x === " ") r.x = r.y; r.y = " "; }
      } else if (r.x !== " " && r.x !== "?" && r.x !== "R" && r.x !== "C") {
        if (r.x === "A") { r.x = "?"; r.y = "?"; }
        else { if (r.y === " ") r.y = r.x; r.x = " "; }
      }
    }
    repo.groups = groupEntries([...raw.values()]);
    render();
  }
  const doStage = (repo, entries) => { const list = [...entries]; optimistic(repo, "stage", list); return repo.stage(list); };
  const doUnstage = (repo, entries) => { const list = [...entries]; optimistic(repo, "unstage", list); return repo.unstage(list); };
  const doStageAll = (repo) => { optimistic(repo, "stage", repo.groups.changes); return repo.stageAll(); };

  const rowCache = new Map();       // rows are reused between redraws instead of rebuilt
  let rowUsed = new Set();

  /** One-tap actions on every row. Plain spans with a CSS-mask icon and one delegated click handler: far cheaper than a button + SVG per row. */
  function rowActions(repo, e) {
    const ab = (a, label) => h("span", { class: "ks-ab", role: "button", "data-a": a, "aria-label": label });
    if (e.group === "staged") return h("span", { class: "ks-ract" }, ab("unstage", "Unstage"));
    if (e.group !== "changes") return null;
    return h("span", { class: "ks-ract" }, ab("discard", e.x === "?" ? "Delete file" : "Discard changes"), ab("stage", "Stage"));
  }
  async function rowAction(repo, e, a) {
    if (a === "stage") return doStage(repo, [e]);
    if (a === "unstage") return doUnstage(repo, [e]);
    if (a === "discard") {
      const untracked = e.x === "?";
      if (await ui.confirm(untracked ? "Delete file" : "Discard changes", `${untracked ? "Delete" : "Discard changes in"} "${e.path}"? This cannot be undone.`)) repo.discard([e]);
    }
  }

  /** Swipe right = stage / unstage, swipe left = discard. Pointer events + touch-action:pan-y keep vertical scrolling normal. */
  function enableSwipe(row, repo, e) {
    if (e.group === "merge") return;
    const canDiscard = e.group === "changes";
    const rightAct = e.group === "staged" ? "unstage" : "stage";
    const THRESH = 70, MAX = 130;
    let id = null, sx = 0, sy = 0, dx = 0, mode = "";
    const hint = h("span", { class: "ks-swh" });
    row.append(hint);
    const reset = () => {
      row.classList.remove("swiping"); row.classList.add("settle");
      row.style.transform = "";
      hint.classList.remove("on");
      setTimeout(() => row.classList.remove("settle"), 220);
      id = null; mode = ""; dx = 0;
    };
    row.addEventListener("pointerdown", (ev) => {
      if (store.get(KEY_SWIPE, "1") !== "1") return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      if (ev.target && ev.target.closest && ev.target.closest(".ks-ab")) return;
      id = ev.pointerId; sx = ev.clientX; sy = ev.clientY; dx = 0; mode = "";
    });
    row.addEventListener("pointermove", (ev) => {
      if (id === null || ev.pointerId !== id) return;
      const mx = ev.clientX - sx, my = ev.clientY - sy;
      if (!mode) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { id = null; return; }       // it is a scroll
        if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.5) return;
        if (mx < 0 && !canDiscard) return;
        mode = "h";
        try { row.setPointerCapture(id); } catch {}
        row.classList.add("swiping");
      }
      dx = Math.max(canDiscard ? -MAX : 0, Math.min(MAX, mx));
      row.style.transform = `translateX(${dx}px)`;
      const act = dx > 0 ? rightAct : "discard";
      hint.className = "ks-swh " + act + (dx > 0 ? " l" : " r") + (Math.abs(dx) >= THRESH ? " on" : "");
      hint.style.transform = `translate(${-dx}px,-50%)`;      // stays in the gap the row uncovers instead of sitting on the file name
      hint.textContent = act === "discard" ? (e.x === "?" ? "Delete" : "Discard") : act === "stage" ? "Stage" : "Unstage";
    });
    const finish = (ev, cancelled) => {
      if (id === null || ev.pointerId !== id) return;
      const took = mode === "h";
      const act = dx >= THRESH ? rightAct : dx <= -THRESH && canDiscard ? "discard" : "";
      if (took) row._swiped = Date.now() + 450;        // swallow the click that follows a drag
      reset();
      if (took && !cancelled && act) rowAction(repo, e, act);
    };
    row.addEventListener("pointerup", (ev) => finish(ev, false));
    row.addEventListener("pointercancel", (ev) => finish(ev, true));
    // Acode's sidebar closes on a leftward swipe: keep our horizontal drags to ourselves.
    row.addEventListener("touchmove", (ev) => { if (mode === "h") ev.stopPropagation(); }, { passive: true });
  }

  function fileRow(repo, e, opts = {}) {
    const light = root.classList.contains("ks-light");
    const key = [repo.root, e.group, e.path, e.x + e.y, e.letter, e.orig || "", light ? 1 : 0, opts.showDir === false ? 0 : 1].join("\0");
    rowUsed.add(key);
    const hit = rowCache.get(key);
    if (hit && hit.repo === repo) return hit.el;
    const dir = opts.showDir === false ? "" : dirname(e.path);
    const row = h("div", { class: "ks-row" + (e.letter === "D" ? " del" : ""), onclick: (ev) => {
        if (row._swiped && Date.now() < row._swiped) return;
        const a = ev.target && ev.target.closest && ev.target.closest(".ks-ab");
        if (a) return rowAction(repo, e, a.getAttribute("data-a"));
        return e.group === "merge" ? openResolver(repo, e) : openDiff(repo, e);
      } },
      fileIcon(basename(e.path)),
      h("span", { class: "ks-name" }, h("span", { class: "ks-fn", text: basename(e.path) }), dir ? h("span", { class: "ks-dir", text: dir }) : null),
      rowActions(repo, e),
      h("span", { class: "ks-letter", style: { color: (root.classList.contains("ks-light") ? LETTER_COLORS_LIGHT : LETTER_COLORS)[e.letter] || "inherit" }, text: e.letter }));
    onLongPress(row, () => fileMenu(repo, e));
    enableSwipe(row, repo, e);
    rowCache.set(key, { el: row, repo });
    return row;
  }

  function dirRow(repo, key, dir, list, closed, ck) {
    const act = (name, label, fn) => iconBtn(name, label, (ev) => { ev.stopPropagation(); fn(); });
    const actions = key === "staged" ? [act("minus", "Unstage folder", () => doUnstage(repo, list))]
      : key === "changes" ? [
        act("undo", "Discard folder", async () => { if (await ui.confirm("Discard changes", `Discard ${list.length} change(s) in "${dir || "(root)"}"? This cannot be undone.`)) repo.discard(list); }),
        act("plus", "Stage folder", () => doStage(repo, list))]
      : [];
    const head = h("div", { class: "ks-dir-h" + (closed ? " closed" : ""), onclick: (ev) => { if (ev.target.closest(".ks-ib")) return; state.closed[ck] = !closed; render(); } },
      icon("chevron", "chev"), icon("folder"), h("span", { class: "nm", text: dir || "(root)" }), actions, h("span", { class: "ks-badge", text: String(list.length) }));
    return head;
  }

  function renderTree(wrap, repo, key, entries, LIMIT) {
    const dirs = new Map();
    for (const e of entries) { const d = dirname(e.path); if (!dirs.has(d)) dirs.set(d, []); dirs.get(d).push(e); }
    const startClosed = entries.length > 60;
    let rows = 0, cut = false;
    for (const d of [...dirs.keys()].sort((a, b) => a.localeCompare(b))) {
      const list = dirs.get(d);
      const ck = `dir:${key}:${d}`;
      const closed = state.closed[ck] !== undefined ? state.closed[ck] : startClosed && d !== "";
      wrap.append(dirRow(repo, key, d, list, closed, ck));
      if (closed) continue;
      for (const e of list) {
        if (!state.expanded[key] && rows >= LIMIT) { cut = true; break; }
        wrap.append(fileRow(repo, e, { showDir: false })); rows++;
      }
    }
    if (cut) wrap.append(h("div", { class: "ks-more-row", text: "Show all files", onclick: () => { state.expanded[key] = true; render(); } }));
  }

  function groupBlock(repo, key, title, entries, actions) {
    if (!entries.length) return null;
    const closed = !!state.closed[key];
    const head = h("div", { class: "ks-group-h g-" + key + (closed ? " closed" : "") },
      icon("chevron", "chev"), h("span", { class: "nm", text: title }), actions, h("span", { class: "ks-badge", text: String(entries.length) }));
    head.addEventListener("click", (ev) => { if (ev.target.closest(".ks-ib")) return; state.closed[key] = !state.closed[key]; render(); });
    const wrap = h("div", {}, head);
    if (!closed && (state.view === "tree" || (state.view === "auto" && entries.length > 150))) {
      renderTree(wrap, repo, key, entries, 300);
    } else if (!closed) {
      const LIMIT = 120;
      const list = state.expanded[key] ? entries : entries.slice(0, LIMIT);
      list.forEach((e) => wrap.append(fileRow(repo, e)));
      if (entries.length > list.length) wrap.append(h("div", { class: "ks-more-row", text: `Show ${entries.length - list.length} more files`, onclick: () => { state.expanded[key] = true; render(); } }));
    }
    return wrap;
  }

  function render() {
    try {   // dark text means a light theme: switch to the darker status colours
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(root).color);
      root.classList.toggle("ks-light", !!m && (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) < 120);
    } catch {}
    root.classList.toggle("busy", !!(state.loading || state.repos.some((r) => r.busy)));
    for (const k of rowCache.keys()) if (!rowUsed.has(k)) rowCache.delete(k);
    rowUsed = new Set();
    state.renderedRev = revSum();
    scroll.replaceChildren();
    const repo = state.repo;
    if (!repo) { scroll.append(renderWelcome()); return; }
    if (state.blocked.length) scroll.append(h("div", { class: "ks-merge", text: `${state.blocked.map((f) => basename(f.path)).join(", ")} ${state.blocked.length > 1 ? "are" : "is"} not in the bridge's allowed folders. In Termux: node gitbridge.js --allow "<folder>"` }));
    if (state.bridgeOld) scroll.append(h("div", { class: "ks-merge", text: `Your gitbridge.js is outdated. Replace it with bridge v${REQUIRED_BRIDGE}.` }));

    /* REPOSITORIES */
    const reposClosed = state.closed["sec:repos"] !== undefined ? state.closed["sec:repos"] : state.repos.length < 2;
    scroll.append(sectionHead("sec:repos", "Repositories", reposClosed));
    if (!reposClosed) state.repos.forEach((r) => scroll.append(repoRow(r, { selected: r === repo, withRefresh: false })));

    /* CHANGES */
    const closed = !!state.closed["sec:changes"];
    scroll.append(sectionHead("sec:changes", "Changes", closed));
    if (closed) return;
    scroll.append(repoRow(repo, { selected: false, withRefresh: true }));

    if (msgEl.dataset.repo !== repo.root) {
      msgEl.dataset.repo = repo.root;
      msgEl.value = messages.get(repo.root) || "";
      msgEl.style.height = "";
    }
    msgEl.placeholder = `Message to commit on ${repo.info.detached ? "HEAD" : repo.info.branch || "…"}`;
    const nStaged = repo.groups.staged.length;
    commitMain.lastChild.textContent = repo.op === "merge" ? "Commit merge" : nStaged ? `Commit (${nStaged})` : "Commit";
    const g = repo.groups;
    const nothing = !g.staged.length && !g.changes.length && !repo.merging;
    commitMain.classList.toggle("empty", nothing);
    scroll.append(commitBox);

    if (repo.op) scroll.append(h("div", { class: "ks-merge", text: `${repo.op[0].toUpperCase() + repo.op.slice(1)} in progress. Resolve conflicts, stage the files, then commit.` }));
    const act = (name, label, fn) => iconBtn(name, label, (ev) => { ev.stopPropagation(); fn(); });
    [
      groupBlock(repo, "merge", "Merge Changes", g.merge, [act("plus", "Stage all", () => doStage(repo, g.merge))]),
      groupBlock(repo, "staged", "Staged Changes", g.staged, [act("minus", "Unstage all", () => doUnstage(repo, g.staged))]),
      groupBlock(repo, "changes", "Changes", g.changes, [
        act("undo", "Discard all changes", async () => { if (await ui.confirm("Discard all changes", `Discard ${g.changes.length} change(s)? This cannot be undone.`)) repo.discard(g.changes); }),
        act("plus", "Stage all", () => doStageAll(repo)),
      ]),
    ].forEach((b) => b && scroll.append(b));
    if (nothing) scroll.append(h("div", { class: "ks-clean" }, icon("check"), h("span", { text: "Working tree clean" })));
  }

  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    state.loading = true; state.error = null; render();
    try {
      if (!bridge.token) throw new BridgeError("NO_TOKEN");
      try { const hl = await bridge.health(); bridgeInfo.version = hl.version || 1; state.bridgeOld = bridgeInfo.version < REQUIRED_BRIDGE; } catch { throw new BridgeError("BRIDGE_DOWN"); }
      const d = await discoverRepos();
      if (seq !== loadSeq) return;
      Object.assign(state, { repos: d.repos, notRepo: d.notRepo, blocked: d.blocked, folders: d.folders });
      const stored = store.get(KEY_ACTIVE);
      const af = window.editorManager && editorManager.activeFile && uriToPath(editorManager.activeFile.uri);
      state.repo = d.repos.find((r) => r.root === (state.repo && state.repo.root)) ||
        d.repos.find((r) => r.root === stored) ||
        d.repos.find((r) => af && af.startsWith(r.root + "/")) || d.repos[0] || null;
      await Promise.all(d.repos.map((r) => r.refresh(true).catch(() => {})));
    } catch (e) {
      if (seq !== loadSeq) return;
      state.error = e; state.repo = null;
    }
    state.loading = false;
    state.repos.forEach((r) => { if (!bound.has(r.root)) { bound.add(r.root); offs.push(r.onChange(() => schedule())); } });
    render();
  }

  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

  render();
  load();

  return {
    root,
    refresh: load,
    quietRefresh: async () => { if (state.repo && !state.repo.busy) { try { await Promise.all(state.repos.map((r) => r.refresh(true))); if (revSum() !== state.renderedRev) render(); } catch {} } },
    commit: () => doCommit("commit"),
    pull: () => state.repo && state.repo.pull(),
    push: () => state.repo && state.repo.push(),
    fetch: () => state.repo && state.repo.fetch(),
    checkout: () => state.repo && branchMenu(state.repo),
    history: () => state.repo && openHistory(state.repo),
    tags: () => state.repo && openTags(state.repo),
    reflog: () => state.repo && openReflog(state.repo),
    undo: () => state.repo && undoFlow(state.repo),
    blame: blameActive,
    stash: () => state.repo && stashMenu(state.repo),
    remotes: () => state.repo && remotesMenu(state.repo),
    clone: cloneFlow,
    destroy() { offs.forEach((f) => f()); root.remove(); },
  };
}


/* ================= 06 · file-tree status badges ================= */
const treeDecorations = (() => {
  const PRIORITY = { "!": 5, D: 4, M: 3, T: 3, R: 2, A: 2, U: 1 };
  const IGNORED = "#8C8C8C";
  const norm = (p) => p.replace(/^\/sdcard(?=\/|$)/, "/storage/emulated/0");

  let enabled = false;
  let timer = null;
  const files = new Map();       // abs path → letter
  const dirs = new Map();        // abs path → highest-priority letter below it
  const ignoredFiles = new Set();
  const ignoredDirs = new Set();
  const observers = new Map();   // container → MutationObserver

  const containers = () => {
    const out = [];
    try { const f = acode.require("sidebarApps").get("files"); if (f) out.push(f); } catch {}
    try { if (editorManager.openFileList) out.push(editorManager.openFileList); } catch {}
    return out;
  };

  function rebuild() {
    files.clear(); dirs.clear(); ignoredFiles.clear(); ignoredDirs.clear();
    for (const repo of repoCache.values()) {
      const root = norm(repo.root);
      const per = new Map();
      for (const e of repo.groups.staged) per.set(e.path, e.letter);
      for (const e of repo.groups.changes) per.set(e.path, e.letter);
      for (const e of repo.groups.merge) per.set(e.path, "!");
      for (const [rel, letter] of per) {
        const abs = `${root}/${rel}`;
        files.set(abs, letter);
        let d = abs.slice(0, abs.lastIndexOf("/"));
        while (d.length > root.length) {
          const cur = dirs.get(d);
          if (!cur || PRIORITY[letter] > PRIORITY[cur]) dirs.set(d, letter);
          d = d.slice(0, d.lastIndexOf("/"));
        }
      }
      for (const rel of repo.ignored) {
        if (rel.endsWith("/")) ignoredDirs.add(`${root}/${rel.slice(0, -1)}`); else ignoredFiles.add(`${root}/${rel}`);
      }
    }
  }

  function isIgnored(p) {
    if (ignoredFiles.has(p) || ignoredDirs.has(p)) return true;
    for (let d = p; d.length > 1;) { d = d.slice(0, d.lastIndexOf("/")); if (ignoredDirs.has(d)) return true; }
    return false;
  }

  function clearTile(tile) {
    if (!tile.dataset.ksDeco) return;
    const text = tile.querySelector(".text");
    if (text) text.style.color = "";
    const b = tile.querySelector(".badge[data-ks]");
    if (b) b.remove();
    delete tile.dataset.ksDeco;
  }

  function decorateTile(tile) {
    const type = tile.dataset.type;
    if (type === "root") return;
    const p = uriToPath(tile.dataset.url);
    const text = tile.querySelector(".text");
    if (!p || !text) return;
    const path = norm(p);

    let badge = null, color = "", dot = "";
    if (type === "dir") {
      const l = dirs.get(path);
      if (l) dot = LETTER_COLORS[l]; else if (isIgnored(path)) color = IGNORED;
    } else {
      const l = files.get(path);
      if (l) { badge = l === "C" ? "!" : l; color = LETTER_COLORS[badge] || ""; }
      else if (isIgnored(path)) color = IGNORED;
    }
    if (!badge && !dot && !color) { clearTile(tile); return; }

    tile.dataset.ksDeco = "1";
    text.style.color = color;
    let el = tile.querySelector(".badge[data-ks]");
    if (!badge && !dot) { if (el) el.remove(); return; }
    if (!el) {
      el = h("span", { class: "badge", "data-ks": "1", style: { height: "30px", minWidth: "30px", display: "flex", justifyContent: "center", alignItems: "center" } });
      text.nextSibling ? tile.insertBefore(el, text.nextSibling) : tile.appendChild(el);
    }
    el.replaceChildren();
    if (dot) el.append(h("span", { style: { width: "7px", height: "7px", borderRadius: "50%", background: dot, opacity: ".5", display: "block" } }));
    else { el.textContent = badge; el.style.color = color; el.style.fontSize = "1em"; }
  }

  function applyTo(container, clear) {
    const obs = observers.get(container);
    if (obs) obs.disconnect();
    container.querySelectorAll(".tile[data-url]").forEach((t) => (clear ? clearTile(t) : decorateTile(t)));
    if (obs && enabled) obs.observe(container, { childList: true, subtree: true });
  }

  function tagTabs() {
    try {
      for (const f of editorManager.files || []) if (f.tab instanceof HTMLElement && f.uri) f.tab.setAttribute("data-url", f.uri);
    } catch {}
  }

  function apply() {
    if (!enabled) return;
    rebuild(); tagTabs();
    for (const c of containers()) {
      if (!observers.has(c)) observers.set(c, new MutationObserver(() => schedule()));
      applyTo(c, false);
      observers.get(c).observe(c, { childList: true, subtree: true });
    }
  }

  function schedule() {
    if (!enabled) return;
    clearTimeout(timer);
    timer = setTimeout(apply, 250);
  }

  function setEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (on) { schedule(); return; }
    clearTimeout(timer);
    for (const [c, o] of observers) { o.disconnect(); applyTo(c, true); }
    observers.clear();
  }

  function destroy() { setEnabled(false); files.clear(); dirs.clear(); }

  return { setEnabled, schedule, destroy, get enabled() { return enabled; } };
})();


/* ================= 06b · changed-line markers in the editor (experimental) ================= */
/* Uses Acode's own CodeMirror modules (acode.require("codemirror")) so the gutter extension is the same
   module instance as the editor's. Needs only the public gutter() / StateField / StateEffect APIs. */
const MARK_COLORS = { add: "#2ea043", mod: "#1b81a8", del: "#c74e39" };
const editorMarks = (() => {
  const normPath = (p) => p.replace(/^\/sdcard(?=\/|$)/, "/storage/emulated/0");
  let enabled = false, timer = null, kit = null, seq = 0, bound = false;

  function getKit() {
    if (kit) return kit;
    let v, st;
    try { const m = acode.require("codemirror"); v = m && m.view; st = m && m.state; } catch {}
    if (!v || !st) { try { v = acode.require("@codemirror/view"); st = acode.require("@codemirror/state"); } catch {} }
    if (!v || !st || !v.gutter || !v.GutterMarker || !v.EditorView || !st.StateField || !st.StateEffect || !st.RangeSet || !st.RangeSetBuilder)
      throw new Error("this Acode version does not expose the CodeMirror modules");
    const { gutter, GutterMarker, EditorView } = v;
    const { StateField, StateEffect, RangeSet, RangeSetBuilder } = st;
    const setMarks = StateEffect.define();

    class Marker extends GutterMarker {
      constructor(kind) { super(); this.kind = kind; this.elementClass = "ks-gm-" + kind; }
      eq(o) { return o instanceof Marker && o.kind === this.kind; }
      toDOM() {
        const d = document.createElement("div");
        d.className = "ks-gm ks-gm-" + this.kind;
        d.textContent = this.kind === "del" ? "\u25BE" : "\u258D";
        d.style.color = MARK_COLORS[this.kind];
        return d;
      }
    }
    const markers = { add: new Marker("add"), mod: new Marker("mod"), del: new Marker("del") };
    const field = StateField.define({
      create: () => RangeSet.empty,
      update(value, tr) {
        if (tr.docChanged) value = value.map(tr.changes);      // markers follow the text while you type
        for (const e of tr.effects) if (e.is(setMarks)) value = e.value;
        return value;
      },
    });
    const theme = { ".ks-gutter .cm-gutterElement": { padding: "0 2px 0 3px", minWidth: "8px" } };
    for (const k of Object.keys(MARK_COLORS)) theme[".ks-gm-" + k] = { color: MARK_COLORS[k] };
    const ext = [field, gutter({ class: "ks-gutter", markers: (view) => view.state.field(field), initialSpacer: () => markers.mod }), EditorView.baseTheme(theme)];
    kit = { ext, field, setMarks, markers, StateEffect, RangeSetBuilder };
    return kit;
  }

  /** Adds the gutter to the view's current state once (each open file has its own state). */
  function attach(view) {
    const k = getKit();
    if (view.state.field(k.field, false) === undefined) view.dispatch({ effects: k.StateEffect.appendConfig.of(k.ext) });
    return view.state.field(k.field, false) !== undefined;
  }

  function setOn(view, list) {
    const k = kit;
    const doc = view.state.doc;
    const b = new k.RangeSetBuilder();
    let last = 0;
    for (const m of list.slice().sort((a, c) => a.line - c.line)) {
      const n = Math.min(m.line, doc.lines);
      if (n < 1 || n <= last) continue;                        // one marker per line
      last = n;
      const at = doc.line(n).from;
      b.add(at, at, k.markers[m.kind]);
    }
    view.dispatch({ effects: k.setMarks.of(b.finish()) });
  }

  function fail(e) {
    console.warn("[Git SCM] editor change markers:", e);
    enabled = false;
    unbind();
    try { store.set(KEY_MARKS, "0"); } catch {}
    ui.toast("Editor change markers are not supported by this Acode build, so they were turned off.");
  }

  async function refreshActive() {
    if (!enabled) return;
    const my = ++seq;
    try {
      const view = editorManager.editor, file = editorManager.activeFile;
      if (!view || !file || !file.uri) return;
      const abs = uriToPath(file.uri);
      const root = (r) => normPath(r.root);
      const repo = abs ? [...repoCache.values()].find((r) => normPath(abs).startsWith(root(r) + "/")) : null;
      let list = [], all = false;
      if (repo && bridge.token) {
        const res = await repo.lineMarks(normPath(abs).slice(root(repo).length + 1));
        if (my !== seq || editorManager.activeFile !== file) return;   // the user moved on while git was working
        list = res.marks; all = res.all;
      }
      if (!attach(view)) throw new Error("the gutter could not be added to the editor");
      if (all) list = Array.from({ length: view.state.doc.lines }, (_, i) => ({ line: i + 1, kind: "add" }));
      setOn(view, list);
    } catch (e) {
      if (e && e.code === "BRIDGE_DOWN") return;                      // bridge off: just no markers
      fail(e);
    }
  }

  function schedule() {
    if (!enabled) return;
    clearTimeout(timer);
    timer = setTimeout(refreshActive, 300);
  }

  function bind() {
    if (bound) return;
    try { editorManager.on("switch-file", schedule); bound = true; } catch {}
  }
  function unbind() {
    if (!bound) return;
    try { editorManager.off("switch-file", schedule); } catch {}
    bound = false;
  }

  function clearActive() {
    try {
      const view = editorManager.editor;
      if (kit && view && view.state.field(kit.field, false) !== undefined) setOn(view, []);
    } catch {}
  }

  function setEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (on) { bind(); schedule(); return; }
    clearTimeout(timer);
    unbind();
    clearActive();
  }

  return { setEnabled, schedule, destroy: () => setEnabled(false), get enabled() { return enabled; } };
})();


/* ================= 07 · plugin lifecycle ================= */
let panel = null;           // sidebar panel controller
let overlayPanel = null;    // command-palette panel
let removeSaveHook = null;
let removeNewFileHook = null;
let debounceTimer = null;
let pollTimer = null;
const COMMANDS = [];

async function refreshAllRepos() {
  try {
    if (!bridge.token) return;
    const d = await discoverRepos();
    await Promise.all(d.repos.map((r) => (r.busy ? null : r.refresh(true).catch(() => {}))));
  } catch {}
}

function quietRefresh() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    if (panel) panel.quietRefresh(); else refreshAllRepos();
    if (overlayPanel) overlayPanel.ctl.quietRefresh();
  }, 500);
}

function openPanelOverlay() {
  if (overlayPanel) return;
  const holder = h("div", { style: { height: "100%" } });
  const ov = openOverlay({ title: "Source Control", body: holder });
  ov.root.querySelector(".ks-obody").style.overflow = "hidden";
  const ctl = buildPanel(holder);
  overlayPanel = { ov, ctl };
  const mo = new MutationObserver(() => {
    if (!document.body.contains(ov.root)) { ctl.destroy(); overlayPanel = null; mo.disconnect(); }
  });
  mo.observe(document.body, { childList: true });
}

function registerCommand(name, description, fn) {
  try {
    editorManager.editor.commands.addCommand({ name, description, exec: fn });
    COMMANDS.push(name);
  } catch (e) { console.warn("[Git SCM] command failed:", name, e); }
}

const active = () => panel || (overlayPanel && overlayPanel.ctl) || null;

async function init(baseUrl) {
  if (!document.getElementById(STYLE_ID)) document.head.append(h("style", { id: STYLE_ID, text: CSS }));
  hooks.afterRefresh = () => { treeDecorations.schedule(); editorMarks.schedule(); };

  try {
    acode.addIcon(SIDEBAR_ID, baseUrl + "assets/source_control.svg", { monochrome: true });
    acode.require("sidebarApps").add(
      SIDEBAR_ID, SIDEBAR_ID, "Source Control",
      (container) => { panel = buildPanel(container); },
      false,
      () => { if (panel) panel.refresh(); }
    );
  } catch (e) {
    console.warn("[Git SCM] sidebar unavailable, use the command palette instead", e);
  }

  registerCommand("krar-scm-open", "Git: Open source control", openPanelOverlay);
  registerCommand("krar-scm-refresh", "Git: Refresh", () => { const a = active(); a ? a.refresh() : refreshAllRepos(); });
  registerCommand("krar-scm-commit", "Git: Commit", () => active() && active().commit());
  registerCommand("krar-scm-pull", "Git: Pull", () => active() && active().pull());
  registerCommand("krar-scm-push", "Git: Push", () => active() && active().push());
  registerCommand("krar-scm-fetch", "Git: Fetch", () => active() && active().fetch());
  registerCommand("krar-scm-checkout", "Git: Checkout to…", () => active() && active().checkout());
  registerCommand("krar-scm-history", "Git: View history", () => active() && active().history());
  registerCommand("krar-scm-stash", "Git: Stash…", () => active() && active().stash());
  registerCommand("krar-scm-remotes", "Git: Remotes…", () => active() && active().remotes());
  registerCommand("krar-scm-clone", "Git: Clone repository…", () => (active() || (openPanelOverlay(), active())).clone());
  registerCommand("krar-scm-output", "Git: Show output", showGitOutput);
  registerCommand("krar-scm-marks", "Git: Toggle editor change markers", () => {
    const on = !editorMarks.enabled;
    store.set(KEY_MARKS, on ? "1" : "0");
    editorMarks.setEnabled(on);
    ui.toast(on ? "Editor change markers on" : "Editor change markers off");
  });
  registerCommand("krar-scm-blame", "Git: Blame current file", () => active() && active().blame());
  registerCommand("krar-scm-tags", "Git: Tags…", () => active() && active().tags());
  registerCommand("krar-scm-reflog", "Git: Reflog (recover lost commits)", () => active() && active().reflog());
  registerCommand("krar-scm-undo", "Git: Undo last commit…", () => active() && active().undo());

  try {
    editorManager.on("save-file", quietRefresh);
    removeSaveHook = () => editorManager.off("save-file", quietRefresh);
    const onNew = () => treeDecorations.schedule();
    editorManager.on("new-file", onNew);
    removeNewFileHook = () => editorManager.off("new-file", onNew);
  } catch {}
  document.addEventListener("visibilitychange", onVisible);

  treeDecorations.setEnabled(store.get(KEY_DECO, "1") === "1");
  editorMarks.setEnabled(store.get(KEY_MARKS, "0") === "1");
  setTimeout(() => { if (!panel) refreshAllRepos(); }, 1500);

  // Light auto-refresh while a Source Control view is actually on screen (can be turned off in Settings).
  const onScreen = (c) => c && c.root && c.root.isConnected && c.root.getClientRects().length > 0;
  pollTimer = setInterval(() => {
    if (document.visibilityState !== "visible" || store.get(KEY_AUTO, "1") !== "1") return;
    const c = [panel, overlayPanel && overlayPanel.ctl].find(onScreen);
    if (c) c.quietRefresh();
  }, 15000);
}

function onVisible() { if (document.visibilityState === "visible") quietRefresh(); }

function destroy() {
  clearTimeout(debounceTimer);
  clearInterval(pollTimer);
  document.removeEventListener("visibilitychange", onVisible);
  if (removeSaveHook) removeSaveHook();
  if (removeNewFileHook) removeNewFileHook();
  hooks.afterRefresh = null;
  treeDecorations.destroy();
  editorMarks.destroy();
  COMMANDS.forEach((n) => { try { editorManager.editor.commands.removeCommand(n); } catch {} });
  COMMANDS.length = 0;
  try { acode.require("sidebarApps").remove(SIDEBAR_ID); } catch {}
  if (panel) { panel.destroy(); panel = null; }
  if (overlayPanel) { overlayPanel.ctl.destroy(); overlayPanel.ov.close(); overlayPanel = null; }
  [...openScreens].forEach((close) => { try { close(); } catch {} });
  const s = document.getElementById(STYLE_ID);
  if (s) s.remove();
  session.auths = [];
}

if (window.acode) {
  acode.setPluginInit(PLUGIN_ID, (baseUrl) => init(baseUrl));
  acode.setPluginUnmount(PLUGIN_ID, destroy);
}

})();
