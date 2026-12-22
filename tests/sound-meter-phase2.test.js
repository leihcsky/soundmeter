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
        location: { hostname: 'localhost', search: '?diag=1' },
        dispatchEvent() { return true; },
        addEventListener() {}
    };
    return { document, windowObj, elements };
}

function loadMeter(env) {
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
        navigator: {},
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        alert() {},
        confirm() { return true; },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; }
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    return context;
}

function calibratedPower(db, offset) {
    return Math.pow(10, (db - offset) / 10);
}

function addLevel(meter, db, seconds, offset) {
    const power = calibratedPower(db, offset);
    const blocks = Math.round(seconds * 10);
    const dt = seconds / blocks;
    for (let i = 0; i < blocks; i++) {
        meter.accumulateValidBlock({
            valid: true,
            unsmoothedWeightedPower: power,
            unweightedPower: power,
            weightedPower: power
        }, dt);
        if (db < meter.minValue) meter.minValue = db;
        if (db > meter.maxValue) meter.maxValue = db;
    }
}

describe('Phase 2 session Leq, duration, spectrum floor', () => {
    let env;
    let ctx;

    beforeEach(() => {
        env = createEnv();
        ctx = loadMeter(env);
        ctx.SoundMeter.sessionCalibrationOffsetDb = 80;
        ctx.SoundMeter.calibrationOffsetDb = 80;
    });

    it('computes Leq 77.0 for 40 dB and 80 dB lasting 10 s each', () => {
        const meter = ctx.SoundMeter;
        addLevel(meter, 40, 10, 80);
        addLevel(meter, 80, 10, 80);
        assert.equal(Number(meter.getSessionLeqDb().toFixed(1)), 77.0);
        assert.equal(Number(meter.validTimeSec.toFixed(1)), 20.0);
    });

    it('computes Leq 50.4 for 40 dB x 9 s plus 60 dB x 1 s', () => {
        const meter = ctx.SoundMeter;
        addLevel(meter, 40, 9, 80);
        addLevel(meter, 60, 1, 80);
        assert.equal(Number(meter.getSessionLeqDb().toFixed(1)), 50.4);
    });

    it('keeps early energy after 100 loud blocks followed by 100 quiet blocks', () => {
        const meter = ctx.SoundMeter;
        addLevel(meter, 80, 10, 80);
        addLevel(meter, 40, 10, 80);
        assert.equal(Number(meter.getSessionLeqDb().toFixed(1)), 77.0);
    });

    it('does not change Leq when the same energy is split into different block sizes', () => {
        const a = ctx.SoundMeter;
        addLevel(a, 55, 4, 80);
        const leqA = a.getSessionLeqDb();

        const envB = createEnv();
        const b = loadMeter(envB).SoundMeter;
        b.sessionCalibrationOffsetDb = 80;
        const power = calibratedPower(55, 80);
        b.accumulateValidBlock({ valid: true, unsmoothedWeightedPower: power, unweightedPower: power, weightedPower: power }, 4);
        assert.ok(Math.abs(leqA - b.getSessionLeqDb()) < 1e-9);
    });

    it('adds calibration offset after energy averaging', () => {
        const meter = ctx.SoundMeter;
        addLevel(meter, 60, 5, 80);
        const base = meter.getSessionLeqDb();
        meter.sessionCalibrationOffsetDb = 85;
        assert.ok(Math.abs(meter.getSessionLeqDb() - (base + 5)) < 1e-9);
    });

    it('pauses duration during an interrupt and does not invent a minimum', () => {
        const meter = ctx.SoundMeter;
        addLevel(meter, 70, 5, 80);
        const minAfterFirst = meter.minValue;
        meter.statsIncomplete = true;
        addLevel(meter, 70, 5, 80);
        assert.equal(Number(meter.validTimeSec.toFixed(1)), 10.0);
        assert.equal(meter.minValue, minAfterFirst);
        meter.renderSessionStatistics();
        assert.equal(env.elements.get('durationValue').textContent, '00:10');
    });

    it('uses unsmoothed A-weighted power rather than the display smoother', () => {
        const meter = ctx.SoundMeter;
        meter.leqPower = 1;
        meter.accumulateValidBlock({
            valid: true,
            unsmoothedWeightedPower: 0.0001,
            unweightedPower: 0.0001,
            weightedPower: 0.0001,
            smoothedPower: 1
        }, 1);
        assert.equal(Number(meter.getSessionLeqDb().toFixed(1)), 40.0);
    });

    it('does not lift silent spectrum bins to an artificial floor', () => {
        const meter = ctx.SoundMeter;
        const n = 2048;
        const samples = new Float32Array(n);
        for (let i = 0; i < n; i++) samples[i] = 0.002 * Math.sin((2 * Math.PI * 80 * i) / 48000);
        const silentSpectrum = new Float32Array(n / 2);
        silentSpectrum.fill(Number.NEGATIVE_INFINITY);
        silentSpectrum[3] = -60;
        meter.audioContext = { sampleRate: 48000, state: 'running' };
        meter.levelAnalyser = {
            fftSize: n,
            frequencyBinCount: n / 2,
            minDecibels: -120,
            getFloatTimeDomainData(target) { target.set(samples); },
            getFloatFrequencyData(target) { target.set(silentSpectrum); }
        };
        meter.timeDomainData = new Float32Array(n);
        meter.precomputeAWeighting();
        const frame = meter.analyzeFrame();
        assert.equal(frame.valid, true);
        assert.ok(frame.spectrumUnweightedPower < 1e-5);
        assert.ok(frame.weightingCorrectionDb < -15);

        const floored = new Float32Array(n / 2);
        floored.fill(-120);
        floored[3] = -60;
        meter.levelAnalyser.getFloatFrequencyData = (target) => target.set(floored);
        meter.leqPower = null;
        const flooredFrame = meter.analyzeFrame();
        assert.ok(flooredFrame.spectrumUnweightedPower > frame.spectrumUnweightedPower);
        assert.ok(frame.displayDb < flooredFrame.displayDb);
    });

    it('keeps default offset 110 and localhost offsetTest switching', () => {
        const meter = ctx.SoundMeter;
        assert.equal(meter.getDefaultCalibrationOffsetDb(), 110);
        assert.equal(meter.applyDevelopmentTestOffsetDb(110), true);
        assert.equal(meter.calibrationOffsetDb, 110);
        meter.maybeInitDiagnostics();
        meter.renderDiagnostics();
        const text = env.elements.get('soundmeter-diag-body').textContent;
        assert.match(text, /session unweighted Leq digital:/);
        assert.match(text, /session A-weighted Leq digital:/);
        assert.match(text, /session valid duration s:/);
        assert.match(text, /calibration source: development-panel/);
        assert.match(text, /test offset active: yes/);
        assert.match(text, /test offset value: 110/);
    });
});
