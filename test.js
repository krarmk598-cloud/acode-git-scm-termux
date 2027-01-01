const { spawn, execFileSync } = require("child_process"), fs = require("fs"), path = require("path");
const HOME = "/tmp/h"; fs.rmSync(HOME, { recursive: true, force: true });
const R = HOME + "/proj";
fs.mkdirSync(HOME + "/.ssh", { recursive: true }); fs.writeFileSync(HOME + "/.ssh/id", "SECRET");
const env = { ...process.env, HOME, MINIGIT_PORT: "8799" };
const g = (...a) => execFileSync("git", a, { env, cwd: HOME, stdio: "pipe" });
g("init", "-q", "--bare", "remote.git"); g("init", "-q", "-b", "main", "proj");
g("config", "--global", "user.name", "t"); g("config", "--global", "user.email", "t@t");
g("-C", R, "remote", "add", "origin", HOME + "/remote.git");
fs.writeFileSync(R + "/[id].js", "a\n"); fs.symlinkSync(HOME + "/.ssh", R + "/link");
const p = spawn("node", [__dirname + "/gitbridge.js"], { env });
let bad = 0;
(async () => {
  await new Promise((r) => setTimeout(r, 700));
  const token = fs.readFileSync(HOME + "/.minigit-token", "utf8").trim();
  const run = async (args, cwd = R, extra = {}) => (await fetch("http://127.0.0.1:8799/run", { method: "POST", headers: { "X-Token": token }, body: JSON.stringify({ cwd, args, ...extra }) })).json();
  const ok = async (args, cwd, codes = [0]) => { const r = await run(args, cwd); if (r.error || !codes.includes(r.code)) { bad++; console.log("SHOULD WORK", args.join(" "), r.error || r.stderr); } };
  const no = async (args, cwd) => { const r = await run(args, cwd); if (!r.error) { bad++; console.log("SHOULD REFUSE", args.join(" "), r.code, r.stdout, r.stderr); } };
  const F = "[id].js", LOG = "--format=%H%x00%s";
  await ok(["status","--porcelain=v1","-z","-b","-uall","--ignored=matching"]);
  await ok(["diff","--no-ext-diff","--no-index","--","/dev/null",F], R, [0,1]);
  await ok(["add","--",F]); await ok(["diff","--no-ext-diff","--cached","--",F]);
  await ok(["restore","--staged","--",F], R, [0,128,1]); await ok(["add","-A"]);
  await ok(["reset","-q"].filter(x=>x!=="-q").concat([]), R, [0,128]);
  await ok(["add","-A"]); await ok(["commit","-m","-first"]); await ok(["commit","--amend","--no-edit"]);
  fs.appendFileSync(R + "/" + F, "b\n");
  await ok(["diff","--no-ext-diff","--",F]); await ok(["diff","-U0","--no-color","--no-ext-diff","HEAD","--",F]);
  await ok(["stash","push","-u","-m","x"]); await ok(["stash","list","--format=%gd%x00%gs"]); await ok(["stash","show","-p","stash@{0}"]);
  await ok(["stash","apply","stash@{0}"]); await ok(["stash","drop","stash@{0}"]); await ok(["stash","push","-u"]); await ok(["stash","pop"]);
  await ok(["restore","--",F]); fs.writeFileSync(R + "/n", "1"); await ok(["clean","-f","--","n"]);
  await ok(["push","-u","origin","main"]); await ok(["push"]); await ok(["fetch","--all","--prune"]); await ok(["fetch","origin","--prune"]); await ok(["pull"]); await ok(["pull","--rebase"]);
  await ok(["switch","-c","feature/x"]); await ok(["switch","main"]); await ok(["branch","-m","feature/x","y"]); await ok(["merge","--no-edit","y"]); await ok(["branch","-d","y"]);
  await ok(["tag","-a","-m","msg","v1"]); await ok(["tag","-l","--sort=-creatordate","--format=%(refname:short)"]); await ok(["push","origin","refs/tags/v1"]); await ok(["push","origin","--delete","refs/tags/v1"]); await ok(["tag","-d","v1"]);
  await ok(["log",LOG,"-n","5","--skip=0","--topo-order","--all","-i","-F","--grep=first","-i","--author=t"]); await ok(["log",LOG,"-n","5","--follow","--",F]); await ok(["log","-g",LOG,"-n","5"]); await ok(["log","-1",LOG]);
  await ok(["show","-s",LOG,"HEAD"]); await ok(["show","--name-status","--format=","-M","-m","--first-parent","HEAD"]); await ok(["show","--format=","--no-ext-diff","-m","--first-parent","HEAD","--",F]);
  await ok(["blame","--line-porcelain","--",F]); await ok(["for-each-ref","--format=%(refname)","refs/heads"]);
  await ok(["rev-parse","-q","--verify","HEAD"]); await ok(["rev-parse","--show-toplevel"]); await ok(["remote","-v"]);
  await ok(["remote","add","gh","https://github.com/a/b.git"]); await ok(["remote","set-url","gh","git@github.com:a/b.git"]); await ok(["remote","rename","gh","g2"]); await ok(["remote","remove","g2"]);
  await ok(["config","--get","user.name"]); await ok(["config","--global","user.name","me"]); await ok(["config","--global","--add","safe.directory",R]);
  await ok(["reset","--soft","HEAD"]); await ok(["switch","--detach","HEAD"]); await ok(["switch","main"]);
  fs.appendFileSync(R + "/" + F, "c\n"); const patch = execFileSync("git", ["diff"], { cwd: R, env }).toString();
  const ap = await run(["apply","--cached","--whitespace=nowarn","-"], R, { input: patch }); if (ap.error || ap.code) { bad++; console.log("apply", ap); }

  const s = HOME + "/.ssh/id";
  for (const a of [["fetch","--upload-pac=touch /tmp/pwn","origin"],["push","--receive-pac=id","origin"],["clone","--conf=a=b","https://x.y/z","d"],
    ["commit","--file="+s],["commit","--fil="+s],["commit","-F"+s],["commit","-F",s],["commit","--template="+s],["blame","--contents="+s,"--",F],["blame","--contents",s,F],
    ["diff","-O"+s],["log","--output=/tmp/o"],["add","--pathspec-from-file="+s],["tag","-F",s,"z"],["merge","-F",s],["config","--file="+s,"--list"],
    ["diff","--no-ext-diff","--no-index","--","/dev/null",s],["diff","--no-ext-diff","--no-index","--","/dev/null","link/id"],["diff","--no-ext-diff","--no-index","--","/dev/null","link/../x"],["diff","--","/dev/null",s],["diff","/dev/null",s],
    ["blame","--","link/id"],["show","HEAD:[id].js"],["clone",HOME+"/remote.git","c"],["clone","file://"+HOME+"/remote.git","c"],["clone","ext::sh -c id","c"],["remote","add","l",HOME+"/remote.git"],
    ["fetch",HOME+"/remote.git"],["config","core.sshCommand","x"],["config","set","core.sshCommand","x"],["log","-n","--output=/tmp/o"],["cat-file","-p","HEAD"],["__proto__"],["constructor"]]) await no(a);
  await no(["init"], HOME); await no(["add","-A"], HOME); await no(["status"], HOME);
  if (fs.existsSync("/tmp/pwn")) { bad++; console.log("PWNED"); }

  // askpass: run the generated helper with the prompts git uses
  const src = fs.readFileSync(__dirname + "/gitbridge.js", "utf8");
  const body = src.slice(src.indexOf("#!${process.execPath}") + "#!${process.execPath}".length, src.indexOf("`, { mode: 0o700 })"));
  fs.writeFileSync(HOME + "/ask.js", body);
  const ask = (q) => execFileSync("node", [HOME + "/ask.js", q], { env: { ...env, MINIGIT_AUTHS: '[{"host":"github.com","username":"u","password":"PW"}]' } }).toString();
  for (const [q, want] of [["Password for 'https://u@github.com': ","PW"],["Username for 'https://github.com': ","u"],["Password for 'https://github.com.evil.example': ",""],["Password for 'https://evil.example/github.com': ",""],["Password for 'https://github.com@evil.example': ",""],["Password for 'http://github.com': ",""]])
    if (ask(q) !== want) { bad++; console.log("askpass", q, ask(q)); }
  console.log("failures:", bad); p.kill();
})();
