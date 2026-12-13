'use strict';

try {
  module.exports = require('playwright');
} catch (error) {
  const path = require('node:path');
  const os = require('node:os');
  const fs = require('node:fs');
  const { createRequire } = require('node:module');
  const sharedPackage = path.join(os.homedir(), 'Documents', 'AgentTools', 'playwright', 'package.json');
  if (!fs.existsSync(sharedPackage)) {
    throw new Error('Playwright is required. Run npm install in the project folder.');
  }
  module.exports = createRequire(sharedPackage)('playwright');
}
