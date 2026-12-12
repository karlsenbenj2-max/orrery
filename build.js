'use strict';
// Builds Orrery.exe: bundles all modules + web assets into one script, then uses
// Node's Single Executable Application support to inject it into a copy of node.exe.
//   node build.js <output-folder> <path-to-postject-cli.js>
// Produces an ordinary app folder: Orrery.exe (the window, from app/bin/OrreryWindow.exe), orrery-core.exe
// (the engine: server, MCP, CLI) and Microsoft's WebView2 libraries. Nothing is packed inside anything else.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const outDir = path.resolve(process.argv[2] || 'dist/Orrery');
const postject = process.argv[3];
if (!postject) throw new Error('Usage: node build.js <output.exe> <postject cli.js>');
const dist = path.join(__dirname, 'dist');
fs.mkdirSync(dist, { recursive: true });

const MODULES = ['lib/crypto.js', 'lib/device.js', 'lib/digest.js', 'lib/guide.js', 'lib/terms.js', 'lib/vault.js', 'lib/tasks.js', 'lib/bridge.js', 'lib/autosum.js', 'lib/client.js', 'lib/tidy.js', 'server.js', 'mcp.js', 'cli.js'];
const assets = {};
for (const f of fs.readdirSync(path.join(__dirname, 'public'))) assets['/' + f] = fs.readFileSync(path.join(__dirname, 'public', f), 'utf8');

let bundle = `'use strict';
const __path = require('path');
const __mods = Object.create(null), __cache = Object.create(null);
const __exeDir = __path.dirname(process.execPath);
function __req(from) {
  return (id) => {
    if (!id.startsWith('.')) return require(id);
    let key = __path.posix.normalize(__path.posix.join(__path.posix.dirname(from), id));
    if (!key.endsWith('.js')) key += '.js';
    if (__cache[key]) return __cache[key].exports;
    const module = { exports: {} }; __cache[key] = module;
    __mods[key](module, module.exports, __req(key), __exeDir, __path.join(__exeDir, key));
    return module.exports;
  };
}
global.__ORRERY_ASSETS = ${JSON.stringify(assets)};
`;
for (const m of MODULES) {
  const src = fs.readFileSync(path.join(__dirname, m), 'utf8').replace(/^#!.*\n/, '');
  bundle += `\n__mods[${JSON.stringify(m)}] = function (module, exports, require, __dirname, __filename) {\n${src}\n};\n`;
}
bundle += `
// Entry: Orrery.exe            -> start the app and open it in the browser
//        Orrery.exe mcp        -> MCP server for Claude (stdio)
//        Orrery.exe cli <op>   -> command-line bridge for Claude
const __cmd = process.argv[2];
if (__cmd === 'mcp') { process.argv.splice(2, 1); __req('main.js')('./mcp.js'); }
else if (__cmd === 'cli') { process.argv.splice(2, 1); __req('main.js')('./cli.js'); }
else {
  process.title = 'Orrery';
  process.on('uncaughtException', (e) => { console.error(e); setTimeout(() => process.exit(1), 15000); });
  __req('main.js')('./server.js');
}
`;
const bundleFile = path.join(dist, 'orrery-bundle.js');
fs.writeFileSync(bundleFile, bundle);
execFileSync(process.execPath, ['--check', bundleFile], { stdio: 'inherit' });

const blob = path.join(dist, 'sea-prep.blob');
fs.writeFileSync(path.join(dist, 'sea-config.json'), JSON.stringify({ main: bundleFile, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
execFileSync(process.execPath, ['--experimental-sea-config', path.join(dist, 'sea-config.json')], { stdio: 'inherit' });

const tmpExe = path.join(dist, 'orrery-core.exe'); // build locally, then copy (AV scanners can lock files mid-write)
try { fs.unlinkSync(tmpExe); } catch { }
fs.copyFileSync(process.execPath, tmpExe);
// swap node.exe's icon for Orrery's, so the engine shows the black hole in Explorer and the taskbar
execFileSync(path.join(__dirname, 'app', 'bin', 'SetIcon.exe'), [tmpExe, path.join(__dirname, 'app', 'orrery.ico')], { stdio: 'inherit' });
execFileSync(process.execPath, [postject, tmpExe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
const bin = path.join(__dirname, 'app', 'bin');
fs.copyFileSync(tmpExe, path.join(outDir, 'orrery-core.exe'));
fs.copyFileSync(path.join(bin, 'OrreryWindow.exe'), path.join(outDir, 'Orrery.exe'));
for (const f of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'WebView2-LICENSE.txt']) fs.copyFileSync(path.join(bin, f), path.join(outDir, f));
fs.copyFileSync(path.join(__dirname, 'app', 'licenses', 'NODE-LICENSE.txt'), path.join(outDir, 'NODE-LICENSE.txt')); // orrery-core.exe is built from node.exe
fs.copyFileSync(path.join(__dirname, 'LICENSE'), path.join(outDir, 'LICENSE.txt'));
fs.copyFileSync(path.join(__dirname, 'TERMS.md'), path.join(outDir, 'TERMS.md'));
console.log('Built ' + outDir + ': Orrery.exe + orrery-core.exe (' + (fs.statSync(path.join(outDir, 'orrery-core.exe')).size / 1048576).toFixed(1) + ' MB)');
