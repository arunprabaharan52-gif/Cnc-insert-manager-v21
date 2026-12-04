const { copyFileSync } = require('node:fs');
const { join } = require('node:path');
copyFileSync(join(__dirname, '../v31-core.js'), join(__dirname, 'report-core.cjs'));
