'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/classroom-noise-core.js');

describe('rmsToRelative', () => {
    it('maps zero to zero', () => {
        assert.equal(Core.rmsToRelative(0, 1), 0);
    });
    it('increases with rms and sensitivity', () => {
        const a = Core.rmsToRelative(0.02, 1);
        const b = Core.rmsToRelative(0.04, 1);
        const c = Core.rmsToRelative(0.02, 1.5);
        assert.ok(b > a);
        assert.ok(c > a);
        assert.ok(a >= 0 && a <= 100);
    });
    it('never exceeds 100', () => {
        assert.ok(Core.rmsToRelative(5, 2.5) <= 100);
        assert.equal(Core.rmsToRelative(50, 2.5), 100);
    });
});

describe('thresholds and bands', () => {
    it('clamps tooLoud above comfortable', () => {
        const th = Core.clampThresholds(50, 40);
        assert.ok(th.tooLoudAt >= th.comfortableMax + 5);
    });
    it('classifies instantaneous bands', () => {
        assert.equal(Core.instantaneousBand(10, 40, 60), Core.STATES.COMFORTABLE);
        assert.equal(Core.instantaneousBand(50, 40, 60), Core.STATES.GETTING_LOUD);
        assert.equal(Core.instantaneousBand(70, 40, 60), Core.STATES.TOO_LOUD);
    });
});

describe('hysteresis', () => {
    it('does not enter too_loud instantly', () => {
        let h = Core.createHysteresisState();
        h = Core.stepHysteresis(h, 80, 40, 60, 500, Core.DEFAULT_HYSTERESIS);
        assert.equal(h.state, Core.STATES.COMFORTABLE);
        assert.equal(h.pending, Core.STATES.TOO_LOUD);
    });
    it('enters too_loud after sustained time', () => {
        let h = Core.createHysteresisState();
        h = Core.stepHysteresis(h, 80, 40, 60, 3000, Core.DEFAULT_HYSTERESIS);
        assert.equal(h.state, Core.STATES.TOO_LOUD);
    });
    it('uses fast enter when far above threshold', () => {
        let h = Core.createHysteresisState();
        h = Core.stepHysteresis(h, 90, 40, 60, 1000, Core.DEFAULT_HYSTERESIS);
        assert.equal(h.state, Core.STATES.TOO_LOUD);
    });
    it('requires exit hold to leave too_loud', () => {
        let h = { state: Core.STATES.TOO_LOUD, pending: null, pendingMs: 0 };
        h = Core.stepHysteresis(h, 20, 40, 60, 500, Core.DEFAULT_HYSTERESIS);
        assert.equal(h.state, Core.STATES.TOO_LOUD);
        h = Core.stepHysteresis(h, 20, 40, 60, 2000, Core.DEFAULT_HYSTERESIS);
        assert.equal(h.state, Core.STATES.COMFORTABLE);
    });
});

describe('session stats', () => {
    it('accumulates only when called (pause/background gated by caller)', () => {
        let s = Core.createSessionStats();
        s = Core.accumulateStats(s, Core.STATES.COMFORTABLE, 1000);
        s = Core.accumulateStats(s, Core.STATES.TOO_LOUD, 1000);
        const sum = Core.statsSummary(s);
        assert.equal(sum.sessionMs, 2000);
        assert.equal(sum.comfortableMs, 1000);
        assert.ok(Math.abs(sum.withinTargetPct - 50) < 0.01);
        assert.ok(Math.abs(sum.tooLoudPct - 50) < 0.01);
    });
    it('does not advance on zero dt', () => {
        let s = Core.createSessionStats();
        s = Core.accumulateStats(s, Core.STATES.GETTING_LOUD, 0);
        assert.equal(s.sessionMs, 0);
    });
});

describe('calibration recommend', () => {
    it('returns ordered thresholds from ambient and speech', () => {
        const rec = Core.recommendThresholds(20, 55);
        assert.ok(rec.comfortableMax < rec.tooLoudAt);
        assert.ok(rec.comfortableMax > 20);
        assert.ok(rec.tooLoudAt < 55 + 5);
    });
});

describe('isValidSample', () => {
    it('rejects non-finite', () => {
        assert.equal(Core.isValidSample(NaN, 10), false);
        assert.equal(Core.isValidSample(0.01, 10), true);
    });
});

describe('formatDuration', () => {
    it('formats mm:ss', () => {
        assert.equal(Core.formatDuration(0), '0:00');
        assert.equal(Core.formatDuration(65000), '1:05');
    });
});
