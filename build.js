// Embeds gitbridge.js into main.js and readme.md. Run: node build.js
const fs = require("fs"), zlib = require("zlib"), crypto = require("crypto"), path = require("path");
const at = (f) => path.join(__dirname, f);
const src = fs.readFileSync(at("gitbridge.js"), "utf8").replace(/\n*$/, "\n");
fs.writeFileSync(at("gitbridge.js"), src);
const sha = crypto.createHash("sha256").update(src).digest("hex");
const ascii = JSON.stringify(src.slice(0, -1)).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const swap = (text, re, value) => { if (!re.test(text)) throw new Error("marker not found: " + re); return text.replace(re, () => value); };
let main = fs.readFileSync(at("main.js"), "utf8");
main = swap(main, /^const BRIDGE_SOURCE = .*$/m, "const BRIDGE_SOURCE = " + ascii + ";");
main = swap(main, /^const BRIDGE_B64 = .*$/m, "const BRIDGE_B64 = " + JSON.stringify(zlib.gzipSync(src, { level: 9 }).toString("base64").replace(/.{76}(?=.)/g, "$&\n")) + ";");
fs.writeFileSync(at("main.js"), main);
let readme = fs.readFileSync(at("readme.md"), "utf8");
readme = swap(readme, /SHA-256 of the created file: `[0-9a-f]+`/, "SHA-256 of the created file: `" + sha + "`");
readme = swap(readme, /cat > ~\/gitbridge\.js << 'GITBRIDGE_EOF'\n[\s\S]*?\nGITBRIDGE_EOF\n/, "cat > ~/gitbridge.js << 'GITBRIDGE_EOF'\n" + src + "GITBRIDGE_EOF\n");
fs.writeFileSync(at("readme.md"), readme);
fs.writeFileSync(at("gitbridge.js.sha256"), sha + "  gitbridge.js\n");
console.log("bridge SHA-256:", sha);
