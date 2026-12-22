'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

const IEC_TABLE = [
    [31.5, -39.4],
    [63, -26.2],
    [125, -16.1],
    [250, -8.6],
    [500, -3.2],
    [1000, 0.0],
    [2000, 1.2],
    [2500, 1.3],
    [4000, 1.0],
    [8000, -1.1],
    [10000, -2.5]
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

function createEnv(location) {
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'decibelValue', 'exposureWarning',
        'exposureTime', 'statusIcon', 'levelBar', 'soundmeter-diag-panel',
        'soundmeter-diag-body'
    ].forEach((id) => elements.set(id, makeEl(id)));

    const store = {};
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
    return {
        document,
        windowObj,
        elements,
        localStorage: {
            getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
            setItem(k, v) { store[k] = String(v); },
            removeItem(k) { delete store[k]; },
            store
        }
    };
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
        setInterval() { return 0; },
        clearInterval() {},
        setTimeout,
        document: env.document,
        window: env.windowObj,
        navigator: {},
        localStorage: env.localStorage,
        sessionStorage: { getItem() { return '1'; }, setItem() {}, removeItem() {} },
        alert() {},
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; }
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    return context;
}

function fftRadix2(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            const tr = re[i]; re[i] = re[j]; re[j] = tr;
            const ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = -2 * Math.PI / len;
        const wlenRe = Math.cos(ang);
        const wlenIm = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let wRe = 1;
            let wIm = 0;
            for (let j = 0; j < len / 2; j++) {
                const uRe = re[i + j];
                const uIm = im[i + j];
                const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm;
                const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe;
                re[i + j] = uRe + vRe;
                im[i + j] = uIm + vIm;
                re[i + j + len / 2] = uRe - vRe;
                im[i + j + len / 2] = uIm - vIm;
                const nextRe = wRe * wlenRe - wIm * wlenIm;
                wIm = wRe * wlenIm + wIm * wlenRe;
                wRe = nextRe;
            }
        }
    }
}

function spectrumDbFromSamples(samples) {
    const n = samples.length;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
        re[i] = samples[i] * w;
    }
    fftRadix2(re, im);
    const bins = n / 2;
    const db = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / n;
        db[k] = 20 * Math.log10(Math.max(mag, 1e-20));
    }
    return db;
}

function sine(freq, sampleRate, n, amp) {
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        samples[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    }
    return samples;
}

function mixSines(parts, sampleRate, n) {
    const samples = new Float32Array(n);
    parts.forEach((part) => {
        for (let i = 0; i < n; i++) {
            samples[i] += part.amp * Math.sin((2 * Math.PI * part.freq * i) / sampleRate);
        }
    });
    return samples;
}

function pinkNoise(n, amp, seed) {
    let s = seed || 1;
    const rand = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return (s / 0xffffffff) * 2 - 1;
    };
    const samples = new Float32Array(n);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < n; i++) {
        const white = rand();
        b0 = 0.99765 * b0 + white * 0.0990460;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        samples[i] = amp * (b0 + b1 + b2 + white * 0.1848);
    }
    return samples;
}

function attachSyntheticAnalyser(meter, samples, sampleRate) {
    const fftSize = samples.length;
    const spectrum = spectrumDbFromSamples(samples);
    meter.audioContext = { sampleRate, state: 'running' };
    meter.levelAnalyser = {
        fftSize,
        frequencyBinCount: fftSize / 2,
        minDecibels: -120,
        getFloatTimeDomainData(target) { target.set(samples); },
        getFloatFrequencyData(target) { target.set(spectrum); }
    };
    meter.timeDomainData = new Float32Array(fftSize);
    meter.precomputeAWeighting();
    meter.calibrationOffsetDb = 80;
    meter.leqPower = null;
    return meter.aWeightPowerWeights;
}

function rmsOf(samples) {
    let mean = 0;
    for (let i = 0; i < samples.length; i++) mean += samples[i];
    mean /= samples.length;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
        const x = samples[i] - mean;
        sum += x * x;
    }
    return Math.sqrt(sum / samples.length);
}

describe('IEC 61672 A-weighting formula and pipeline', () => {
    let env;
    let ctx;

    beforeEach(() => {
        env = createEnv();
        ctx = loadMeter(env);
    });

    it('matches IEC nominal A-weighting at standard frequencies', () => {
        const meter = ctx.SoundMeter;
        IEC_TABLE.forEach(([freq, expected]) => {
            const actual = meter.aWeightingDb(freq);
            assert.ok(Number.isFinite(actual), freq + ' Hz should be finite');
            assert.ok(
                Math.abs(actual - expected) <= 0.2,
                freq + ' Hz: got ' + actual.toFixed(3) + ' dB, expected ≈ ' + expected
            );
        });
        assert.ok(Math.abs(meter.aWeightingDb(1000)) < 0.05);
        assert.ok(meter.aWeightingDb(100) < 0);
        assert.ok(meter.aWeightingDb(1000) < 5);
    });

    it('precomputes real power weights instead of a flat mock', () => {
        const meter = ctx.SoundMeter;
        const samples = sine(1000, 48000, 2048, 0.1);
        const weights = attachSyntheticAnalyser(meter, samples, 48000);
        assert.equal(weights.length, 1024);
        assert.equal(weights[0], 0);
        const bin1k = Math.round(1000 * 2048 / 48000);
        const bin50 = Math.round(50 * 2048 / 48000);
        assert.ok(Math.abs(weights[bin1k] - 1) < 0.08);
        assert.ok(weights[bin50] < 0.01);
        assert.ok(weights[bin50] > 0);
        const unique = new Set(Array.from(weights).map((w) => w.toFixed(6)));
        assert.ok(unique.size > 20);
    });

    it('does not clamp low-frequency attenuation to 0.01 or inflate by 100', () => {
        const meter = ctx.SoundMeter;
        const low = sine(46.875, 48000, 2048, 0.2);
        attachSyntheticAnalyser(meter, low, 48000);
        const lowFrame = meter.analyzeFrame();
        assert.equal(lowFrame.valid, true);
        assert.ok(lowFrame.weightingRatioBeforeClamp < 0.01);
        assert.equal(lowFrame.weightingRatioAfterClamp, lowFrame.weightingRatioBeforeClamp);
        assert.ok(lowFrame.weightingCorrectionDb < -20);
        assert.ok(lowFrame.unsmoothedWeightedPower < lowFrame.unweightedPower * 0.01);

        const mid = sine(1000, 48000, 2048, 0.2);
        attachSyntheticAnalyser(meter, mid, 48000);
        const midFrame = meter.analyzeFrame();
        assert.ok(midFrame.weightingRatioAfterClamp < 2);
        assert.ok(midFrame.weightingRatioAfterClamp > 0.5);
        assert.notEqual(midFrame.weightingRatioAfterClamp, 100);
        assert.ok(Math.abs(midFrame.weightingCorrectionDb) < 2.5);
    });

    it('tracks 1 kHz level from unweighted power plus calibration, using real weights', () => {
        const meter = ctx.SoundMeter;
        [44100, 48000].forEach((sampleRate) => {
            [0.2, 0.02].forEach((amp) => {
                const samples = sine(1000, sampleRate, 2048, amp);
                attachSyntheticAnalyser(meter, samples, sampleRate);
                const frame = meter.analyzeFrame();
                const rawDbFs = 10 * Math.log10(rmsOf(samples) ** 2);
                assert.equal(frame.valid, true);
                assert.ok(Math.abs(frame.displayDb - (rawDbFs + frame.weightingCorrectionDb + 80)) < 3);
                assert.ok(Math.abs(frame.displayDb - (rawDbFs + 80)) < 3);
                assert.equal(frame.calibrationOffsetDb, 80);
            });
        });

        const loud = sine(1000, 48000, 2048, 0.2);
        attachSyntheticAnalyser(meter, loud, 48000);
        const loudDb = meter.analyzeFrame().displayDb;
        const quiet = sine(1000, 48000, 2048, 0.02);
        attachSyntheticAnalyser(meter, quiet, 48000);
        const quietDb = meter.analyzeFrame().displayDb;
        assert.ok(Math.abs((loudDb - quietDb) - 20) < 1.5);
    });

    it('weights mixed tones and pink noise with the real curve', () => {
        const meter = ctx.SoundMeter;
        const mixed = mixSines([
            { freq: 50, amp: 0.15 },
            { freq: 1000, amp: 0.15 }
        ], 48000, 2048);
        attachSyntheticAnalyser(meter, mixed, 48000);
        const mixedFrame = meter.analyzeFrame();
        const only1k = sine(1000, 48000, 2048, 0.15);
        attachSyntheticAnalyser(meter, only1k, 48000);
        const toneFrame = meter.analyzeFrame();
        assert.ok(mixedFrame.unweightedPower > toneFrame.unweightedPower);
        assert.ok(mixedFrame.weightingCorrectionDb < toneFrame.weightingCorrectionDb);
        assert.ok(Math.abs(mixedFrame.displayDb - toneFrame.displayDb) < 3);

        const pink = pinkNoise(2048, 0.08, 42);
        attachSyntheticAnalyser(meter, pink, 48000);
        const pinkFrame = meter.analyzeFrame();
        assert.equal(pinkFrame.valid, true);
        assert.ok(pinkFrame.weightingRatioAfterClamp < 1);
        assert.ok(pinkFrame.weightingRatioAfterClamp > 0.05);
        assert.ok(pinkFrame.weightingCorrectionDb < 0);
        assert.notEqual(meter.aWeightPowerWeights[20], 1);
    });

    it('exposes unsmoothed A-weighted power for Leq and keeps display smoothing separate', () => {
        const meter = ctx.SoundMeter;
        const first = sine(1000, 48000, 2048, 0.2);
        attachSyntheticAnalyser(meter, first, 48000);
        const frame1 = meter.analyzeFrame();
        const second = sine(1000, 48000, 2048, 0.02);
        const spectrum = spectrumDbFromSamples(second);
        meter.levelAnalyser.getFloatTimeDomainData = (target) => target.set(second);
        meter.levelAnalyser.getFloatFrequencyData = (target) => target.set(spectrum);
        meter.timeDomainData = new Float32Array(second.length);
        const frame2 = meter.analyzeFrame();

        assert.ok(Math.abs(frame1.unsmoothedWeightedPower / frame2.unsmoothedWeightedPower - 100) < 15);
        assert.ok(frame2.smoothedPower > frame2.unsmoothedWeightedPower);
        assert.equal(meter.getUnsmoothedAWeightedPower(frame2), frame2.unsmoothedWeightedPower);
        assert.notEqual(meter.getUnsmoothedAWeightedPower(frame2), frame2.smoothedPower);
    });

    it('keeps default offset 110, allows localhost test offsets, and migrates legacy storage without shifting it', () => {
        const meter = ctx.SoundMeter;
        assert.equal(meter.getDefaultCalibrationOffsetDb(), 110);

        env.localStorage.setItem('soundmeter_calibration_offset_db', '86');
        const legacy = meter.loadCalibrationOffsetDb();
        assert.equal(legacy, 110);
        assert.equal(meter.calibrationLegacyUnversioned, true);
        assert.equal(meter.calibrationNeedsRealign, true);
        assert.equal(env.localStorage.getItem('soundmeter_calibration_offset_db'), null);
        assert.match(env.localStorage.getItem('soundmeter_calibration_legacy_backup'), /"offsetDb":86/);

        meter.saveCalibrationOffsetDb(91);
        assert.equal(env.localStorage.getItem('soundmeter_calibration_version'), '3');
        assert.equal(meter.loadCalibrationOffsetDb(), 91);
        assert.equal(meter.calibrationLegacyUnversioned, false);

        assert.equal(meter.applyDevelopmentTestOffsetDb(100), true);
        assert.equal(meter.loadCalibrationOffsetDb(), 100);
        assert.equal(env.localStorage.getItem('soundmeter_calibration_offset_db'), '91');

        const remote = createEnv({ hostname: 'realtimesoundmeter.org', search: '?offsetTest=100' });
        const remoteMeter = loadMeter(remote).SoundMeter;
        remote.localStorage.setItem('soundmeter_calibration_offset_db', '80');
        remote.localStorage.setItem('soundmeter_calibration_version', '2');
        assert.equal(remoteMeter.applyDevelopmentTestOffsetDb(100), false);
        assert.equal(remoteMeter.loadCalibrationOffsetDb(), 80);
    });

    it('renders the new weighting diagnostics fields', () => {
        const meter = ctx.SoundMeter;
        meter.maybeInitDiagnostics();
        const samples = sine(1000, 48000, 2048, 0.1);
        attachSyntheticAnalyser(meter, samples, 48000);
        const frame = meter.analyzeFrame();
        meter.recordComputeDiag(frame);
        meter.maybeInitDiagnostics();
        meter.renderDiagnostics();
        const text = env.elements.get('soundmeter-diag-body').textContent;
        [
            'Unweighted power:',
            'A-weighted power:',
            'Weighting ratio before clamp:',
            'Weighting ratio after clamp:',
            'A-weighting correction (dB):',
            'calibration offset:'
        ].forEach((label) => assert.ok(text.includes(label), label));
    });
});
