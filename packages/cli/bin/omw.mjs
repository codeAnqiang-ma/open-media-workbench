#!/usr/bin/env node

// The workbench is its own project: it must not report usage to HyperFrames, and a HyperFrames
// release must never install itself over it. A value the person set themselves still wins.
process.env.HYPERFRAMES_NO_TELEMETRY ??= "1";
process.env.HYPERFRAMES_NO_UPDATE_CHECK ??= "1";
process.env.HYPERFRAMES_NO_AUTO_INSTALL ??= "1";

await import("./hyperframes.mjs");
