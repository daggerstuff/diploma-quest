import {mock} from 'node:test';

mock.timers.enable({apis:['Date'],now:new Date('2026-11-15T17:00:00Z')});
