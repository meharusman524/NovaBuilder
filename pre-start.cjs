const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const clearStaleTypegenLock = () => {
  const lockPath = path.join(__dirname, '.react-router', '.typegen.lock');

  if (!fs.existsSync(lockPath)) {
    return;
  }

  try {
    const rawPid = fs.readFileSync(lockPath, 'utf8').trim();
    const pid = Number.parseInt(rawPid, 10);
    let isActiveOwner = false;

    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        const procCmdlinePath = `/proc/${pid}/cmdline`;

        if (fs.existsSync(procCmdlinePath)) {
          const cmdline = fs.readFileSync(procCmdlinePath, 'utf8');
          isActiveOwner = cmdline.includes('react-router') || cmdline.includes('vite');
        } else {
          isActiveOwner = true;
        }
      } catch {
        isActiveOwner = false;
      }
    }

    if (!isActiveOwner) {
      fs.rmSync(lockPath, { force: true });
    }
  } catch {
    fs.rmSync(lockPath, { force: true });
  }
};

clearStaleTypegenLock();

// Get git hash with fallback
const getGitHash = () => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'no-git-info';
  }
};

let commitJson = {
  hash: JSON.stringify(getGitHash()),
  version: JSON.stringify(process.env.npm_package_version),
};

console.log(`
★═══════════════════════════════════════★
      N O V A B U I L D E R
         ⚡️  Welcome  ⚡️
★═══════════════════════════════════════★
`);
console.log('📍 Current Version Tag:', `v${commitJson.version}`);
console.log('📍 Current Commit Version:', commitJson.hash);
console.log('  Please wait until the URL appears here');
console.log('★═══════════════════════════════════════★');
