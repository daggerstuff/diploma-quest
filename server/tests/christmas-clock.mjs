import {mock} from 'node:test';

// A date pinned by the test's env; restarting the child with a new DQ_TEST_INSTANT
// moves Christmas Mode across a day or the season boundary without touching the host clock.
mock.timers.enable({apis:['Date'],now:new Date(process.env.DQ_TEST_INSTANT||'2026-12-22T17:00:00Z')});
