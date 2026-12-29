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

function createEnv(location) {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar',
        'soundmeter-diag-panel', 'soundmeter-diag-body'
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
    const clock = extras.clock || { now: 1000 };
    const intervals = extras.intervals || [];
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
        performance: { now() { return clock.now; } },
        setInterval(fn) {
            intervals.push(fn);
            return intervals.length;
        },
        clearInterval() {},
        setTimeout,
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        alert() {},
        confirm: extras.confirm || function confirm() { return extras.confirmResult !== false; },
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
        confirmCalibrationRestart: 'restart?'
    };
    return { context, clock, intervals };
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
            this.state = hooks.initialState || 'running';
            this.sampleRate = hooks.sampleRate || 48000;
            this.destination = { id: 'destination' };
            this.closed = false;
            this._listeners = [];
            this.graph = [];
            if (hooks.onCreate) hooks.onCreate(this);
        }
        createAnalyser() {
            const node = {
                id: 'analyser-' + this.graph.length,
                smoothingTimeConstant: 0,
                fftSize: 2048,
                frequencyBinCount: 1024,
                minDecibels: -120,
                maxDecibels: -10,
                connect: (dest) => { this.graph.push(['analyser', dest && dest.id ? dest.id : dest]); },
                disconnect() {},
                getFloatTimeDomainData() { hooks.analyserReads = (hooks.analyserReads || 0) + 1; },
                getFloatFrequencyData() {}
            };
            return node;
        }
        createMediaStreamSource() {
            return {
                id: 'microphone',
                connect: (dest) => { this.graph.push(['microphone', dest && dest.id ? dest.id : dest]); },
                disconnect() {}
            };
        }
        createScriptProcessor() {
            const node = {
                id: 'javascriptNode',
                connect: (dest) => { this.graph.push(['javascriptNode', dest && dest.id ? dest.id : dest]); },
                disconnect() {},
                onaudioprocess: null
            };
            if (hooks.onProcessor) hooks.onProcessor(node);
            return node;
        }
        createGain() {
            return {
                id: 'silentGain',
                gain: { value: 1 },
                connect: (dest) => { this.graph.push(['silentGain', dest && dest.id ? dest.id : dest]); },
                disconnect() {}
            };
        }
        addEventListener(type, fn) { if (type === 'statechange') this._listeners.push(fn); }
        removeEventListener(type, fn) { this._listeners = this._listeners.filter((item) => item !== fn); }
        close() { this.closed = true; this.state = 'closed'; }
        resume() {
            if (hooks.resume) return hooks.resume(this);
            this.state = 'running';
            return Promise.resolve();
        }
    };
}

function sine(freq, sampleRate, n, amp) {
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) samples[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    return samples;
}

function inputEvent(samples) {
    return {
        inputBuffer: {
            length: samples.length,
            sampleRate: 48000,
            getChannelData() { return samples; }
        }
    };
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Phase 2.1 measurement stability fixes', () => {
    it('keeps session statistics bounded after 1e6 updates and retains early energy', () => {
        const env = createEnv();
        const meter = loadMeter(env).context.SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.renderSessionStatistics = function() {};
        for (let i = 0; i < 100; i++) meter.updateStatistics(80, frameFor(80, 80));
        const earlyEnergy = meter.sessionSumAPowerTime;
        const earlyTime = meter.validTimeSec;
        for (let i = 0; i < 1000000; i++) {
            meter.updateStatistics(40, frameFor(40, 80));
        }
        assert.equal(typeof meter.readings, 'undefined');
        assert.equal(Object.prototype.hasOwnProperty.call(meter, 'readings'), false);
        assert.ok(meter.sessionSumAPowerTime > earlyEnergy);
        assert.ok(meter.validTimeSec > earlyTime);
        const leq = meter.getSessionLeqDb();
        const expected = 10 * Math.log10((100 * 1 + 1000000 * 0.0001) / 1000100) + 80;
        assert.ok(Math.abs(leq - expected) < 1e-6, 'early 80 dB energy must remain after one million later updates');
        assert.ok(Number.isFinite(leq));
        const keys = ['minValue', 'maxValue', 'sessionSumAPowerTime', 'sessionSumUnweightedPowerTime', 'validTimeSec'];
        keys.forEach((key) => assert.equal(typeof meter[key], 'number'));
    });

    it('starts a new independent round when the development offset changes while measuring', () => {
        const env = createEnv();
        const meter = loadMeter(env).context.SoundMeter;
        meter.isRunning = true;
        meter.sessionCalibrationOffsetDb = 80;
        meter.calibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.updateStatistics(61, frameFor(61, 80));
        meter.leqPower = 0.01;
        meter.noSignalMs = 400;
        const firstLeq = meter.getSessionLeqDb();
        assert.ok(firstLeq > 0);

        assert.equal(meter.applyDevelopmentTestOffsetDb(100), true);
        assert.equal(meter.sessionCalibrationOffsetDb, 100);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.getSessionLeqDb(), null);
        assert.equal(meter.maxValue, -Infinity);
        assert.equal(meter.leqPower, null);
        assert.equal(meter.frozenSnapshot, null);
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('avgValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        meter.updateStatistics(70, frameFor(70, 100));
        assert.notEqual(meter.getSessionLeqDb(), firstLeq);

        meter.stopMeter = meter.stopMeter;
        meter.isRunning = false;
        meter.freezeSessionSnapshot();
        const frozenLeq = meter.frozenSnapshot.leqDb;
        const frozenOffset = meter.frozenSnapshot.calibrationOffsetDb;
        assert.equal(meter.applyDevelopmentTestOffsetDb(80), true);
        assert.equal(meter.sessionCalibrationOffsetDb, frozenOffset);
        assert.equal(meter.frozenSnapshot.leqDb, frozenLeq);
        assert.equal(meter.frozenSnapshot.calibrationOffsetDb, frozenOffset);
        assert.equal(Object.isFrozen(meter.frozenSnapshot), true);
    });

    it('does not close calibration UI or change data when the user cancels', () => {
        const env = createEnv();
        const loaded = loadMeter(env, { confirmResult: false });
        const meter = loaded.context.SoundMeter;
        meter.isRunning = true;
        meter.validTimeSec = 2;
        meter.sessionCalibrationOffsetDb = 80;
        meter.calibrationOffsetDb = 80;
        meter.updateStatistics(55, frameFor(55, 80));
        const beforeLeq = meter.getSessionLeqDb();
        assert.equal(meter.saveCalibrationOffsetDb(92), false);
        assert.equal(meter.calibrationOffsetDb, 80);
        assert.equal(meter.getSessionLeqDb(), beforeLeq);
        assert.equal(meter.resetCalibrationOffsetDb(), false);
        assert.equal(meter.calibrationOffsetDb, 80);
        assert.equal(meter.validTimeSec > 0, true);

        const pages = ['index.html', 'cn/index.html', 'ja/index.html', 'de/index.html', 'ar/index.html'];
        pages.forEach((rel) => {
            const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            assert.match(html, /reference-alignment\.js\?v=5d1/);
            const workflow = fs.readFileSync('js/reference-alignment.js','utf8');
            assert.match(workflow, /applied = m\.saveCalibrationOffsetDb\(offsetNew, lock\)/);
            assert.match(workflow, /applied = m\.resetCalibrationOffsetDb\(\)/);
            assert.match(workflow, /if \(applied === false\) return;/);
        });
    });

    it('releases the microphone immediately if Stop happens while AudioContext.resume is pending', async () => {
        let resumeResolve;
        const track = makeTrack();
        const FakeContext = createFakeContextClass({
            initialState: 'suspended',
            resume() {
                return new Promise((resolve) => { resumeResolve = resolve; });
            }
        });
        const env = createEnv();
        const loaded = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(track) } },
            AudioContext: FakeContext
        });
        loaded.context.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', loaded.context);

        const pending = loaded.context.SoundMeter.startMeter();
        await delay(20);
        assert.equal(track.stopped, 0);
        loaded.context.SoundMeter.stopMeter();
        assert.ok(track.stopped >= 1, 'Stop during resume must stop the pending microphone track immediately');
        assert.equal(loaded.context.SoundMeter.pendingCapture, null);
        resumeResolve();
        const result = await pending;
        assert.equal(result.stale, true);
        assert.equal(loaded.context.SoundMeter.isRunning, false);
    });

    it('does not fall back or mutate a newer session after a stale OverconstrainedError', async () => {
        const calls = [];
        let rejectFirst;
        const second = makeTrack();
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const loaded = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    getUserMedia(constraints) {
                        calls.push(constraints);
                        if (calls.length === 1) {
                            return new Promise((_, reject) => { rejectFirst = reject; });
                        }
                        return Promise.resolve(makeStream(second));
                    }
                }
            },
            AudioContext: FakeContext
        });
        loaded.context.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', loaded.context);

        const pendingA = loaded.context.SoundMeter.startMeter();
        await delay(10);
        loaded.context.SoundMeter.stopMeter();
        await loaded.context.SoundMeter.startMeter();
        assert.equal(loaded.context.SoundMeter.isRunning, true);
        assert.equal(loaded.context.SoundMeter.constraintFallbackUsed, false);

        rejectFirst(Object.assign(new Error('overconstrained'), { name: 'OverconstrainedError' }));
        const stale = await pendingA;
        assert.equal(stale.stale, true);
        assert.equal(calls.length, 2);
        assert.equal(loaded.context.SoundMeter.constraintFallbackUsed, false);
        assert.equal(second.stopped, 0);
        loaded.context.SoundMeter.stopMeter();
    });

    it('measures interrupt duration from a monotonic clock even without audio callbacks', async () => {
        const track = makeTrack();
        const FakeContext = createFakeContextClass();
        const env = createEnv();
        const clock = { now: 5000 };
        const intervals = [];
        const loaded = loadMeter(env, {
            clock,
            intervals,
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(track) } },
            AudioContext: FakeContext
        });
        loaded.context.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', loaded.context);

        await loaded.context.SoundMeter.startMeter();
        const validBefore = loaded.context.SoundMeter.validTimeSec;
        clock.now = 6550;
        intervals.forEach((fn) => fn());
        assert.ok(loaded.context.SoundMeter.noSignalMs >= 1500, '1.55s without callbacks must be visible to the watchdog');
        assert.equal(loaded.context.SoundMeter.validTimeSec, validBefore);
        const afterFirst = loaded.context.SoundMeter.noSignalMs;
        clock.now = 6700;
        intervals.forEach((fn) => fn());
        assert.ok(loaded.context.SoundMeter.noSignalMs > afterFirst);
        assert.ok(loaded.context.SoundMeter.noSignalMs < afterFirst + 400, 'watchdog must not double-count interrupt time');

        env.document.visibilityState = 'hidden';
        const hiddenMs = loaded.context.SoundMeter.noSignalMs;
        clock.now = 9000;
        intervals.forEach((fn) => fn());
        assert.equal(loaded.context.SoundMeter.noSignalMs, hiddenMs);
        loaded.context.SoundMeter.stopMeter();
    });

    it('does not keep out-of-range negatives in Min/Max and shows -- when there is no data', () => {
        const env = createEnv();
        const meter = loadMeter(env).context.SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.renderSessionStatistics();
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.equal(env.elements.get('avgValue').textContent, '--');

        meter.updateStatistics(-12.4, frameFor(-12.4, 80));
        meter.updateStatistics(-7.1, frameFor(-7.1, 80));
        meter.updateStatistics(-9.5, frameFor(-9.5, 80));
        assert.equal(meter.minValue, Infinity);
        assert.equal(meter.maxValue, -Infinity);
        meter.renderSessionStatistics();
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.notEqual(env.elements.get('maxValue').textContent, '0.0');
        assert.notEqual(env.elements.get('minValue').textContent, '-12.4');
    });

    it('freezes an immutable stop snapshot', () => {
        const env = createEnv();
        const meter = loadMeter(env).context.SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.updateStatistics(64, frameFor(64, 80));
        const snap = meter.freezeSessionSnapshot();
        assert.equal(Object.isFrozen(snap), true);
        assert.throws(() => { snap.leqDb = 0; });
        const frozenLeq = snap.leqDb;
        meter.updateStatistics(90, frameFor(90, 80));
        meter.sessionCalibrationOffsetDb = 100;
        assert.equal(meter.frozenSnapshot.leqDb, frozenLeq);
    });

    it('integrates non-overlapping inputBuffer blocks using sampleRate and actual block length', () => {
        const env = createEnv();
        const meter = loadMeter(env).context.SoundMeter;
        meter.isRunning = true;
        meter.calibrationOffsetDb = 80;
        meter.sessionCalibrationOffsetDb = 80;
        meter.mediaStream = { getAudioTracks: () => [{ readyState: 'live', muted: false }] };

        const cases = [
            { sampleRate: 48000, block: 2048, blocks: 10 },
            { sampleRate: 44100, block: 2048, blocks: 8 },
            { sampleRate: 48000, block: 1024, blocks: 12 }
        ];

        cases.forEach((item) => {
            meter.resetSessionMeasurement();
            meter.audioContext = { sampleRate: item.sampleRate, state: 'running' };
            meter.levelAnalyser = {
                fftSize: item.block,
                frequencyBinCount: item.block / 2,
                getFloatTimeDomainData() { throw new Error('analyser window must not be used when inputBuffer is present'); },
                getFloatFrequencyData() { throw new Error('analyser spectrum must not be used when inputBuffer is present'); }
            };
            meter.precomputeAWeighting(item.block);
            const samples = sine(1000, item.sampleRate, item.block, 0.1);
            for (let i = 0; i < item.blocks; i++) meter.processAudioFrame(inputEvent(samples));
            const expected = item.blocks * item.block / item.sampleRate;
            assert.ok(Math.abs(meter.validTimeSec - expected) < 1e-9, item.sampleRate + '/' + item.block);
            assert.equal(meter.integratedBlockCount, item.blocks);
            assert.ok(meter.getSessionLeqDb() != null);
        });
    });

    it('connects the measurement processor to a single microphone source', async () => {
        let created = null;
        const track = makeTrack();
        const FakeContext = createFakeContextClass({ onCreate(ctx) { created = ctx; } });
        const env = createEnv();
        const loaded = loadMeter(env, {
            navigator: { mediaDevices: { getUserMedia: async () => makeStream(track) } },
            AudioContext: FakeContext
        });
        loaded.context.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', loaded.context);
        await loaded.context.SoundMeter.startMeter();
        const toProcessor = created.graph.filter((edge) => edge[1] === 'javascriptNode');
        assert.equal(toProcessor.length, 1);
        assert.equal(toProcessor[0][0], 'microphone');
        loaded.context.SoundMeter.stopMeter();
    });

    it('keeps old and new measurement rounds independent and survives 20 start/stop cycles', async () => {
        const FakeContext = createFakeContextClass();
        const tracks = [];
        const env = createEnv();
        const loaded = loadMeter(env, {
            navigator: {
                mediaDevices: {
                    async getUserMedia() {
                        const track = makeTrack();
                        tracks.push(track);
                        return makeStream(track);
                    }
                }
            },
            AudioContext: FakeContext
        });
        loaded.context.window.AudioContext = FakeContext;
        vm.runInContext('window.AudioContext = AudioContext;', loaded.context);
        const meter = loaded.context.SoundMeter;

        await meter.startMeter();
        meter.audioContext = meter.audioContext || { sampleRate: 48000 };
        meter.updateStatistics(58, frameFor(58, meter.sessionCalibrationOffsetDb));
        meter.stopMeter();
        const first = meter.frozenSnapshot;
        assert.ok(first);
        const firstLeq = first.leqDb;

        await meter.startMeter();
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.getSessionLeqDb(), null);
        meter.updateStatistics(72, frameFor(72, meter.sessionCalibrationOffsetDb));
        meter.stopMeter();
        assert.equal(first.leqDb, firstLeq);
        assert.notEqual(meter.frozenSnapshot.leqDb, firstLeq);

        for (let i = 0; i < 20; i++) {
            await meter.startMeter();
            assert.equal(meter.isRunning, true);
            meter.stopMeter();
            assert.equal(meter.mediaStream, null);
        }
        assert.ok(tracks.every((track) => track.stopped >= 1));
    });

    it('does not let a stale diagnostic restart overwrite the current button state', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /if \(!result \|\| result\.stale \|\| !this\.isRunning\) return;/);
        assert.match(src, /if \(!this\.isRunning && !this\.isStarting\) this\.showToast\(this\.describeMicError\(err\)\);/);
    });
});
