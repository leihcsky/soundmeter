/**
 * Classroom Noise Meter — pure logic (Node + browser).
 * Relative 0–100 scale only; never treat as calibrated dB SPL.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClassroomNoiseCore = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var STATES = {
        COMFORTABLE: 'comfortable',
        GETTING_LOUD: 'getting_loud',
        TOO_LOUD: 'too_loud'
    };

    var PRESETS = {
        silent_work: {
            id: 'silent_work',
            label: 'Silent Work',
            comfortableMax: 28,
            tooLoudAt: 42,
            sensitivity: 1.05
        },
        independent_work: {
            id: 'independent_work',
            label: 'Independent Work',
            comfortableMax: 40,
            tooLoudAt: 58,
            sensitivity: 1
        },
        partner_work: {
            id: 'partner_work',
            label: 'Partner Work',
            comfortableMax: 52,
            tooLoudAt: 70,
            sensitivity: 0.95
        },
        group_work: {
            id: 'group_work',
            label: 'Group Work',
            comfortableMax: 62,
            tooLoudAt: 80,
            sensitivity: 0.9
        },
        custom: {
            id: 'custom',
            label: 'Custom',
            comfortableMax: 40,
            tooLoudAt: 60,
            sensitivity: 1
        }
    };

    var DEFAULT_HYSTERESIS = {
        enterTooLoudMs: 3000,
        enterTooLoudFastMs: 1000,
        exitMs: 2000,
        fastMargin: 12
    };

    function clamp(n, min, max) {
        if (!Number.isFinite(n)) return min;
        return Math.min(max, Math.max(min, n));
    }

    function clampThresholds(comfortableMax, tooLoudAt) {
        var c = clamp(Math.round(comfortableMax), 5, 90);
        var t = clamp(Math.round(tooLoudAt), c + 5, 98);
        return { comfortableMax: c, tooLoudAt: t };
    }

    /**
     * Map linear RMS (0–1-ish) to relative 0–100 with sensitivity.
     * Uses a compressive curve so quiet rooms still move and loud rooms don't peg instantly.
     */
    function rmsToRelative(rms, sensitivity) {
        var s = clamp(sensitivity, 0.4, 2.5);
        var r = Math.max(0, Number(rms) || 0);
        // Typical speech RMS often ~0.01–0.08; scale then compress
        var scaled = r * 280 * s;
        var curved = Math.pow(scaled, 0.62);
        return clamp(curved, 0, 100);
    }

    function smoothLevel(prev, next, alpha) {
        var a = clamp(alpha == null ? 0.35 : alpha, 0.05, 1);
        if (!Number.isFinite(prev)) return next;
        return prev * (1 - a) + next * a;
    }

    function instantaneousBand(level, comfortableMax, tooLoudAt) {
        var th = clampThresholds(comfortableMax, tooLoudAt);
        if (level < th.comfortableMax) return STATES.COMFORTABLE;
        if (level < th.tooLoudAt) return STATES.GETTING_LOUD;
        return STATES.TOO_LOUD;
    }

    function createHysteresisState(initial) {
        return {
            state: initial || STATES.COMFORTABLE,
            pending: null,
            pendingMs: 0
        };
    }

    /**
     * Advance hysteresis with a time delta (ms) and current smoothed level.
     */
    function stepHysteresis(hState, level, comfortableMax, tooLoudAt, dtMs, hyst) {
        var cfg = hyst || DEFAULT_HYSTERESIS;
        var th = clampThresholds(comfortableMax, tooLoudAt);
        var target = instantaneousBand(level, th.comfortableMax, th.tooLoudAt);
        var next = {
            state: hState.state,
            pending: hState.pending,
            pendingMs: hState.pendingMs
        };

        if (target === next.state) {
            next.pending = null;
            next.pendingMs = 0;
            return next;
        }

        if (next.pending !== target) {
            next.pending = target;
            next.pendingMs = 0;
        }
        next.pendingMs += Math.max(0, dtMs || 0);

        var need = cfg.exitMs;
        if (target === STATES.TOO_LOUD) {
            need = level >= th.tooLoudAt + cfg.fastMargin
                ? cfg.enterTooLoudFastMs
                : cfg.enterTooLoudMs;
        } else if (next.state === STATES.TOO_LOUD && target !== STATES.TOO_LOUD) {
            need = cfg.exitMs;
        } else if (target === STATES.GETTING_LOUD && next.state === STATES.COMFORTABLE) {
            need = 800;
        } else if (target === STATES.COMFORTABLE) {
            need = cfg.exitMs;
        } else {
            need = 1000;
        }

        if (next.pendingMs >= need) {
            next.state = target;
            next.pending = null;
            next.pendingMs = 0;
        }
        return next;
    }

    function createSessionStats() {
        return {
            sessionMs: 0,
            comfortableMs: 0,
            gettingLoudMs: 0,
            tooLoudMs: 0
        };
    }

    /**
     * Accumulate time only when sampling is valid (caller gates pause/background).
     */
    function accumulateStats(stats, state, dtMs) {
        var dt = Math.max(0, dtMs || 0);
        if (dt === 0) return stats;
        var out = {
            sessionMs: stats.sessionMs + dt,
            comfortableMs: stats.comfortableMs,
            gettingLoudMs: stats.gettingLoudMs,
            tooLoudMs: stats.tooLoudMs
        };
        if (state === STATES.COMFORTABLE) out.comfortableMs += dt;
        else if (state === STATES.GETTING_LOUD) out.gettingLoudMs += dt;
        else if (state === STATES.TOO_LOUD) out.tooLoudMs += dt;
        return out;
    }

    function statsSummary(stats) {
        var session = Math.max(0, stats.sessionMs);
        var within = stats.comfortableMs + stats.gettingLoudMs;
        var pct = session > 0 ? (within / session) * 100 : 0;
        function share(part) {
            return session > 0 ? (part / session) * 100 : 0;
        }
        return {
            sessionMs: session,
            comfortableMs: stats.comfortableMs,
            withinTargetPct: clamp(pct, 0, 100),
            comfortablePct: share(stats.comfortableMs),
            gettingLoudPct: share(stats.gettingLoudMs),
            tooLoudPct: share(stats.tooLoudMs)
        };
    }

    /**
     * Recommend thresholds from ambient + speech relative averages (0–100).
     */
    function recommendThresholds(ambientAvg, speechAvg) {
        var a = clamp(ambientAvg, 0, 100);
        var s = clamp(speechAvg, 0, 100);
        if (s < a + 8) s = a + 8;
        var span = s - a;
        var comfortableMax = a + span * 0.35;
        var tooLoudAt = a + span * 0.78;
        return clampThresholds(comfortableMax, tooLoudAt);
    }

    function isValidSample(rms, relativeLevel) {
        if (!Number.isFinite(rms) || rms < 0) return false;
        if (!Number.isFinite(relativeLevel)) return false;
        // Reject pathological zeros forever only if NaN; quiet rooms can be ~0
        return true;
    }

    function formatDuration(ms) {
        var totalSec = Math.floor(Math.max(0, ms) / 1000);
        var m = Math.floor(totalSec / 60);
        var s = totalSec % 60;
        return m + ':' + String(s).padStart(2, '0');
    }

    return {
        STATES: STATES,
        PRESETS: PRESETS,
        DEFAULT_HYSTERESIS: DEFAULT_HYSTERESIS,
        clamp: clamp,
        clampThresholds: clampThresholds,
        rmsToRelative: rmsToRelative,
        smoothLevel: smoothLevel,
        instantaneousBand: instantaneousBand,
        createHysteresisState: createHysteresisState,
        stepHysteresis: stepHysteresis,
        createSessionStats: createSessionStats,
        accumulateStats: accumulateStats,
        statsSummary: statsSummary,
        recommendThresholds: recommendThresholds,
        isValidSample: isValidSample,
        formatDuration: formatDuration
    };
}));
