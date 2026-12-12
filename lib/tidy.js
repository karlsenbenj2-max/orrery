'use strict';
// Updating Orrery while a copy is still running (for example the Claude app's Orrery connection)
// moves the busy program into "old-delete-me" next to Orrery.exe. Clear that folder whenever its
// files are no longer in use: at start-up, then every few minutes while Orrery runs.
// Only acts when running as the installed orrery-core.exe, and only on that one folder.
const fs = require('fs');
const path = require('path');

function tidyOld() {
  const exe = process.execPath;
  if (!/^orrery-core\.exe$/i.test(path.basename(exe))) return true; // running from source: nothing to do
  const dir = path.join(path.dirname(exe), 'old-delete-me');
  let names; try { names = fs.readdirSync(dir); } catch { return true; }
  for (const n of names) { try { fs.rmSync(path.join(dir, n), { force: true }); } catch { } } // still in use: try again later
  try { fs.rmdirSync(dir); return true; } catch { return false; }
}

// try soon (a previous copy may still be exiting), then every 10 minutes until the folder is gone
function scheduleTidy(firstMs = 5000) {
  const run = () => { let done = false; try { done = tidyOld(); } catch { } if (!done) setTimeout(run, 10 * 60 * 1000).unref(); };
  setTimeout(run, firstMs).unref();
}

module.exports = { tidyOld, scheduleTidy };
