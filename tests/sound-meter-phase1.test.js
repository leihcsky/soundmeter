'use strict';

const { describe, it, beforeEach } = require('node:test');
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
        classList: {
            add() {},
            remove() {},
            toggle() {},
            contains() { return false; }
        },
        addEventListener() {},
        querySelector() { return { className: '', textContent: '' }; },
        appendChild() {},
        setAttribute() {}
    };
}

function createEnv() {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'decibelValue', 'exposureWarning',
        'exposureTime', 'statusIcon', 'levelBar'
    ].forEach((id) => elements.set(id, makeEl(id)));

    const listeners = {};
    const document = {
        documentElement: { lang: 'en' },
        body: makeEl('body'),
        getElementById(id) { return elements.get(id) || null; },
        createElement(tag) { return makeEl(tag); },
        visibilityState: 'visible',
        addEventListener() {}
    };

    const windowObj = {
        innerWidth: 1280,
        location: { hostname: 'localhost', search: '?diag=1' },
        dispatchEvent() { return true; },
        addEventListener(type, fn) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(fn);
        }
    };

    return { document, windowObj, elements, listeners };
}

function makeTrack(settings) {
    const track = {
        readyState: 'live',
        muted: false,
        enabled: true,
        stopped: 0,
        _ended: [],
        stop() {
            this.stopped += 1;
            this.readyState = 'ended';
        },
        getSettings() { return settings; },
        addEventListener(type, fn) {
            if (type === 'ended') this._ended.push(fn);
        },
        removeEventListener(type, fn) {
            this._ended = this._ended.filter((item) => item !== fn);
        },
        emitEnded() {
            this.readyState = 'ended';
            this._ended.slice().forEach((fn) => fn());
        }
    };
    return track;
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
        URLSearchParams,
        parseFloat,
        setInterval() { return 1; },
        clearInterval() {},
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: {
            store: {},
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); },
            removeItem(k) { delete this.store[k]; }
        },
        alert(msg) { context.__alerts.push(msg); },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext,
        __alerts: []
    };
    context.window.document = context.document;
    context.window.AudioVisualizer = extras.visualizer || undefined;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        startBtnStart: 'Start Measuring',
        startBtnStop: 'Stop Measuring',
        statusStopped: 'Stopped',
        statusQuiet: 'Quiet',
        statusModerate: 'Moderate',
        statusElevated: 'Elevated',
        statusLoud: 'Loud',
        statusVeryLoud: 'Very Loud',
        warningVeryQuiet: 'quiet',
        warningSafe: 'safe',
        warningExtended: 'extended',
        warning8h: '8h',
        warning4h: '4h',
        warning2h: '2h',
        warning1h: '1h',
        warning30m: '30m',
        warning15m: '15m',
        warning7m: '7m',
        warning3m: '3m',
        warning1m: '1m',
        warningLess1m: '<1m',
        warningImmediate: 'now',
        labelStatus: 'Status',
        labelCaution: 'Caution',
        labelWarning: 'Warning',
        labelDanger: 'Danger',
        errorMic: 'Unable to access microphone. Please ensure you have granted microphone permissions.'
    };
    return context;
}

function attachAnalyser(meter, samples) {
    meter.levelAnalyser = {
        fftSize: samples.length,
        frequencyBinCount: 4,
        minDecibels: -120,
        getFloatTimeDomainData(target) { target.set(samples); },
        getFloatFrequencyData(target) { target.fill(-40); }
    };
    meter.aWeightPowerWeights = new Float32Array([1, 1, 1, 1]);
    meter.timeDomainData = new Float32Array(samples.length);
    meter.audioContext = { sampleRate: 48000, state: 'running' };
    meter.calibrationOffsetDb = 80;
}

describe('Phase 1 capture, invalid frames, diagnostics, lifecycle', () => {
    let env;
    let ctx;

    beforeEach(() => {
        env = createEnv();
        ctx = loadMeter(env);
    });

    it('missing getSettings fields stay unknown, not false', () => {
        const meter = ctx.SoundMeter;
        assert.equal(meter.flagConstraint({}, 'echoCancellation'), 'unknown');
        assert.equal(meter.flagConstraint({ echoCancellation: false }, 'echoCancellation'), 'false');
        assert.equal(meter.flagConstraint({ echoCancellation: true }, 'echoCancellation'), 'true');
    });

    it('quiet non-zero input is valid and is not treated as a fault', () => {
        const meter = ctx.SoundMeter;
        const samples = new Float32Array(8);
        samples[0] = 0.0008;
        attachAnalyser(meter, samples);
        const frame = meter.analyzeFrame();
        assert.equal(frame.valid, true);
        assert.equal(frame.fallback, null);
        assert.ok(frame.rawRms > 0);
        assert.notEqual(frame.displayDb, 25);
    });

    it('all-zero / muted / suspended / non-finite frames do not invent a reading', () => {
        const meter = ctx.SoundMeter;
        attachAnalyser(meter, new Float32Array(8));
        assert.equal(meter.analyzeFrame().reason, 'all_zero');
        assert.equal(meter.computeDbAEstimate(), null);

        attachAnalyser(meter, new Float32Array([0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01]));
        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: true }] };
        assert.equal(meter.analyzeFrame().reason, 'track_muted');

        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: false }] };
        meter.audioContext.state = 'suspended';
        assert.equal(meter.analyzeFrame().reason, 'context_suspended');

        meter.audioContext.state = 'running';
        const bad = new Float32Array(8);
        bad[2] = Number.NaN;
        attachAnalyser(meter, bad);
        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: false }] };
        assert.equal(meter.analyzeFrame().reason, 'non_finite');
    });

    it('below-display-range estimates stay unclamped and are counted separately from invalid input', () => {
        const meter = ctx.SoundMeter;
        meter.maybeInitDiagnostics();
        const samples = new Float32Array(8);
        samples[0] = 1e-8;
        attachAnalyser(meter, samples);
        meter.calibrationOffsetDb = 10;
        const frame = meter.analyzeFrame();
        assert.equal(frame.valid, true);
        assert.ok(frame.dbBeforeClamp < 0);
        assert.equal(frame.displayDb, frame.dbBeforeClamp);
        meter.noteDiagAudioFrame(frame);
        assert.equal(meter.diag.clampedLowCount, 1);
        assert.equal(meter.diag.fallbackCount, 0);
        assert.equal(meter.diag.invalidFrames, 0);
    });

    it('diagnostic cache keeps 30s of summaries, tracks zeros/jumps, and does not store audio', () => {
        const meter = ctx.SoundMeter;
        meter.maybeInitDiagnostics();
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };

        meter.noteDiagAudioFrame({
            valid: true, status: 'valid', displayDb: 0, dbBeforeClamp: 0, rawDbFs: -80
        });
        meter.noteDiagAudioFrame({
            valid: true, status: 'valid', displayDb: 0, dbBeforeClamp: 0, rawDbFs: -79
        });
        meter.noteDiagAudioFrame({
            valid: false, status: 'interrupted', reason: 'all_zero', fallback: 'all_zero', rawDbFs: null
        });
        meter.noteDiagAudioFrame({
            valid: true, status: 'valid', displayDb: 55, dbBeforeClamp: 55, rawDbFs: -25
        });
        meter.noteDiagAudioFrame({
            valid: true, status: 'valid', displayDb: 80, dbBeforeClamp: 80, rawDbFs: -10
        });

        assert.equal(meter.diag.zeroReadingCount, 2);
        assert.ok(meter.diag.longestZeroMs > 0);
        assert.equal(meter.diag.fallbackCount, 1);
        assert.equal(meter.diag.minRawDbFs, -80);
        assert.equal(meter.diag.maxRawDbFs, -10);
        assert.equal(meter.diag.lastAnomaly.kind, 'jump');
        assert.ok(meter.diag.samples.length >= 5);
        meter.diag.samples[0].t = Date.now() - 31000;
        meter.pruneDiagSamples(Date.now());
        assert.ok(meter.diag.samples.every((sample) => sample.t >= Date.now() - 30000));
        assert.equal(Object.prototype.hasOwnProperty.call(meter.diag.samples[0], 'pcm'), false);
    });

    it('reads chart state from the top-level AudioVisualizer binding, not only window.AudioVisualizer', () => {
        const visualizer = {
            historyData: [0, 0, 61],
            getHistoryStatus() {
                return { length: 3, liveCount: 1, placeholderCount: 2, gapCount: 0, placeholderOnly: false };
            }
        };
        const local = loadMeter(env, { visualizer: null });
        vm.runInContext('var AudioVisualizer = { getHistoryStatus() { return { length: 4, liveCount: 0, placeholderCount: 4, gapCount: 0, placeholderOnly: true }; }, historyData: [0,0,0,0] };', local);
        local.SoundMeter.maybeInitDiagnostics();
        const text = local.SoundMeter.readHistoryDiag();
        assert.match(text, /placeholder only/);
        assert.doesNotMatch(text, /unavailable/);

        ctx.window.AudioVisualizer = visualizer;
        ctx.SoundMeter.maybeInitDiagnostics();
        assert.match(ctx.SoundMeter.readHistoryDiag(), /live=1/);
    });

    it('stopMeter releases tracks and ignores a stale audio callback from the previous session', async () => {
        const track = makeTrack({ echoCancellation: false });
        const stream = {
            getTracks: () => [track],
            getAudioTracks: () => [track]
        };
        let processHandler = null;
        class FakeContext {
            constructor() {
                this.state = 'running';
                this.sampleRate = 48000;
                this.destination = {};
                this.closed = false;
            }
            createAnalyser() {
                return {
                    smoothingTimeConstant: 0,
                    fftSize: 2048,
                    frequencyBinCount: 8,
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
                return {
                    connect() {},
                    disconnect() {},
                    set onaudioprocess(fn) { processHandler = fn; },
                    get onaudioprocess() { return processHandler; }
                };
            }
            createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
            addEventListener() {}
            removeEventListener() {}
            close() { this.closed = true; this.state = 'closed'; }
            resume() { return Promise.resolve(); }
        }

        const localEnv = createEnv();
        const local = loadMeter(localEnv, {
            navigator: {
                mediaDevices: {
                    getUserMedia: async () => stream
                }
            },
            AudioContext: FakeContext
        });
        local.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', local);

        await local.SoundMeter.startMeter();
        assert.equal(local.SoundMeter.isRunning, true);
        const stale = processHandler;
        local.SoundMeter.validTimeSec = 3;
        local.SoundMeter.integratedBlockCount = 3;
        local.SoundMeter.stopMeter();
        assert.equal(track.stopped, 1);
        assert.equal(local.SoundMeter.mediaStream, null);
        const before = local.SoundMeter.validTimeSec;
        const blocks = local.SoundMeter.integratedBlockCount;
        if (typeof stale === 'function') stale();
        assert.equal(local.SoundMeter.validTimeSec, before);
        assert.equal(local.SoundMeter.integratedBlockCount, blocks);
    });

    it('constraint failure falls back once to browser default audio', async () => {
        const calls = [];
        const track = makeTrack({});
        const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
        const meterCtx = loadMeter(createEnv(), {
            navigator: {
                mediaDevices: {
                    async getUserMedia(constraints) {
                        calls.push(constraints);
                        if (constraints.audio && constraints.audio.echoCancellation) {
                            const err = new Error('overconstrained');
                            err.name = 'OverconstrainedError';
                            throw err;
                        }
                        return stream;
                    }
                }
            }
        });
        meterCtx.SoundMeter.captureMode = 'processing_off';
        const got = await meterCtx.SoundMeter.acquireStream();
        assert.equal(got, stream);
        assert.equal(calls.length, 2);
        assert.equal(meterCtx.SoundMeter.constraintFallbackUsed, true);
        assert.equal(calls[1].audio, true);
    });
});
