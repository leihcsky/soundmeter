'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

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
        setAttribute() {},
        click() {}
    };
}

function createEnv(location) {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'resetBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar',
        'reportDate', 'reportTime', 'reportStart', 'reportEnd', 'reportDuration',
        'reportAvg', 'reportAvgLabelValue', 'reportMin', 'reportMax', 'reportCalibration',
        'reportIntegrity', 'reportHistoryNote', 'reportWarning', 'reportStatus',
        'reportMetricLabel', 'reportEstimateNote',
        'soundmeter-diag-panel', 'soundmeter-diag-body', 'soundmeter-diag-copy'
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
        location: location || { hostname: 'localhost', search: '?diag=1' },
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
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || { userAgent: extras.userAgent || '' },
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: {
            store: { soundmeter_diag: '1' },
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); },
            removeItem(k) { delete this.store[k]; }
        },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext
    };
    context.window.document = context.document;
    context.window.AudioVisualizer = extras.visualizer;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        startBtnStart: 'Start Measuring',
        startBtnStop: 'Stop Measuring',
        statusStopped: 'Stopped',
        statusWaitingFirstReading: 'Waiting for a valid microphone signal…',
        statusOutOfRange: 'Outside estimated display range',
        statusSignalInterrupted: 'Microphone signal interrupted',
        errorNoSignal: 'No microphone signal. Check your input device.',
        statusQuiet: 'Quiet',
        statusModerate: 'Moderate',
        statusElevated: 'Elevated',
        statusLoud: 'Loud',
        statusVeryLoud: 'Very Loud'
    };
    return context;
}

function makeTrack(settings, extras) {
    extras = extras || {};
    return {
        readyState: 'live',
        muted: false,
        enabled: true,
        kind: 'audio',
        label: extras.label || 'Test Microphone',
        stopped: 0,
        stop() { this.stopped += 1; this.readyState = 'ended'; },
        getSettings() { return settings; },
        getCapabilities() { return extras.capabilities || { echoCancellation: [true, false] }; },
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
            this.sampleRate = hooks.sampleRate || 48000;
            this.destination = {};
            this.closed = false;
        }
        createAnalyser() {
            return {
                smoothingTimeConstant: 0,
                fftSize: 2048,
                frequencyBinCount: 1024,
                minDecibels: -240,
                maxDecibels: -10,
                connect() {},
                disconnect() {},
                getFloatTimeDomainData() {},
                getFloatFrequencyData() {}
            };
        }
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
        createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
        addEventListener() {}
        removeEventListener() {}
        close() { this.closed = true; this.state = 'closed'; }
        resume() { this.state = 'running'; return Promise.resolve(); }
    };
}

function sine(amp, n) {
    const samples = new Float32Array(n || 2048);
    for (let i = 0; i < samples.length; i++) samples[i] = amp * Math.sin(i * 0.21);
    return samples;
}

function inputEvent(samples, extraChannels) {
    const channels = [samples].concat(extraChannels || []);
    return {
        inputBuffer: {
            numberOfChannels: channels.length,
            getChannelData(index) { return channels[index] || channels[0]; }
        }
    };
}

function attachLiveMeter(meter, offset) {
    meter.isRunning = true;
    meter.awaitingFirstValidFrame = true;
    meter.calibrationOffsetDb = offset == null ? 110 : offset;
    meter.sessionCalibrationOffsetDb = meter.calibrationOffsetDb;
    meter.audioContext = { sampleRate: 48000, state: 'running' };
    meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: false }] };
    meter.levelAnalyser = { fftSize: 2048, frequencyBinCount: 1024 };
    meter.sessionWallStartedAt = 0;
    meter.nowMs = () => meter.validTimeSec * 1000;
    meter.renderSessionStatistics();
}

function feed(meter, samples, count) {
    for (let i = 0; i < (count || 1); i++) meter.processAudioFrame(inputEvent(samples));
}

describe('Measurement accuracy hotfix', () => {
    it('keeps Current/Min/Max/Avg as -- until a reportable reading arrives', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        meter.maybeInitDiagnostics();
        feed(meter, new Float32Array(2048), 3);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.equal(env.elements.get('avgValue').textContent, '--');
        assert.match(env.elements.get('statusText').textContent, /Waiting for a valid microphone signal/);
        assert.equal(meter.minValue, Infinity);
    });

    it('does not treat a first tiny non-zero block as a trusted Min reading', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        meter.maybeInitDiagnostics();
        const tiny = new Float32Array(2048);
        tiny[0] = 1e-12;
        feed(meter, tiny, 1);
        const frame = meter.diag.lastCompute;
        assert.equal(frame.valid, true);
        assert.ok(frame.dbBeforeClamp < 0);
        assert.equal(frame.reportable, false);
        assert.equal(frame.includeInMinMax, false);
        assert.equal(meter.minValue, Infinity);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.notEqual(env.elements.get('minValue').textContent, frame.dbBeforeClamp.toFixed(1));
        assert.equal(meter.diag.startupAbnormalFrameCount >= 1, true);
        assert.equal(meter.diag.firstReportableFrame, null);
    });

    it('does not keep a mid-session extreme low anomaly in Min', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        feed(meter, sine(0.02), 12);
        const minAfterNormal = meter.minValue;
        const currentAfterNormal = env.elements.get('decibelValue').textContent;
        assert.ok(minAfterNormal > 0);
        const tiny = new Float32Array(2048);
        tiny[3] = 1e-12;
        feed(meter, tiny, 1);
        assert.equal(meter.minValue, minAfterNormal);
        assert.ok(meter.minValue > 0);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('statusText').textContent, 'Outside estimated display range');
        feed(meter, sine(0.02), 4);
        assert.ok(meter.minValue > 0);
        assert.notEqual(env.elements.get('decibelValue').textContent, '--');
        assert.ok(Math.abs(Number(env.elements.get('decibelValue').textContent) - Number(currentAfterNormal)) < 8);
    });

    it('marks above-range readings without writing them into Min/Max', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 200);
        meter.maybeInitDiagnostics();
        feed(meter, sine(0.2), 6);
        const analyzed = meter.diag.lastCompute;
        assert.ok(analyzed.dbBeforeClamp > 130);
        assert.equal(analyzed.status, 'out_of_range');
        assert.equal(analyzed.includeInMinMax, false);
        assert.equal(meter.maxValue, -Infinity);
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.notEqual(analyzed.displayDb, 130);
    });

    it('keeps normal low-level valid audio in Min/Max and Leq', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        meter.maybeInitDiagnostics();
        feed(meter, sine(0.0008), 20);
        assert.equal(meter.diag.lastCompute.reportable, true);
        assert.ok(meter.minValue > 0 && meter.minValue < 50);
        assert.ok(meter.getSessionLeqDb() > 0);
        assert.ok(meter.validTimeSec > 0);
        assert.notEqual(env.elements.get('avgValue').textContent, '--');
    });

    it('does not raise Leq by dropping quiet valid samples', () => {
        const env = createEnv();
        const mixed = loadMeter(env).SoundMeter;
        attachLiveMeter(mixed, 110);
        feed(mixed, sine(0.0008), 40);
        feed(mixed, sine(0.02), 40);
        const mixedLeq = mixed.getSessionLeqDb();

        const loudOnly = loadMeter(createEnv()).SoundMeter;
        attachLiveMeter(loudOnly, 110);
        feed(loudOnly, sine(0.02), 40);
        const loudLeq = loudOnly.getSessionLeqDb();

        assert.ok(mixed.validTimeSec > loudOnly.validTimeSec);
        assert.ok(mixedLeq < loudLeq, 'quiet valid energy must remain in Leq');
    });

    it('records out-of-range integrity without converting the estimate to 0/20/30', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        meter.maybeInitDiagnostics();
        feed(meter, sine(0.02), 8);
        const tiny = new Float32Array(2048);
        tiny[1] = 1e-12;
        feed(meter, tiny, 1);
        assert.equal(meter.hadOutOfRange, true);
        assert.equal(meter.statsIncomplete, true);
        assert.ok(meter.diag.lowestEstimatedDb < 0);
        assert.notEqual(meter.diag.lastCompute.displayDb, 0);
        assert.notEqual(meter.diag.lastCompute.displayDb, 20);
        assert.notEqual(meter.diag.lastCompute.displayDb, 30);
        const event = meter.diag.anomalyEvents[meter.diag.anomalyEvents.length - 1];
        assert.equal(event.status, 'out_of_range');
        assert.equal(event.includeInMinMax, false);
        assert.equal(event.includeInLeq, true);
        assert.ok(Object.prototype.hasOwnProperty.call(event, 'rawRms'));
        assert.ok(Object.prototype.hasOwnProperty.call(event, 'dbBeforeClamp'));
    });

    it('keeps a capture snapshot after Stop and still releases the microphone immediately', async () => {
        const settings = {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: 48000,
            channelCount: 1,
            sampleSize: 16,
            latency: 0.01,
            deviceId: 'secret-device-id-123456',
            groupId: 'secret-group'
        };
        const track = makeTrack(settings, { label: 'Firefox Mic' });
        const FakeContext = createFakeContextClass({ sampleRate: 48000 });
        const env = createEnv();
        const ctx = loadMeter(env, {
            userAgent: 'Mozilla/5.0 Firefox/133.0',
            navigator: {
                userAgent: 'Mozilla/5.0 Firefox/133.0',
                mediaDevices: {
                    getUserMedia: async () => makeStream(track),
                    getSupportedConstraints() {
                        return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, sampleRate: true };
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        ctx.SoundMeter.maybeInitDiagnostics();
        await ctx.SoundMeter.startMeter();
        ctx.SoundMeter.processAudioFrame(inputEvent(sine(0.02)));
        const liveText = env.elements.get('soundmeter-diag-body').textContent;
        assert.match(liveText, /Firefox 133/);
        assert.match(liveText, /Firefox Mic/);
        ctx.SoundMeter.stopMeter();
        assert.equal(track.stopped, 1);
        assert.equal(ctx.SoundMeter.mediaStream, null);
        assert.equal(ctx.SoundMeter.audioContext, null);
        ctx.SoundMeter.renderDiagnostics();
        const stopped = env.elements.get('soundmeter-diag-body').textContent;
        assert.match(stopped, /resource state: released/);
        assert.match(stopped, /AudioContext sampleRate: 48000/);
        assert.match(stopped, /MediaStreamTrack sampleRate: 48000/);
        assert.match(stopped, /channelCount: 1/);
        assert.match(stopped, /sampleSize: 16/);
        assert.match(stopped, /latency: 0.01/);
        assert.match(stopped, /echoCancellation: false/);
        assert.doesNotMatch(stopped, /secret-device-id-123456/);
        assert.match(stopped, /deviceId: present/);
        const copied = await ctx.SoundMeter.copyDiagnostics();
        assert.match(copied, /Copy diagnostics|Firefox 133|resource state: released/);
        assert.match(copied, /requested constraints:/);
        assert.match(copied, /getSupportedConstraints\(\)/);
    });

    it('exposes Chrome capture diagnostics without UA-based level correction', async () => {
        const settings = {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: 44100,
            channelCount: 1,
            deviceId: 'chrome-device'
        };
        const track = makeTrack(settings, { label: 'Chrome Mic' });
        const FakeContext = createFakeContextClass({ sampleRate: 44100 });
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: {
                userAgent: 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36',
                mediaDevices: {
                    getUserMedia: async () => makeStream(track),
                    getSupportedConstraints() { return { echoCancellation: true, channelCount: true }; }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        ctx.SoundMeter.maybeInitDiagnostics();
        await ctx.SoundMeter.startMeter();
        const text = env.elements.get('soundmeter-diag-body').textContent;
        assert.match(text, /Chrome 131/);
        assert.match(text, /Chrome Mic/);
        assert.match(text, /AudioContext sampleRate: 44100/);
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.doesNotMatch(src, /Firefox.*- ?10/);
        assert.doesNotMatch(src, /userAgent[\s\S]{0,80}calibrationOffsetDb/);
        ctx.SoundMeter.stopMeter();
    });

    it('clears anomaly diagnostics on Reset and starts a new session', async () => {
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(makeTrack({ echoCancellation: false })) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);
        ctx.SoundMeter.maybeInitDiagnostics();
        await ctx.SoundMeter.startMeter();
        const tiny = new Float32Array(2048);
        tiny[0] = 1e-12;
        ctx.SoundMeter.processAudioFrame(inputEvent(tiny));
        ctx.SoundMeter.processAudioFrame(inputEvent(sine(0.02)));
        assert.ok(ctx.SoundMeter.diag.anomalyEvents.length > 0);
        ctx.SoundMeter.resetMeasurement();
        assert.equal(ctx.SoundMeter.minValue, Infinity);
        assert.equal(ctx.SoundMeter.hadOutOfRange, false);
        assert.equal(ctx.SoundMeter.diag.anomalyEvents.length, 0);
        assert.equal(ctx.SoundMeter.diag.belowRangeCount, 0);
        assert.equal(env.elements.get('minValue').textContent, '--');
        ctx.SoundMeter.stopMeter();
    });

    it('keeps report min/avg/max aligned with the frozen page snapshot', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        feed(meter, sine(0.01), 10);
        const tiny = new Float32Array(2048);
        tiny[0] = 1e-12;
        feed(meter, tiny, 1);
        feed(meter, sine(0.03), 10);
        meter.isRunning = false;
        meter.sessionStartedAtMs = Date.now();
        meter.sessionEndedAtMs = Date.now();
        const snap = meter.freezeSessionSnapshot();
        meter.renderSessionStatistics();
        meter.fillReportFromSnapshot(snap);
        assert.equal(env.elements.get('reportMin').textContent, env.elements.get('minValue').textContent);
        assert.equal(env.elements.get('reportMax').textContent, env.elements.get('maxValue').textContent);
        assert.equal(env.elements.get('reportAvg').textContent, env.elements.get('avgValue').textContent);
        assert.ok(Number(snap.minValue) > 0);
        assert.equal(snap.hadOutOfRange, true);
        assert.notEqual(env.elements.get('minValue').textContent, '--');
    });

    it('downmixes multi-channel processor input instead of dropping extra channels', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        attachLiveMeter(meter, 110);
        const left = sine(0.02);
        const right = sine(0.02);
        feed(meter, left, 4);
        const monoDb = meter.lastValidDb;

        const mixedMeter = loadMeter(createEnv()).SoundMeter;
        attachLiveMeter(mixedMeter, 110);
        for (let i = 0; i < 4; i++) mixedMeter.processAudioFrame(inputEvent(left, [right]));
        assert.ok(Math.abs(mixedMeter.lastValidDb - monoDb) < 0.2);

        const silentRight = loadMeter(createEnv()).SoundMeter;
        attachLiveMeter(silentRight, 110);
        for (let i = 0; i < 4; i++) silentRight.processAudioFrame(inputEvent(left, [new Float32Array(2048)]));
        assert.ok(silentRight.lastValidDb < monoDb - 4);
    });
});
