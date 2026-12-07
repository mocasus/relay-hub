#!/usr/bin/env node
import { runCli } from './commands/index.js';
import { launchTui } from './tui/app.js';
import { createAllViews } from './tui/views/index.js';

const exitCode = await runCli(process.argv.slice(2), undefined, {
  launchTui: (runtime) => launchTui(runtime, createAllViews()),
});
process.exit(exitCode);
