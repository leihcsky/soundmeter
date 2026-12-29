'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PAGES = [
    'index.html', 'cn/index.html', 'ja/index.html', 'ko/index.html', 'de/index.html',
    'fr/index.html', 'es/index.html', 'it/index.html', 'pt/index.html', 'ru/index.html',
    'sv/index.html', 'tr/index.html', 'id/index.html', 'hu/index.html', 'el/index.html',
    'ar/index.html'
];

function makeEl(id) {
    return {
        id,
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        style: {},
        classList: {
            add() {},
            remove() {},
            toggle() {},
            contains() { return false; }
        },
        addEventListener() {},
        querySelector() { return { className: '', textContent: '' }; },
        appendChild() {},
        setAttribute(name, value) { this[name] = value; },
        click() { this.clicked = (this.clicked || 0) + 1; }
    };
}

function createEnv() {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'downloadBtnLabel', 'resetBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar', 'meterNotice',
        'reportDate', 'reportTime', 'reportStart', 'reportEnd', 'reportDuration',
        'reportAvg', 'reportAvgLabelValue', 'reportMin', 'reportMax', 'reportCalibration',
        'reportIntegrity', 'reportHistoryNote', 'reportWarning', 'reportStatus',
        'reportMetricLabel', 'reportEstimateNote',
        'reportTemplate', 'soundmeter-diag-panel', 'soundmeter-diag-body'
    ].forEach((id) => elements.set(id, makeEl(id)));
    const document = {
        documentElement: { lang: 'en' },
        body: makeEl('body'),
        visibilityState: 'visible',
        getElementById(id) { return elements.get(id) || null; },
        createElement(tag) { return makeEl(tag); },
        addEventListener() {}
    };
    const windowObj = {
        innerWidth: 1280,
        location: { hostname: 'localhost', search: '' },
        dispatchEvent() { return true; },
        addEventListener() {}
    };
    return { document, windowObj, elements };
}

function loadMeter(env, extras) {
    extras = extras || {};
    const alerts = [];
    const context = {
        console,
        Date,
        Math,
        Number,
        String,
        Object,
        Array,
        Float32Array,
        Float64Array,
        URLSearchParams,
        parseFloat,
        Promise,
        setInterval() { return 1; },
        clearInterval() {},
        setTimeout(fn) { fn(); return 1; },
        clearTimeout() {},
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: extras.localStorage || { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        alert(message) { alerts.push(message); },
        confirm: extras.confirm || function confirm() { return extras.confirmResult !== false; },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext,
        html2canvas: extras.html2canvas
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        startBtnStart: 'Start Measuring',
        startBtnStop: 'Stop Measuring',
        statusStopped: 'Stopped',
        statusReady: 'Click Start to Measure',
        statusReadyMeasure: 'Ready to measure',
        statusWaitingFirstReading: 'Waiting for a new reading…',
        resetSuccessMeasuring: 'Measurement reset. Still measuring.',
        resetSuccessIdle: 'Measurement cleared. Calibration kept.',
        confirmResetUnsaved: 'unsaved?',
        confirmCalibrationRestart: 'restart?',
        errorReport: 'report failed',
        errorReportNoData: 'no data',
        reportSafe: 'Lower estimated level',
        reportCaution: 'Caution',
        reportHigh: 'High',
        calibrationDefault: 'Default',
        saveReport: 'Save Report',
        generatingReport: 'Generating…',
        reportMetricLabel: 'Equivalent Sound Level (LAeq)',
        reportEstimateNote: 'Estimated LAeq for this measurement. Reference only.',
        warningVeryQuiet: 'Very quiet environment. This is a reference estimate only.',
        warningSafe: 'Estimated level is in a lower range. This is not a hearing-safety certification.'
    };
    context.alerts = alerts;
    return context;
}

function frameFor(db, offset) {
    const power = Math.pow(10, (db - offset) / 10);
    return {
        valid: true,
        unsmoothedWeightedPower: power,
        unweightedPower: power,
        weightedPower: power
    };
}

function completeRound(meter, db) {
    meter.sessionCalibrationOffsetDb = 80;
    meter.audioContext = { sampleRate: 48000 };
    meter.levelAnalyser = { fftSize: 2048 };
    meter.nowMs = () => meter.validTimeSec * 1000;
    meter.beginNewStatisticalSession({ measuring: true });
    meter.sessionWallStartedAt = 0;
    meter.sessionStartedAtMs = Date.now() - 4000;
    for (let i = 0; i < 94; i++) meter.updateStatistics(db, frameFor(db, 80));
    meter.isRunning = false;
    meter.sessionEndedAtMs = Date.now();
    meter.freezeSessionSnapshot();
    meter.reportExported = false;
    meter.syncControlButtons();
}

describe('Phase 3.1 report export identity and copy', () => {
    it('does not let a delayed A export mark measurement B as saved', async () => {
        const env = createEnv();
        let releaseCapture;
        const ctx = loadMeter(env, {
            html2canvas: () => new Promise((resolve) => {
                releaseCapture = () => resolve({
                    toDataURL() { return 'data:image/png;base64,aaa'; }
                });
            })
        });
        const meter = ctx.SoundMeter;
        completeRound(meter, 61);
        const roundA = meter.frozenSnapshot.roundId;
        const pendingA = meter.generateReport();
        assert.equal(meter.reportExportLock.roundId, roundA);
        assert.equal(env.elements.get('downloadBtn').disabled, true);
        assert.equal(env.elements.get('downloadBtnLabel').textContent, 'Generating…');

        completeRound(meter, 90);
        const roundB = meter.frozenSnapshot.roundId;
        assert.notEqual(roundB, roundA);
        assert.equal(meter.hasUnsavedResults(), true);

        const capturedWhileLocked = env.elements.get('reportAvg').textContent;
        assert.notEqual(capturedWhileLocked, '90.0');
        meter.fillReportFromSnapshot(meter.frozenSnapshot);
        assert.equal(env.elements.get('reportAvg').textContent, capturedWhileLocked);

        releaseCapture();
        await pendingA;

        assert.equal(meter.frozenSnapshot.roundId, roundB);
        assert.equal(meter.reportExported, false);
        assert.equal(meter.hasUnsavedResults(), true);
        assert.equal(meter.reportExportLock, null);
        assert.equal(env.elements.get('downloadBtn').disabled, false);
        assert.equal(env.elements.get('downloadBtnLabel').textContent, 'Save Report');
        assert.notEqual(env.elements.get('reportAvg').textContent, '90.0');
    });

    it('reuses the in-flight export promise and restores UI after failure', async () => {
        const env = createEnv();
        let calls = 0;
        let rejectCapture;
        const ctx = loadMeter(env, {
            html2canvas: () => {
                calls += 1;
                return new Promise((_, reject) => {
                    rejectCapture = () => reject(new Error('capture failed'));
                });
            }
        });
        const meter = ctx.SoundMeter;
        completeRound(meter, 64);
        const first = meter.generateReport();
        const second = meter.generateReport();
        assert.equal(first, second);
        assert.equal(calls, 1);
        assert.equal(env.elements.get('downloadBtn').disabled, true);
        rejectCapture();
        await first;
        assert.equal(meter.reportExported, false);
        assert.equal(meter.hasUnsavedResults(), true);
        assert.equal(meter.reportExportLock, null);
        assert.equal(env.elements.get('downloadBtn').disabled, false);
        assert.equal(env.elements.get('downloadBtnLabel').textContent, 'Save Report');
        assert.equal(env.elements.get('meterNotice').textContent, 'report failed');
    });

    it('marks only the owning completed round as saved after a successful export', async () => {
        const env = createEnv();
        const ctx = loadMeter(env, {
            html2canvas: async () => ({ toDataURL() { return 'data:image/png;base64,ok'; } })
        });
        const meter = ctx.SoundMeter;
        completeRound(meter, 58);
        await meter.generateReport();
        assert.equal(meter.reportExported, true);
        assert.equal(meter.hasUnsavedResults(), false);
        assert.equal(env.elements.get('reportMetricLabel').textContent, 'Equivalent Sound Level (LAeq)');
        completeRound(meter, 72);
        assert.equal(meter.reportExported, false);
        assert.equal(meter.hasUnsavedResults(), true);
    });

    it('restores the save button if html2canvas throws synchronously', async () => {
        const env = createEnv();
        const ctx = loadMeter(env, {
            html2canvas() { throw new Error('sync fail'); }
        });
        const meter = ctx.SoundMeter;
        completeRound(meter, 50);
        await meter.generateReport();
        assert.equal(meter.reportExported, false);
        assert.equal(meter.reportExportLock, null);
        assert.equal(env.elements.get('downloadBtn').disabled, false);
        assert.equal(env.elements.get('downloadBtnLabel').textContent, 'Save Report');
    });

    it('keeps localized meter error strings on every homepage', () => {
        const required = [
            'errorNoSignal', 'statusSignalInterrupted', 'errorTrackEnded', 'statusNotReady',
            'statusOutOfRange', 'errorMicNotFound', 'errorMicBusy', 'errorMicConstraint',
            'errorMicDenied', 'generatingReport', 'saveReport'
        ];
        PAGES.forEach((rel) => {
            const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            required.forEach((key) => {
                const match = html.match(new RegExp(key + ":\\s*'((?:\\\\'|[^'])*)'"));
                assert.ok(match, rel + ' missing ' + key);
                if (rel !== 'index.html') {
                    assert.notEqual(match[1], '');
                    assert.doesNotMatch(match[1], /No microphone signal|Generating…|Save Report|Microphone signal interrupted/);
                }
            });
            assert.doesNotMatch(html, /PDF/);
            assert.match(html, /id="downloadBtnLabel"/);
            assert.match(html, /w-16 h-16 sm:w-28 sm:h-28/);
        });
    });
});
