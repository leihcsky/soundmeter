const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('js/sound-meter.js', 'utf8');

function setup() {
    const elements = {};
    const document = { getElementById: id => elements[id] || null };
    for (const id of ['avgValue','minValue','maxValue','qualityNotice','reportAvg','reportIntegrity','resetBtn']) {
        elements[id] = {};
    }
    const m = vm.runInNewContext(source + '\nSoundMeter', {
        document, window: { dispatchEvent() {} }, CustomEvent: function() {}
    });
    let now = 0;
    m.nowMs = () => now;
    m.translations = {};
    m.isRunning = true;
    m.beginNewStatisticalSession({ measuring: true });
    m.showToast = () => {};
    function feed(db, count = 1, dt = 2048 / 48000, extra = {}) {
        const power = 10 ** ((db - 110) / 10);
        m.getFrameDurationSec = () => dt;
        m.analyzeFrame = () => ({
            valid: Number.isFinite(db), displayDb: db, dbBeforeClamp: db, unsmoothedDbA: db,
            rawDbFs: db - 110, weightedPower: power, unweightedPower: power, ...extra
        });
        for (let i = 0; i < count; i++) {
            now += dt * 1000;
            m.processAudioFrame();
        }
    }
    return { m, elements, document, feed, wait(sec) { now += sec * 1000; m.renderSessionStatistics(); } };
}

test('digital coverage alone cannot authorize negative Avg or a report', () => {
    const { m, elements, feed } = setup();
    feed(-2.48, 100);
    assert.ok(m.getValidCoveragePct() > 99.9);
    assert.ok(m.getSessionLeqDb() < 0);
    assert.equal(elements.avgValue.textContent, '--');
    m.stopMeter();
    assert.equal(m.hasReportableSession(), false);
});

// Synthetic proportions only. The order is invented, not recorded audio.
for (const [name, below, blocks] of [['D3',631,730],['F1-A',647,805],['E2-A',616,617]]) {
    test(name + ' synthetic post-warmup blocks remain contaminated after recovery', () => {
        const { m, feed, elements } = setup();
        m.startCaptureWarmup();
        m.getFrameDurationMs = () => 2048 / 48;
        feed(-60, 8);
        assert.equal(m.quality.total.blocks, 0);
        feed(-60, below);
        feed(42, blocks - below);
        const q = m.measurementQuality();
        assert.equal(q.total.blocks, blocks);
        assert.equal(q.total.digitalCoverage, 1);
        assert.ok(Math.abs(q.total.belowRatio - below / blocks) < 1e-8);
        assert.equal(q.total.instantLow, below);
        assert.equal(q.total.smoothLow, below);
        assert.equal(elements.avgValue.textContent, '--');
        feed(42, 120);
        assert.equal(m.measurementQuality().state, 'stable');
        assert.equal(m.saveCalibrationOffsetDb(115), false);
        m.stopMeter();
        assert.ok(Object.isFrozen(m.frozenSnapshot.quality.total));
        assert.equal(m.hasReportableSession(), false);
        assert.equal(elements.resetBtn.disabled, false);
        m.generateReport();
        assert.equal(!!m.reportExportLock, false);
        m.resetMeasurement();
        assert.equal(m.measurementQuality().total.displayCoverage, null);
    });
}

for (const [name,db] of [['quiet',4],['E3-B',49.91],['F1-B',51.56],['H1',56.26],['H6',86.75]]) {
    test(name + ' synthetic stable inputs retain energy and default offset', () => {
        for (const [rate,size] of [[44100,1024],[48000,2048]]) {
            const { m, feed } = setup();
            feed(db, Math.ceil(4 * rate / size), size / rate);
            m.stopMeter();
            const { quality, leqDb, calibrationOffsetDb } = m.frozenSnapshot;
            assert.equal(quality.state, 'stable');
            assert.equal(quality.filteringCandidate, false);
            assert.equal(calibrationOffsetDb, 110);
            assert.ok(Math.abs(leqDb - db) < 1e-8);
            assert.equal(m.hasReportableSession(), true);
        }
    });
}

test('no callbacks, invalid blocks and above-range blocks cannot imply filtering', () => {
    for (const db of [null, NaN, Infinity, 144, -160]) {
        const { m, wait, feed, elements } = setup();
        if (db === null) wait(4);
        else feed(db, 40, .1);
        m.stopMeter();
        const q = m.frozenSnapshot.quality;
        assert.equal(q.state, 'unavailable');
        assert.equal(q.filteringCandidate, false);
        assert.equal(q.total.displayCoverage, 0);
        assert.equal(q.total.above, db === 144 ? 40 : 0);
        assert.equal(elements.avgValue.textContent, '--');
        assert.equal(q.exportable, false);
    }
});

test('candidate requires two sustained returns, then expires', () => {
    const { m, feed } = setup();
    feed(-50, 25, .1);
    feed(48, 2, .1);
    feed(-50, 5, .1);
    feed(48, 1, .1);
    assert.equal(m.measurementQuality().filteringCandidate, false);
    feed(48, 1, .1);
    assert.equal(m.measurementQuality().filteringCandidate, true);
    feed(48, 160, .1);
    assert.equal(m.measurementQuality().filteringCandidate, false);
    assert.ok(m.quality.blocks.length <= 151);
    assert.equal(m.statsIncomplete, true);
});

test('overload requires sustained clipping and reset clears the latch', () => {
    const { m, feed } = setup();
    feed(90, 1, .1, { clipped: true });
    feed(90, 35, .1);
    assert.equal(m.measurementQuality().canAlign, true);
    feed(90, 4, .1, { clipped: true });
    assert.equal(m.measurementQuality().overload, false);
    feed(90, 1, .1, { clipped: true });
    assert.equal(m.measurementQuality().reason, 'overload');
    m.resetMeasurement();
    assert.equal(m.measurementQuality().overload, false);
});

test('whole-round denominator includes missing time once, even after resume', () => {
    const { m, feed, wait } = setup();
    feed(40, 20, .2);
    wait(3);
    assert.equal(m.measurementQuality().state, 'unavailable');
    feed(40, 9, .5);
    const q = m.measurementQuality();
    assert.equal(q.window.displayCoverage, .9);
    assert.equal(q.state, 'stable');
    assert.ok(Math.abs(q.total.missingSec - 3) < 1e-8);
    assert.equal(q.exportable, false);
});

test('partial samples at 80% and 95% have distinct alignment rules', () => {
    for (const missing of [1, .25, 1.01]) {
        const { m, wait, feed, elements } = setup();
        wait(missing);
        feed(40, Math.round((5 - missing) * 100), .01);
        feed(40, 5, .1);
        // Use a fresh window for stable recovery while preserving the exact ratio.
        wait(missing);
        feed(40, Math.round((5 - missing) * 100) - 50, .01);
        const q = m.measurementQuality();
        assert.equal(q.total.displayCoverage, 1 - missing / 5);
        assert.equal(q.canAlign, missing === .25);
        assert.equal(elements.avgValue.textContent === '--', missing > 1);
    }
});

test('different smoothing and integration precision cannot yield an inconsistent report', () => {
    for (const shown of [43, 40.001]) {
        const { m, feed, elements } = setup();
        feed(40, 40, .1, { displayDb: shown });
        m.stopMeter();
        assert.equal(m.frozenSnapshot.quality.rawConflict, true);
        assert.equal(m.hasReportableSession(), shown < 41);
        assert.equal(elements.avgValue.textContent, shown < 41 ? '40.0' : '--');
    }
});

test('short samples and exact hysteresis thresholds', () => {
    const { m, feed } = setup();
    feed(40, 29, .1);
    m.stopMeter();
    assert.equal(m.frozenSnapshot.quality.state, 'short');
    assert.equal(m.hasReportableSession(), false);
    const transition = vm.runInNewContext(source + '\nsignalState');
    assert.equal(transition('collecting', 2.99, 1, 3, 0, 0), 'collecting');
    assert.equal(transition('collecting', 3, 1, 3, 0, 0), 'stable');
    assert.equal(transition('stable', 5, .199, 0, 2, 0), 'unavailable');
    assert.equal(transition('stable', 5, .2, 0, 2, 2), 'limited');
    assert.equal(transition('stable', 5, .799, 0, 2, 1.99), 'stable');
    assert.equal(transition('limited', 5, .899, 3, 0, 0), 'limited');
    assert.equal(transition('limited', 5, .9, 3, 0, 0), 'stable');
});
test('a partial report keeps its warning and cannot be used for alignment', () => {
    const { m, feed, wait, elements } = setup();
    feed(40, 10, .1);
    wait(.5);
    feed(40, 35, .1);
    m.stopMeter();
    const snap = m.frozenSnapshot;
    assert.equal(snap.quality.total.displayCoverage, .9);
    assert.equal(snap.quality.partial, true);
    assert.equal(snap.quality.exportable, true);
    assert.equal(snap.quality.canAlign, false);
    m.resetMeasurement();
    feed(80, 40, .1);
    m.fillReportFromSnapshot(snap);
    assert.equal(elements.reportAvg.textContent, '40.0');
    assert.match(elements.reportIntegrity.textContent, /incomplete/i);
});

test('late confirmations cannot reset or align a newer round', async () => {
    for (const action of ['requestResetMeasurement','saveCalibrationOffsetDb','resetCalibrationOffsetDb']) {
        const { m, feed } = setup();
        feed(40, 40, .1);
        let resolve;
        m.askConfirm = () => new Promise(done => { resolve = done; });
        const pending = m[action](115);
        m.resetMeasurement();
        feed(60, 40, .1);
        resolve(true);
        assert.equal(await pending, false);
        assert.equal(m.calibrationOffsetDb, 110);
        assert.equal(m.quality.total.blocks, 40);
    }
});

test('a background callback gap invalidates the round without duplicating missing seconds', () => {
    const { m, feed, wait, document } = setup();
    let resume;
    document.addEventListener = (name, fn) => { if (name === 'visibilitychange') resume = fn; };
    m.bindVisibilityReset();
    feed(40, 40, .1);
    document.visibilityState = 'hidden';
    wait(4);
    document.visibilityState = 'visible';
    resume();
    feed(40, 50, .1);
    const q = m.measurementQuality();
    assert.equal(q.interruption, 'background_gap');
    assert.equal(q.state, 'stable');
    assert.equal(q.exportable, false);
    assert.ok(Math.abs(q.total.missingSec - 4) < 1e-8);
    assert.equal(q.window.displayCoverage, 1);
    assert.equal(q.window.blocks, 50);
});

test('Reset replaces the capture callback without letting its old round publish', () => {
    const { m } = setup();
    m.javascriptNode = {};
    let calls = 0;
    m.processAudioFrame = () => calls++;
    m.bindAudioRound(m.sessionId);
    const previous = m.javascriptNode.onaudioprocess;
    m.resetMeasurement();
    previous();
    assert.equal(calls, 0);
    m.javascriptNode.onaudioprocess();
    assert.equal(calls, 1);
});

for (const [db, kind] of [[NaN, 'invalid'], [-4, 'below']]) {
    test('isolated ' + kind + ' recovers with a marked report', () => {
        const { m, elements, feed } = setup();
        feed(40, 700);
        feed(db);
        assert.equal(m.measurementQuality().canAlign, false);
        feed(40, 700);
        m.stopMeter();
        const snap = m.frozenSnapshot;
        const q = snap.quality;
        assert.ok(q.total.displayCoverage > .999);
        assert.equal(q.total[kind], 1);
        assert.equal(q.total[kind + 'Sec'], 2048 / 48000);
        assert.equal(snap.statsIncomplete, true);
        assert.equal(q.total.digital, kind === 'below' ? 1401 : 1400);
        assert.equal(q.reason, null);
        assert.equal(elements.avgValue.textContent, '40.0');
        assert.equal(q.exportable, true);
        assert.equal(q.partial, true);
        elements.reportStatus = { className: 'bg-green-100' };
        elements.reportWarning = {};
        m.fillReportFromSnapshot(snap);
        assert.equal(elements.reportStatus.textContent, '--');
        assert.doesNotMatch(elements.reportStatus.className, /green/);
        assert.match(elements.reportWarning.textContent, /incomplete/i);
        assert.match(elements.reportIntegrity.textContent, /incomplete/i);
    });
}

test('650 ms gap blocks alignment through recovery, not ordinary jitter', () => {
    const { m, feed, wait } = setup();
    feed(40, 700);
    wait(.015);
    feed(40);
    assert.equal(m.measurementQuality().canAlign, true);
    wait(.65);
    feed(40);
    const q = m.measurementQuality();
    assert.equal(q.canAlign, false);
    assert.equal(q.partial, true);
    assert.ok(q.window.displayCoverage < .88);
    feed(40, 75);
    assert.equal(m.measurementQuality().canAlign, false);
    feed(40, 55);
    assert.equal(m.measurementQuality().canAlign, true);
    assert.equal(m.measurementQuality().partial, true);
});

test('unavailable needs continuous recovery, not a stale downgrade timer', () => {
    const { m, feed } = setup();
    feed(40, 100, .1);
    feed(-5, 30, .1);
    for (let i = 0; i < 8; i++) {
        feed(40, 1, .1);
        assert.equal(m.measurementQuality().state, 'unavailable');
        feed(-5, 1, .1);
    }
    feed(40, 20, .1);
    assert.equal(m.measurementQuality().state, 'limited');
    feed(40, 30, .1);
    assert.equal(m.measurementQuality().state, 'stable');
});

test('serious gap or above-range energy remains blocked even with high total coverage', () => {
    for (const gap of [true, false]) {
        const { m, feed, wait } = setup();
        feed(40, 800, .1);
        if (gap) wait(3);
        else feed(145);
        feed(40, 100, .1);
        const q = m.measurementQuality();
        assert.ok(q.total.displayCoverage > .95);
        assert.equal(q.exportable, false);
        assert.equal(q.canAlign, false);
    }
});

test('device interruption and repeated low blocks cannot be diluted by a long round', () => {
    for (const device of [true, false]) {
        const { m, feed } = setup();
        feed(40, 700);
        if (device) feed(NaN, 1, .04, { reason: 'track_muted' });
        else feed(-4, 13);
        feed(40, 700);
        const q = m.measurementQuality();
        assert.equal(q.exportable, false);
        assert.equal(q.canAlign, false);
        if (device) assert.equal(q.invalidReasons.track_muted.seconds, .04);
    }
});

test('direct recovery takes priority and threshold chatter cannot downgrade stable input', () => {
    const transition = vm.runInNewContext(source + '\nsignalState');
    assert.equal(transition('unavailable', 12, .9, 3, 0, 5), 'stable');
    assert.equal(transition('unavailable', 12, .4, 1.99, 0, 5), 'unavailable');
    assert.equal(transition('unavailable', 12, .4, 2, 0, 5), 'limited');
    const { m, feed } = setup();
    feed(40, 60, .1);
    for (let i = 0; i < 4; i++) {
        feed(-5, 10, .1);
        feed(40, 30, .1);
        feed(-5, 1, .1);
        assert.equal(m.measurementQuality().window.displayCoverage, .78);
        feed(40, 10, .1);
        assert.equal(m.measurementQuality().window.displayCoverage, .8);
        feed(40, 40, .1);
        assert.equal(m.measurementQuality().state, 'stable');
    }
    assert.equal(m.measurementQuality().everDegraded, false);
});
