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
        click() {}
    };
}

function createEnv() {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'resetBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar', 'meterNotice',
        'reportDate', 'reportTime', 'reportStart', 'reportEnd', 'reportDuration',
        'reportAvg', 'reportAvgLabelValue', 'reportMin', 'reportMax', 'reportCalibration',
        'reportIntegrity', 'reportHistoryNote', 'reportWarning', 'reportStatus',
        'reportMetricLabel', 'reportEstimateNote', 'downloadBtnLabel',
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
        location: { hostname: 'localhost', search: '?diag=1' },
        dispatchEvent() { return true; },
        addEventListener() {}
    };
    return { document, windowObj, elements };
}

function loadMeter(env, extras) {
    extras = extras || {};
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
        setInterval() { return 1; },
        clearInterval() {},
        setTimeout(fn) { fn(); return 1; },
        clearTimeout() {},
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: extras.localStorage || { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        alert() {},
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
        reportEstimateNote: 'Estimated LAeq for this measurement. Reference only.'
    };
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

function makeTrack() {
    return {
        readyState: 'live',
        muted: false,
        enabled: true,
        stopped: 0,
        stop() { this.stopped += 1; this.readyState = 'ended'; },
        getSettings() { return { echoCancellation: false, noiseSuppression: false, autoGainControl: false }; },
        addEventListener() {},
        removeEventListener() {}
    };
}

function makeStream(track) {
    return { getTracks: () => [track], getAudioTracks: () => [track] };
}

function createFakeContextClass(hooks) {
    hooks = hooks || {};
    return class FakeContext {
        constructor() {
            this.state = 'running';
            this.sampleRate = 48000;
            this.destination = {};
            this.closed = false;
            hooks.created = (hooks.created || 0) + 1;
            if (hooks.onCreate) hooks.onCreate(this);
        }
        createAnalyser() {
            return {
                smoothingTimeConstant: 0,
                fftSize: 2048,
                frequencyBinCount: 1024,
                minDecibels: -120,
                maxDecibels: -10,
                connect() {},
                disconnect() {},
                getFloatTimeDomainData() {},
                getFloatFrequencyData() {}
            };
        }
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createScriptProcessor() {
            const node = { connect() {}, disconnect() {}, onaudioprocess: null };
            if (hooks.onProcessor) hooks.onProcessor(node);
            return node;
        }
        createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
        addEventListener() {}
        removeEventListener() {}
        close() { this.closed = true; this.state = 'closed'; }
        resume() { this.state = 'running'; return Promise.resolve(); }
    };
}

function sineEvent(amp) {
    const samples = new Float32Array(2048);
    for (let i = 0; i < samples.length; i++) samples[i] = amp * Math.sin(i * 0.21);
    return { inputBuffer: { getChannelData() { return samples; } } };
}

function finishWarmup(meter, amp) {
    for (let i = 0; i < 8; i++) meter.processAudioFrame(sineEvent(amp == null ? 0.1 : amp));
}

describe('Phase 3 reset, display, report, and layout', () => {
    it('resets a running measurement without requesting the microphone again', async () => {
        let gumCalls = 0;
        const hooks = { created: 0 };
        const FakeContext = createFakeContextClass(hooks);
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    async getUserMedia() {
                        gumCalls += 1;
                        return makeStream(makeTrack());
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        await ctx.SoundMeter.startMeter();
        ctx.SoundMeter.processAudioFrame(sineEvent(0.1));
        assert.equal(gumCalls, 1);
        assert.equal(hooks.created, 1);
        const stream = ctx.SoundMeter.mediaStream;
        const audio = ctx.SoundMeter.audioContext;
        ctx.SoundMeter.resetMeasurement();
        assert.equal(gumCalls, 1);
        assert.equal(hooks.created, 1);
        assert.equal(ctx.SoundMeter.mediaStream, stream);
        assert.equal(ctx.SoundMeter.audioContext, audio);
        assert.equal(ctx.SoundMeter.isRunning, true);
        ctx.SoundMeter.stopMeter();
    });

    it('keeps calibration parameters after Reset', async () => {
        const FakeContext = createFakeContextClass();
        const store = { soundmeter_calibration_offset_db: '91', soundmeter_calibration_version: '2' };
        const env = createEnv();
        const ctx = loadMeter(env, {
            localStorage: {
                getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
                setItem(k, v) { store[k] = String(v); },
                removeItem(k) { delete store[k]; }
            },
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        ctx.SoundMeter.calibrationOffsetDb = 91;
        await ctx.SoundMeter.startMeter();
        ctx.SoundMeter.processAudioFrame(sineEvent(0.1));
        ctx.SoundMeter.resetMeasurement();
        assert.equal(ctx.SoundMeter.calibrationOffsetDb, 91);
        assert.equal(store.soundmeter_calibration_offset_db, '91');
        ctx.SoundMeter.stopMeter();
    });

    it('does not let the first frame after Reset inherit previous smoothing', async () => {
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        await ctx.SoundMeter.startMeter();
        finishWarmup(ctx.SoundMeter, 0.2);
        for (let i = 0; i < 20; i++) ctx.SoundMeter.processAudioFrame(sineEvent(0.2));
        ctx.SoundMeter.resetMeasurement();
        assert.equal(ctx.SoundMeter.leqPower, null);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        ctx.SoundMeter.processAudioFrame(sineEvent(0.02));
        const afterReset = ctx.SoundMeter.lastValidDb;

        const freshEnv = createEnv();
        const fresh = loadMeter(freshEnv, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
            AudioContext: FakeContext
        });
        fresh.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', fresh);
        await fresh.SoundMeter.startMeter();
        finishWarmup(fresh.SoundMeter, 0.02);
        fresh.SoundMeter.processAudioFrame(sineEvent(0.02));
        assert.ok(Math.abs(afterReset - fresh.SoundMeter.lastValidDb) < 0.6);
        ctx.SoundMeter.stopMeter();
        fresh.SoundMeter.stopMeter();
    });

    it('clears old statistics, chart history, and report snapshot on Reset', async () => {
        const FakeContext = createFakeContextClass();
        const history = { resetCount: 0, resetHistory() { this.resetCount += 1; } };
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioVisualizer = history;
        vm.runInContext('window.AudioVisualizer = window.AudioVisualizer;', ctx);
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        await ctx.SoundMeter.startMeter();
        ctx.SoundMeter.audioContext = ctx.SoundMeter.audioContext;
        ctx.SoundMeter.updateStatistics(64, frameFor(64, 80));
        ctx.SoundMeter.stopMeter();
        assert.ok(ctx.SoundMeter.frozenSnapshot);
        ctx.SoundMeter.resetMeasurement();
        assert.equal(ctx.SoundMeter.frozenSnapshot, null);
        assert.equal(ctx.SoundMeter.validTimeSec, 0);
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('avgValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.equal(env.elements.get('durationValue').textContent, '00:00');
        assert.ok(history.resetCount >= 1);
        assert.equal(ctx.SoundMeter.hasReportableSession(), false);
    });

    it('restores the idle screen after Reset from a stopped session', async () => {
        const env = createEnv();
        const meter = loadMeter(env, { confirmResult: true }).SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.updateStatistics(58, frameFor(58, 80));
        meter.sessionStartedAtMs = Date.now();
        meter.sessionEndedAtMs = Date.now();
        meter.freezeSessionSnapshot();
        meter.isRunning = false;
        env.elements.get('decibelValue').textContent = '58.0';
        meter.resetMeasurement();
        assert.equal(meter.isRunning, false);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('durationValue').textContent, '00:00');
        assert.equal(env.elements.get('statusText').textContent, 'Click Start to Measure');
        assert.equal(env.elements.get('resetBtn').disabled, true);
        assert.equal(env.elements.get('downloadBtn').disabled, true);
    });

    it('survives 20 consecutive resets without leaking capture resources', async () => {
        let gumCalls = 0;
        const track = makeTrack();
        const hooks = { created: 0 };
        const FakeContext = createFakeContextClass(hooks);
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    async getUserMedia() {
                        gumCalls += 1;
                        return makeStream(track);
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        await ctx.SoundMeter.startMeter();
        for (let i = 0; i < 20; i++) {
            ctx.SoundMeter.processAudioFrame(sineEvent(0.08));
            ctx.SoundMeter.resetMeasurement();
            assert.equal(ctx.SoundMeter.isRunning, true);
            assert.equal(track.stopped, 0);
        }
        assert.equal(gumCalls, 1);
        assert.equal(hooks.created, 1);
        ctx.SoundMeter.stopMeter();
        assert.equal(track.stopped, 1);
    });

    it('does not allow saving a report without valid data', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        meter.generateReport();
        assert.equal(meter.hasReportableSession(), false);
        meter.isRunning = false;
        meter.frozenSnapshot = null;
        meter.syncControlButtons();
        assert.equal(env.elements.get('downloadBtn').disabled, true);
    });

    it('does not let a new measurement rewrite a report already being exported', async () => {
        const env = createEnv();
        let capturedAvg = null;
        const ctx = loadMeter(env, {
            html2canvas: async () => {
                capturedAvg = env.elements.get('reportAvg').textContent;
                return { toDataURL() { return 'data:image/png;base64,xx'; } };
            }
        });
        const meter = ctx.SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.sessionStartedAtMs = Date.now() - 5000;
        for (let i = 0; i < 117; i++) meter.updateStatistics(61, frameFor(61, 80));
        meter.isRunning = false;
        meter.freezeSessionSnapshot();
        const frozenLeq = meter.frozenSnapshot.leqDb.toFixed(1);
        const pending = meter.generateReport();
        meter.beginNewStatisticalSession({ measuring: true });
        meter.updateStatistics(90, frameFor(90, 80));
        await pending;
        assert.equal(capturedAvg, frozenLeq);
        assert.notEqual(capturedAvg, '90.0');
    });

    it('keeps original data when calibration confirmation is cancelled', () => {
        const env = createEnv();
        const meter = loadMeter(env, { confirmResult: false }).SoundMeter;
        meter.isRunning = true;
        meter.validTimeSec = 3;
        meter.sessionCalibrationOffsetDb = 80;
        meter.calibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.updateStatistics(55, frameFor(55, 80));
        const before = meter.getSessionLeqDb();
        assert.equal(meter.saveCalibrationOffsetDb(99), false);
        assert.equal(meter.resetCalibrationOffsetDb(), false);
        assert.equal(meter.calibrationOffsetDb, 80);
        assert.equal(meter.getSessionLeqDb(), before);
    });

    it('shows -- for Current until the first valid frame of a new session', async () => {
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        env.elements.get('decibelValue').textContent = '71.2';
        await ctx.SoundMeter.startMeter();
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        ctx.SoundMeter.applyDevelopmentTestOffsetDb(100);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        ctx.SoundMeter.stopMeter();
    });

    it('keeps the previous completed result if a later Start fails', async () => {
        const env = createEnv();
        let calls = 0;
        const FakeContext = createFakeContextClass();
        const ctx = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    async getUserMedia() {
                        calls += 1;
                        if (calls === 1) return makeStream(makeTrack());
                        const err = new Error('denied');
                        err.name = 'NotAllowedError';
                        throw err;
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        await ctx.SoundMeter.startMeter();
        ctx.SoundMeter.nowMs = () => ctx.SoundMeter.validTimeSec * 1000;
        ctx.SoundMeter.completeCaptureWarmup();
        for (let i = 0; i < 94; i++) ctx.SoundMeter.updateStatistics(66, frameFor(66, ctx.SoundMeter.sessionCalibrationOffsetDb));
        ctx.SoundMeter.stopMeter();
        const frozen = ctx.SoundMeter.frozenSnapshot;
        const leq = frozen.leqDb;
        try {
            await ctx.SoundMeter.startMeter();
        } catch (_) {}
        assert.equal(ctx.SoundMeter.isRunning, false);
        assert.equal(ctx.SoundMeter.frozenSnapshot, frozen);
        assert.equal(ctx.SoundMeter.frozenSnapshot.leqDb, leq);
        assert.equal(ctx.SoundMeter.hasReportableSession(), true);
    });

    it('formats duration as mm:ss until one hour and hh:mm:ss after', () => {
        const meter = loadMeter(createEnv()).SoundMeter;
        assert.equal(meter.formatDuration(0), '00:00');
        assert.equal(meter.formatDuration(65), '01:05');
        assert.equal(meter.formatDuration(3600), '60:00');
        assert.equal(meter.formatDuration(3661), '01:01:01');
    });

    it('covers every language homepage and the mobile 2x2 control/stat layout', () => {
        PAGES.forEach((rel) => {
            const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            assert.match(html, /id="resetBtn"/);
            assert.match(html, /id="leqHint"/);
            assert.match(html, /id="reportStart"/);
            assert.match(html, /id="reportDuration"/);
            assert.match(html, /id="reportCalibration"/);
            assert.match(html, /id="reportIntegrity"/);
            assert.match(html, /tracking-tight(?: tabular-nums)?">--<\/div>/);
            assert.doesNotMatch(html, /tracking-tight(?: tabular-nums)?">0\.0<\/div>/);
            assert.match(html, /id="statistics" class="grid grid-cols-2 /);
            assert.match(html, /grid grid-cols-2 gap-3 sm:contents/);
            assert.match(html, /resetSuccessMeasuring:/);
            assert.match(html, /confirmResetUnsaved:/);
            assert.match(html, /confirmCalibrationRestart:/);
            assert.match(html, /id="floatingStartBtn"|floating-start-cta\.js|floatingStartBtn/);
            assert.match(html, /id="downloadBtnLabel"/);
            assert.match(html, /id="reportMetricLabel"/);
            assert.match(html, /LAeq/);
            assert.doesNotMatch(html, /PDF/);
            assert.doesNotMatch(html, /id="reportHistoryNote"/);
            [
                'errorNoSignal', 'statusSignalInterrupted', 'errorTrackEnded', 'statusNotReady',
                'statusOutOfRange', 'errorMicDenied', 'errorMicNotFound', 'errorMicBusy',
                'errorMicConstraint', 'saveReport', 'generatingReport', 'reportMetricLabel',
                'reportEstimateNote'
            ].forEach((key) => assert.match(html, new RegExp(key + ':')));
        });
        const ar = fs.readFileSync(path.join(ROOT, 'ar/index.html'), 'utf8');
        assert.match(ar, /dir="rtl"|lang="ar"/);
    });
});
