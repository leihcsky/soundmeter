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
        location: { hostname: 'example.com', search: '' },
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
        URLSearchParams,
        parseFloat,
        setInterval,
        clearInterval,
        setTimeout,
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        alert() {},
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext
    };
    context.window.document = context.document;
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
        labelDanger: 'Danger'
    };
    return context;
}

function tone(amp, n) {
    const samples = new Float32Array(n || 64);
    for (let i = 0; i < samples.length; i++) samples[i] = amp * Math.sin(i * 0.37);
    return samples;
}

function attachLiveAnalyser(meter, samplesRef) {
    meter.levelAnalyser = {
        fftSize: samplesRef.current.length,
        frequencyBinCount: 8,
        minDecibels: -120,
        getFloatTimeDomainData(target) { target.set(samplesRef.current); },
        getFloatFrequencyData(target) { target.fill(-35); }
    };
    meter.aWeightPowerWeights = new Float32Array(8).fill(1);
    meter.timeDomainData = new Float32Array(samplesRef.current.length);
    meter.audioContext = meter.audioContext || { sampleRate: 48000, state: 'running' };
    meter.calibrationOffsetDb = 80;
    meter.isRunning = true;
    meter.mediaStream = {
        getAudioTracks: () => [{ readyState: 'live', muted: !!samplesRef.muted }]
    };
}

function feed(meter, samplesRef, samples, frames) {
    samplesRef.current = samples;
    meter.timeDomainData = new Float32Array(samples.length);
    meter.levelAnalyser.fftSize = samples.length;
    let last = null;
    for (let i = 0; i < frames; i++) last = meter.processAudioFrame();
    return last;
}

function makeTrack() {
    const listeners = { ended: [], mute: [], unmute: [] };
    return {
        readyState: 'live',
        muted: false,
        enabled: true,
        stopped: 0,
        stop() { this.stopped += 1; this.readyState = 'ended'; },
        getSettings() { return { echoCancellation: false, noiseSuppression: false, autoGainControl: false }; },
        addEventListener(type, fn) { if (listeners[type]) listeners[type].push(fn); },
        removeEventListener(type, fn) {
            if (listeners[type]) listeners[type] = listeners[type].filter((item) => item !== fn);
        },
        emit(type) { (listeners[type] || []).slice().forEach((fn) => fn()); }
    };
}

function makeStream(track) {
    return { getTracks: () => [track], getAudioTracks: () => [track] };
}

function createFakeContextClass(hooks) {
    hooks = hooks || {};
    return class FakeContext {
        constructor() {
            this.state = hooks.initialState || 'running';
            this.sampleRate = 48000;
            this.destination = {};
            this.closed = false;
            this._listeners = [];
            if (hooks.onCreate) hooks.onCreate(this);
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
            return { connect() {}, disconnect() {}, onaudioprocess: null };
        }
        createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
        addEventListener(type, fn) { if (type === 'statechange') this._listeners.push(fn); }
        removeEventListener(type, fn) {
            this._listeners = this._listeners.filter((item) => item !== fn);
        }
        setState(state) {
            this.state = state;
            this._listeners.slice().forEach((fn) => fn());
        }
        close() { this.closed = true; this.state = 'closed'; }
        resume() {
            if (hooks.resume) return hooks.resume(this);
            this.state = 'running';
            return Promise.resolve();
        }
    };
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Phase 1.1 smoothing reset, session ownership, suspend watchdog', () => {
    it('resets smoothing after a 10s all-zero interrupt in both directions', () => {
        const env = createEnv();
        const ctx = loadMeter(env);
        const meter = ctx.SoundMeter;
        const samplesRef = { current: tone(0.2), muted: false };
        attachLiveAnalyser(meter, samplesRef);

        feed(meter, samplesRef, tone(0.2), 40);
        const high = meter.lastValidDb;
        const sampleRate = meter.audioContext.sampleRate;
        const blockLength = samplesRef.current.length;
        const interruptFrames = Math.ceil(10 * sampleRate / blockLength);
        const interruptSec = interruptFrames * blockLength / sampleRate;
        assert.ok(interruptSec >= 10, 'interrupt duration must be computed from sampleRate and block length');
        feed(meter, samplesRef, new Float32Array(blockLength), interruptFrames);
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(meter.leqPower, null);
        const timeAfterInterrupt = meter.validTimeSec;
        feed(meter, samplesRef, tone(0.02), 1);
        const recoveredLow = meter.lastValidDb;

        const fresh = loadMeter(createEnv()).SoundMeter;
        const freshRef = { current: tone(0.02), muted: false };
        attachLiveAnalyser(fresh, freshRef);
        feed(fresh, freshRef, tone(0.02), 1);
        const freshLow = fresh.lastValidDb;

        assert.ok(high - recoveredLow > 10, 'recovered reading should reflect the new quieter input');
        assert.ok(Math.abs(recoveredLow - freshLow) < 0.6, 'first recovered frame should re-init, not inherit old power');
        assert.ok(meter.validTimeSec > timeAfterInterrupt);

        feed(meter, samplesRef, tone(0.02), 40);
        feed(meter, samplesRef, new Float32Array(blockLength), interruptFrames);
        feed(meter, samplesRef, tone(0.2), 1);
        const recoveredHigh = meter.lastValidDb;
        const freshHighMeter = loadMeter(createEnv()).SoundMeter;
        const highRef = { current: tone(0.2), muted: false };
        attachLiveAnalyser(freshHighMeter, highRef);
        feed(freshHighMeter, highRef, tone(0.2), 1);
        assert.ok(Math.abs(recoveredHigh - freshHighMeter.lastValidDb) < 0.6);
    });

    it('keeps smoothing across a normal continuous  high-to-low change', () => {
        const meter = loadMeter(createEnv()).SoundMeter;
        const samplesRef = { current: tone(0.2), muted: false };
        attachLiveAnalyser(meter, samplesRef);
        feed(meter, samplesRef, tone(0.2), 40);
        feed(meter, samplesRef, tone(0.02), 1);
        const smoothed = meter.lastValidDb;

        const fresh = loadMeter(createEnv()).SoundMeter;
        const freshRef = { current: tone(0.02), muted: false };
        attachLiveAnalyser(fresh, freshRef);
        feed(fresh, freshRef, tone(0.02), 1);
        assert.ok(smoothed > fresh.lastValidDb + 5, 'continuous change should still use the previous smoother');
    });

    it('treats one non-finite frame as an isolated glitch and mute/unmute as an interrupt', () => {
        const meter = loadMeter(createEnv()).SoundMeter;
        const samplesRef = { current: tone(0.2), muted: false };
        attachLiveAnalyser(meter, samplesRef);
        feed(meter, samplesRef, tone(0.2), 40);
        const before = meter.leqPower;
        const bad = tone(0.2);
        bad[3] = Number.NaN;
        feed(meter, samplesRef, bad, 1);
        assert.equal(meter.leqPower, before);
        feed(meter, samplesRef, tone(0.02), 1);
        const afterGlitch = meter.lastValidDb;

        const fresh = loadMeter(createEnv()).SoundMeter;
        const freshRef = { current: tone(0.02), muted: false };
        attachLiveAnalyser(fresh, freshRef);
        feed(fresh, freshRef, tone(0.02), 1);
        assert.ok(afterGlitch > fresh.lastValidDb + 5);

        samplesRef.muted = true;
        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: true }] };
        meter.processAudioFrame();
        assert.equal(meter.leqPower, null);
        samplesRef.muted = false;
        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: false }] };
        feed(meter, samplesRef, tone(0.02), 1);
        assert.ok(Math.abs(meter.lastValidDb - fresh.lastValidDb) < 0.6);
    });

    it('stale start success or failure cannot release a newer session', async () => {
        const first = makeTrack();
        const second = makeTrack();
        let calls = 0;
        let rejectFirst;
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    getUserMedia() {
                        calls += 1;
                        if (calls === 1) {
                            return new Promise((_, reject) => { rejectFirst = reject; });
                        }
                        return Promise.resolve(makeStream(second));
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);

        const pendingA = ctx.SoundMeter.startMeter();
        await delay(10);
        ctx.SoundMeter.stopMeter();
        await ctx.SoundMeter.startMeter();
        assert.equal(ctx.SoundMeter.isRunning, true);
        assert.equal(ctx.SoundMeter.mediaStream.getAudioTracks()[0], second);

        rejectFirst(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
        const staleResult = await pendingA;
        assert.equal(staleResult.stale, true);
        assert.equal(ctx.SoundMeter.isRunning, true);
        assert.equal(second.stopped, 0);
        assert.equal(ctx.SoundMeter.mediaStream.getAudioTracks()[0], second);
        ctx.SoundMeter.stopMeter();

        let resolveFirst;
        calls = 0;
        const third = makeTrack();
        const fourth = makeTrack();
        const ctx2 = loadMeter(createEnv(), {
            navigator: {
                mediaDevices: {
                    getUserMedia() {
                        calls += 1;
                        if (calls === 1) {
                            return new Promise((resolve) => { resolveFirst = resolve; });
                        }
                        return Promise.resolve(makeStream(fourth));
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx2.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx2);
        const pendingLate = ctx2.SoundMeter.startMeter();
        await delay(10);
        ctx2.SoundMeter.stopMeter();
        await ctx2.SoundMeter.startMeter();
        resolveFirst(makeStream(third));
        const late = await pendingLate;
        assert.equal(late.stale, true);
        assert.equal(third.stopped, 1);
        assert.equal(fourth.stopped, 0);
        assert.equal(ctx2.SoundMeter.isRunning, true);
        ctx2.SoundMeter.stopMeter();
    });

    it('survives rapid capture-mode switches, resume cancel, and 20 start/stop cycles', async () => {
        const FakeContext = createFakeContextClass({
            initialState: 'suspended',
            resume(ctx) {
                return delay(30).then(() => { ctx.state = 'running'; });
            }
        });
        let n = 0;
        const tracks = [];
        const ctx = loadMeter(createEnv(), {
            navigator: {
                mediaDevices: {
                    async getUserMedia() {
                        const track = makeTrack();
                        tracks.push(track);
                        n += 1;
                        return makeStream(track);
                    }
                }
            },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);

        const first = ctx.SoundMeter.startMeter();
        await delay(5);
        ctx.SoundMeter.stopMeter();
        ctx.SoundMeter.captureMode = 'browser_default';
        const second = ctx.SoundMeter.startMeter();
        await Promise.all([first, second]);
        assert.equal(ctx.SoundMeter.isRunning, true);
        const live = tracks[tracks.length - 1];
        assert.equal(live.stopped, 0);
        ctx.SoundMeter.stopMeter();

        for (let i = 0; i < 20; i++) {
            await ctx.SoundMeter.startMeter();
            assert.equal(ctx.SoundMeter.isRunning, true);
            ctx.SoundMeter.stopMeter();
            assert.equal(ctx.SoundMeter.isRunning, false);
            assert.equal(ctx.SoundMeter.mediaStream, null);
        }
        assert.ok(tracks.every((track) => track.stopped >= 1));
    });

    it('shows -- on AudioContext suspend even without an audio callback', async () => {
        let created = null;
        const FakeContext = createFakeContextClass({
            onCreate(ctx) { created = ctx; }
        });
        const track = makeTrack();
        const env = createEnv();
        const ctx = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(track) } },
            AudioContext: FakeContext
        });
        ctx.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', ctx);

        await ctx.SoundMeter.startMeter();
        env.elements.get('decibelValue').textContent = '61.2';
        created.setState('suspended');
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(ctx.SoundMeter.leqPower, null);

        env.document.visibilityState = 'hidden';
        ctx.SoundMeter.lastAudioCallbackAt = Date.now() - 5000;
        ctx.SoundMeter.handleCaptureInterruption('callback_timeout');
        ctx.SoundMeter.stopMeter();
    });
});
