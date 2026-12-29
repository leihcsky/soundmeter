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
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        addEventListener() {},
        querySelector() { return { className: '', textContent: '' }; },
        appendChild() {},
        setAttribute() {}
    };
}

function createEnv(search, hostname) {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'resetBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar',
        'soundmeter-diag-panel', 'soundmeter-diag-body', 'soundmeter-diag-copy',
        'soundmeter-selftest-panel', 'soundmeter-selftest-body',
        'soundmeter-selftest-run', 'soundmeter-selftest-copy',
        'soundmeter-selftest-run-panel', 'soundmeter-selftest-copy-panel'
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
        location: { hostname: hostname || 'localhost', search: search || '?diag=1' },
        dispatchEvent() { return true; },
        addEventListener() {}
    };
    return { document, windowObj, elements };
}

function loadMeter(env, extras) {
    extras = extras || {};
    const context = {
        console, Date, Math, Number, String, Object, Array, Float32Array, Float64Array,
        URLSearchParams, parseFloat,
        setInterval() { return 1; },
        clearInterval() {},
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || { userAgent: extras.userAgent || '' },
        localStorage: extras.localStorage || { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: {
            store: { soundmeter_diag: '1' },
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); },
            removeItem(k) { delete this.store[k]; }
        },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext,
        gtag: extras.gtag
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        startBtnStart: 'Start Measuring',
        startBtnStop: 'Stop Measuring',
        statusStopped: 'Stopped',
        statusMicWarmup: 'Initializing microphone…',
        statusWaitingFirstReading: 'Waiting for a valid microphone signal…',
        statusOutOfRange: 'Outside estimated display range',
        statusSignalInterrupted: 'Microphone signal interrupted',
        errorNoSignal: 'No microphone signal. Check your input device.',
        toastMeasurementsReset: 'Measurements reset.'
    };
    return context;
}

function makeTrack() {
    return {
        readyState: 'live', muted: false, enabled: true, kind: 'audio', label: 'Mic',
        stop() { this.readyState = 'ended'; },
        getSettings() { return { echoCancellation: false, channelCount: 2, sampleRate: 48000 }; },
        addEventListener() {}, removeEventListener() {}
    };
}

function makeStream(track) {
    return { getTracks: () => [track], getAudioTracks: () => [track] };
}

function createFakeContextClass() {
    return class FakeContext {
        constructor() {
            this.state = 'running';
            this.sampleRate = 48000;
            this.destination = {};
        }
        createAnalyser() {
            return {
                smoothingTimeConstant: 0, fftSize: 2048, frequencyBinCount: 1024,
                minDecibels: -240, maxDecibels: -10,
                connect() {}, disconnect() {}, getFloatTimeDomainData() {}, getFloatFrequencyData() {}
            };
        }
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
        createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
        addEventListener() {}
        removeEventListener() {}
        close() { this.state = 'closed'; }
        resume() { this.state = 'running'; return Promise.resolve(); }
    };
}

function sine(amp) {
    const samples = new Float32Array(2048);
    for (let i = 0; i < samples.length; i++) samples[i] = amp * Math.sin(i * 0.21);
    return samples;
}

function inputEvent(samples) {
    return { inputBuffer: { numberOfChannels: 1, getChannelData() { return samples; } } };
}

function feed(meter, samples, count) {
    for (let i = 0; i < count; i++) meter.processAudioFrame(inputEvent(samples));
}

async function startMeter(search) {
    const FakeContext = createFakeContextClass();
    const env = createEnv(search);
    const ctx = loadMeter(env, {
        navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack()) } },
        AudioContext: FakeContext
    });
    ctx.window.AudioContext = FakeContext;
    vm.runInContext('window.AudioContext = AudioContext;', ctx);
    await ctx.SoundMeter.startMeter();
    return { env, meter: ctx.SoundMeter };
}

describe('Capture warmup and DSP self-test', () => {
    it('keeps Firefox-like first near-zero frames out of formal Min/Max', async () => {
        const { env, meter } = await startMeter();
        meter.maybeInitDiagnostics();
        const tiny = new Float32Array(2048);
        tiny[0] = 1e-12;
        meter.processAudioFrame(inputEvent(tiny));
        assert.equal(meter.warmupActive, true);
        assert.equal(meter.minValue, Infinity);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('statusText').textContent, 'Initializing microphone…');
        assert.ok(meter.diag.firstAudioFrames.length >= 1);
        meter.stopMeter();
    });

    it('does not let the -93 / 8.2 / 62 dB startup transition pollute Min', async () => {
        const { env, meter } = await startMeter();
        const near = new Float32Array(2048);
        near[0] = 1e-12;
        meter.processAudioFrame(inputEvent(near));
        meter.processAudioFrame(inputEvent(sine(0.00025)));
        feed(meter, sine(0.02), 10);
        assert.equal(meter.warmupActive, false);
        assert.ok(meter.minValue > 40, 'startup 8.2 dB transition must stay out of formal Min');
        assert.ok(Number(env.elements.get('minValue').textContent) > 40);
        meter.stopMeter();
    });

    it('does not mark formal stats incomplete for warmup-only anomalies', async () => {
        const { meter } = await startMeter();
        feed(meter, new Float32Array(2048), 4);
        assert.equal(meter.warmupActive, true);
        assert.equal(meter.statsIncomplete, false);
        assert.ok(meter.warmupAbnormalFrames >= 1);
        meter.stopMeter();
    });

    it('stops immediately during warmup without creating a reportable session', async () => {
        const { meter } = await startMeter();
        feed(meter, sine(0.02), 3);
        assert.equal(meter.warmupActive, true);
        const context = meter.audioContext;
        const track = meter.mediaStream.getTracks()[0];
        meter.stopMeter();
        assert.equal(meter.hasReportableSession(), false);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.mediaStream, null);
        assert.equal(meter.audioContext, null);
        assert.equal(meter.javascriptNode, null);
        assert.equal(context.state, 'closed');
        assert.equal(track.readyState, 'ended');
        assert.equal(meter.warmupActive, false);
    });

    it('reports session A-weighting correction from accumulated session energy', async () => {
        const { env, meter } = await startMeter();
        meter.maybeInitDiagnostics();
        assert.match(meter.buildDiagnosticsText(), /session A-weighting correction dB: --/);
        feed(meter, sine(0.02), 8);
        assert.equal(meter.warmupActive, false);
        assert.match(meter.buildDiagnosticsText(), /session A-weighting correction dB: --/);

        // Low-frequency-heavy frames followed by a 1 kHz-like frame.
        const low = new Float32Array(2048);
        for (let i = 0; i < low.length; i++) low[i] = 0.02 * Math.sin(2 * Math.PI * 100 * i / 48000);
        const mid = new Float32Array(2048);
        for (let i = 0; i < mid.length; i++) mid[i] = 0.02 * Math.sin(2 * Math.PI * 1000 * i / 48000);
        feed(meter, low, 6);
        meter.processAudioFrame(inputEvent(mid));

        const expected = meter.getSessionAWeightedDigitalDb() - meter.getSessionUnweightedDigitalDb();
        const sessionCorrection = meter.getSessionAWeightingCorrectionDb();
        assert.ok(Math.abs(sessionCorrection - expected) < 1e-9);
        const lastFrame = meter.diag.lastCompute.weightingCorrectionDb;
        assert.ok(Math.abs(sessionCorrection - lastFrame) > 1, 'session correction must not be the last frame value');
        const text = meter.buildDiagnosticsText();
        assert.ok(text.indexOf('session A-weighting correction dB: ' + expected.toFixed(2)) >= 0);
        assert.match(text, /A-weighting correction \(dB\): /);

        meter.stopMeter();
        assert.ok(Math.abs(meter.getSessionAWeightingCorrectionDb() - expected) < 1e-9);

        meter.clearStoppedSessionToIdle();
        assert.equal(meter.getSessionAWeightingCorrectionDb(), null);
        assert.match(meter.buildDiagnosticsText(), /session A-weighting correction dB: --/);
        assert.equal(env.elements.get('minValue').textContent, '--');
    });

    it('enables development diagnostics only on localhost', async () => {
        const search = '?diag=1&selfTest=1&stereoDiag=1&offsetTest=80';
        ['realtimesoundmeter.org', 'www.realtimesoundmeter.org', 'soundmeter.pages.dev', 'localhost.example.com'].forEach((hostname) => {
            const env = createEnv(search, hostname);
            env.windowObj.sessionStorage = null;
            const store = {};
            const ctx = loadMeter(env, {
                localStorage: {
                    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
                    setItem(k, v) { store[k] = String(v); },
                    removeItem(k) { delete store[k]; }
                }
            });
            const meter = ctx.SoundMeter;
            meter.init(meter.translations);
            assert.equal(meter.isDiagnosticsHost(), false, hostname);
            assert.equal(meter.isDiagnosticsRequested(), false, hostname);
            assert.equal(meter.isSelfTestRequested(), false, hostname);
            assert.equal(meter.isStereoDiagRequested(), false, hostname);
            assert.equal(meter.diag, null, hostname);
            assert.equal(meter.readDevelopmentUrlOffsetDb(), null, hostname);
            assert.equal(meter.readDevelopmentTestOffsetDb(), null, hostname);
            assert.equal(meter.applyDevelopmentTestOffsetDb(80), false, hostname);
            assert.equal(meter.loadCalibrationOffsetDb(), 120, hostname);
            assert.equal(meter.runDspSelfTest(), null, hostname);
            assert.equal(meter.lastSelfTestResults, null, hostname);
        });

        ['localhost', '127.0.0.1', '[::1]'].forEach((hostname) => {
            const env = createEnv(search, hostname);
            const meter = loadMeter(env).SoundMeter;
            assert.equal(meter.isDiagnosticsHost(), true, hostname);
            assert.equal(meter.isDiagnosticsRequested(), true, hostname);
            assert.equal(meter.isSelfTestRequested(), true, hostname);
            assert.equal(meter.isStereoDiagRequested(), true, hostname);
            assert.equal(meter.readDevelopmentUrlOffsetDb(), 80, hostname);
        });
    });

    it('ignores a repeated Start while warmup is running', async () => {
        const { meter } = await startMeter();
        feed(meter, sine(0.02), 2);
        const stream = meter.mediaStream;
        const result = await meter.startMeter();
        assert.equal(result.started, false);
        assert.equal(meter.mediaStream, stream);
        assert.equal(meter.warmupActive, true);
        meter.stopMeter();
    });

    it('resets formal stats without repeating capture warmup', async () => {
        const { meter } = await startMeter();
        feed(meter, sine(0.02), 12);
        assert.equal(meter.warmupActive, false);
        assert.ok(meter.validTimeSec > 0);
        const stream = meter.mediaStream;
        meter.resetMeasurement();
        assert.equal(meter.warmupActive, false);
        assert.equal(meter.mediaStream, stream);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.minValue, Infinity);
        assert.equal(meter.maxValue, -Infinity);
        assert.equal(meter.sessionSumAPowerTime, 0);
        assert.equal(meter.sessionSumUnweightedPowerTime, 0);
        assert.equal(meter.firstMeasuredDb, null);
        assert.equal(meter.getSessionLeqDb(), null);
        assert.equal(meter.getSessionAWeightingCorrectionDb(), null);
        meter.processAudioFrame(inputEvent(sine(0.02)));
        assert.ok(meter.lastValidDb > 0);
        meter.stopMeter();
    });

    it('keeps genuine low-level audio after warmup', async () => {
        const { meter } = await startMeter();
        feed(meter, sine(0.0008 / Math.sqrt(10)), 16);
        assert.equal(meter.warmupActive, false);
        assert.ok(meter.minValue > 0 && meter.minValue < 50);
        assert.ok(meter.getSessionLeqDb() > 0);
        meter.stopMeter();
    });

    it('marks formal measurement incomplete after a post-warmup interrupt', async () => {
        const { env, meter } = await startMeter();
        feed(meter, sine(0.02), 12);
        const validBefore = meter.validTimeSec;
        feed(meter, new Float32Array(2048), 4);
        assert.equal(meter.statsIncomplete, true);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(meter.validTimeSec, validBefore);
        meter.stopMeter();
    });

    it('counts only post-warmup frames toward valid measurement duration', async () => {
        const { meter } = await startMeter();
        feed(meter, sine(0.02), 8);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.warmupActive, false);
        feed(meter, sine(0.02), 5);
        const expected = 5 * 2048 / 48000;
        assert.ok(Math.abs(meter.validTimeSec - expected) < 1e-9);
        meter.stopMeter();
    });

    it('runs the DSP self-test without touching calibration or live session state', () => {
        const store = { soundmeter_calibration_offset_db: '97', soundmeter_calibration_version: '3' };
        let gaCalls = 0;
        const env = createEnv('?diag=1&selfTest=1');
        const ctx = loadMeter(env, {
            localStorage: {
                getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
                setItem(k, v) { store[k] = String(v); },
                removeItem(k) { delete store[k]; }
            },
            gtag() { gaCalls += 1; }
        });
        ctx.SoundMeter.calibrationOffsetDb = 97;
        ctx.SoundMeter.validTimeSec = 4.2;
        ctx.SoundMeter.minValue = 41.5;
        ctx.SoundMeter.sessionPeakAbs = 0.33;
        ctx.SoundMeter.sessionSampleCount = 12;
        env.elements.get('statusText').textContent = 'Click Start to Measure';
        ctx.SoundMeter.maybeInitSelfTest();
        const results = ctx.SoundMeter.runDspSelfTest();
        assert.ok(results.rows.length > 10);
        assert.equal(store.soundmeter_calibration_offset_db, '97');
        assert.equal(ctx.SoundMeter.calibrationOffsetDb, 97);
        assert.equal(ctx.SoundMeter.validTimeSec, 4.2);
        assert.equal(ctx.SoundMeter.minValue, 41.5);
        assert.equal(ctx.SoundMeter.sessionPeakAbs, 0.33);
        assert.equal(ctx.SoundMeter.sessionSampleCount, 12);
        assert.equal(env.elements.get('statusText').textContent, 'Click Start to Measure');
        assert.equal(gaCalls, 0);
        const oneK = results.rows.find((row) => row.signal === '1000 Hz sine' && row.sampleRate === 48000);
        assert.ok(oneK);
        assert.ok(Math.abs(oneK.aWeightingCorrection) < 1.5);
        assert.equal(results.failCount, 0, JSON.stringify(results.rows.filter((row) => !row.pass), null, 2));
    });

    it('keeps warmup status text on all 16 language homepages', () => {
        PAGES.forEach((rel) => {
            const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            assert.match(html, /statusMicWarmup:/);
            assert.match(html, /sound-meter\.js\?v=5d1/);
        });
    });
});
