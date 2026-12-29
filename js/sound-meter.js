// Engineering hypotheses. No UA, DOM or calibration dependencies.
const QUALITY = Object.freeze({
    recoverLimited: 2, transientBudget: .5, alignGap: .25, severeGap: 3,
    window: 5, minimum: 3, unavailable: .2, limited: .8, limitedFor: 2,
    recovery: .9, recoveryFor: 3, complete: .95, overloadFor: .5,
    patternWindow: 15, low: -110, lowFor: .5, high: -85, highFor: .2, cycles: 2
});
const EPS_SEC = 1e-9;

function signalState(previous, elapsed, coverage, good, bad, limitedFor) {
    if (elapsed + EPS_SEC < QUALITY.minimum) return 'collecting';
    if (coverage < QUALITY.unavailable || bad + EPS_SEC >= QUALITY.minimum) return 'unavailable';
    if (previous === 'collecting' && coverage >= QUALITY.limited) return 'stable';
    if (good + EPS_SEC >= QUALITY.recoveryFor && coverage >= QUALITY.recovery) return 'stable';
    if (previous === 'unavailable') {
        return good + EPS_SEC >= QUALITY.recoverLimited ? 'limited' : previous;
    }
    if (limitedFor + EPS_SEC >= QUALITY.limitedFor) return 'limited';
    return previous;
}

// Strip sub-nanodecibel integration noise before rounding all statistics alike.
function displayStatistic(value) {
    return (Math.round(Number(value.toFixed(10)) * 10) / 10).toFixed(1);
}

function qualityTotals() {
    return { blocks: 0, digitalSec: 0, displaySec: 0, belowSec: 0, aboveSec: 0,
        invalidSec: 0, clippedSec: 0, digital: 0, display: 0, below: 0, above: 0,
        invalid: 0, clipped: 0, instantLow: 0, instantHigh: 0, smoothLow: 0, smoothHigh: 0 };
}

function addQualityBlock(t, b, dt, count = 1) {
    t.blocks += count;
    t[b.kind] += count;
    t[b.kind + 'Sec'] += dt;
    if (b.kind !== 'invalid') {
        t.digital += count;
        t.digitalSec += dt;
        if (b.instant) t[b.instant] += count;
        if (b.smooth) t[b.smooth] += count;
    }
    if (b.clipped) {
        t.clipped += count;
        t.clippedSec += dt;
    }
}

function coverageRatio(sec, duration) {
    return duration > 0 ? Math.min(1, Math.round(sec / duration * 1e10) / 1e10) : null;
}

function summarizeQuality(t, elapsed) {
    return Object.freeze({ ...t, elapsed, missingSec: Math.max(0, elapsed - t.digitalSec),
        digitalCoverage: coverageRatio(t.digitalSec, elapsed),
        displayCoverage: coverageRatio(t.displaySec, elapsed),
        belowRatio: coverageRatio(t.belowSec, t.digitalSec) });
}

// Only scalar block descriptors survive the callback. Window edges split duration,
// not block counts. Empty intervals already belong to the wall-clock denominator.
class MeasurementQuality {
    constructor() {
        this.total = qualityTotals();
        this.blocks = [];
        this.end = 0;
        this.state = 'collecting';
        this.transitions = [];
        this.limitedSince = null;
        this.gaps = 0;
        this.gapSec = 0;
        this.maxGap = 0;
        this.lastDt = 0;
        this.interruptions = {};
        this.invalidReasons = {};
        this.clipRun = 0;
        this.overload = false;
        this.everDegraded = false;
        this.hadFilteringCandidate = false;
    }

    push(f, dt, wall, min, max) {
        if (!(dt > 0)) return;
        const range = (v, prefix) => v < min ? prefix + 'Low' : v > max ? prefix + 'High' : null;
        const kind = !f.digitalValid ? 'invalid' : f.reportable ? 'display'
            : f.dbBeforeClamp > max ? 'above' : 'below';
        // Absorb scheduling jitter up to one callback without inventing gaps.
        const start = wall - this.end > 2 * dt + EPS_SEC ? wall - dt : this.end;
        this.lastDt = dt;
        if (start > this.end + EPS_SEC) {
            const gap = start - this.end;
            this.clipRun = 0;
            this.gaps++;
            this.gapSec += gap;
            this.maxGap = Math.max(this.maxGap, gap);
        }
        if (kind === 'invalid') {
            const reason = f.reason || f.status || 'invalid';
            const entry = this.invalidReasons[reason] ||= { count: 0, seconds: 0 };
            entry.count++;
            entry.seconds += dt;
        }
        this.end = start + dt;
        const b = { start, end: this.end, kind, clipped: !!f.clipped,
            instant: range(f.unsmoothedDbA, 'instant'), smooth: range(f.displayDb, 'smooth'),
            low: f.reason === 'all_zero' || (f.digitalValid && f.rawDbFs < QUALITY.low),
            high: f.reportable && f.rawDbFs > QUALITY.high };
        this.clipRun = b.clipped ? this.clipRun + dt : 0;
        if (this.clipRun + EPS_SEC >= QUALITY.overloadFor) this.overload = true;
        addQualityBlock(this.total, b, dt);
        // Run-length encoding keeps steady and silent streams constant-cost.
        // Equal block durations let us recover counts at fractional window edges.
        const last = this.blocks[this.blocks.length - 1];
        if (last && last.end === start && last.dt === dt && last.kind === kind &&
            last.clipped === b.clipped && last.instant === b.instant && last.smooth === b.smooth &&
            last.low === b.low && last.high === b.high) {
            last.end = b.end;
        } else {
            this.blocks.push({ ...b, dt });
        }
        while (this.blocks[0].end <= this.end - QUALITY.patternWindow) this.blocks.shift();
    }

    read(wall, stopped, advance) {
        const now = Math.max(wall, this.end);
        const recent = qualityTotals();
        let good = 0, bad = 0, low = 0, high = 0, cycles = 0, shown = 0;
        let cursor = Math.max(0, now - QUALITY.patternWindow);
        let armed = false;
        for (const b of this.blocks) {
            if (b.end <= cursor) continue;
            const gap = Math.max(0, b.start - cursor);
            if (gap > EPS_SEC) {
                good = low = high = 0;
                armed = false;
                bad += gap;
            }
            const dt = b.end - Math.max(cursor, b.start);
            cursor = b.end;
            if (b.kind === 'display') {
                good += dt;
                shown += dt;
                bad = 0;
            } else {
                bad += dt;
                good = 0;
            }
            low = b.low ? low + dt : 0;
            if (low + EPS_SEC >= QUALITY.lowFor) armed = true;
            high = armed && b.high ? high + dt : 0;
            if (high + EPS_SEC >= QUALITY.highFor) {
                cycles++;
                armed = false;
            }
            const overlap = b.end - Math.max(b.start, now - QUALITY.window);
            if (overlap > EPS_SEC) {
                addQualityBlock(recent, b, overlap, Math.ceil((overlap - EPS_SEC) / b.dt));
            }
        }
        const tail = now - cursor;
        bad += tail;
        // A pending callback is not missing until the normal block plus jitter allowance expires.
        const pendingGap = tail > 2 * this.lastDt + EPS_SEC ? tail : 0;
        if (pendingGap) good = 0;
        const window = summarizeQuality(recent, Math.min(now, QUALITY.window));
        const coverage = window.displayCoverage;
        if (advance && this.state !== 'unavailable' && coverage >= QUALITY.unavailable && coverage < QUALITY.limited) {
            if (this.limitedSince == null) this.limitedSince = now;
        } else if (advance) this.limitedSince = null;
        const next = stopped && wall + EPS_SEC < QUALITY.minimum ? 'short'
            : signalState(this.state, wall, coverage, good, bad,
                this.limitedSince == null ? 0 : now - this.limitedSince);
        if (advance && next !== this.state) {
            this.transitions.push(Object.freeze({ at: now, state: next }));
            if (this.transitions.length > 32) this.transitions.shift();
            if (next === 'unavailable') this.limitedSince = null;
            this.state = next;
            if (next === 'limited' || next === 'unavailable') this.everDegraded = true;
        }
        const patternCoverage = coverageRatio(shown, Math.min(now, QUALITY.patternWindow));
        const filteringCandidate = next !== 'short' && cycles >= QUALITY.cycles && patternCoverage < QUALITY.limited;
        if (advance && filteringCandidate) this.hadFilteringCandidate = true;
        const recentGap = Math.max(0, window.missingSec - window.invalidSec);
        return { state: next, window, good, recentGap, gaps: this.gaps + Number(pendingGap > 0),
            gapSec: this.gapSec + pendingGap, maxGap: Math.max(this.maxGap, pendingGap),
            interruptions: Object.freeze({ ...this.interruptions }),
            invalidReasons: Object.freeze(Object.fromEntries(Object.entries(this.invalidReasons)
                .map(([key, entry]) => [key, Object.freeze({ ...entry })]))),
            total: summarizeQuality(this.total, wall),
            overload: this.overload, everDegraded: this.everDegraded, cycles, patternCoverage,
            filteringCandidate, hadFilteringCandidate: next !== 'short' && this.hadFilteringCandidate };
    }
}

const DEFAULT_OFFSET_DB = 120;
const SoundMeter = {
    audioContext: null,
    analyser: null,
    levelAnalyser: null,
    microphone: null,
    javascriptNode: null,
    isRunning: false,
    minValue: Infinity,
    maxValue: -Infinity,
    sessionSumAPowerTime: 0,
    sessionSumUnweightedPowerTime: 0,
    validTimeSec: 0,
    sessionCalibrationOffsetDb: DEFAULT_OFFSET_DB,
    frozenSnapshot: null,
    reportExported: false,
    reportExportLock: null,
    roundId: 0,
    awaitingFirstValidFrame: false,
    sessionStartedAtMs: null,
    sessionEndedAtMs: null,
    sessionWallStartedAt: null,
    sessionWallEndedAt: null,
    sessionPeakAbs: 0,
    sessionClippedSamples: 0,
    sessionSampleCount: 0,
    noticeTimer: null,
    durationTimer: null,
    translations: {},
    defaultCalibrationOffsetDb: DEFAULT_OFFSET_DB,
    displayMinDb: 0,
    displayMaxDb: 130,
    lastCaptureSnapshot: null,
    captureResourceState: 'idle',
    warmupTargetMs: 300,
    warmupActive: false,
    warmupComplete: false,
    warmupAudioStarted: false,
    warmupElapsedMs: 0,
    warmupFrameCount: 0,
    warmupAbnormalFrames: 0,
    measurementStartedAtMs: null,
    measurementStartFrame: null,
    firstMeasuredDb: null,
    lastStereoDiag: null,
    lastSelfTestResults: null,
    selfTestRunning: false,
    calibrationOffsetDb: DEFAULT_OFFSET_DB,
    calibrationMinDb: 60,
    calibrationMaxDb: 200,
    calibrationSource: 'default',
    dialogOpen: false,
    dialogReturnFocus: null,
    calibrationInputKey: 'soundmeter_reference_input',
    calibrationStorageKey: 'soundmeter_calibration_offset_db',
    calibrationVersionKey: 'soundmeter_calibration_version',
    calibrationBackupKey: 'soundmeter_calibration_legacy_backup',
    calibrationRealignKey: 'soundmeter_calibration_needs_realign',
    calibrationStorageVersion: 3,
    calibrationLegacyUnversioned: false,
    calibrationNeedsRealign: false,
    legacyCalibrationOffsetDb: null,
    testCalibrationOffsetDb: null,
    aWeightPowerWeights: null,
    aWeightPowerSum: 0,
    measurementWeightFftSize: 0,
    lastUnsmoothedAPower: null,
    leqPower: null,
    lastDbEstimate: null,
    timeDomainData: null,
    mediaStream: null,
    pendingCapture: null,
    silentGain: null,
    captureMode: 'processing_off',
    sessionId: 0,
    isStarting: false,
    constraintFallbackUsed: false,
    lastTrackSettings: null,
    noSignalMs: 0,
    interruptStartedAt: null,
    statsIncomplete: false,
    hadOutOfRange: false,
    lastValidDb: null,
    trackEndedHandler: null,
    trackMuteHandler: null,
    trackUnmuteHandler: null,
    contextStateHandler: null,
    watchdogTimer: null,
    lastAudioCallbackAt: 0,
    lastIntegratedBlockId: 0,
    integratedBlockCount: 0,
    measurementBlockLength: 0,
    pendingTimeDomain: null,
    consecutiveInvalidFrames: 0,
    pageLifecycleBound: false,
    visibilityBound: false,
    diag: null,

    t: function(key, fallback) {
        const value = this.translations && this.translations[key];
        return value || fallback;
    },

    init: function(translations) {
        this.translations = translations;
        
        const startBtn = document.getElementById('startBtn');
        const downloadBtn = document.getElementById('downloadBtn');
        
        if (startBtn) startBtn.addEventListener('click', () => this.toggleMeter());
        if (downloadBtn) downloadBtn.addEventListener('click', () => this.generateReport());
        const resetBtn = document.getElementById('resetBtn');
        if (resetBtn) resetBtn.addEventListener('click', () => this.requestResetMeasurement());

        this.bindPageLifecycle();
        this.bindVisibilityReset();
        this.ensureMeterUi();
        this.calibrationOffsetDb = this.loadCalibrationOffsetDb();
        if (typeof SignalUI !== "undefined") this.signalUI = new SignalUI(this);
        this.restoreIdleDisplay();
        this.renderSessionStatistics();
        this.syncControlButtons();
        this.maybeInitDiagnostics();
        this.maybeInitSelfTest();
        if (this.calibrationNeedsRealign) {
            this.showNotice(this.t('calibrationNeedsRealign', 'A previous alignment is no longer valid. Using the default estimate. Select Improve accuracy to realign.'));
        }
    },

    toggleMeter: async function() {
        const startBtn = document.getElementById('startBtn');
        const downloadBtn = document.getElementById('downloadBtn');

        if (this.isStarting) {
            this.stopMeter();
            return;
        }

        if (!this.isRunning) {
            // GA Event Tracking
            if (typeof gtag === 'function') {
                // Simple device detection based on screen width
                const deviceType = window.innerWidth < 768 ? 'Mobile' : 'Desktop';
                
                gtag('event', 'start_measuring', {
                    'event_category': 'Engagement',
                    'event_label': `Start Button (${deviceType})`,
                    'device_type': deviceType
                });
            }

            if (startBtn) startBtn.disabled = true;
            this.syncControlButtons();
            try {
                const result = await this.startMeter();
                if (result && result.stale) {
                    this.syncTransportUi();
                    return;
                }
            } catch (error) {
                console.error('Error starting meter:', error);
                if (!this.isRunning) {
                    // Keep the previous completed round and report eligibility.
                    this.renderSessionStatistics();
                    if (this.signalUI) this.signalUI.failure(this.describeMicError(error));
                    else this.showToast(this.describeMicError(error));
                }
            } finally {
                this.syncTransportUi();
                if (startBtn && !this.isStarting) startBtn.disabled = false;
                this.syncControlButtons();
            }
        } else {
            this.stopMeter();
        }
    },

    isCurrentSession: function(sid) {
        return sid === this.sessionId;
    },

    startMeter: async function() {
        if (this.isStarting || this.isRunning) return { stale: false, started: false };

        this.releaseCaptureResources();
        this.sessionId += 1;
        const sid = this.sessionId;
        this.isStarting = true;
        this.constraintFallbackUsed = false;
        this.syncControlButtons();

        const owned = {
            id: sid,
            stream: null,
            audioContext: null,
            analyser: null,
            levelAnalyser: null,
            microphone: null,
            javascriptNode: null,
            silentGain: null
        };
        this.pendingCapture = owned;

        try {
            owned.stream = await this.acquireStream(sid);
            if (!this.isCurrentSession(sid)) {
                this.disposeOwnedCapture(owned);
                if (this.pendingCapture === owned) this.pendingCapture = null;
                return { stale: true, started: false };
            }

            owned.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            if (owned.audioContext.state === 'suspended' && owned.audioContext.resume) {
                try { await owned.audioContext.resume(); } catch (_) {}
            }
            if (!this.isCurrentSession(sid)) {
                this.disposeOwnedCapture(owned);
                if (this.pendingCapture === owned) this.pendingCapture = null;
                return { stale: true, started: false };
            }

            owned.analyser = owned.audioContext.createAnalyser();
            owned.levelAnalyser = owned.audioContext.createAnalyser();
            owned.microphone = owned.audioContext.createMediaStreamSource(owned.stream);
            owned.javascriptNode = owned.audioContext.createScriptProcessor(
                2048,
                this.isStereoDiagRequested() ? 2 : 1,
                1
            );
            owned.silentGain = owned.audioContext.createGain();
            owned.silentGain.gain.value = 0;

            owned.analyser.smoothingTimeConstant = 0.8;
            owned.analyser.fftSize = 2048;
            owned.levelAnalyser.smoothingTimeConstant = 0;
            owned.levelAnalyser.fftSize = 2048;
            // Keep the analyser floor far below quiet-room bins so silence is not
            // rewritten as artificial -120 dB energy.
            owned.levelAnalyser.minDecibels = -240;
            owned.levelAnalyser.maxDecibels = -10;

            this.mediaStream = owned.stream;
            this.audioContext = owned.audioContext;
            this.analyser = owned.analyser;
            this.levelAnalyser = owned.levelAnalyser;
            this.microphone = owned.microphone;
            this.javascriptNode = owned.javascriptNode;
            this.silentGain = owned.silentGain;
            this.timeDomainData = new Float32Array(this.levelAnalyser.fftSize);

            this.roundInput = this.calibrationInput();
            this.calibrationOffsetDb = this.loadCalibrationOffsetDb();
            this.precomputeAWeighting();
            this.snapshotTrackSettings();
            this.snapshotCaptureDiagnostics();
            this.captureResourceState = 'live';
            this.bindTrackListeners(owned.stream, sid);
            this.bindContextStateListener(sid);

            // Visualization and fallback analysis stay on analyser nodes.
            // Measurement callbacks must see one unmixed microphone source so
            // the ScriptProcessor inputBuffer is the same block used for Leq.
            this.microphone.connect(this.analyser);
            this.analyser.connect(this.silentGain);
            this.microphone.connect(this.levelAnalyser);
            this.levelAnalyser.connect(this.silentGain);
            this.microphone.connect(this.javascriptNode);
            this.javascriptNode.connect(this.silentGain);
            this.silentGain.connect(this.audioContext.destination);

            this.sessionCalibrationOffsetDb = this.calibrationOffsetDb;
            this.beginNewStatisticalSession({ measuring: true, warmup: true });
            this.showWarmupDisplay();
            this.startDurationTicker();

            this.bindAudioRound(sid);

            this.isRunning = true;
            this.pendingCapture = null;
            this.lastAudioCallbackAt = this.nowMs();
            this.startWatchdog(sid);
            this.syncTransportUi();
            return { stale: false, started: true };
        } catch (error) {
            const published = this.mediaStream === owned.stream || this.audioContext === owned.audioContext;
            this.disposeOwnedCapture(owned);
            if (this.pendingCapture === owned) this.pendingCapture = null;
            if (!this.isCurrentSession(sid)) {
                return { stale: true, started: false };
            }
            if (published) this.releaseCaptureResources();
            this.isStarting = false;
            this.syncControlButtons();
            throw error;
        } finally {
            if (this.isCurrentSession(sid)) this.isStarting = false;
            this.syncControlButtons();
        }
    },

    stopMeter: function() {
        if (this.isStarting && !this.isRunning) {
            this.releaseCaptureResources();
            this.syncTransportUi();
            return;
        }
        if (!this.isRunning && this.frozenSnapshot) return;
        if (this.warmupActive) this.sessionWallStartedAt = null;
        this.isRunning = false;
        // Ending capture ends the warmup phase; warmup counters stay in diagnostics.
        this.warmupActive = false;
        this.stopDurationTicker();
        this.sessionEndedAtMs = Date.now();
        this.liveBinding = null;
        this.sessionWallEndedAt = this.nowMs();
        this.snapshotCaptureDiagnostics();
        this.freezeSessionSnapshot();
        this.releaseCaptureResources();
        if (this.diag) this.renderDiagnostics();
        this.renderSessionStatistics();
        this.reportExported = false;

        const startBtn = document.getElementById('startBtn');
        const statusText = document.getElementById('statusText');
        const pulseRing = document.getElementById('pulseRing');

        if (startBtn) {
            startBtn.textContent = this.translations.startBtnStart;
            startBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            startBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        }
        if (statusText) statusText.textContent = this.translations.statusStopped;
        if (pulseRing) pulseRing.style.display = 'none';
        this.syncControlButtons();
    },

    nowMs: function() {
        if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
            return performance.now();
        }
        return Date.now();
    },

    resetSessionMeasurement: function() {
        this.quality = new MeasurementQuality();
        this.interruptionReason = null;
        this.lastAudioCallbackAt = this.nowMs();
        this.minValue = Infinity;
        this.maxValue = -Infinity;
        this.sessionSumAPowerTime = 0;
        this.sessionSumUnweightedPowerTime = 0;
        this.validTimeSec = 0;
        this.frozenSnapshot = null;
        this.integratedBlockCount = 0;
        this.lastIntegratedBlockId = 0;
        this.measurementBlockLength = 0;
        this.sessionPeakAbs = 0;
        this.sessionClippedSamples = 0;
        this.sessionSampleCount = 0;
        this.clearInterruptClock();
        this.renderSessionStatistics();
    },

    bindAudioRound: function(sid) {
        const round = this.roundId;
        this.javascriptNode.onaudioprocess = event => {
            if (!this.isRunning || !this.isCurrentSession(sid) || this.roundId !== round) return;
            this.processAudioFrame(event);
        };
    },

    beginNewStatisticalSession: function(options) {
        options = options || {};
        this.roundId += 1;
        if (this.signalUI) this.signalUI.error = null;
        if (this.isRunning && this.javascriptNode) this.bindAudioRound(this.sessionId);
        this.sessionStartedAtMs = Date.now();
        this.sessionEndedAtMs = null;
        this.sessionWallStartedAt = options.measuring === false ? null : this.nowMs();
        this.sessionWallEndedAt = null;
        this.reportExported = false;
        this.awaitingFirstValidFrame = true;
        this.statsIncomplete = false;
        this.hadOutOfRange = false;
        this.lastValidDb = null;
        this.consecutiveInvalidFrames = 0;
        this.firstMeasuredDb = null;
        this.measurementStartedAtMs = null;
        this.measurementStartFrame = null;
        if (options.warmup === true) this.startCaptureWarmup();
        else if (!(options.warmup === 'keep' && this.warmupActive)) this.clearCaptureWarmup();
        this.resetSessionMeasurement();
        this.invalidateSmoothing();
        this.clearVisualizerHistory();
        this.resetDiagSessionCounters();
        this.clearLiveDisplay({
            measuring: options.measuring !== false && (this.isRunning || options.measuring === true)
        });
        this.renderSessionStatistics();
        this.syncControlButtons();
    },

    requestResetMeasurement: async function(trigger) {
        if (this.isStarting || this.dialogOpen) return false;
        const canReset = (this.isRunning && this.sessionHasMeasurementData()) ||
            (!this.isRunning && this.hasClearableSession());
        if (!canReset) return false;
        const round = this.roundId;
        const sid = this.sessionId;
        const confirmed = await this.askConfirm({
            title: this.t('resetMeasurementsTitle', 'Reset measurements?'),
            description: this.t('resetMeasurementsBody', 'This will clear your current readings, statistics, and measurement history for this session. Your calibration settings will stay unchanged.'),
            confirmLabel: this.t('resetMeasurementsConfirm', 'Reset measurements'),
            cancelLabel: this.t('dialogCancel', 'Cancel'),
            fallbackMessage: this.t('resetMeasurementsBody', 'This will clear your current readings, statistics, and measurement history for this session. Your calibration settings will stay unchanged.'),
            trigger: trigger || document.getElementById('resetBtn')
        });
        if (!confirmed || round !== this.roundId || !this.isCurrentSession(sid)) return false;
        return this.resetMeasurement();
    },

    resetMeasurement: function() {
        if (this.isStarting) return false;
        if (this.isRunning) {
            this.beginNewStatisticalSession({
                measuring: true,
                warmup: this.warmupActive ? 'keep' : false
            });
            if (this.warmupActive) this.showWarmupDisplay();
            this.showToast(this.t('toastMeasurementsReset', 'Measurements reset.'));
            return true;
        }
        if (!this.hasClearableSession()) return false;
        this.clearStoppedSessionToIdle();
        this.showToast(this.t('toastMeasurementsReset', 'Measurements reset.'));
        return true;
    },

    hasClearableSession: function() {
        return this.hasReportableSession() || this.validTimeSec > 0 || !!this.frozenSnapshot;
    },

    hasUnsavedResults: function() {
        return !this.isRunning && this.hasReportableSession() && !this.reportExported;
    },

    clearStoppedSessionToIdle: function() {
        this.beginNewStatisticalSession({ measuring: false });
        this.sessionStartedAtMs = null;
        this.sessionWallStartedAt = null;
        this.awaitingFirstValidFrame = false;
        this.restoreIdleDisplay();
        this.renderSessionStatistics();
        this.syncControlButtons();
    },

    getFrameDurationSec: function() {
        const ms = this.getFrameDurationMs();
        return ms > 0 ? ms / 1000 : 0;
    },

    getDisplaySmoothingTauSec: function() {
        // Keep the previous 0.85 coefficient for a 2048-sample block at 48 kHz,
        // but make the response depend on elapsed time rather than callback count.
        return -(2048 / 48000) / Math.log(0.85);
    },

    accumulateValidBlock: function(frame, dtSec) {
        const aPower = this.getUnsmoothedAWeightedPower(frame);
        const unweighted = frame && frame.unweightedPower;
        if (!(dtSec > 0) || !(aPower > 0) || !(unweighted > 0)) return;
        if (this.referenceUI?.sample) this.referenceUI.sample.add(aPower, dtSec, this.lastAudioCallbackAt, frame.reportable);
        this.sessionSumAPowerTime += aPower * dtSec;
        this.sessionSumUnweightedPowerTime += unweighted * dtSec;
        this.validTimeSec += dtSec;
    },

    digitalLevelFromEnergy: function(sumPowerTime, validTimeSec) {
        if (!(validTimeSec > 0) || !(sumPowerTime > 0)) return null;
        const meanPower = sumPowerTime / validTimeSec;
        if (!(meanPower > 0) || !Number.isFinite(meanPower)) return null;
        return 10 * Math.log10(meanPower);
    },

    getSessionLeqDb: function() {
        const digital = this.digitalLevelFromEnergy(this.sessionSumAPowerTime, this.validTimeSec);
        if (digital == null) return null;
        return digital + this.sessionCalibrationOffsetDb;
    },

    getSessionUnweightedDigitalDb: function() {
        return this.digitalLevelFromEnergy(this.sessionSumUnweightedPowerTime, this.validTimeSec);
    },

    getSessionAWeightedDigitalDb: function() {
        return this.digitalLevelFromEnergy(this.sessionSumAPowerTime, this.validTimeSec);
    },

    // Session-level A-weighting correction from the unrounded energy sums of
    // the same formal session: A-weighted digital Leq minus unweighted digital Leq.
    getSessionAWeightingCorrectionDb: function() {
        const snap = this.frozenSnapshot;
        if (snap) {
            if (!Number.isFinite(snap.aWeightedDigitalDb) || !Number.isFinite(snap.unweightedDigitalDb)) return null;
            const correction = snap.aWeightedDigitalDb - snap.unweightedDigitalDb;
            return Number.isFinite(correction) ? correction : null;
        }
        const aSum = this.sessionSumAPowerTime;
        const uSum = this.sessionSumUnweightedPowerTime;
        if (!(this.validTimeSec > 0) || !(aSum > 0) || !(uSum > 0)) return null;
        const correction = 10 * Math.log10(aSum / uSum);
        return Number.isFinite(correction) ? correction : null;
    },

    formatSessionAWeightingCorrection: function() {
        const correction = this.getSessionAWeightingCorrectionDb();
        return correction == null ? '--' : correction.toFixed(2);
    },

    formatDuration: function(totalSec) {
        if (!(totalSec > 0) || !Number.isFinite(totalSec)) return '00:00';
        const whole = Math.round(totalSec);
        const hours = Math.floor(whole / 3600);
        const minutes = Math.floor((whole % 3600) / 60);
        const seconds = whole % 60;
        const mm = String(minutes).padStart(2, '0');
        const ss = String(seconds).padStart(2, '0');
        if (whole > 3600) {
            return String(hours).padStart(2, '0') + ':' + mm + ':' + ss;
        }
        return String(Math.floor(whole / 60)).padStart(2, '0') + ':' + ss;
    },

    hasReportableSession: function() {
        if (this.isRunning || this.isStarting) return false;
        const snap = this.frozenSnapshot;
        return !!(snap && snap.quality && snap.quality.exportable && snap.validTimeSec > 0 && snap.leqDb != null);
    },

    getWallClockSec: function() {
        if (this.warmupActive) return 0;
        if (this.frozenSnapshot && Number.isFinite(this.frozenSnapshot.wallClockSec)) {
            return this.frozenSnapshot.wallClockSec;
        }
        if (!Number.isFinite(this.sessionWallStartedAt)) return 0;
        const end = Number.isFinite(this.sessionWallEndedAt) ? this.sessionWallEndedAt : this.nowMs();
        return Math.max(0, (end - this.sessionWallStartedAt) / 1000);
    },

    getMissingDurationSec: function() {
        const wall = this.getWallClockSec();
        const valid = this.frozenSnapshot ? this.frozenSnapshot.validTimeSec : this.validTimeSec;
        return Math.max(0, wall - (valid || 0));
    },

    getValidCoveragePct: function() {
        const wall = this.getWallClockSec();
        if (!(wall > 0)) return null;
        const valid = this.frozenSnapshot ? this.frozenSnapshot.validTimeSec : this.validTimeSec;
        return Math.max(0, Math.min(100, ((valid || 0) / wall) * 100));
    },

    getInputPeakDbfs: function() {
        const peak = this.frozenSnapshot ? this.frozenSnapshot.inputPeakAbs : this.sessionPeakAbs;
        if (!(peak > 0)) return null;
        return 20 * Math.log10(peak);
    },

    getClippedSampleRatio: function() {
        const count = this.frozenSnapshot ? this.frozenSnapshot.sampleCount : this.sessionSampleCount;
        const clipped = this.frozenSnapshot ? this.frozenSnapshot.clippedSamples : this.sessionClippedSamples;
        if (!(count > 0)) return 0;
        return clipped / count;
    },

    noteInputSamples: function(samples) {
        if (this.selfTestRunning) return;
        if (!samples || !samples.length) return;
        for (let i = 0; i < samples.length; i++) {
            const sample = samples[i];
            if (!Number.isFinite(sample)) continue;
            const abs = Math.abs(sample);
            if (abs > this.sessionPeakAbs) this.sessionPeakAbs = abs;
            if (abs >= 0.999) this.sessionClippedSamples += 1;
            this.sessionSampleCount += 1;
        }
    },

    calibrationStatusLabel: function(offsetDb) {
        const offset = Number.isFinite(offsetDb) ? offsetDb : this.calibrationOffsetDb;
        if (this.calibrationNeedsRealign) {
            return this.t('calibrationNeedsRealignShort', 'Default — realign recommended');
        }
        if (this.calibrationSource === 'default' && offset === this.defaultCalibrationOffsetDb && !this.calibrationLegacyUnversioned) {
            return this.t('calibrationDefault', 'Default');
        }
        if (this.calibrationLegacyUnversioned) {
            return this.t('calibrationLegacy', 'Saved legacy alignment');
        }
        return this.t('calibrationCustom', 'Reference aligned');
    },

    freezeSessionSnapshot: function() {
        const wallEnd = Number.isFinite(this.sessionWallEndedAt) ? this.sessionWallEndedAt : this.nowMs();
        const wallClockSec = Number.isFinite(this.sessionWallStartedAt)
            ? Math.max(0, (wallEnd - this.sessionWallStartedAt) / 1000)
            : 0;
        const quality = this.measurementQuality(true);
        this.frozenSnapshot = Object.freeze({
            quality: Object.freeze({ ...quality, transitions: Object.freeze(this.quality.transitions.slice()) }),
            minValue: Number.isFinite(this.minValue) && this.minValue !== Infinity ? this.minValue : null,
            maxValue: Number.isFinite(this.maxValue) && this.maxValue !== -Infinity ? this.maxValue : null,
            leqDb: this.getSessionLeqDb(),
            unweightedDigitalDb: this.getSessionUnweightedDigitalDb(),
            aWeightedDigitalDb: this.getSessionAWeightedDigitalDb(),
            validTimeSec: this.validTimeSec,
            wallClockSec: wallClockSec,
            missingDurationSec: Math.max(0, wallClockSec - (this.validTimeSec || 0)),
            startedAtMs: this.sessionStartedAtMs,
            endedAtMs: this.sessionEndedAtMs || Date.now(),
            roundId: this.roundId,
            calibrationOffsetDb: this.sessionCalibrationOffsetDb,
            calibrationStatus: this.calibrationStatusLabel(this.sessionCalibrationOffsetDb),
            currentDb: this.lastValidDb,
            statsIncomplete: this.statsIncomplete,
            hadOutOfRange: this.hadOutOfRange,
            belowRangeCount: quality.total.below,
            aboveRangeCount: quality.total.above,
            inputPeakAbs: this.sessionPeakAbs,
            clippedSamples: this.sessionClippedSamples,
            sampleCount: this.sessionSampleCount
        });
        return this.frozenSnapshot;
    },

    measurementQuality: function(stopped = false, advance = false) {
        if (this.frozenSnapshot) return this.frozenSnapshot.quality;
        if (!this.quality) this.quality = new MeasurementQuality();
        const wall = this.sessionWallStartedAt == null ? this.quality.end : this.getWallClockSec();
        const q = this.quality.read(wall, stopped, advance || stopped);
        q.extremaBasis = 'reportable smoothed blocks';
        q.leqBasis = 'all digitally valid unsmoothed energy';
        const avg = this.getSessionLeqDb();
        const coverage = q.total.displayCoverage;
        // Compare at presentation precision. Leq integrates unsmoothed energy,
        // while extrema describe only the displayed, smoothed blocks.
        const outside = value => value < this.minValue || value > this.maxValue;
        q.rawConflict = avg != null && q.total.display > 0 && outside(avg);
        q.displayConflict = q.rawConflict && (+displayStatistic(avg) < +displayStatistic(this.minValue)
            || +displayStatistic(avg) > +displayStatistic(this.maxValue));
        // Historical integrity flags survive recovery. Only small, recovered losses
        // can rejoin a usable round. High energy and capture failures stay blocked.
        const transientSec = q.total.invalidSec + q.total.belowSec;
        const recovered = q.good + EPS_SEC >= QUALITY.recoveryFor;
        const captureFailure = ['track_muted', 'track_ended', 'context_suspended', 'callback_timeout', 'background_gap']
            .some(reason => q.invalidReasons[reason]);
        const serious = captureFailure || Object.keys(q.interruptions).length > 0 ||
            q.maxGap + EPS_SEC >= QUALITY.severeGap;
        const unsafeLoss = transientSec > 0 && (!recovered || coverage < QUALITY.complete ||
            transientSec > QUALITY.transientBudget + EPS_SEC || q.everDegraded);
        q.reason = q.overload ? 'overload' : q.state === 'short' ? 'short'
            : !q.total.display ? 'noDisplay' : coverage < QUALITY.limited ? 'coverage'
            : !this.isReportableDb(avg) ? 'range' : q.displayConflict ? 'conflict'
            : q.total.above ? 'above' : serious ? 'interruption'
            : unsafeLoss || (this.statsIncomplete && !transientSec) ? 'incomplete' : null;
        q.hideExtrema = q.overload || coverage < QUALITY.limited || q.displayConflict || q.reason === 'range';
        q.interruption = this.interruptionReason || null;
        q.partial = coverage != null && (coverage < QUALITY.complete || q.everDegraded ||
            this.statsIncomplete || transientSec > 0 || q.total.above > 0 || q.gaps > 0);
        q.exportable = !q.reason && q.state === 'stable';
        q.canAlign = q.exportable && recovered && !q.everDegraded && !q.hadFilteringCandidate &&
            coverage >= QUALITY.complete && q.window.displayCoverage >= QUALITY.complete &&
            q.recentGap <= QUALITY.alignGap + EPS_SEC && !q.window.invalid && !q.window.below && !q.window.above;
        return q;
    },

    qualityMessage: function(q) {
        if (q.overload) return this.t('qualityOverload', 'Input overload');
        if (q.reason === 'short') return this.t('qualityShort', 'Sample too short');
        if (q.reason === 'conflict') return this.t('qualityConflict', 'Inconsistent statistics');
        if (q.reason === 'noDisplay' && (q.total.above || q.total.below)) {
            return this.t('statusOutOfRange', 'Outside estimated display range');
        }
        if (q.reason === 'incomplete' && !q.hideExtrema) return this.t('qualityExtrema', 'Min/Max cover displayed readings only');
        if (q.partial || q.reason || q.state !== 'stable') return this.t('reportIncomplete', 'Incomplete signal');
        return '';
    },

    renderSessionStatistics: function() {
        if (this.selfTestRunning) return;
        const snap = this.frozenSnapshot;
        const minValue = snap ? snap.minValue : (Number.isFinite(this.minValue) && this.minValue !== Infinity ? this.minValue : null);
        const maxValue = snap ? snap.maxValue : (Number.isFinite(this.maxValue) && this.maxValue !== -Infinity ? this.maxValue : null);
        const leqDb = snap ? snap.leqDb : this.getSessionLeqDb();
        const durationSec = snap ? snap.validTimeSec : this.validTimeSec;
        const minEl = document.getElementById('minValue');
        const avgEl = document.getElementById('avgValue');
        const maxEl = document.getElementById('maxValue');
        const durationEl = document.getElementById('durationValue');
        const q = this.measurementQuality(false, true);
        const note = document.getElementById('qualityNotice');
        const collecting = q.state === 'collecting' && q.total.elapsed < QUALITY.minimum;
        const quiet = this.warmupActive || (!snap && (!this.isRunning || (collecting && !q.overload)));
        const message = quiet ? '' : this.qualityMessage(q);
        const update = (el, value) => {
            if (el && el.textContent !== value) el.textContent = value;
        };
        if (this.referenceUI) this.referenceUI.tick(q);
        if (this.signalUI) this.signalUI.render(q);
        else update(note, message);
        update(minEl, q.hideExtrema || minValue == null ? '--' : displayStatistic(minValue));
        update(avgEl, q.reason || leqDb == null ? '--' : displayStatistic(leqDb));
        update(maxEl, q.hideExtrema || maxValue == null ? '--' : displayStatistic(maxValue));
        update(durationEl, this.formatDuration(durationSec));
    },

    startDurationTicker: function() {
        this.stopDurationTicker();
        const sid = this.sessionId;
        this.durationTimer = setInterval(() => {
            if (this.isCurrentSession(sid) && this.isRunning) this.renderSessionStatistics();
        }, 500);
    },

    stopDurationTicker: function() {
        if (this.durationTimer) {
            clearInterval(this.durationTimer);
            this.durationTimer = null;
        }
    },

    isReportableDb: function(db) {
        return Number.isFinite(db) && db >= this.displayMinDb && db <= this.displayMaxDb;
    },

    annotateFrameParticipation: function(frame) {
        if (!frame) return frame;
        const db = frame.dbBeforeClamp != null ? frame.dbBeforeClamp : frame.displayDb;
        frame.digitalValid = frame.valid === true;
        frame.reportable = frame.digitalValid && this.isReportableDb(db) && frame.status !== 'out_of_range';
        frame.includeInLeq = frame.digitalValid;
        frame.includeInMinMax = frame.reportable;
        return frame;
    },

    updateStatistics: function(db, frame) {
        if (!Number.isFinite(db)) return;
        const includeInMinMax = this.isReportableDb(db) && !(frame && frame.status === 'out_of_range');
        const includeInLeq = !frame || frame.includeInLeq !== false;
        if (includeInMinMax) {
            if (!this.quality) this.quality = new MeasurementQuality();
            const block = frame && frame.reportable ? frame : { ...frame, reportable: true, digitalValid: true };
            this.quality.push(block,
                this.getFrameDurationSec(), this.getWallClockSec(), this.displayMinDb, this.displayMaxDb);
            if (db < this.minValue) this.minValue = db;
            if (db > this.maxValue) this.maxValue = db;
        }
        if (includeInLeq) {
            this.accumulateValidBlock(frame, this.getFrameDurationSec());
        }
        this.renderSessionStatistics();

        window.dispatchEvent(new CustomEvent('sound-meter-update', {
            detail: includeInMinMax
                ? { db: db, valid: true, t: Date.now() }
                : { db: null, valid: false, gap: true, reason: 'out_of_range', t: Date.now() }
        }));
    },

    clearVisualizerHistory: function() {
        const viz = this.getVisualizerRef();
        if (viz && typeof viz.resetHistory === 'function') viz.resetHistory();
    },

    sessionHasMeasurementData: function() {
        return this.validTimeSec > 0 || !!(this.quality && this.quality.total.blocks) || this.statsIncomplete;
    },

    confirmCalibrationRoundRestart: function(kind) {
        if (!this.isRunning || !this.sessionHasMeasurementData()) return true;
        if (kind === 'reset-calibration') {
            return this.askConfirm({
                title: this.t('resetCalibrationTitle', 'Reset calibration?'),
                description: this.t('resetCalibrationBody', 'This will remove your custom calibration and restore the default microphone calibration.') + ' ' + this.t('resetCalibrationClearsStats', 'Current measurement statistics will also be cleared so old and new calibration values are not mixed.'),
                confirmLabel: this.t('resetCalibrationConfirm', 'Reset calibration'),
                cancelLabel: this.t('dialogCancel', 'Cancel'),
                fallbackMessage: this.t('resetCalibrationBody', 'This will remove your custom calibration and restore the default microphone calibration.') + ' ' + this.t('resetCalibrationClearsStats', 'Current measurement statistics will also be cleared so old and new calibration values are not mixed.'),
                trigger: document.getElementById('calibrationResetBtn')
            });
        }
        const msg = this.t('confirmCalibrationRestart', 'Applying a new alignment starts a new measurement round. Continue?');
        return this.askConfirm({
            title: this.t('dialogConfirmCalibrationTitle', 'Start a new measurement round?'),
            description: msg,
            confirmLabel: this.t('dialogContinue', 'Continue'),
            cancelLabel: this.t('dialogCancel', 'Cancel'),
            fallbackMessage: msg,
            trigger: document.getElementById('calibrationSaveBtn')
        });
    },

    restartRoundKeepingCapture: function() {
        this.sessionCalibrationOffsetDb = this.calibrationOffsetDb;
        this.beginNewStatisticalSession({
            measuring: this.isRunning,
            warmup: this.warmupActive ? 'keep' : false
        });
        if (this.warmupActive) this.showWarmupDisplay();
    },

    readStoredCalibrationVersion: function() {
        try {
            const raw = localStorage.getItem(this.calibrationVersionKey);
            if (raw === null || raw === '') return null;
            if (!/^\d+$/.test(String(raw).trim())) return null;
            const n = Number.parseInt(raw, 10);
            return Number.isFinite(n) ? n : null;
        } catch (_) {
            return null;
        }
    },

    readDevelopmentTestOffsetDb: function() {
        if (!this.isDiagnosticsHost()) return null;
        if (Number.isFinite(this.testCalibrationOffsetDb)) return this.testCalibrationOffsetDb;
        try {
            const params = new URLSearchParams(window.location.search);
            const raw = params.get('offsetTest');
            if (raw === null || raw === '') return null;
            return this.parseCalibrationOffsetDb(raw);
        } catch (_) {
            return null;
        }
    },

    applyDevelopmentTestOffsetDb: function(offsetDb) {
        if (!this.isDiagnosticsHost()) return false;
        offsetDb = this.parseCalibrationOffsetDb(offsetDb);
        if (offsetDb == null) return false;
        const previousSessionOffset = this.sessionCalibrationOffsetDb;
        this.testCalibrationOffsetDb = offsetDb;
        this.calibrationOffsetDb = offsetDb;
        this.calibrationSource = 'development-panel';
        if (this.isRunning) {
            // Never mix offsets inside one statistical session.
            this.restartRoundKeepingCapture();
        } else {
            // Keep a stopped snapshot bound to the offset that produced it.
            this.sessionCalibrationOffsetDb = previousSessionOffset;
        }
        if (this.diag) this.renderDiagnostics();
        return true;
    },

    isAcceptedCalibrationVersion: function(version) {
        // Version 2 was saved after the A-weighting fix. Version 3 is the
        // current aligned-calibration era. Older or missing versions are not reused.
        return version === 2 || version === this.calibrationStorageVersion;
    },

    persistCalibrationRealignFlag: function(needed) {
        this.calibrationNeedsRealign = !!needed;
        try {
            if (needed) localStorage.setItem(this.calibrationRealignKey, '1');
            else localStorage.removeItem(this.calibrationRealignKey);
        } catch (_) {}
    },

    backupLegacyCalibration: function(offsetDb, version) {
        this.legacyCalibrationOffsetDb = offsetDb;
        this.calibrationLegacyUnversioned = true;
        try {
            localStorage.setItem(this.calibrationBackupKey, JSON.stringify({
                offsetDb: offsetDb,
                version: version,
                backedUpAt: Date.now()
            }));
            localStorage.removeItem(this.calibrationStorageKey);
            localStorage.removeItem(this.calibrationVersionKey);
        } catch (_) {}
        this.persistCalibrationRealignFlag(true);
    },

    readLegacyCalibrationBackup: function() {
        try {
            const raw = localStorage.getItem(this.calibrationBackupKey);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            const offsetDb = parsed ? this.parseCalibrationOffsetDb(parsed.offsetDb) : null;
            return offsetDb == null ? null : parsed;
        } catch (_) {
            return null;
        }
    },

    parseCalibrationOffsetDb: function(raw) {
        if (raw === null || raw === undefined) return null;
        if (typeof raw === 'number') {
            if (!Number.isFinite(raw)) return null;
            if (raw < this.calibrationMinDb || raw > this.calibrationMaxDb) return null;
            return raw;
        }
        const text = String(raw).trim();
        if (!text) return null;
        if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
        const n = Number(text);
        if (!Number.isFinite(n)) return null;
        if (n < this.calibrationMinDb || n > this.calibrationMaxDb) return null;
        return n;
    },

    readDevelopmentUrlOffsetDb: function() {
        if (!this.isDiagnosticsHost()) return null;
        try {
            const params = new URLSearchParams(window.location.search);
            const raw = params.get('offsetTest');
            if (raw === null || raw === '') return null;
            return this.parseCalibrationOffsetDb(raw);
        } catch (_) {
            return null;
        }
    },

    calibrationInput: function() {
        try {
            const id = this.getActiveTrack()?.getSettings?.().deviceId;
            return typeof id === 'string' && !['default', 'communications'].includes(id) ? id : '';
        } catch (_) { return ''; }
    },

    resolveAlignment: function(offset, binding) {
        const input = this.calibrationInput();
        // Legacy v2/v3 offsets have no binding. Remember the first known input
        // in memory only, without rewriting the user's stored configuration.
        if (!binding && input && !this.legacyInput) this.legacyInput = input;
        const expected = binding ? binding.input : this.legacyInput;
        const mismatch = this.getActiveTrack() && expected && expected !== input;
        const unverified = binding && !expected && binding !== this.liveBinding;
        if (mismatch || unverified || (binding && binding.offset !== offset)) {
            this.calibrationNeedsRealign = true;
            this.calibrationSource = 'default';
            return this.defaultCalibrationOffsetDb;
        }
        this.calibrationSource = 'user-aligned';
        return offset;
    },

    storeAlignment: function(offset) {
        const binding = offset == null ? null : {input:this.calibrationInput(), offset};
        this.liveBinding = binding;
        this.legacyInput = '';
        const changes = [[this.calibrationInputKey, binding && JSON.stringify(binding)],
            [this.calibrationVersionKey, binding && String(this.calibrationStorageVersion)],
            [this.calibrationStorageKey, binding && String(offset)]];
        const undo = [];
        const write = (key, value) => value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
        try {
            for (const [key, value] of changes) {
                const old = localStorage.getItem(key);
                write(key, value);
                undo.push([key, old]);
            }
            this.memoryAlignment = undefined;
        } catch (_) {
            for (const entry of undo.reverse()) {
                try { write(...entry); } catch (_) {}
            }
            this.memoryAlignment = binding;
        }
    },

    loadCalibrationOffsetDb: function() {
        this.calibrationLegacyUnversioned = false;
        this.calibrationNeedsRealign = false;
        if (this.isDiagnosticsHost() && Number.isFinite(this.testCalibrationOffsetDb)) {
            const panelOffset = this.parseCalibrationOffsetDb(this.testCalibrationOffsetDb);
            if (panelOffset != null) {
                this.calibrationSource = 'development-panel';
                return panelOffset;
            }
        }
        const urlOffset = this.readDevelopmentUrlOffsetDb();
        if (urlOffset != null) {
            this.calibrationSource = 'development-url';
            return urlOffset;
        }
        if (this.memoryAlignment !== undefined) {
            if (this.memoryAlignment) return this.resolveAlignment(this.memoryAlignment.offset, this.memoryAlignment);
            this.calibrationSource = 'default';
            return this.defaultCalibrationOffsetDb;
        }
        try {
            // ?cal= must never write or override official calibration storage.
            const stored = localStorage.getItem(this.calibrationStorageKey);
            if (stored !== null && stored !== '') {
                const n = this.parseCalibrationOffsetDb(stored);
                const version = this.readStoredCalibrationVersion();
                if (n != null && this.isAcceptedCalibrationVersion(version)) {
                    this.persistCalibrationRealignFlag(false);
                    const raw = localStorage.getItem(this.calibrationInputKey);
                    let binding = null;
                    if (raw) {
                        try { binding = JSON.parse(raw) || {}; } catch (_) { binding = {}; }
                        if (this.liveBinding && JSON.stringify(this.liveBinding) === raw) binding = this.liveBinding;
                    }
                    return this.resolveAlignment(n, binding);
                }
                if (n != null && !this.isAcceptedCalibrationVersion(version)) {
                    // Old A-weighting-era offsets are backed up, not reused or shifted.
                    this.backupLegacyCalibration(n, version);
                    this.calibrationSource = 'default';
                    return this.defaultCalibrationOffsetDb;
                }
            }
            if (localStorage.getItem(this.calibrationRealignKey) === '1') {
                const backup = this.readLegacyCalibrationBackup();
                this.calibrationNeedsRealign = true;
                this.calibrationLegacyUnversioned = true;
                this.legacyCalibrationOffsetDb = backup ? this.parseCalibrationOffsetDb(backup.offsetDb) : null;
                this.calibrationSource = 'default';
                return this.defaultCalibrationOffsetDb;
            }
        } catch (_) {
            if (this.liveBinding) return this.resolveAlignment(this.liveBinding.offset, this.liveBinding);
            if (this.calibrationSource === 'user-aligned' && this.getActiveTrack()) {
                this.calibrationNeedsRealign = true;
                this.calibrationSource = 'default';
                return this.defaultCalibrationOffsetDb;
            }
            if (this.parseCalibrationOffsetDb(this.calibrationOffsetDb) != null) return this.calibrationOffsetDb;
        }
        this.calibrationSource = 'default';
        return this.defaultCalibrationOffsetDb;
    },

    applySavedCalibration: function(offsetDb) {
        this.calibrationOffsetDb = offsetDb;
        this.calibrationLegacyUnversioned = false;
        this.testCalibrationOffsetDb = null;
        this.calibrationSource = 'user-aligned';
        this.temporaryAlignment = !this.calibrationInput() && (this.isRunning || !!this.getActiveTrack());
        if (this.temporaryAlignment) {
            this.calibrationNeedsRealign = false;
        } else {
            this.storeAlignment(offsetDb);
            this.persistCalibrationRealignFlag(false);
        }
        if (this.isRunning) this.restartRoundKeepingCapture();
        else if (!this.frozenSnapshot) this.sessionCalibrationOffsetDb = this.calibrationOffsetDb;
        return true;
    },

    applyResetCalibration: function() {
        this.calibrationOffsetDb = this.defaultCalibrationOffsetDb;
        this.calibrationLegacyUnversioned = false;
        this.testCalibrationOffsetDb = null;
        this.calibrationSource = 'default';
        this.temporaryAlignment = false;
        this.storeAlignment(null);
        this.persistCalibrationRealignFlag(false);
        if (this.isRunning) this.restartRoundKeepingCapture();
        else if (!this.frozenSnapshot) this.sessionCalibrationOffsetDb = this.calibrationOffsetDb;
        this.showToast(this.frozenSnapshot ? this.t('nextDefault', 'Your next measurement will use the default estimate.')
            : this.t('toastCalibrationRestored', 'Calibration restored to default.'));
        return true;
    },

    finishConfirmableAction: function(decision, onConfirm) {
        if (decision && typeof decision.then === 'function') {
            return decision.then((ok) => (ok ? onConfirm() : false));
        }
        if (!decision) return false;
        return onConfirm();
    },

    saveCalibrationOffsetDb: function(offsetDb, lock) {
        offsetDb = this.parseCalibrationOffsetDb(offsetDb);
        if (offsetDb == null) return false;
        const round = this.roundId;
        const sid = this.sessionId;
        const input = this.calibrationInput();
        const allowed = () => {
            if (input !== this.calibrationInput() || round !== this.roundId || !this.isCurrentSession(sid)) return false;
            if (lock) return lock === this.referenceUI?.lock && !lock.verify &&
                !ReferenceWindow.failure(this,lock) && offsetDb === this.referenceUI.candidate(lock);
            return (!this.isRunning && !this.frozenSnapshot) || this.measurementQuality().canAlign;
        };
        if (!allowed()) {
            this.showToast(this.t('reportIncomplete', 'Incomplete signal'));
            return false;
        }
        return this.finishConfirmableAction(
            this.confirmCalibrationRoundRestart('save-calibration'),
            () => allowed() && this.applySavedCalibration(offsetDb)
        );
    },

    resetCalibrationOffsetDb: function() {
        const round = this.roundId;
        const sid = this.sessionId;
        const needsConfirm = this.isRunning && this.sessionHasMeasurementData();
        const decision = needsConfirm
            ? this.confirmCalibrationRoundRestart('reset-calibration')
            : this.askConfirm({
                title: this.t('resetCalibrationTitle', 'Reset calibration?'),
                description: this.t('resetCalibrationBody', 'This will remove your custom calibration and restore the default microphone calibration.'),
                confirmLabel: this.t('resetCalibrationConfirm', 'Reset calibration'),
                cancelLabel: this.t('dialogCancel', 'Cancel'),
                fallbackMessage: this.t('resetCalibrationBody', 'This will remove your custom calibration and restore the default microphone calibration.'),
                trigger: typeof document !== 'undefined' ? document.getElementById('calibrationResetBtn') : null
            });
        return this.finishConfirmableAction(decision, () =>
            round === this.roundId && this.isCurrentSession(sid) && this.applyResetCalibration());
    },

    getDefaultCalibrationOffsetDb: function() {
        return this.defaultCalibrationOffsetDb;
    },

    getCalibrationOffsetDb: function() {
        return this.calibrationOffsetDb;
    },

    precomputeAWeighting: function(fftSize) {
        if (!this.audioContext) return;
        const sampleRate = this.audioContext.sampleRate;
        const size = fftSize || (this.levelAnalyser && this.levelAnalyser.fftSize);
        if (!(size > 0) || !sampleRate) return;
        const binCount = Math.floor(size / 2);

        const weights = new Float32Array(binCount);
        let sum = 0;
        for (let i = 0; i < binCount; i++) {
            const f = (i * sampleRate) / size;
            if (f <= 0) {
                weights[i] = 0;
                continue;
            }
            const aDb = this.aWeightingDb(f);
            const w = Number.isFinite(aDb) ? Math.pow(10, aDb / 10) : 0;
            weights[i] = w;
            sum += w;
        }
        this.aWeightPowerWeights = weights;
        this.aWeightPowerSum = sum > 0 ? sum : 1;
        this.measurementWeightFftSize = size;
    },

    aWeightingDb: function(fHz) {
        if (!(fHz > 0) || !Number.isFinite(fHz)) return Number.NEGATIVE_INFINITY;
        const f2 = fHz * fHz;
        // IEC 61672-1 Annex E pole frequencies.
        const f1 = 20.598997;
        const f2c = 107.65265;
        const f3 = 737.86223;
        const f4 = 12194.217;
        const f1_2 = f1 * f1;
        const f2c_2 = f2c * f2c;
        const f3_2 = f3 * f3;
        const f4_2 = f4 * f4;

        // RA(f) = (f4^2 * f^4) / ((f^2+f1^2) * sqrt((f^2+f2^2)(f^2+f3^2)) * (f^2+f4^2))
        const numerator = f4_2 * f2 * f2;
        const denom1 = (f2 + f1_2);
        const denom2 = Math.sqrt((f2 + f2c_2) * (f2 + f3_2));
        const denom3 = (f2 + f4_2);
        const ra = numerator / (denom1 * denom2 * denom3);
        if (!(ra > 0) || !Number.isFinite(ra)) return Number.NEGATIVE_INFINITY;

        return 20 * Math.log10(ra) + 2.0;
    },

    weightingRatioToDb: function(ratio) {
        if (!(ratio > 0) || !Number.isFinite(ratio)) return null;
        return 10 * Math.log10(ratio);
    },

    getUnsmoothedAWeightedPower: function(frame) {
        if (!frame || !frame.valid) return null;
        const power = frame.unsmoothedWeightedPower != null ? frame.unsmoothedWeightedPower : frame.weightedPower;
        return (power > 0 && Number.isFinite(power)) ? power : null;
    },

    spectrumBinPower: function(db) {
        if (!Number.isFinite(db)) return 0;
        const power = Math.pow(10, db / 10);
        return (Number.isFinite(power) && power > 0) ? power : 0;
    },

    readMeasurementSpectrum: function() {
        if (this.pendingTimeDomain && this.pendingTimeDomain.length && ((this.pendingTimeDomain.length & (this.pendingTimeDomain.length - 1)) === 0)) {
            return this.spectrumDbFromTimeDomain(this.timeDomainData);
        }
        if (!this.levelAnalyser) {
            return new Float32Array(0);
        }
        const binCount = this.levelAnalyser.frequencyBinCount;
        const freqDb = new Float32Array(binCount);
        this.levelAnalyser.getFloatFrequencyData(freqDb);
        return freqDb;
    },

    spectrumDbFromTimeDomain: function(samples) {
        const n = samples.length;
        const re = new Float64Array(n);
        const im = new Float64Array(n);
        const n1 = Math.max(1, n - 1);
        for (let i = 0; i < n; i++) {
            // Blackman window, matching AnalyserNode's default analysis window.
            const phase = (2 * Math.PI * i) / n1;
            const w = 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
            re[i] = samples[i] * w;
        }
        this.fftRadix2(re, im);
        const bins = Math.floor(n / 2);
        const db = new Float32Array(bins);
        for (let k = 0; k < bins; k++) {
            const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / n;
            db[k] = 20 * Math.log10(Math.max(mag, 1e-20));
        }
        return db;
    },

    fftRadix2: function(re, im) {
        const n = re.length;
        if (!n || (n & (n - 1)) !== 0) return;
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
    },

    getFrameDurationMs: function() {
        if (!this.audioContext || !this.audioContext.sampleRate) return 0;
        const blockLength = this.measurementBlockLength ||
            (this.pendingTimeDomain && this.pendingTimeDomain.length) ||
            (this.levelAnalyser && this.levelAnalyser.fftSize) ||
            0;
        if (!(blockLength > 0)) return 0;
        return (blockLength / this.audioContext.sampleRate) * 1000;
    },

    getActiveTrack: function() {
        if (!this.mediaStream || typeof this.mediaStream.getAudioTracks !== 'function') return null;
        return this.mediaStream.getAudioTracks()[0] || null;
    },

    analyzeFrame: function() {
        const track = this.getActiveTrack();
        if (this.audioContext && this.audioContext.state === 'suspended') {
            return { status: 'interrupted', reason: 'context_suspended', valid: false };
        }
        if (track && track.readyState === 'ended') {
            return { status: 'interrupted', reason: 'track_ended', valid: false };
        }
        if (track && track.muted) {
            return { status: 'interrupted', reason: 'track_muted', valid: false };
        }
        const block = this.pendingTimeDomain;
        if (!this.aWeightPowerWeights) {
            if (block && block.length && this.audioContext) {
                this.precomputeAWeighting(block.length);
            }
            if (!this.aWeightPowerWeights) {
                return { status: 'not_ready', reason: 'missing_analyser', valid: false, fallback: 'missing_analyser' };
            }
        }
        if (block && block.length) {
            if (!this.timeDomainData || this.timeDomainData.length !== block.length) {
                this.timeDomainData = new Float32Array(block.length);
            }
            this.timeDomainData.set(block);
            this.measurementBlockLength = block.length;
            this.noteInputSamples(this.timeDomainData);
            if (this.measurementWeightFftSize !== block.length || !this.aWeightPowerWeights || this.aWeightPowerWeights.length !== Math.floor(block.length / 2)) {
                this.precomputeAWeighting(block.length);
            }
        } else {
            if (!this.levelAnalyser) {
                return { status: 'not_ready', reason: 'missing_analyser', valid: false, fallback: 'missing_analyser' };
            }
            if (!this.timeDomainData) this.timeDomainData = new Float32Array(this.levelAnalyser.fftSize);
            this.levelAnalyser.getFloatTimeDomainData(this.timeDomainData);
            this.measurementBlockLength = this.timeDomainData.length;
            this.noteInputSamples(this.timeDomainData);
        }
        let mean = 0;
        let allZero = true;
        for (let i = 0; i < this.timeDomainData.length; i++) {
            const sample = this.timeDomainData[i];
            if (!Number.isFinite(sample)) {
                return { status: 'non_finite', reason: 'non_finite', valid: false, fallback: 'non_finite' };
            }
            if (sample !== 0) allZero = false;
            mean += sample;
        }
        mean /= this.timeDomainData.length;

        let sumSquares = 0;
        for (let i = 0; i < this.timeDomainData.length; i++) {
            const x = this.timeDomainData[i] - mean;
            sumSquares += x * x;
        }

        const meanSquare = sumSquares / this.timeDomainData.length;
        const rms = Math.sqrt(meanSquare);
        if (!Number.isFinite(rms)) {
            return { status: 'non_finite', reason: 'non_finite', valid: false, fallback: 'non_finite', rawRms: rms };
        }
        if (allZero || !(rms > 0)) {
            return {
                status: 'interrupted',
                reason: allZero ? 'all_zero' : 'rms_not_positive',
                valid: false,
                fallback: allZero ? 'all_zero' : 'rms_not_positive',
                rawRms: rms,
                rawDbFs: null
            };
        }

        const framePower = rms * rms;
        const rawDbFs = 10 * Math.log10(framePower);

        const freqDb = this.readMeasurementSpectrum();
        const binCount = freqDb.length;

        let sumWeightedPower = 0;
        const weights = this.aWeightPowerWeights;
        let sumUnweightedPower = 0;
        for (let i = 0; i < binCount; i++) {
            // Empty or silent bins stay at zero power. Do not lift them to
            // minDecibels: that invents broadband energy and inflates quiet readings.
            const power = this.spectrumBinPower(freqDb[i]);
            sumUnweightedPower += power;
            sumWeightedPower += power * weights[i];
        }

        // Spectrum ratio scales time-domain power. Do not clamp 0.01~100:
        // that ceiling hid the old +20 dB bug, and the floor blocked real
        // low-frequency A-weighting attenuation (31.5 Hz ≈ -39.4 dB).
        let ratioBeforeClamp = 1;
        let weightingFallback = null;
        if (sumUnweightedPower > 0 && sumWeightedPower > 0) {
            ratioBeforeClamp = sumWeightedPower / sumUnweightedPower;
        } else {
            weightingFallback = 'missing_spectrum_power';
        }
        if (!Number.isFinite(ratioBeforeClamp) || ratioBeforeClamp <= 0) {
            weightingFallback = weightingFallback || 'invalid_weighting_ratio';
            ratioBeforeClamp = 1;
        }
        const ratioAfterClamp = ratioBeforeClamp;
        const weightingCorrectionDb = this.weightingRatioToDb(ratioAfterClamp);

        const framePowerA = framePower * ratioAfterClamp;
        this.lastUnsmoothedAPower = framePowerA;
        const previousLeqPower = this.leqPower;
        if (this.leqPower === null) {
            // Re-init after a confirmed interrupt, or at the start of a round.
            this.leqPower = framePowerA;
        } else {
            const dtSec = this.getFrameDurationSec();
            const tau = this.getDisplaySmoothingTauSec();
            const alpha = (dtSec > 0 && tau > 0) ? Math.exp(-dtSec / tau) : 0.85;
            this.leqPower = alpha * this.leqPower + (1 - alpha) * framePowerA;
        }

        const weightingDiag = {
            unweightedPower: framePower,
            unsmoothedWeightedPower: framePowerA,
            spectrumUnweightedPower: sumUnweightedPower,
            spectrumWeightedPower: sumWeightedPower,
            weightingRatioBeforeClamp: ratioBeforeClamp,
            weightingRatioAfterClamp: ratioAfterClamp,
            weightingCorrectionDb: weightingCorrectionDb,
            calibrationOffsetDb: this.calibrationOffsetDb
        };

        if (!(this.leqPower > 0) || !Number.isFinite(this.leqPower)) {
            this.leqPower = previousLeqPower;
            return Object.assign({
                status: 'interrupted',
                reason: 'leq_power_not_positive',
                valid: false,
                fallback: 'leq_power_not_positive',
                rawRms: rms,
                rawDbFs: rawDbFs,
                weightedPower: framePowerA,
                smoothedPower: this.leqPower
            }, weightingDiag);
        }

        const dbFsA = 10 * Math.log10(this.leqPower);
        const dbAEstimate = dbFsA + this.calibrationOffsetDb;
        const unsmoothedDbA = (framePowerA > 0 && Number.isFinite(framePowerA))
            ? (10 * Math.log10(framePowerA) + this.calibrationOffsetDb)
            : Number.NEGATIVE_INFINITY;
        if (!Number.isFinite(dbAEstimate)) {
            this.leqPower = previousLeqPower;
            return Object.assign({
                status: 'non_finite',
                reason: 'non_finite',
                valid: false,
                fallback: 'non_finite',
                rawRms: rms,
                rawDbFs: rawDbFs,
                weightedPower: framePowerA,
                smoothedPower: this.leqPower,
                dbBeforeClamp: dbAEstimate
            }, weightingDiag);
        }

        let clipped = false;
        for (let i = 0; i < this.timeDomainData.length; i++) {
            if (Math.abs(this.timeDomainData[i]) >= 0.999) {
                clipped = true;
                break;
            }
        }

        const smoothedOutOfRange = dbAEstimate < this.displayMinDb || dbAEstimate > this.displayMaxDb;
        const unsmoothedOutOfRange = !Number.isFinite(unsmoothedDbA) ||
            unsmoothedDbA < this.displayMinDb ||
            unsmoothedDbA > this.displayMaxDb;
        const outOfRange = smoothedOutOfRange || unsmoothedOutOfRange;
        if (outOfRange) {
            // Keep the display smoother on the last in-range energy so a
            // residual or spike cannot drag later Current readings.
            this.leqPower = previousLeqPower;
        }
        const rangeEstimate = unsmoothedOutOfRange ? unsmoothedDbA : dbAEstimate;
        this.lastDbEstimate = dbAEstimate;
        return this.annotateFrameParticipation(Object.assign({
            status: outOfRange ? 'out_of_range' : (clipped ? 'clipped' : 'valid'),
            reason: outOfRange ? 'below_or_above_display_range' : (clipped ? 'clipped_samples' : null),
            valid: true,
            clipped: clipped,
            fallback: weightingFallback,
            rawRms: rms,
            rawDbFs: rawDbFs,
            weightedPower: framePowerA,
            smoothedPower: outOfRange ? previousLeqPower : this.leqPower,
            unsmoothedDbA: unsmoothedDbA,
            dbFsA: dbFsA,
            dbBeforeClamp: rangeEstimate,
            displayDb: dbAEstimate
        }, weightingDiag));
    },

    computeDbAEstimate: function() {
        const frame = this.analyzeFrame();
        this.recordComputeDiag(frame);
        if (!frame.valid || !frame.reportable) return null;
        return frame.displayDb;
    },

    invalidateSmoothing: function() {
        this.leqPower = null;
        this.lastDbEstimate = null;
        this.lastUnsmoothedAPower = null;
    },

    isConfirmedInterrupt: function(frame) {
        const reason = frame && (frame.reason || frame.fallback);
        return reason === 'all_zero' ||
            reason === 'rms_not_positive' ||
            reason === 'track_muted' ||
            reason === 'context_suspended' ||
            reason === 'callback_timeout' ||
            reason === 'track_ended' ||
            reason === 'leq_power_not_positive';
    },

    readMeasurementBlock: function(event) {
        const inputBuffer = event && event.inputBuffer;
        if (!inputBuffer || typeof inputBuffer.getChannelData !== 'function') return null;
        const channelCount = inputBuffer.numberOfChannels || 1;
        const first = inputBuffer.getChannelData(0);
        if (!first || !first.length) return null;
        if (!(channelCount > 1)) return first;

        const mixed = new Float32Array(first.length);
        const channels = [first];
        for (let c = 1; c < channelCount; c++) {
            channels.push(inputBuffer.getChannelData(c));
        }
        for (let i = 0; i < first.length; i++) {
            let sum = 0;
            let used = 0;
            for (let c = 0; c < channels.length; c++) {
                const sample = channels[c] ? channels[c][i] : NaN;
                if (!Number.isFinite(sample)) {
                    mixed[i] = sample;
                    used = -1;
                    break;
                }
                sum += sample;
                used += 1;
            }
            if (used > 0) mixed[i] = sum / used;
        }
        return mixed;
    },

    channelRms: function(samples) {
        if (!samples || !samples.length) return null;
        let sum = 0;
        for (let i = 0; i < samples.length; i++) {
            const sample = samples[i];
            if (!Number.isFinite(sample)) return null;
            sum += sample * sample;
        }
        return Math.sqrt(sum / samples.length);
    },

    channelCorrelation: function(left, right) {
        if (!left || !right || left.length !== right.length || !left.length) return null;
        let sumL = 0;
        let sumR = 0;
        let sumLL = 0;
        let sumRR = 0;
        let sumLR = 0;
        for (let i = 0; i < left.length; i++) {
            const a = left[i];
            const b = right[i];
            if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
            sumL += a;
            sumR += b;
            sumLL += a * a;
            sumRR += b * b;
            sumLR += a * b;
        }
        const n = left.length;
        const cov = sumLR / n - (sumL / n) * (sumR / n);
        const varL = sumLL / n - (sumL / n) * (sumL / n);
        const varR = sumRR / n - (sumR / n) * (sumR / n);
        if (!(varL > 0) || !(varR > 0)) return null;
        return cov / Math.sqrt(varL * varR);
    },

    noteStereoDiagnostics: function(event) {
        if (!this.isStereoDiagRequested()) return;
        const inputBuffer = event && event.inputBuffer;
        if (!inputBuffer || typeof inputBuffer.getChannelData !== 'function') return;
        const channelCount = inputBuffer.numberOfChannels || 1;
        const left = inputBuffer.getChannelData(0);
        const right = channelCount > 1 ? inputBuffer.getChannelData(1) : left;
        const mixed = this.readMeasurementBlock(event);
        const leftRms = this.channelRms(left);
        const rightRms = this.channelRms(right);
        const mixedRms = this.channelRms(mixed);
        this.lastStereoDiag = {
            channelCount: channelCount,
            leftRms: leftRms,
            rightRms: rightRms,
            correlation: channelCount > 1 ? this.channelCorrelation(left, right) : 1,
            leftPower: leftRms == null ? null : leftRms * leftRms,
            rightPower: rightRms == null ? null : rightRms * rightRms,
            mixedPower: mixedRms == null ? null : mixedRms * mixedRms,
            processorInputChannels: this.javascriptNode && this.javascriptNode.channelCount != null
                ? this.javascriptNode.channelCount
                : (this.isStereoDiagRequested() ? 2 : 1)
        };
        if (this.diag) this.diag.lastStereo = this.lastStereoDiag;
    },

    clearInterruptClock: function() {
        this.interruptStartedAt = null;
        this.noSignalMs = 0;
    },

    markInterruptClock: function(originMs) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        if (this.interruptStartedAt == null) {
            this.interruptStartedAt = Number.isFinite(originMs) ? originMs : this.nowMs();
        }
        this.noSignalMs = Math.max(0, this.nowMs() - this.interruptStartedAt);
    },

    startCaptureWarmup: function() {
        this.warmupActive = true;
        this.warmupComplete = false;
        this.warmupAudioStarted = false;
        this.warmupElapsedMs = 0;
        this.warmupFrameCount = 0;
        this.warmupAbnormalFrames = 0;
    },

    clearCaptureWarmup: function() {
        this.warmupActive = false;
        this.warmupComplete = true;
        this.warmupAudioStarted = false;
        this.warmupElapsedMs = 0;
        this.warmupFrameCount = 0;
        this.warmupAbnormalFrames = 0;
    },

    showWarmupDisplay: function() {
        const message = this.t('statusMicWarmup', 'Initializing microphone…');
        this.showDisconnectedDisplay(message);
        const statusText = document.getElementById('statusText');
        if (statusText) statusText.textContent = message;
    },

    completeCaptureWarmup: function() {
        this.warmupActive = false;
        this.warmupComplete = true;
        this.invalidateSmoothing();
        this.sessionWallStartedAt = this.nowMs();
        this.resetSessionMeasurement();
        this.statsIncomplete = false;
        this.hadOutOfRange = false;
        this.lastValidDb = null;
        this.awaitingFirstValidFrame = true;
        this.consecutiveInvalidFrames = 0;
        this.firstMeasuredDb = null;
        this.clearVisualizerHistory();
        this.sessionStartedAtMs = Date.now();
        this.measurementStartedAtMs = this.sessionStartedAtMs;
        this.measurementStartFrame = this.diag ? (this.diag.frames + 1) : (this.warmupFrameCount + 1);
        const waiting = this.t('statusWaitingFirstReading', 'Waiting for a valid microphone signal…');
        this.showDisconnectedDisplay(waiting);
        const statusText = document.getElementById('statusText');
        if (statusText) statusText.textContent = waiting;
        this.renderSessionStatistics();
    },

    handleWarmupFrame: function(frame) {
        if (!this.warmupAudioStarted) {
            this.warmupAudioStarted = true;
        }
        const dt = this.getFrameDurationMs();
        this.warmupElapsedMs += dt > 0 ? dt : 0;
        this.warmupFrameCount += 1;
        if (!frame || !frame.reportable) this.warmupAbnormalFrames += 1;
        if (this.diag) {
            this.diag.warmupDurationMs = this.warmupElapsedMs;
            this.diag.warmupFrames = this.warmupFrameCount;
            this.diag.warmupAbnormalFrames = this.warmupAbnormalFrames;
            if (frame && Number.isFinite(frame.dbBeforeClamp)) {
                this.updateMinMax(this.diag, 'preWarmupMinDb', 'preWarmupMaxDb', frame.dbBeforeClamp);
            }
        }
        if (!this.selfTestRunning) {
            this.showWarmupDisplay();
            this.renderSessionStatistics();
        }
        if (this.warmupElapsedMs >= this.warmupTargetMs) {
            this.completeCaptureWarmup();
        }
    },

    handleCaptureInterruption: function(reason) {
        this.captureInterrupt = (this.captureInterrupt || 0) + 1;
        if (!this.isRunning) return;
        if (!this.warmupActive) {
            this.statsIncomplete = true;
            this.interruptionReason = reason;
            if (!this.quality) this.quality = new MeasurementQuality();
            const history = this.quality.interruptions;
            history[reason] = (history[reason] || 0) + 1;
        }
        const origin = (reason === 'callback_timeout' && this.lastAudioCallbackAt)
            ? this.lastAudioCallbackAt
            : this.nowMs();
        this.lastValidDb = null;
        this.markInterruptClock(origin);
        this.invalidateSmoothing();
        this.consecutiveInvalidFrames += 1;
        this.showInvalidReading({ status: 'interrupted', reason: reason, valid: false });
        this.renderSessionStatistics();
        this.syncControlButtons();
        window.dispatchEvent(new CustomEvent('sound-meter-update', {
            detail: { db: null, valid: false, gap: true, reason: reason }
        }));
    },

    processAudioFrame: function(event) {
        // Never integrate a newly identified input into the previous round.
        if (this.isRunning && this.roundInput != null && this.calibrationInput() !== this.roundInput) {
            this.handleCaptureInterruption('track_ended');
            this.stopMeter();
            if (this.signalUI) this.signalUI.failure(this.translations.errorTrackEnded);
            return;
        }
        this.lastAudioCallbackAt = this.nowMs();
        this.pendingTimeDomain = null;
        const block = this.readMeasurementBlock(event);
        if (block && block.length) {
            this.pendingTimeDomain = block;
            this.measurementBlockLength = block.length;
        }
        this.noteStereoDiagnostics(event);
        const frame = this.annotateFrameParticipation(this.analyzeFrame());
        this.pendingTimeDomain = null;
        this.recordComputeDiag(frame);
        this.noteDiagAudioFrame(frame);

        if (this.warmupActive) {
            this.handleWarmupFrame(frame);
            if (frame.reason === 'track_ended') {
                this.stopMeter();
                if (this.signalUI) this.signalUI.failure(this.translations.errorTrackEnded);
                this.showDisconnectedDisplay(this.t('errorTrackEnded', 'Microphone disconnected. Reconnect the input device and start again.'));
            }
            return;
        }

        if (!this.quality) this.quality = new MeasurementQuality();
        if (!frame.reportable) {
            this.lastValidDb = null;
            if (!frame.valid) this.interruptionReason = frame.reason || frame.status;
            this.quality.push(frame, this.getFrameDurationSec(), this.getWallClockSec(), this.displayMinDb, this.displayMaxDb);
        }
        if (!frame.valid) {
            if (frame.status !== 'not_ready') this.statsIncomplete = true;
            this.markInterruptClock(this.nowMs());
            this.consecutiveInvalidFrames += 1;
            // Isolated non-finite glitches keep the previous smoother.
            // Confirmed interrupts, or a second consecutive bad frame, drop it.
            if (this.isConfirmedInterrupt(frame) || this.consecutiveInvalidFrames >= 2) {
                this.invalidateSmoothing();
            }
            this.showInvalidReading(frame);
            this.renderSessionStatistics();
            this.syncControlButtons();
            window.dispatchEvent(new CustomEvent('sound-meter-update', {
                detail: { db: null, valid: false, gap: true, reason: frame.reason }
            }));
            if (frame.reason === 'track_ended') {
                this.stopMeter();
                if (this.signalUI) this.signalUI.failure(this.translations.errorTrackEnded);
                this.showDisconnectedDisplay(this.t('errorTrackEnded', 'Microphone disconnected. Reconnect the input device and start again.'));
            }
            return;
        }

        this.clearInterruptClock();
        this.consecutiveInvalidFrames = 0;
        this.lastUnsmoothedAPower = this.getUnsmoothedAWeightedPower(frame);
        this.integratedBlockCount += 1;

        if (!frame.reportable) {
            this.hadOutOfRange = true;
            this.statsIncomplete = true;
            this.accumulateValidBlock(frame, this.getFrameDurationSec());
            this.renderSessionStatistics();
            this.showOutOfRangeReading(frame);
            window.dispatchEvent(new CustomEvent('sound-meter-update', {
                detail: { db: null, valid: false, gap: true, reason: frame.reason || 'out_of_range' }
            }));
            this.syncControlButtons();
            return;
        }

        this.lastValidDb = frame.displayDb;
        this.awaitingFirstValidFrame = false;
        if (this.firstMeasuredDb == null) this.firstMeasuredDb = frame.displayDb;
        if (this.measurementStartedAtMs == null) {
            this.measurementStartedAtMs = Date.now();
            this.measurementStartFrame = this.diag ? this.diag.frames : null;
        }
        if (this.diag) {
            this.updateMinMax(this.diag, 'postWarmupMinDb', 'postWarmupMaxDb', frame.displayDb);
            if (this.diag.firstMeasuredFrames.length < 10) {
                this.diag.firstMeasuredFrames.push(this.summarizeDiagFrame(frame, this.diag.frames));
            }
        }
        this.updateStatistics(frame.displayDb, frame);
        if (frame.displayDb < 70 && this.quality.state === 'unavailable' && this.quality.clipRun + EPS_SEC < QUALITY.overloadFor) {
            this.showDisconnectedDisplay(this.t('reportIncomplete', 'Incomplete signal'));
            const current = document.getElementById('decibelValue');
            if (current) current.textContent = frame.displayDb.toFixed(1);
        } else if (this.quality.clipRun + EPS_SEC >= QUALITY.overloadFor) {
            this.showDisconnectedDisplay(this.qualityMessage({ overload: true }));
        } else {
            this.updateDisplay(frame.displayDb);
        }
        this.syncControlButtons();
    },

    showOutOfRangeReading: function(frame) {
        const message = this.awaitingFirstValidFrame
            ? this.t('statusWaitingFirstReading', 'Waiting for a valid microphone signal…')
            : this.t('statusOutOfRange', 'Outside estimated display range');
        this.showDisconnectedDisplay(message);
        const statusText = document.getElementById('statusText');
        if (statusText) statusText.textContent = message;
        if (frame && Number.isFinite(frame.dbBeforeClamp) && this.diag) {
            this.diag.lastOutOfRangeDb = frame.dbBeforeClamp;
        }
    },

    showInvalidReading: function(frame) {
        let message;
        if (this.noSignalMs >= 1000) {
            message = this.t('errorNoSignal', 'No microphone signal. Check your input device.');
        } else if (this.awaitingFirstValidFrame) {
            message = this.t('statusWaitingFirstReading', 'Waiting for a valid microphone signal…');
        } else if (frame && frame.status === 'not_ready') {
            message = this.t('statusNotReady', 'Waiting for microphone…');
        } else {
            message = this.t('statusSignalInterrupted', 'Microphone signal interrupted');
        }
        this.showDisconnectedDisplay(message);
    },

    showDisconnectedDisplay: function(message) {
        if (this.selfTestRunning) return;
        const decibelValue = document.getElementById('decibelValue');
        const statusText = document.getElementById('statusText');
        const exposureWarning = document.getElementById('exposureWarning');
        const exposureTime = document.getElementById('exposureTime');
        const statusIcon = document.getElementById('statusIcon');
        const pulseRing = document.getElementById('pulseRing');
        const levelBar = document.getElementById('levelBar');
        if (decibelValue) {
            decibelValue.textContent = '--';
            decibelValue.classList.remove('text-green-600', 'text-blue-600', 'text-yellow-600', 'text-orange-600', 'text-red-600');
            decibelValue.classList.add('text-gray-400');
        }
        if (this.signalUI) this.signalUI.updateExposure(null);
        if (statusText && message) statusText.textContent = message;
        if (exposureWarning) {
            exposureWarning.className = 'mb-4 p-3 bg-gray-50 border border-gray-200 rounded-xl';
            const strong = typeof exposureWarning.querySelector === 'function' ? exposureWarning.querySelector('strong') : null;
            if (strong) strong.textContent = this.t('labelStatus', 'Status:').replace('✅', '').trim();
        }
        if (exposureTime) {
            exposureTime.textContent = message || this.t('statusSignalInterrupted', 'Microphone signal interrupted');
            exposureTime.className = 'text-sm text-gray-600';
        }
        if (statusIcon) {
            const blob = typeof statusIcon.querySelector === 'function' ? statusIcon.querySelector('.absolute') : null;
            if (blob) blob.className = 'absolute inset-0 rounded-full gradient-moderate flex items-center justify-center';
        }
        if (pulseRing) pulseRing.style.display = 'none';
        if (levelBar) {
            levelBar.className = 'h-full gradient-moderate transition-all duration-300 rounded-full';
            levelBar.style.width = '0%';
        }
    },

    getExposureWarning: function(db) {
        let warning = '';
        let icon = '';
        const t = this.translations;
        
        if (db < 40) {
            icon = '✅';
            warning = t.warningVeryQuiet;
        } else if (db < 70) {
            icon = '✅';
            warning = t.warningSafe;
        } else if (db < 85) {
            icon = '⚠️';
            warning = t.warningExtended;
        } else if (db >= 85 && db < 88) {
            icon = '⚠️';
            warning = t.warning8h;
        } else if (db >= 88 && db < 91) {
            icon = '⚠️';
            warning = t.warning4h;
        } else if (db >= 91 && db < 94) {
            icon = '⚠️';
            warning = t.warning2h;
        } else if (db >= 94 && db < 97) {
            icon = '🚨';
            warning = t.warning1h;
        } else if (db >= 97 && db < 100) {
            icon = '🚨';
            warning = t.warning30m;
        } else if (db >= 100 && db < 103) {
            icon = '🚨';
            warning = t.warning15m;
        } else if (db >= 103 && db < 106) {
            icon = '🚨';
            warning = t.warning7m;
        } else if (db >= 106 && db < 109) {
            icon = '🚨';
            warning = t.warning3m;
        } else if (db >= 109 && db < 112) {
            icon = '🚨';
            warning = t.warning1m;
        } else if (db >= 112 && db < 115) {
            icon = '🚨';
            warning = t.warningLess1m;
        } else {
            icon = '🚨';
            warning = t.warningImmediate;
        }
        
        return { icon, warning };
    },

    updateDisplay: function(db) {
        const decibelValue = document.getElementById('decibelValue');
        const statusText = document.getElementById('statusText');
        const exposureWarning = document.getElementById('exposureWarning');
        const exposureTime = document.getElementById('exposureTime');
        const statusIcon = document.getElementById('statusIcon');
        const pulseRing = document.getElementById('pulseRing');
        const levelBar = document.getElementById('levelBar');
        
        if (!decibelValue || !statusText) return;

        let valueColorClass = '';
        let status = '';
        let gradientClass = '';
        let percentage = Math.min(Math.max((db / 130) * 100, 0), 100);
        const t = this.translations;
        
        if (db < 40) {
            status = t.statusQuiet;
            gradientClass = 'gradient-quiet';
            valueColorClass = 'text-green-600';
        } else if (db < 70) {
            status = t.statusModerate;
            gradientClass = 'gradient-moderate';
            valueColorClass = 'text-blue-600';
        } else if (db < 85) {
            status = t.statusElevated;
            gradientClass = 'gradient-loud';
            valueColorClass = 'text-yellow-600';
        } else if (db < 100) {
            status = t.statusLoud;
            gradientClass = 'gradient-harmful';
            valueColorClass = 'text-orange-600';
        } else {
            status = t.statusVeryLoud;
            gradientClass = 'gradient-dangerous';
            valueColorClass = 'text-red-600';
        }
        
        if (this.signalUI && !this.signalUI.showAssessment) {
            status = db < 70 ? this.signalUI.copy.current : this.signalUI.copy.current + ' · ' + status;
            if (db < 70 && this.signalUI.note.dataset.state === 'collecting') {
                valueColorClass = 'text-blue-600';
                gradientClass = 'gradient-moderate';
            }
        }
        decibelValue.textContent = db.toFixed(1);
        
        // Remove old color classes and add new one
        decibelValue.classList.remove('text-gray-400', 'text-green-600', 'text-blue-600', 'text-yellow-600', 'text-orange-600', 'text-red-600');
        decibelValue.classList.add(valueColorClass);
        
        statusText.textContent = status;
        
        const warningData = this.getExposureWarning(db);
        if (exposureTime) exposureTime.innerHTML = warningData.warning;
        
        if (exposureWarning) {
            if (db < 70) {
                exposureWarning.className = 'mb-3 p-2 bg-green-50 border border-green-300 rounded-lg';
                exposureWarning.querySelector('strong').textContent = t.labelStatus;
                if (exposureTime) exposureTime.className = 'text-xs text-green-900';
            } else if (db < 85) {
                exposureWarning.className = 'mb-3 p-2 bg-yellow-50 border border-yellow-300 rounded-lg';
                exposureWarning.querySelector('strong').textContent = t.labelCaution;
                if (exposureTime) exposureTime.className = 'text-xs text-yellow-900';
            } else if (db < 100) {
                exposureWarning.className = 'mb-3 p-2 bg-orange-50 border border-orange-300 rounded-lg';
                exposureWarning.querySelector('strong').textContent = t.labelWarning;
                if (exposureTime) exposureTime.className = 'text-xs text-orange-900';
            } else {
                exposureWarning.className = 'mb-3 p-2 bg-red-50 border border-red-300 rounded-lg';
                exposureWarning.querySelector('strong').textContent = t.labelDanger;
                if (exposureTime) exposureTime.className = 'text-xs text-red-900';
            }
        }
        
        if (this.signalUI) this.signalUI.updateExposure(db);
        if (statusIcon) statusIcon.querySelector('.absolute').className = `absolute inset-0 rounded-full ${gradientClass} flex items-center justify-center`;
        if (pulseRing) pulseRing.className = `absolute inset-0 rounded-full ${gradientClass} pulse-ring`;
        if (levelBar) {
            levelBar.className = `h-full ${gradientClass} transition-all duration-300 rounded-full`;
            levelBar.style.width = percentage + '%';
        }
    },

    formatReportClock: function(ms) {
        if (!Number.isFinite(ms)) return '--';
        const date = new Date(ms);
        if (Number.isNaN(date.getTime())) return '--';
        return date.toLocaleString();
    },

    fillReportFromSnapshot: function(snap) {
        if (this.reportExportLock && snap && snap.roundId !== this.reportExportLock.roundId) return;
        const quality = snap && snap.quality;
        if (quality && !quality.exportable) {
            const status = document.getElementById('reportStatus');
            if (status) status.className = 'text-sm font-semibold text-red-800';
            for (const id of ['reportAvg', 'reportAvgLabelValue', 'reportStatus', 'reportWarning', 'reportMin', 'reportMax']) {
                const el = document.getElementById(id);
                if (el) el.textContent = '--';
            }
            if (!quality.hideExtrema) {
                for (const [id, value] of [['reportMin', snap.minValue], ['reportMax', snap.maxValue]]) {
                    const el = document.getElementById(id);
                    if (el && Number.isFinite(value)) el.textContent = displayStatistic(value);
                }
            }
            const integrity = document.getElementById('reportIntegrity');
            if (integrity) integrity.textContent = this.qualityMessage(quality);
            return;
        }
        const avgVal = snap && snap.leqDb != null ? snap.leqDb : NaN;
        const minVal = snap && snap.minValue != null ? snap.minValue : NaN;
        const maxVal = snap && snap.maxValue != null ? snap.maxValue : NaN;
        const setText = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };
        setText('reportDate', snap && snap.startedAtMs ? new Date(snap.startedAtMs).toLocaleDateString() : '--');
        setText('reportTime', '');
        const reportTime = document.getElementById('reportTime');
        if (reportTime) reportTime.classList.add('hidden');
        setText('reportStart', this.formatReportClock(snap && snap.startedAtMs));
        setText('reportEnd', this.formatReportClock(snap && snap.endedAtMs));
        setText('reportDuration', this.formatDuration(snap && snap.validTimeSec));
        setText('reportAvg', Number.isFinite(avgVal) ? displayStatistic(avgVal) : '--');
        setText('reportAvgLabelValue', Number.isFinite(avgVal) ? displayStatistic(avgVal) : '--');
        setText('reportMin', Number.isFinite(minVal) ? displayStatistic(minVal) : '--');
        setText('reportMax', Number.isFinite(maxVal) ? displayStatistic(maxVal) : '--');
        setText('reportMetricLabel', this.t('reportMetricLabel', 'Equivalent Sound Level (LAeq)'));
        setText('reportEstimateNote', this.t('reportEstimateNote', 'Estimated LAeq for this measurement. Reference only.'));
        setText('reportCalibration', (snap && snap.calibrationStatus) || this.calibrationStatusLabel(snap && snap.calibrationOffsetDb));
        const incomplete = quality ? quality.partial : !!(snap && (snap.statsIncomplete || snap.hadOutOfRange || snap.missingDurationSec > 0.5));
        setText('reportIntegrity', incomplete
            ? this.t('reportIncomplete', 'Signal interruption or incomplete data was detected.')
            : this.t('reportComplete', 'No missing interval recorded.'));
        const historyNote = document.getElementById('reportHistoryNote');
        if (historyNote) {
            historyNote.textContent = '';
            historyNote.classList.add('hidden');
        }

        if (incomplete) {
            const status = document.getElementById('reportStatus');
            if (status) status.className = 'text-sm font-semibold text-red-800';
            setText('reportWarning', this.t('reportIncomplete', 'Incomplete signal'));
            setText('reportStatus', '--');
        } else if (Number.isFinite(avgVal)) {
            const warningData = this.getExposureWarning(avgVal);
            const warningEl = document.getElementById('reportWarning');
            if (warningEl) warningEl.innerHTML = warningData.warning;
            const statusEl = document.getElementById('reportStatus');
            const t = this.translations;
            if (statusEl) {
                if (avgVal < 70) {
                    statusEl.textContent = t.reportSafe;
                    statusEl.className = 'inline-flex items-center justify-center px-4 py-1 rounded-full text-sm font-semibold leading-none bg-green-100 text-green-800';
                } else if (avgVal < 85) {
                    statusEl.textContent = t.reportCaution;
                    statusEl.className = 'inline-flex items-center justify-center px-4 py-1 rounded-full text-sm font-semibold leading-none bg-yellow-100 text-yellow-800';
                } else {
                    statusEl.textContent = t.reportHigh;
                    statusEl.className = 'inline-flex items-center justify-center px-4 py-1 rounded-full text-sm font-semibold leading-none bg-red-100 text-red-800';
                }
            }
        }
    },

    isCurrentReportRound: function(roundId) {
        return !this.isRunning &&
            this.frozenSnapshot &&
            this.frozenSnapshot.roundId === roundId;
    },

    isOwningReportExport: function(exportSnap) {
        return !!(this.reportExportLock && exportSnap && this.reportExportLock.snap === exportSnap);
    },

    setDownloadButtonBusy: function(busy) {
        const downloadBtn = document.getElementById('downloadBtn');
        const label = document.getElementById('downloadBtnLabel');
        const saveLabel = this.t('saveReport', 'Save Report');
        const busyLabel = this.t('generatingReport', 'Generating…');
        const nextLabel = busy ? busyLabel : saveLabel;
        if (label) label.textContent = nextLabel;
        else if (downloadBtn && typeof downloadBtn.querySelector === 'function' && !downloadBtn.querySelector('svg')) {
            downloadBtn.textContent = nextLabel;
        }
        if (downloadBtn && typeof downloadBtn.setAttribute === 'function') {
            downloadBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
        }
    },

    finishReportExport: function(exportSnap) {
        if (!this.isOwningReportExport(exportSnap)) return;
        this.reportExportLock = null;
        this.setDownloadButtonBusy(false);
        this.syncControlButtons();
    },

    generateReport: function() {
        if (this.reportExportLock) return this.reportExportLock.promise || Promise.resolve();

        if (typeof gtag === 'function') {
            gtag('event', 'generate_report', {
                'event_category': 'Engagement',
                'event_label': 'Sound Meter Report Download'
            });
        }

        const snap = this.frozenSnapshot;
        if (!this.hasReportableSession() || !snap) {
            this.showToast(this.translations.errorReportNoData || this.translations.errorReport || 'Could not generate report. Please try again.');
            return;
        }

        // Freeze a private copy so later Start/Reset/calibration cannot rewrite this export.
        const exportSnap = Object.freeze(Object.assign({}, snap));
        let resolvePending;
        const pending = new Promise((resolve) => { resolvePending = resolve; });
        this.reportExportLock = { snap: exportSnap, roundId: exportSnap.roundId, promise: pending };
        this.setDownloadButtonBusy(true);
        this.syncControlButtons();
        this.fillReportFromSnapshot(exportSnap);

        const reportElement = document.getElementById('reportTemplate');
        const stamp = exportSnap.endedAtMs ? new Date(exportSnap.endedAtMs) : new Date();
        const failMessage = this.translations.errorReport || 'Could not generate report. Please try again.';

        const failExport = (err) => {
            if (!this.isOwningReportExport(exportSnap)) return;
            console.error('Report generation failed:', err);
            this.showToast(failMessage);
        };

        let capture;
        try {
            if (typeof html2canvas !== 'function') throw new Error('html2canvas unavailable');
            capture = html2canvas(reportElement, {
                scale: 2,
                useCORS: true,
                backgroundColor: '#ffffff'
            });
        } catch (err) {
            failExport(err);
            this.finishReportExport(exportSnap);
            resolvePending();
            return pending;
        }

        Promise.resolve(capture).then(canvas => {
            // A later measurement round must not inherit this export's save flag,
            // and a stale callback must not rewrite a newer report snapshot.
            if (!this.isOwningReportExport(exportSnap)) return;
            if (!canvas || typeof canvas.toDataURL !== 'function') {
                throw new Error('Report canvas unavailable');
            }
            const link = document.createElement('a');
            link.download = `Sound-Meter-Report-${stamp.toISOString().slice(0,10)}.png`;
            link.href = canvas.toDataURL('image/png');
            if (typeof link.click === 'function') link.click();
            if (this.isCurrentReportRound(exportSnap.roundId)) {
                this.reportExported = true;
            }
        }).catch(failExport).then(() => {
            this.finishReportExport(exportSnap);
            resolvePending();
        });

        return pending;
    },

    getCaptureConstraints: function() {
        if (this.captureMode === 'browser_default') {
            return { audio: true };
        }
        return {
            audio: {
                echoCancellation: { ideal: false },
                noiseSuppression: { ideal: false },
                autoGainControl: { ideal: false }
            }
        };
    },

    isConstraintError: function(error) {
        const name = error && error.name;
        return name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError';
    },

    acquireStream: async function(sid) {
        try {
            return await navigator.mediaDevices.getUserMedia(this.getCaptureConstraints());
        } catch (error) {
            if (sid != null && !this.isCurrentSession(sid)) throw error;
            if (this.captureMode !== 'browser_default' && this.isConstraintError(error) && !this.constraintFallbackUsed) {
                this.constraintFallbackUsed = true;
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (sid != null && !this.isCurrentSession(sid)) {
                    this.stopStreamTracks(stream);
                    throw error;
                }
                return stream;
            }
            throw error;
        }
    },

    describeMicError: function(error) {
        const name = error && error.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            return this.t('errorMicDenied', 'Microphone permission was denied. Allow the microphone for this site, then try again.');
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            return this.t('errorMicNotFound', 'No microphone was found. Connect or enable an input device, then try again.');
        }
        if (name === 'NotReadableError' || name === 'TrackStartError') {
            return this.t('errorMicBusy', 'The microphone is unavailable or in use by another application.');
        }
        if (this.isConstraintError(error)) {
            return this.t('errorMicConstraint', 'This browser could not apply the requested microphone settings.');
        }
        return this.t('errorMic', 'Unable to access microphone. Please ensure you have granted microphone permissions.');
    },

    stopStreamTracks: function(stream) {
        if (!stream || typeof stream.getTracks !== 'function') return;
        stream.getTracks().forEach((track) => {
            try { track.stop(); } catch (_) {}
        });
    },

    snapshotTrackSettings: function() {
        const track = this.getActiveTrack();
        if (!track || typeof track.getSettings !== 'function') {
            this.lastTrackSettings = null;
            return;
        }
        try {
            this.lastTrackSettings = track.getSettings();
        } catch (_) {
            this.lastTrackSettings = null;
        }
    },

    describeBrowser: function() {
        const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
        const pick = (re) => {
            const match = ua.match(re);
            return match ? match[1] : null;
        };
        if (/Edg\//.test(ua)) return { name: 'Edge', version: pick(/Edg\/([\d.]+)/) };
        if (/Firefox\//.test(ua)) return { name: 'Firefox', version: pick(/Firefox\/([\d.]+)/) };
        if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) return { name: 'Chrome', version: pick(/Chrome\/([\d.]+)/) };
        if (/Safari\//.test(ua) && /Version\//.test(ua)) return { name: 'Safari', version: pick(/Version\/([\d.]+)/) };
        return { name: ua ? 'unknown' : 'unavailable', version: null };
    },

    sanitizeDeviceId: function(value) {
        if (!value) return 'unknown';
        return 'present';
    },

    sanitizeTrackSettings: function(settings) {
        if (!settings || typeof settings !== 'object') return null;
        const copy = {};
        Object.keys(settings).forEach((key) => {
            if (key === 'deviceId' || key === 'groupId') copy[key] = this.sanitizeDeviceId(settings[key]);
            else copy[key] = settings[key];
        });
        return copy;
    },

    readSupportedConstraints: function() {
        try {
            if (typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getSupportedConstraints === 'function') {
                return navigator.mediaDevices.getSupportedConstraints();
            }
        } catch (_) {}
        return null;
    },

    snapshotCaptureDiagnostics: function() {
        if (!this.isDiagnosticsHost()) return this.lastCaptureSnapshot;
        const track = this.getActiveTrack();
        let settings = this.lastTrackSettings;
        let capabilities = null;
        if (track) {
            try {
                if (typeof track.getSettings === 'function') settings = track.getSettings();
            } catch (_) {}
            try {
                if (typeof track.getCapabilities === 'function') capabilities = track.getCapabilities();
            } catch (_) {}
        }
        const requested = this.getCaptureConstraints();
        const browser = this.describeBrowser();
        const actual = this.sanitizeTrackSettings(settings) || {};
        const requestedAudio = requested && requested.audio && requested.audio !== true ? requested.audio : {};
        const fallbackDetected = !!(
            this.constraintFallbackUsed ||
            (requestedAudio.echoCancellation && actual.echoCancellation === true) ||
            (requestedAudio.noiseSuppression && actual.noiseSuppression === true) ||
            (requestedAudio.autoGainControl && actual.autoGainControl === true)
        );
        this.lastCaptureSnapshot = {
            capturedAtMs: Date.now(),
            browserName: browser.name,
            browserVersion: browser.version,
            microphoneLabel: track && track.label ? String(track.label) : 'unknown',
            inputDevice: {
                kind: track && track.kind ? track.kind : 'audioinput',
                label: track && track.label ? String(track.label) : 'unknown',
                deviceId: this.sanitizeDeviceId(settings && settings.deviceId),
                groupId: this.sanitizeDeviceId(settings && settings.groupId)
            },
            audioContextSampleRate: this.audioContext ? this.audioContext.sampleRate : null,
            trackSampleRate: settings && settings.sampleRate != null ? settings.sampleRate : null,
            channelCount: settings && settings.channelCount != null ? settings.channelCount : (track && track.getSettings ? actual.channelCount : null),
            sampleSize: settings && settings.sampleSize != null ? settings.sampleSize : null,
            latency: settings && settings.latency != null ? settings.latency : null,
            echoCancellation: this.flagConstraint(settings, 'echoCancellation'),
            noiseSuppression: this.flagConstraint(settings, 'noiseSuppression'),
            autoGainControl: this.flagConstraint(settings, 'autoGainControl'),
            supportedConstraints: this.readSupportedConstraints(),
            actualSettings: actual,
            requestedConstraints: requested,
            constraintFallback: fallbackDetected,
            capabilities: capabilities ? this.sanitizeTrackSettings(capabilities) : null,
            resourceState: 'live'
        };
        return this.lastCaptureSnapshot;
    },

    bindTrackListeners: function(stream, sid) {
        const track = stream && stream.getAudioTracks ? stream.getAudioTracks()[0] : null;
        if (!track || typeof track.addEventListener !== 'function') return;

        this.trackEndedHandler = () => {
            if (!this.isCurrentSession(sid) || !this.isRunning) return;
            this.handleCaptureInterruption('track_ended');
            this.stopMeter();
            if (this.signalUI) this.signalUI.failure(this.translations.errorTrackEnded);
            this.showDisconnectedDisplay(this.t('errorTrackEnded', 'Microphone disconnected. Reconnect the input device and start again.'));
        };
        this.trackMuteHandler = () => {
            if (!this.isCurrentSession(sid) || !this.isRunning) return;
            this.handleCaptureInterruption('track_muted');
        };
        this.trackUnmuteHandler = () => {
            if (!this.isCurrentSession(sid) || !this.isRunning) return;
            this.invalidateSmoothing();
            this.lastAudioCallbackAt = this.nowMs();
        };
        track.addEventListener('ended', this.trackEndedHandler);
        track.addEventListener('mute', this.trackMuteHandler);
        track.addEventListener('unmute', this.trackUnmuteHandler);
    },

    bindContextStateListener: function(sid) {
        if (!this.audioContext || typeof this.audioContext.addEventListener !== 'function') return;
        this.contextStateHandler = () => {
            if (!this.isCurrentSession(sid) || !this.audioContext) return;
            if (this.audioContext.state === 'suspended') {
                this.handleCaptureInterruption('context_suspended');
            } else if (this.audioContext.state === 'running') {
                this.invalidateSmoothing();
                this.lastAudioCallbackAt = this.nowMs();
            }
        };
        this.audioContext.addEventListener('statechange', this.contextStateHandler);
    },

    unbindCaptureWatchers: function() {
        const track = this.getActiveTrack();
        if (track && typeof track.removeEventListener === 'function') {
            if (this.trackEndedHandler) {
                try { track.removeEventListener('ended', this.trackEndedHandler); } catch (_) {}
            }
            if (this.trackMuteHandler) {
                try { track.removeEventListener('mute', this.trackMuteHandler); } catch (_) {}
            }
            if (this.trackUnmuteHandler) {
                try { track.removeEventListener('unmute', this.trackUnmuteHandler); } catch (_) {}
            }
        }
        if (this.audioContext && this.contextStateHandler && typeof this.audioContext.removeEventListener === 'function') {
            try { this.audioContext.removeEventListener('statechange', this.contextStateHandler); } catch (_) {}
        }
        this.trackEndedHandler = null;
        this.trackMuteHandler = null;
        this.trackUnmuteHandler = null;
        this.contextStateHandler = null;
        this.stopWatchdog();
    },

    startWatchdog: function(sid) {
        this.stopWatchdog();
        this.lastAudioCallbackAt = this.nowMs();
        this.watchdogTimer = setInterval(() => {
            if (!this.isCurrentSession(sid) || !this.isRunning) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            if (this.lastAudioCallbackAt == null) return;
            if (this.nowMs() - this.lastAudioCallbackAt < 800) return;
            this.handleCaptureInterruption('callback_timeout');
        }, 250);
    },

    stopWatchdog: function() {
        if (this.watchdogTimer) {
            clearInterval(this.watchdogTimer);
            this.watchdogTimer = null;
        }
    },

    disposeOwnedCapture: function(owned) {
        if (!owned) return;
        if (owned.javascriptNode) {
            owned.javascriptNode.onaudioprocess = null;
            try { owned.javascriptNode.disconnect(); } catch (_) {}
        }
        if (owned.silentGain) {
            try { owned.silentGain.disconnect(); } catch (_) {}
        }
        if (owned.analyser) {
            try { owned.analyser.disconnect(); } catch (_) {}
        }
        if (owned.levelAnalyser) {
            try { owned.levelAnalyser.disconnect(); } catch (_) {}
        }
        if (owned.microphone) {
            try { owned.microphone.disconnect(); } catch (_) {}
        }
        this.stopStreamTracks(owned.stream);
        if (owned.audioContext) {
            try { owned.audioContext.close(); } catch (_) {}
        }
        owned.stream = null;
        owned.audioContext = null;
    },

    syncTransportUi: function() {
        const startBtn = document.getElementById('startBtn');
        const pulseRing = document.getElementById('pulseRing');
        if (startBtn) {
            if (this.isRunning) {
                startBtn.textContent = this.translations.startBtnStop;
                startBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
                startBtn.classList.add('bg-red-500', 'hover:bg-red-600');
            } else {
                startBtn.textContent = this.translations.startBtnStart;
                startBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
                startBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
            }
        }
        if (pulseRing) pulseRing.style.display = this.isRunning ? 'block' : 'none';
        this.syncControlButtons();
    },

    syncControlButtons: function() {
        const startBtn = document.getElementById('startBtn');
        const resetBtn = document.getElementById('resetBtn');
        const downloadBtn = document.getElementById('downloadBtn');
        const busy = this.isStarting;
        if (startBtn && busy) startBtn.disabled = true;
        const canReset = !busy && (
            (this.isRunning && this.sessionHasMeasurementData()) ||
            (!this.isRunning && this.hasClearableSession())
        );
        if (resetBtn) resetBtn.disabled = !canReset;
        const exporting = !!this.reportExportLock;
        if (downloadBtn) downloadBtn.disabled = busy || exporting || !this.hasReportableSession();
        this.setDownloadButtonBusy(exporting);
    },

    clearLiveDisplay: function(options) {
        options = options || {};
        const decibelValue = document.getElementById('decibelValue');
        const statusText = document.getElementById('statusText');
        const exposureWarning = document.getElementById('exposureWarning');
        const exposureTime = document.getElementById('exposureTime');
        const statusIcon = document.getElementById('statusIcon');
        const pulseRing = document.getElementById('pulseRing');
        const levelBar = document.getElementById('levelBar');
        if (decibelValue) {
            decibelValue.textContent = '--';
            decibelValue.classList.remove('text-green-600', 'text-blue-600', 'text-yellow-600', 'text-orange-600', 'text-red-600');
            decibelValue.classList.add('text-gray-400');
        }
        if (statusText) {
            statusText.textContent = options.measuring
                ? this.t('statusWaitingFirstReading', 'Waiting for a new reading…')
                : (this.translations.statusReady || this.t('statusReady', 'Click Start to Measure'));
        }
        if (exposureWarning) {
            exposureWarning.className = 'mb-6 p-4 bg-gray-50 border border-gray-200 rounded-xl';
        }
        if (exposureTime) {
            exposureTime.textContent = options.measuring
                ? this.t('statusWaitingFirstReading', 'Waiting for a new reading…')
                : this.t('statusReadyMeasure', 'Ready to measure');
            exposureTime.className = '';
        }
        if (statusIcon) {
            const blob = statusIcon.querySelector('.absolute');
            if (blob) blob.className = 'absolute inset-0 rounded-full gradient-moderate flex items-center justify-center';
        }
        if (pulseRing && !options.measuring) pulseRing.style.display = 'none';
        if (levelBar) {
            levelBar.className = 'h-full gradient-moderate transition-all duration-300 rounded-full';
            levelBar.style.width = '0%';
        }
    },

    restoreIdleDisplay: function() {
        this.clearLiveDisplay({ measuring: false });
        const statusText = document.getElementById('statusText');
        if (statusText && this.translations.statusReady) statusText.textContent = this.translations.statusReady;
    },

    showNotice: function(message) {
        this.showToast(message);
    },

    canUseCustomDialog: function() {
        return typeof document !== 'undefined' &&
            typeof HTMLDialogElement !== 'undefined' &&
            document.body &&
            typeof document.body.appendChild === 'function' &&
            typeof document.createElement === 'function';
    },

    askConfirm: function(spec) {
        spec = spec || {};
        if (this.dialogOpen) return Promise.resolve(false);
        if (this.canUseCustomDialog()) return this.openConfirmDialog(spec);
        return this.fallbackConfirm(spec);
    },

    fallbackConfirm: function(spec) {
        spec = spec || {};
        if (typeof confirm === 'function') {
            return !!confirm(spec.fallbackMessage || spec.description || spec.title || '');
        }
        return false;
    },

    ensureMeterUi: function() {
        if (typeof document === 'undefined' || !document.body) return;
        if (!document.getElementById('soundmeter-ui-style') && document.head && typeof document.head.appendChild === 'function') {
            const style = document.createElement('style');
            style.id = 'soundmeter-ui-style';
            style.textContent = [
                '#soundmeterConfirmDialog{position:fixed;inset:0;margin:auto;border:0;padding:0;background:transparent;width:min(28rem,calc(100vw - 2rem));max-width:min(28rem,calc(100vw - 2rem));height:fit-content;max-height:calc(100vh - 2rem);}',
                '#soundmeterConfirmDialog::backdrop{background:rgba(15,23,42,.45);}',
                '#soundmeterConfirmDialog[open]{animation:soundmeterDialogIn .16s ease;}',
                '#soundmeterConfirmCard{background:#fff;color:#111827;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 18px 40px rgba(15,23,42,.18);padding:1.15rem 1.15rem 1rem;overflow:auto;max-height:calc(100vh - 2rem);}',
                '#soundmeterConfirmHead{display:flex;gap:.7rem;align-items:flex-start;}',
                '#soundmeterConfirmIcon{flex:0 0 auto;width:2rem;height:2rem;border-radius:999px;background:#eff6ff;color:#2563eb;display:flex;align-items:center;justify-content:center;font-weight:700;}',
                '#soundmeterConfirmTitle{margin:0 0 .4rem;font-size:1.05rem;font-weight:700;line-height:1.35;overflow-wrap:anywhere;}',
                '#soundmeterConfirmBody{margin:0;color:#4b5563;font-size:.925rem;line-height:1.5;overflow-wrap:anywhere;}',
                '#soundmeterConfirmActions{display:flex;flex-wrap:wrap;gap:.6rem;justify-content:flex-end;margin-top:1rem;}',
                '#soundmeterConfirmCancel,#soundmeterConfirmOk{border-radius:12px;padding:.65rem 0.95rem;font-weight:600;font-size:.925rem;cursor:pointer;max-width:100%;}',
                '#soundmeterConfirmCancel{background:#fff;color:#374151;border:1px solid #d1d5db;}',
                '#soundmeterConfirmOk{background:#2563eb;color:#fff;border:1px solid #2563eb;}',
                '#soundmeterConfirmCancel:focus-visible,#soundmeterConfirmOk:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}',
                '#soundmeterToast{position:fixed;left:50%;bottom:1.1rem;transform:translateX(-50%);z-index:90;max-width:min(26rem,calc(100vw - 1.5rem));background:#111827;color:#fff;border-radius:12px;padding:.7rem 1rem;box-shadow:0 10px 24px rgba(15,23,42,.22);font-size:.9rem;line-height:1.4;opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;overflow-wrap:anywhere;}',
                '#soundmeterToast.is-visible{opacity:1;pointer-events:auto;}',
                '@keyframes soundmeterDialogIn{from{opacity:0;transform:translateY(6px) scale(.98);}to{opacity:1;transform:none;}}',
                '@media (prefers-reduced-motion:reduce){#soundmeterToast,#soundmeterConfirmDialog[open]{transition:none;animation:none;}}',
                '@media (prefers-color-scheme:dark){#soundmeterConfirmCard{background:#111827;color:#f9fafb;border-color:#374151;}#soundmeterConfirmBody{color:#d1d5db;}#soundmeterConfirmCancel{background:#1f2937;color:#e5e7eb;border-color:#4b5563;}#soundmeterConfirmIcon{background:#1e3a8a;color:#dbeafe;}}',
                '@media (max-width:420px){#soundmeterConfirmActions{flex-direction:column-reverse;}#soundmeterConfirmCancel,#soundmeterConfirmOk{width:100%;}}',
                'html[dir="rtl"] #soundmeterConfirmHead{flex-direction:row-reverse;}',
                'html[dir="rtl"] #soundmeterConfirmActions{justify-content:flex-start;}'
            ].join('');
            document.head.appendChild(style);
        }
        if (!document.getElementById('soundmeterConfirmDialog')) {
            const dialog = document.createElement('dialog');
            dialog.id = 'soundmeterConfirmDialog';
            dialog.setAttribute('role', 'alertdialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-labelledby', 'soundmeterConfirmTitle');
            dialog.setAttribute('aria-describedby', 'soundmeterConfirmBody');
            dialog.innerHTML = [
                '<div id="soundmeterConfirmCard">',
                '<div id="soundmeterConfirmHead">',
                '<span id="soundmeterConfirmIcon" aria-hidden="true">!</span>',
                '<div>',
                '<h2 id="soundmeterConfirmTitle"></h2>',
                '<p id="soundmeterConfirmBody"></p>',
                '</div></div>',
                '<div id="soundmeterConfirmActions">',
                '<button type="button" id="soundmeterConfirmCancel"></button>',
                '<button type="button" id="soundmeterConfirmOk"></button>',
                '</div></div>'
            ].join('');
            document.body.appendChild(dialog);
        }
        if (!document.getElementById('soundmeterToast')) {
            const toast = document.createElement('div');
            toast.id = 'soundmeterToast';
            toast.setAttribute('role', 'status');
            toast.setAttribute('aria-live', 'polite');
            toast.setAttribute('aria-atomic', 'true');
            document.body.appendChild(toast);
        }
    },

    showToast: function(message) {
        if (!message) return;
        const notice = typeof document !== 'undefined' ? document.getElementById('meterNotice') : null;
        if (notice) {
            notice.textContent = message;
            if (notice.classList) notice.classList.remove('hidden');
        }
        if (this.canUseCustomDialog()) {
            this.ensureMeterUi();
            const toast = document.getElementById('soundmeterToast');
            if (toast) {
                toast.textContent = message;
                toast.classList.add('is-visible');
            }
        }
        if (this.noticeTimer && typeof clearTimeout === 'function') clearTimeout(this.noticeTimer);
        if (typeof setTimeout === 'function') {
            this.noticeTimer = setTimeout(() => {
                if (notice && notice.classList) notice.classList.add('hidden');
                const toast = typeof document !== 'undefined' ? document.getElementById('soundmeterToast') : null;
                if (toast && toast.classList) toast.classList.remove('is-visible');
                this.noticeTimer = null;
            }, 2600);
        }
    },

    openConfirmDialog: function(spec) {
        spec = spec || {};
        try {
            this.ensureMeterUi();
        } catch (_) {
            return Promise.resolve(this.fallbackConfirm(spec));
        }
        const dialog = document.getElementById('soundmeterConfirmDialog');
        const title = document.getElementById('soundmeterConfirmTitle');
        const body = document.getElementById('soundmeterConfirmBody');
        const cancelBtn = document.getElementById('soundmeterConfirmCancel');
        const okBtn = document.getElementById('soundmeterConfirmOk');
        if (!dialog || !title || !body || !cancelBtn || !okBtn || typeof dialog.showModal !== 'function') {
            return Promise.resolve(this.fallbackConfirm(spec));
        }
        this.dialogOpen = true;
        this.dialogReturnFocus = spec.trigger || (document.activeElement || null);
        title.textContent = spec.title || '';
        body.textContent = spec.description || '';
        cancelBtn.textContent = spec.cancelLabel || this.t('dialogCancel', 'Cancel');
        okBtn.textContent = spec.confirmLabel || this.t('dialogContinue', 'Continue');
        return new Promise((resolve) => {
            let settled = false;
            let listenersBound = false;
            const onCancel = (event) => {
                if (event && typeof event.preventDefault === 'function') event.preventDefault();
                finish(false);
            };
            const onCancelClick = () => finish(false);
            const onOkClick = () => finish(true);
            const onClose = () => finish(false);
            const onBackdrop = (event) => {
                if (event && event.target === dialog) finish(false);
            };
            const onKeyDown = (event) => {
                if (event && event.key === 'Escape') {
                    if (typeof event.preventDefault === 'function') event.preventDefault();
                    if (typeof event.stopPropagation === 'function') event.stopPropagation();
                    finish(false);
                }
            };
            const cleanupDialog = () => {
                this.dialogOpen = false;
                if (listenersBound) {
                    dialog.removeEventListener('cancel', onCancel);
                    cancelBtn.removeEventListener('click', onCancelClick);
                    okBtn.removeEventListener('click', onOkClick);
                    dialog.removeEventListener('close', onClose);
                    dialog.removeEventListener('click', onBackdrop);
                    dialog.removeEventListener('keydown', onKeyDown);
                    document.removeEventListener('keydown', onKeyDown, true);
                    listenersBound = false;
                }
                if (dialog.open) {
                    try { dialog.close(); } catch (_) {}
                }
                const restore = this.dialogReturnFocus;
                this.dialogReturnFocus = null;
                const target = [restore, document.getElementById('resetBtn'), document.getElementById('startBtn')]
                    .find(el => el && !el.disabled && !el.hidden && (!el.getClientRects || el.getClientRects().length));
                if (target && typeof target.focus === 'function') target.focus();
            };
            const finish = (ok) => {
                if (settled) return;
                settled = true;
                cleanupDialog();
                resolve(!!ok);
            };
            try {
                dialog.addEventListener('cancel', onCancel);
                cancelBtn.addEventListener('click', onCancelClick);
                okBtn.addEventListener('click', onOkClick);
                dialog.addEventListener('close', onClose);
                dialog.addEventListener('click', onBackdrop);
                dialog.addEventListener('keydown', onKeyDown);
                document.addEventListener('keydown', onKeyDown, true);
                listenersBound = true;
                dialog.showModal();
                if (typeof cancelBtn.focus === 'function') cancelBtn.focus();
            } catch (_) {
                finish(false);
            }
        });
    },

    releaseCaptureResources: function() {
        if (this.temporaryAlignment) {
            this.temporaryAlignment = false;
            this.calibrationOffsetDb = this.defaultCalibrationOffsetDb;
            this.calibrationSource = 'default';
        }
        this.sessionId += 1;
        this.isStarting = false;
        this.isRunning = false;
        this.stopDurationTicker();
        this.unbindCaptureWatchers();
        if (this.pendingCapture) {
            this.disposeOwnedCapture(this.pendingCapture);
            this.pendingCapture = null;
        }

        if (this.javascriptNode) {
            this.javascriptNode.onaudioprocess = null;
            try { this.javascriptNode.disconnect(); } catch (_) {}
        }
        if (this.silentGain) {
            try { this.silentGain.disconnect(); } catch (_) {}
        }
        if (this.analyser) {
            try { this.analyser.disconnect(); } catch (_) {}
        }
        if (this.levelAnalyser) {
            try { this.levelAnalyser.disconnect(); } catch (_) {}
        }
        if (this.microphone) {
            try { this.microphone.disconnect(); } catch (_) {}
        }

        this.stopStreamTracks(this.mediaStream);

        if (this.audioContext) {
            try { this.audioContext.close(); } catch (_) {}
        }

        this.javascriptNode = null;
        this.silentGain = null;
        this.analyser = null;
        this.levelAnalyser = null;
        this.microphone = null;
        this.audioContext = null;
        this.mediaStream = null;
        this.timeDomainData = null;
        this.aWeightPowerWeights = null;
        this.warmupActive = false;
        this.lastAudioCallbackAt = 0;
        this.captureResourceState = this.lastCaptureSnapshot ? 'released' : 'idle';
    },

    bindPageLifecycle: function() {
        if (this.pageLifecycleBound) return;
        this.pageLifecycleBound = true;
        const release = () => {
            if (this.isRunning || this.isStarting || this.mediaStream || this.audioContext || this.pendingCapture) {
                this.isRunning = false;
                this.releaseCaptureResources();
            }
        };
        window.addEventListener('pagehide', release);
        window.addEventListener('beforeunload', release);
    },

    bindVisibilityReset: function() {
        if (this.visibilityBound) return;
        this.visibilityBound = true;
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && this.isRunning) {
                if (this.lastAudioCallbackAt != null && this.nowMs() - this.lastAudioCallbackAt >= 800) {
                    this.handleCaptureInterruption('background_gap');
                }
                this.lastAudioCallbackAt = this.nowMs();
                if (this.interruptStartedAt != null) this.interruptStartedAt = this.nowMs();
            }
        });
    },

    isDiagnosticsHost: function() {
        try {
            const host = String((window.location && window.location.hostname) || '').toLowerCase();
            return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
        } catch (_) {
            return false;
        }
    },

    isDiagnosticsRequested: function() {
        if (!this.isDiagnosticsHost()) return false;
        try {
            const params = new URLSearchParams(window.location.search);
            if (params.get('diag') === '1') sessionStorage.setItem('soundmeter_diag', '1');
            if (params.get('diag') === '0') sessionStorage.removeItem('soundmeter_diag');
            return sessionStorage.getItem('soundmeter_diag') === '1';
        } catch (_) {
            return false;
        }
    },

    isSelfTestRequested: function() {
        if (!this.isDiagnosticsHost()) return false;
        try {
            const params = new URLSearchParams(window.location.search);
            return params.get('selfTest') === '1';
        } catch (_) {
            return false;
        }
    },

    isStereoDiagRequested: function() {
        if (!this.isDiagnosticsHost()) return false;
        try {
            const params = new URLSearchParams(window.location.search);
            return params.get('diag') === '1' && params.get('stereoDiag') === '1';
        } catch (_) {
            return false;
        }
    },

    maybeInitDiagnostics: function() {
        if (!this.isDiagnosticsRequested()) return;
        this.diag = this.createDiagState();
        this.ensureDiagPanel();
        this.renderDiagnostics();
        if (this.diag.timer) clearInterval(this.diag.timer);
        this.diag.timer = setInterval(() => this.renderDiagnostics(), 1000);
    },

    createDiagState: function() {
        return {
            enabled: true,
            frames: 0,
            invalidFrames: 0,
            validSeconds: 0,
            lastCompute: null,
            lastDisplayDb: null,
            timer: null,
            zeroReadingCount: 0,
            clampedLowCount: 0,
            fallbackCount: 0,
            minRawDbFs: null,
            maxRawDbFs: null,
            minDbBeforeClamp: null,
            maxDbBeforeClamp: null,
            lastAnomaly: null,
            longestZeroMs: 0,
            currentZeroMs: 0,
            lastValidDisplayDb: null,
            lastOutOfRangeDb: null,
            firstValidFrame: null,
            firstReportableFrame: null,
            lowestRawDbFs: null,
            lowestEstimatedDb: null,
            belowRangeCount: 0,
            aboveRangeCount: 0,
            startupAbnormalFrameCount: 0,
            warmupDurationMs: 0,
            warmupFrames: 0,
            warmupAbnormalFrames: 0,
            measurementStartFrame: null,
            measurementStartTime: null,
            firstMeasuredDb: null,
            firstAudioFrames: [],
            firstMeasuredFrames: [],
            preWarmupMinDb: null,
            preWarmupMaxDb: null,
            postWarmupMinDb: null,
            postWarmupMaxDb: null,
            lastStereo: null,
            anomalyEvents: [],
            samples: []
        };
    },

    summarizeDiagFrame: function(frame, frameIndex) {
        const info = frame || {};
        return {
            frameIndex: frameIndex,
            rawRms: info.rawRms == null ? null : info.rawRms,
            rawDbFs: info.rawDbFs == null ? null : info.rawDbFs,
            dbBeforeClamp: info.dbBeforeClamp == null ? null : info.dbBeforeClamp,
            displayDb: info.displayDb == null ? null : info.displayDb,
            status: info.status || null,
            reason: info.reason || info.fallback || null,
            warmup: !!this.warmupActive
        };
    },

    resetDiagSessionCounters: function() {
        if (!this.diag) return;
        const timer = this.diag.timer;
        this.diag = this.createDiagState();
        this.diag.timer = timer;
        this.renderDiagnostics();
    },

    recordComputeDiag: function(info) {
        if (!this.diag || this.selfTestRunning) return;
        this.diag.lastCompute = info || null;
    },

    pruneDiagSamples: function(now) {
        if (!this.diag) return;
        const cutoff = now - 30000;
        const samples = this.diag.samples;
        while (samples.length && samples[0].t < cutoff) samples.shift();
        if (samples.length > 1200) samples.splice(0, samples.length - 1200);
    },

    updateMinMax: function(diag, minKey, maxKey, value) {
        if (!Number.isFinite(value)) return;
        if (diag[minKey] == null || value < diag[minKey]) diag[minKey] = value;
        if (diag[maxKey] == null || value > diag[maxKey]) diag[maxKey] = value;
    },

    noteDiagAudioFrame: function(frame) {
        if (!this.diag || this.selfTestRunning) return;
        const now = Date.now();
        const info = this.annotateFrameParticipation(frame || this.diag.lastCompute || {});
        const dt = this.getFrameDurationMs();
        this.diag.frames += 1;
        this.diag.lastDisplayDb = (!this.warmupActive && info.reportable) ? info.displayDb : null;
        if (this.diag.firstAudioFrames.length < 10) {
            this.diag.firstAudioFrames.push(this.summarizeDiagFrame(info, this.diag.frames));
        }
        this.diag.warmupDurationMs = this.warmupElapsedMs;
        this.diag.warmupFrames = this.warmupFrameCount;
        this.diag.warmupAbnormalFrames = this.warmupAbnormalFrames;
        this.diag.measurementStartFrame = this.measurementStartFrame;
        this.diag.measurementStartTime = this.measurementStartedAtMs;
        this.diag.firstMeasuredDb = this.firstMeasuredDb;

        if (info.fallback) this.diag.fallbackCount += 1;
        this.diag.lastUnweightedPower = info.unweightedPower == null ? null : info.unweightedPower;
        this.diag.lastWeightedPower = info.unsmoothedWeightedPower == null ? info.weightedPower : info.unsmoothedWeightedPower;
        this.diag.lastRatioBeforeClamp = info.weightingRatioBeforeClamp == null ? null : info.weightingRatioBeforeClamp;
        this.diag.lastRatioAfterClamp = info.weightingRatioAfterClamp == null ? null : info.weightingRatioAfterClamp;
        this.diag.lastWeightingCorrectionDb = info.weightingCorrectionDb == null ? null : info.weightingCorrectionDb;
        if (!info.valid) this.diag.invalidFrames += 1;
        else this.diag.validSeconds += dt / 1000;

        if (info.digitalValid && this.diag.firstValidFrame == null) {
            this.diag.firstValidFrame = this.diag.frames;
        }
        if (info.reportable && this.diag.firstReportableFrame == null) {
            this.diag.firstReportableFrame = this.diag.frames;
        }
        if (this.diag.firstReportableFrame == null && (!info.reportable)) {
            this.diag.startupAbnormalFrameCount += 1;
        }

        this.updateMinMax(this.diag, 'minRawDbFs', 'maxRawDbFs', info.rawDbFs);
        this.updateMinMax(this.diag, 'minDbBeforeClamp', 'maxDbBeforeClamp', info.dbBeforeClamp);
        if (Number.isFinite(info.rawDbFs) && (this.diag.lowestRawDbFs == null || info.rawDbFs < this.diag.lowestRawDbFs)) {
            this.diag.lowestRawDbFs = info.rawDbFs;
        }
        if (Number.isFinite(info.dbBeforeClamp) && (this.diag.lowestEstimatedDb == null || info.dbBeforeClamp < this.diag.lowestEstimatedDb)) {
            this.diag.lowestEstimatedDb = info.dbBeforeClamp;
        }

        const displayZero = info.reportable && info.displayDb === 0;
        if (displayZero) {
            this.diag.zeroReadingCount += 1;
            this.diag.currentZeroMs += dt;
            if (this.diag.currentZeroMs > this.diag.longestZeroMs) {
                this.diag.longestZeroMs = this.diag.currentZeroMs;
            }
        } else {
            this.diag.currentZeroMs = 0;
        }

        // Below display range is not the same as a quiet-but-valid reading.
        if (Number.isFinite(info.dbBeforeClamp) && info.dbBeforeClamp < this.displayMinDb) {
            this.diag.clampedLowCount += 1;
            this.diag.belowRangeCount += 1;
        }
        if (Number.isFinite(info.dbBeforeClamp) && info.dbBeforeClamp > this.displayMaxDb) {
            this.diag.aboveRangeCount += 1;
        }

        let anomaly = null;
        if (info.fallback) anomaly = 'fallback:' + info.fallback;
        else if (!info.valid) anomaly = (info.status || 'invalid') + ':' + (info.reason || 'unknown');
        else if (info.status === 'out_of_range') anomaly = 'out_of_range';
        else if (info.status === 'clipped') anomaly = 'clipped';
        else if (displayZero) anomaly = 'zero_reading';
        else if (
            Number.isFinite(this.diag.lastValidDisplayDb) &&
            Number.isFinite(info.displayDb) &&
            Math.abs(info.displayDb - this.diag.lastValidDisplayDb) >= 20
        ) {
            anomaly = 'jump';
        }

        if (info.reportable && Number.isFinite(info.displayDb)) {
            this.diag.lastValidDisplayDb = info.displayDb;
        }

        if (anomaly) {
            const elapsedMs = Number.isFinite(this.sessionWallStartedAt)
                ? Math.max(0, this.nowMs() - this.sessionWallStartedAt)
                : 0;
            const event = {
                t: now,
                elapsedMs: elapsedMs,
                frameIndex: this.diag.frames,
                kind: anomaly,
                rawRms: info.rawRms == null ? null : info.rawRms,
                rawDbFs: info.rawDbFs == null ? null : info.rawDbFs,
                aWeightedPower: info.unsmoothedWeightedPower != null ? info.unsmoothedWeightedPower : info.weightedPower,
                smoothedPower: info.smoothedPower == null ? null : info.smoothedPower,
                calibrationOffset: info.calibrationOffsetDb == null ? this.calibrationOffsetDb : info.calibrationOffsetDb,
                dbBeforeClamp: info.dbBeforeClamp == null ? null : info.dbBeforeClamp,
                status: info.status || null,
                reason: info.reason || info.fallback || null,
                includeInMinMax: !!info.includeInMinMax,
                includeInLeq: !!info.includeInLeq,
                displayDb: info.reportable ? info.displayDb : null
            };
            this.diag.lastAnomaly = event;
            this.diag.anomalyEvents.push(event);
            if (this.diag.anomalyEvents.length > 40) this.diag.anomalyEvents.shift();
        }

        this.diag.samples.push({
            t: now,
            valid: !!info.valid,
            status: info.status || null,
            reason: info.reason || info.fallback || null,
            rawDbFs: info.rawDbFs == null ? null : info.rawDbFs,
            dbBeforeClamp: info.dbBeforeClamp == null ? null : info.dbBeforeClamp,
            displayDb: info.reportable ? info.displayDb : null,
            includeInMinMax: !!info.includeInMinMax,
            includeInLeq: !!info.includeInLeq
        });
        this.pruneDiagSamples(now);
    },

    getVisualizerRef: function() {
        if (typeof AudioVisualizer !== 'undefined') return AudioVisualizer;
        if (typeof window !== 'undefined' && window.AudioVisualizer) return window.AudioVisualizer;
        return null;
    },

    readHistoryDiag: function() {
        const viz = this.getVisualizerRef();
        if (!viz) return 'unavailable';
        if (typeof viz.getHistoryStatus === 'function') {
            const status = viz.getHistoryStatus();
            return 'len=' + status.length +
                ' live=' + status.liveCount +
                ' placeholder=' + status.placeholderCount +
                ' gap=' + status.gapCount +
                (status.placeholderOnly ? ' (placeholder only)' : '');
        }
        const data = viz.historyData || [];
        return 'len=' + data.length + ' (legacy buffer)';
    },

    readTrackSettings: function() {
        const stream = this.mediaStream;
        const settings = this.lastTrackSettings;
        if (!stream || typeof stream.getAudioTracks !== 'function') {
            return { trackState: this.isRunning ? 'no_stream' : 'released', settings: settings };
        }
        const track = stream.getAudioTracks()[0];
        if (!track) return { trackState: 'no_track', settings: settings };
        let liveSettings = settings;
        try {
            liveSettings = typeof track.getSettings === 'function' ? track.getSettings() : settings;
        } catch (_) {}
        return {
            trackState: track.readyState + (track.muted ? ' muted' : '') + (track.enabled ? '' : ' disabled'),
            settings: liveSettings
        };
    },

    flagConstraint: function(settings, key) {
        if (!settings || !Object.prototype.hasOwnProperty.call(settings, key)) return 'unknown';
        if (settings[key] === true) return 'true';
        if (settings[key] === false) return 'false';
        return 'unknown';
    },

    ensureDiagPanel: function() {
        if (!this.isDiagnosticsHost()) return;
        if (document.getElementById('soundmeter-diag-panel')) return;
        const panel = document.createElement('aside');
        panel.id = 'soundmeter-diag-panel';
        panel.setAttribute('aria-label', 'Development diagnostics');
        panel.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:80;width:min(420px,calc(100vw - 24px));max-height:70vh;overflow:auto;background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:12px;padding:12px;font:12px/1.45 ui-monospace,Consolas,monospace;box-shadow:0 10px 30px rgba(0,0,0,.35)';
        panel.innerHTML = [
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px">',
            '<strong style="font:600 12px sans-serif">DEV DIAG · localhost only</strong>',
            '<span style="opacity:.7">?diag=1</span></div>',
            '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">',
            '<button type="button" id="soundmeter-diag-default" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Browser default · new round</button>',
            '<button type="button" id="soundmeter-diag-raw" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Processing off · new round</button>',
            '<button type="button" id="soundmeter-diag-offset-80" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Test offset 80</button>',
            '<button type="button" id="soundmeter-diag-offset-100" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Test offset 100</button>',
            '<button type="button" id="soundmeter-diag-copy" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Copy diagnostics</button>',
            this.isSelfTestRequested() ? '<button type="button" id="soundmeter-selftest-run" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Run DSP Self-Test</button>' : '',
            this.isSelfTestRequested() ? '<button type="button" id="soundmeter-selftest-copy" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Copy self-test results</button>' : '',
            '</div>',
            '<pre id="soundmeter-diag-body" style="white-space:pre-wrap;margin:0"></pre>'
        ].join('');
        document.body.appendChild(panel);

        const restart = async (mode) => {
            this.captureMode = mode;
            if (this.isRunning || this.isStarting) this.stopMeter();
            try {
                const result = await this.startMeter();
                if (!result || result.stale || !this.isRunning) return;
                const startBtn = document.getElementById('startBtn');
                const downloadBtn = document.getElementById('downloadBtn');
                if (downloadBtn) downloadBtn.disabled = true;
                if (startBtn) {
                    startBtn.textContent = this.translations.startBtnStop;
                    startBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
                    startBtn.classList.add('bg-red-500', 'hover:bg-red-600');
                }
            } catch (err) {
                console.error('Diagnostic restart failed:', err);
                if (!this.isRunning && !this.isStarting) this.showToast(this.describeMicError(err));
            }
        };
        const defaultBtn = document.getElementById('soundmeter-diag-default');
        const rawBtn = document.getElementById('soundmeter-diag-raw');
        const offset80Btn = document.getElementById('soundmeter-diag-offset-80');
        const offset100Btn = document.getElementById('soundmeter-diag-offset-100');
        if (defaultBtn) defaultBtn.addEventListener('click', () => restart('browser_default'));
        if (rawBtn) rawBtn.addEventListener('click', () => restart('processing_off'));
        if (offset80Btn) offset80Btn.addEventListener('click', () => this.applyDevelopmentTestOffsetDb(80));
        if (offset100Btn) offset100Btn.addEventListener('click', () => this.applyDevelopmentTestOffsetDb(100));
        const copyBtn = document.getElementById('soundmeter-diag-copy');
        if (copyBtn) copyBtn.addEventListener('click', () => this.copyDiagnostics());
        const selfTestBtn = document.getElementById('soundmeter-selftest-run');
        const selfTestCopyBtn = document.getElementById('soundmeter-selftest-copy');
        if (selfTestBtn) selfTestBtn.addEventListener('click', () => this.runDspSelfTest());
        if (selfTestCopyBtn) selfTestCopyBtn.addEventListener('click', () => this.copySelfTestResults());
    },

    maybeInitSelfTest: function() {
        if (!this.isSelfTestRequested()) return;
        if (!this.diag) {
            this.diag = this.createDiagState();
            this.ensureDiagPanel();
            this.renderDiagnostics();
        } else {
            this.ensureDiagPanel();
        }
        this.ensureSelfTestPanel();
    },

    ensureSelfTestPanel: function() {
        if (!this.isSelfTestRequested()) return;
        if (document.getElementById('soundmeter-selftest-panel')) return;
        const panel = document.createElement('aside');
        panel.id = 'soundmeter-selftest-panel';
        panel.setAttribute('aria-label', 'DSP self-test');
        panel.style.cssText = 'position:fixed;left:12px;top:72px;z-index:80;width:min(420px,calc(100vw - 24px));max-height:36vh;overflow:auto;background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:12px;padding:12px;font:12px/1.45 ui-monospace,Consolas,monospace;box-shadow:0 10px 30px rgba(0,0,0,.35)';
        panel.innerHTML = [
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px">',
            '<strong style="font:600 12px sans-serif">DSP SELF-TEST · localhost only</strong>',
            '<span style="opacity:.7">?selfTest=1</span></div>',
            '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">',
            '<button type="button" id="soundmeter-selftest-run-panel" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Run DSP Self-Test</button>',
            '<button type="button" id="soundmeter-selftest-copy-panel" style="padding:6px 8px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#fff">Copy self-test results</button>',
            '</div>',
            '<pre id="soundmeter-selftest-body" style="white-space:pre-wrap;margin:0">Idle. No microphone permission is required.</pre>'
        ].join('');
        document.body.appendChild(panel);
        const runBtn = document.getElementById('soundmeter-selftest-run-panel');
        const copyBtn = document.getElementById('soundmeter-selftest-copy-panel');
        if (runBtn) runBtn.addEventListener('click', () => this.runDspSelfTest());
        if (copyBtn) copyBtn.addEventListener('click', () => this.copySelfTestResults());
    },

    buildDiagnosticsText: function() {
        if (!this.diag) return '';
        const track = this.readTrackSettings();
        const snap = this.lastCaptureSnapshot;
        const settings = (snap && snap.actualSettings) || track.settings || {};
        const compute = this.diag.lastCompute || {};
        const liveCtxState = this.audioContext ? this.audioContext.state : 'none';
        const liveSampleRate = this.audioContext ? this.audioContext.sampleRate : null;
        const browser = snap ? { name: snap.browserName, version: snap.browserVersion } : this.describeBrowser();
        const sampleRate = snap && snap.audioContextSampleRate != null
            ? snap.audioContextSampleRate
            : (liveSampleRate == null ? 'n/a' : liveSampleRate);
        const lines = [
            'browser: ' + (browser.name || 'unknown') + (browser.version ? ' ' + browser.version : ''),
            'captureMode: ' + this.captureMode,
            'constraint fallback: ' + (snap ? snap.constraintFallback : this.constraintFallbackUsed),
            'running: ' + this.isRunning + ' starting: ' + this.isStarting,
            'resource state: ' + this.captureResourceState,
            'runtime sampleRate: ' + sampleRate,
            'live audioContext: ' + liveCtxState,
            'live sampleRate: ' + (liveSampleRate == null ? 'n/a' : liveSampleRate),
            'track: ' + track.trackState,
            'microphone: ' + (snap && snap.microphoneLabel ? snap.microphoneLabel : 'unknown'),
            'AudioContext sampleRate: ' + (snap && snap.audioContextSampleRate != null ? snap.audioContextSampleRate : sampleRate),
            'MediaStreamTrack sampleRate: ' + (snap && snap.trackSampleRate != null ? snap.trackSampleRate : 'unknown'),
            'channelCount: ' + (snap && snap.channelCount != null ? snap.channelCount : (settings.channelCount != null ? settings.channelCount : 'unknown')),
            'sampleSize: ' + (snap && snap.sampleSize != null ? snap.sampleSize : 'unsupported'),
            'latency: ' + (snap && snap.latency != null ? snap.latency : 'unsupported'),
            'echoCancellation: ' + (snap ? snap.echoCancellation : this.flagConstraint(settings, 'echoCancellation')),
            'noiseSuppression: ' + (snap ? snap.noiseSuppression : this.flagConstraint(settings, 'noiseSuppression')),
            'autoGainControl: ' + (snap ? snap.autoGainControl : this.flagConstraint(settings, 'autoGainControl')),
            'deviceId: ' + this.sanitizeDeviceId(settings.deviceId),
            'requested constraints: ' + JSON.stringify(snap ? snap.requestedConstraints : this.getCaptureConstraints()),
            'actual getSettings(): ' + JSON.stringify(snap ? snap.actualSettings : this.sanitizeTrackSettings(settings)),
            'getSupportedConstraints(): ' + JSON.stringify(snap ? snap.supportedConstraints : this.readSupportedConstraints()),
            'raw RMS: ' + (compute.rawRms == null ? '--' : Number(compute.rawRms).toExponential(3)),
            'raw dBFS: ' + (compute.rawDbFs == null ? '--' : Number(compute.rawDbFs).toFixed(2)),
            'raw dBFS min/max: ' + this.formatDiagRange(this.diag.minRawDbFs, this.diag.maxRawDbFs),
            'lowest raw dBFS: ' + (this.diag.lowestRawDbFs == null ? '--' : Number(this.diag.lowestRawDbFs).toFixed(2)),
            'Unweighted power: ' + this.formatDiagPower(compute.unweightedPower),
            'A-weighted power: ' + this.formatDiagPower(compute.unsmoothedWeightedPower != null ? compute.unsmoothedWeightedPower : compute.weightedPower),
            'Weighting ratio before clamp: ' + this.formatDiagRatio(compute.weightingRatioBeforeClamp),
            'Weighting ratio after clamp: ' + this.formatDiagRatio(compute.weightingRatioAfterClamp),
            'A-weighting correction (dB): ' + (compute.weightingCorrectionDb == null ? '--' : Number(compute.weightingCorrectionDb).toFixed(2)),
            'smoothed power: ' + (compute.smoothedPower == null ? '--' : Number(compute.smoothedPower).toExponential(3)),
            'current configuration calibration offset: ' + this.calibrationOffsetDb,
            'frozen session offset: ' + (this.frozenSnapshot?.calibrationOffsetDb ?? '--'),
            'reference: ' + JSON.stringify(this.referenceUI?.diagnostics() || {}),
            'default calibration offset: ' + this.defaultCalibrationOffsetDb,
            'calibration version: ' + (this.calibrationLegacyUnversioned ? 'legacy/unversioned' : String(this.readStoredCalibrationVersion() || this.calibrationStorageVersion)),
            'calibration needs realign: ' + (this.calibrationNeedsRealign ? 'yes' : 'no'),
            'calibration source: ' + (this.calibrationSource || 'default'),
            'test offset active: ' + ((this.calibrationSource === 'development-url' || this.calibrationSource === 'development-panel') ? 'yes' : 'no'),
            'test offset value: ' + ((this.calibrationSource === 'development-url' || this.calibrationSource === 'development-panel') ? this.calibrationOffsetDb : 'no'),
            'dB before clamp: ' + (compute.dbBeforeClamp == null ? '--' : Number(compute.dbBeforeClamp).toFixed(2)),
            'dB before clamp min/max: ' + this.formatDiagRange(this.diag.minDbBeforeClamp, this.diag.maxDbBeforeClamp),
            'lowest estimated dB: ' + (this.diag.lowestEstimatedDb == null ? '--' : Number(this.diag.lowestEstimatedDb).toFixed(2)),
            'dB after display: ' + (this.diag.lastDisplayDb == null ? '--' : Number(this.diag.lastDisplayDb).toFixed(2)),
            'status: ' + (compute.status || 'n/a') + ' reason: ' + (compute.reason || compute.fallback || 'none'),
            'include Min/Max: ' + (!!compute.includeInMinMax) + ' include Leq: ' + (!!compute.includeInLeq),
            'first valid frame: ' + (this.diag.firstValidFrame == null ? '--' : this.diag.firstValidFrame),
            'first reportable frame: ' + (this.diag.firstReportableFrame == null ? '--' : this.diag.firstReportableFrame),
            'quality (seconds, ratios): ' + JSON.stringify(this.measurementQuality()),
            'quality transitions: ' + JSON.stringify(this.frozenSnapshot ? this.frozenSnapshot.quality.transitions : this.quality.transitions),
            'below range count: ' + this.diag.belowRangeCount,
            'above range count: ' + this.diag.aboveRangeCount,
            'startup abnormal frame count: ' + this.diag.startupAbnormalFrameCount,
            'warmup duration ms: ' + Number(this.warmupElapsedMs || 0).toFixed(1),
            'warmup frames: ' + this.warmupFrameCount,
            'warmup abnormal frames: ' + this.warmupAbnormalFrames,
            'warmup active: ' + this.warmupActive,
            'measurement start frame: ' + (this.measurementStartFrame == null ? '--' : this.measurementStartFrame),
            'measurement start time: ' + (this.measurementStartedAtMs == null ? '--' : this.measurementStartedAtMs),
            'first measured dB: ' + (this.firstMeasuredDb == null ? '--' : Number(this.firstMeasuredDb).toFixed(2)),
            'first 10 audio frames: ' + JSON.stringify(this.diag.firstAudioFrames || []),
            'first 10 measured frames: ' + JSON.stringify(this.diag.firstMeasuredFrames || []),
            'pre-warmup min/max: ' + this.formatDiagRange(this.diag.preWarmupMinDb, this.diag.preWarmupMaxDb),
            'post-warmup min/max: ' + this.formatDiagRange(this.diag.postWarmupMinDb, this.diag.postWarmupMaxDb),
            'session A-weighting correction dB: ' + this.formatSessionAWeightingCorrection(),
            'stereo diag: ' + (this.lastStereoDiag ? JSON.stringify(this.lastStereoDiag) : (this.isStereoDiagRequested() ? 'waiting' : 'off')),
            'zero readings: ' + this.diag.zeroReadingCount,
            'below display range: ' + this.diag.clampedLowCount,
            'fallback count: ' + this.diag.fallbackCount,
            'longest zero duration ms: ' + this.diag.longestZeroMs.toFixed(0),
            'last anomaly: ' + (this.diag.lastAnomaly ? JSON.stringify(this.diag.lastAnomaly) : 'none'),
            'recent anomaly events: ' + JSON.stringify(this.diag.anomalyEvents || []),
            '30s samples: ' + this.diag.samples.length,
            'valid seconds: ' + this.diag.validSeconds.toFixed(2),
            'session valid duration s: ' + (this.validTimeSec > 0 ? this.validTimeSec.toFixed(3) : '--'),
            'wall-clock duration s: ' + this.getWallClockSec().toFixed(3),
            'valid audio duration s: ' + ((this.frozenSnapshot ? this.frozenSnapshot.validTimeSec : this.validTimeSec) || 0).toFixed(3),
            'missing duration s: ' + this.getMissingDurationSec().toFixed(3),
            'valid audio coverage %: ' + (this.getValidCoveragePct() == null ? '--' : this.getValidCoveragePct().toFixed(1)),
            'input peak dBFS: ' + (this.getInputPeakDbfs() == null ? '--' : this.getInputPeakDbfs().toFixed(2)),
            'clipped samples: ' + (this.frozenSnapshot ? this.frozenSnapshot.clippedSamples : this.sessionClippedSamples) +
                ' / ' + (this.frozenSnapshot ? this.frozenSnapshot.sampleCount : this.sessionSampleCount) +
                ' ratio: ' + this.getClippedSampleRatio().toFixed(6),
            'session unweighted Leq digital: ' + (this.getSessionUnweightedDigitalDb() == null ? '--' : this.getSessionUnweightedDigitalDb().toFixed(2)),
            'session A-weighted Leq digital: ' + (this.getSessionAWeightedDigitalDb() == null ? '--' : this.getSessionAWeightedDigitalDb().toFixed(2)),
            'session Leq calibrated: ' + (this.getSessionLeqDb() == null ? '--' : this.getSessionLeqDb().toFixed(2)),
            'frames / invalid: ' + this.diag.frames + ' / ' + this.diag.invalidFrames,
            'stats incomplete: ' + this.statsIncomplete,
            'had out of range: ' + this.hadOutOfRange,
            'history: ' + this.readHistoryDiag()
        ];
        return lines.join('\n');
    },

    copyDiagnostics: function() {
        if (!this.isDiagnosticsHost() || !this.diag) return Promise.resolve('');
        const text = this.buildDiagnosticsText();
        const done = () => text;
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                return navigator.clipboard.writeText(text).then(done, done);
            }
        } catch (_) {}
        return Promise.resolve(text);
    },

    renderDiagnostics: function() {
        if (!this.diag) return;
        const body = document.getElementById('soundmeter-diag-body');
        if (!body) return;
        if (this.isRunning) this.snapshotCaptureDiagnostics();
        body.textContent = this.buildDiagnosticsText();
    },

    formatDiagRange: function(min, max) {
        if (!Number.isFinite(min) || !Number.isFinite(max)) return '--';
        return Number(min).toFixed(2) + ' / ' + Number(max).toFixed(2);
    },

    formatDiagPower: function(value) {
        if (value == null || !Number.isFinite(Number(value))) return '--';
        return Number(value).toExponential(3);
    },

    formatDiagRatio: function(value) {
        if (value == null || !Number.isFinite(Number(value))) return '--';
        return Number(value).toExponential(4);
    },

    independentRms: function(samples) {
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        return Math.sqrt(sum / samples.length);
    },

    independentAWeightingDb: function(fHz) {
        if (!(fHz > 0) || !Number.isFinite(fHz)) return Number.NEGATIVE_INFINITY;
        const f2 = fHz * fHz;
        const f1 = 20.598997;
        const f2c = 107.65265;
        const f3 = 737.86223;
        const f4 = 12194.217;
        const ra = (f4 * f4 * f2 * f2) /
            ((f2 + f1 * f1) * Math.sqrt((f2 + f2c * f2c) * (f2 + f3 * f3)) * (f2 + f4 * f4));
        if (!(ra > 0) || !Number.isFinite(ra)) return Number.NEGATIVE_INFINITY;
        return 20 * Math.log10(ra) + 2.0;
    },

    makeSeededRng: function(seed) {
        let state = seed >>> 0;
        return function rng() {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state / 4294967296;
        };
    },

    generateSelfTestSignal: function(kind, sampleRate, length, options) {
        options = options || {};
        const samples = new Float32Array(length);
        const peak = options.peak == null ? 0.01 * Math.SQRT2 : options.peak;
        if (kind === 'silence') return samples;
        if (kind === 'near-zero') {
            samples[0] = 1e-12;
            return samples;
        }
        if (kind === 'sine') {
            const freq = options.freq || 1000;
            for (let i = 0; i < length; i++) {
                samples[i] = peak * Math.sin(2 * Math.PI * freq * i / sampleRate);
            }
            return samples;
        }
        const rng = this.makeSeededRng(options.seed || 123456789);
        if (kind === 'white') {
            for (let i = 0; i < length; i++) samples[i] = (rng() * 2 - 1) * (options.amp || 0.02);
            return samples;
        }
        if (kind === 'pink') {
            let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
            for (let i = 0; i < length; i++) {
                const white = rng() * 2 - 1;
                b0 = 0.99886 * b0 + white * 0.0555179;
                b1 = 0.99332 * b1 + white * 0.0750759;
                b2 = 0.96900 * b2 + white * 0.1538520;
                b3 = 0.86650 * b3 + white * 0.3104856;
                b4 = 0.55000 * b4 + white * 0.5329522;
                b5 = -0.7616 * b5 - white * 0.0168980;
                const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
                b6 = white * 0.115926;
                samples[i] = pink * (options.amp || 0.02);
            }
            return samples;
        }
        return samples;
    },

    snapshotSelfTestIsolation: function() {
        return {
            calibrationOffsetDb: this.calibrationOffsetDb,
            sessionCalibrationOffsetDb: this.sessionCalibrationOffsetDb,
            minValue: this.minValue,
            maxValue: this.maxValue,
            sessionSumAPowerTime: this.sessionSumAPowerTime,
            sessionSumUnweightedPowerTime: this.sessionSumUnweightedPowerTime,
            validTimeSec: this.validTimeSec,
            leqPower: this.leqPower,
            lastDbEstimate: this.lastDbEstimate,
            lastUnsmoothedAPower: this.lastUnsmoothedAPower,
            aWeightPowerWeights: this.aWeightPowerWeights,
            measurementWeightFftSize: this.measurementWeightFftSize,
            audioContext: this.audioContext,
            levelAnalyser: this.levelAnalyser,
            timeDomainData: this.timeDomainData,
            pendingTimeDomain: this.pendingTimeDomain,
            measurementBlockLength: this.measurementBlockLength,
            warmupActive: this.warmupActive,
            warmupComplete: this.warmupComplete,
            warmupAudioStarted: this.warmupAudioStarted,
            warmupElapsedMs: this.warmupElapsedMs,
            warmupFrameCount: this.warmupFrameCount,
            warmupAbnormalFrames: this.warmupAbnormalFrames,
            isRunning: this.isRunning,
            statsIncomplete: this.statsIncomplete,
            hadOutOfRange: this.hadOutOfRange,
            lastValidDb: this.lastValidDb,
            awaitingFirstValidFrame: this.awaitingFirstValidFrame,
            consecutiveInvalidFrames: this.consecutiveInvalidFrames,
            firstMeasuredDb: this.firstMeasuredDb,
            measurementStartedAtMs: this.measurementStartedAtMs,
            measurementStartFrame: this.measurementStartFrame,
            sessionPeakAbs: this.sessionPeakAbs,
            sessionClippedSamples: this.sessionClippedSamples,
            sessionSampleCount: this.sessionSampleCount,
            frozenSnapshot: this.frozenSnapshot,
            lastStereoDiag: this.lastStereoDiag,
            statusText: (typeof document !== 'undefined' && document.getElementById('statusText'))
                ? document.getElementById('statusText').textContent
                : null,
            decibelText: (typeof document !== 'undefined' && document.getElementById('decibelValue'))
                ? document.getElementById('decibelValue').textContent
                : null
        };
    },

    restoreSelfTestIsolation: function(snap) {
        if (!snap) return;
        this.calibrationOffsetDb = snap.calibrationOffsetDb;
        this.sessionCalibrationOffsetDb = snap.sessionCalibrationOffsetDb;
        this.minValue = snap.minValue;
        this.maxValue = snap.maxValue;
        this.sessionSumAPowerTime = snap.sessionSumAPowerTime;
        this.sessionSumUnweightedPowerTime = snap.sessionSumUnweightedPowerTime;
        this.validTimeSec = snap.validTimeSec;
        this.leqPower = snap.leqPower;
        this.lastDbEstimate = snap.lastDbEstimate;
        this.lastUnsmoothedAPower = snap.lastUnsmoothedAPower;
        this.aWeightPowerWeights = snap.aWeightPowerWeights;
        this.measurementWeightFftSize = snap.measurementWeightFftSize;
        this.audioContext = snap.audioContext;
        this.levelAnalyser = snap.levelAnalyser;
        this.timeDomainData = snap.timeDomainData;
        this.pendingTimeDomain = snap.pendingTimeDomain;
        this.measurementBlockLength = snap.measurementBlockLength;
        this.warmupActive = snap.warmupActive;
        this.warmupComplete = snap.warmupComplete;
        this.warmupAudioStarted = snap.warmupAudioStarted;
        this.warmupElapsedMs = snap.warmupElapsedMs;
        this.warmupFrameCount = snap.warmupFrameCount;
        this.warmupAbnormalFrames = snap.warmupAbnormalFrames;
        this.isRunning = snap.isRunning;
        this.statsIncomplete = snap.statsIncomplete;
        this.hadOutOfRange = snap.hadOutOfRange;
        this.lastValidDb = snap.lastValidDb;
        this.awaitingFirstValidFrame = snap.awaitingFirstValidFrame;
        this.consecutiveInvalidFrames = snap.consecutiveInvalidFrames;
        this.firstMeasuredDb = snap.firstMeasuredDb;
        this.measurementStartedAtMs = snap.measurementStartedAtMs;
        this.measurementStartFrame = snap.measurementStartFrame;
        this.sessionPeakAbs = snap.sessionPeakAbs;
        this.sessionClippedSamples = snap.sessionClippedSamples;
        this.sessionSampleCount = snap.sessionSampleCount;
        this.frozenSnapshot = snap.frozenSnapshot;
        this.lastStereoDiag = snap.lastStereoDiag;
        this.renderSessionStatistics();
        if (this.isRunning) {
            if (this.warmupActive) this.showWarmupDisplay();
            else if (this.lastValidDb != null) this.updateDisplay(this.lastValidDb);
            else this.clearLiveDisplay({ measuring: true });
        } else if (this.frozenSnapshot) {
            const statusText = document.getElementById('statusText');
            const decibelValue = document.getElementById('decibelValue');
            if (statusText && snap.statusText != null) statusText.textContent = snap.statusText;
            if (decibelValue && snap.decibelText != null) decibelValue.textContent = snap.decibelText;
        } else {
            this.restoreIdleDisplay();
        }
        if (this.diag) this.renderDiagnostics();
    },

    independentFftRadix2: function(re, im) {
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
    },

    independentAWeightedDigitalDb: function(samples, sampleRate) {
        const n = samples.length;
        const re = new Float64Array(n);
        const im = new Float64Array(n);
        const n1 = Math.max(1, n - 1);
        let mean = 0;
        for (let i = 0; i < n; i++) mean += samples[i];
        mean /= n;
        let sumSq = 0;
        for (let i = 0; i < n; i++) {
            const x = samples[i] - mean;
            sumSq += x * x;
            const phase = (2 * Math.PI * i) / n1;
            const w = 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
            re[i] = samples[i] * w;
        }
        const framePower = sumSq / n;
        if (!(framePower > 0)) return null;
        this.independentFftRadix2(re, im);
        const bins = Math.floor(n / 2);
        let sumU = 0;
        let sumW = 0;
        for (let k = 0; k < bins; k++) {
            const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / n;
            const power = mag * mag;
            const freq = (k * sampleRate) / n;
            const aDb = this.independentAWeightingDb(freq);
            const weight = Number.isFinite(aDb) ? Math.pow(10, aDb / 10) : 0;
            sumU += power;
            sumW += power * weight;
        }
        const ratio = (sumU > 0 && sumW > 0) ? (sumW / sumU) : 1;
        return 10 * Math.log10(framePower * ratio);
    },

    measureSelfTestBlocks: function(blocks, sampleRate) {
        this.audioContext = { sampleRate: sampleRate, state: 'running' };
        this.levelAnalyser = { fftSize: blocks[0].length, frequencyBinCount: blocks[0].length / 2 };
        this.calibrationOffsetDb = this.defaultCalibrationOffsetDb;
        this.sessionCalibrationOffsetDb = this.defaultCalibrationOffsetDb;
        this.warmupActive = false;
        this.isRunning = false;
        this.minValue = Infinity;
        this.maxValue = -Infinity;
        this.sessionSumAPowerTime = 0;
        this.sessionSumUnweightedPowerTime = 0;
        this.validTimeSec = 0;
        this.invalidateSmoothing();
        this.precomputeAWeighting(blocks[0].length);
        let last = null;
        const dt = blocks[0].length / sampleRate;
        for (let i = 0; i < blocks.length; i++) {
            this.pendingTimeDomain = blocks[i];
            last = this.analyzeFrame();
            this.pendingTimeDomain = null;
            if (last && last.valid) this.accumulateValidBlock(last, dt);
        }
        return last;
    },

    formatSelfTestRow: function(row) {
        return [
            row.signal,
            row.sampleRate,
            row.inputRms == null ? '--' : Number(row.inputRms).toExponential(4),
            row.inputDbFs == null ? '--' : Number(row.inputDbFs).toFixed(2),
            row.unweightedLeq == null ? '--' : Number(row.unweightedLeq).toFixed(2),
            row.aWeightedLeq == null ? '--' : Number(row.aWeightedLeq).toFixed(2),
            row.aWeightingCorrection == null ? '--' : Number(row.aWeightingCorrection).toFixed(2),
            row.calibrationOffset,
            row.expected == null ? '--' : (typeof row.expected === 'number' ? Number(row.expected).toFixed(2) : row.expected),
            row.actual == null ? '--' : (typeof row.actual === 'number' ? Number(row.actual).toFixed(2) : row.actual),
            row.absDiff == null ? '--' : Number(row.absDiff).toFixed(3),
            row.pass ? 'PASS' : 'FAIL',
            row.toleranceNote || ''
        ].join(' | ');
    },

    runDspSelfTest: function() {
        if (!this.isSelfTestRequested() || this.selfTestRunning) return this.lastSelfTestResults;
        if (this.isRunning || this.isStarting) {
            this.lastSelfTestResults = { error: 'Stop the live measurement before running the DSP self-test.' };
            this.renderSelfTestResults();
            return this.lastSelfTestResults;
        }
        this.selfTestRunning = true;
        const isolation = this.snapshotSelfTestIsolation();
        const results = [];
        const offset = this.defaultCalibrationOffsetDb;
        const blockSize = 2048;
        const blockCount = 12;
        const cases = [];
        [44100, 48000].forEach((sampleRate) => {
            [100, 500, 1000, 4000, 8000].forEach((freq) => {
                cases.push({ kind: 'sine', freq: freq, sampleRate: sampleRate, name: freq + ' Hz sine' });
            });
            cases.push({ kind: 'pink', sampleRate: sampleRate, name: 'Fixed-seed pink noise' });
            cases.push({ kind: 'white', sampleRate: sampleRate, name: 'Fixed-seed white noise' });
            cases.push({ kind: 'silence', sampleRate: sampleRate, name: 'Digital silence' });
            cases.push({ kind: 'near-zero', sampleRate: sampleRate, name: 'Near-zero startup frames' });
        });

        try {
            cases.forEach((item) => {
                const blocks = [];
                for (let i = 0; i < blockCount; i++) {
                    blocks.push(this.generateSelfTestSignal(item.kind, item.sampleRate, blockSize, {
                        freq: item.freq,
                        peak: 0.01 * Math.SQRT2,
                        seed: 123456789,
                        amp: 0.02
                    }));
                }
                const rms = this.independentRms(blocks[0]);
                const inputDbFs = rms > 0 ? 20 * Math.log10(rms) : null;
                const last = this.measureSelfTestBlocks(blocks, item.sampleRate);
                const unweightedLeq = this.getSessionUnweightedDigitalDb();
                const aWeightedLeq = this.getSessionAWeightedDigitalDb();
                const correction = (unweightedLeq != null && aWeightedLeq != null) ? (aWeightedLeq - unweightedLeq) : null;
                let expected = null;
                let actual = null;
                let tolerance = 0.5;
                let note = 'Sine tolerance 0.5 dB covers Blackman window and bin alignment; identical digital input should stay within 0.1 dB across browsers.';
                if (item.kind === 'silence') {
                    expected = 'invalid';
                    actual = last && last.valid ? 'valid' : 'invalid';
                    tolerance = 0;
                    note = 'Digital silence must remain invalid.';
                } else if (item.kind === 'near-zero') {
                    expected = 'not_reportable';
                    actual = last && last.reportable ? 'reportable' : 'not_reportable';
                    tolerance = 0;
                    note = 'Near-zero startup residue must not become a reportable reading.';
                } else if (item.kind === 'sine') {
                    const aWeight = this.independentAWeightingDb(item.freq);
                    expected = inputDbFs + aWeight + offset;
                    actual = this.getSessionLeqDb();
                    if (item.freq === 1000) {
                        tolerance = 0.5;
                        note = '1 kHz A-weighting is ~0 dB. RMS 0.01 is -40 dBFS; peak is RMS*sqrt(2). Tolerance 0.5 dB for window/bin error.';
                    } else {
                        tolerance = 1.5;
                        note = 'Off-1 kHz sine tolerance 1.5 dB vs analytic A(f), due to window leakage and bin-center weighting.';
                    }
                } else {
                    const independentDigital = this.independentAWeightedDigitalDb(blocks[0], item.sampleRate);
                    expected = independentDigital;
                    actual = aWeightedLeq;
                    tolerance = 1.0;
                    note = 'Noise expected value uses an independent Blackman/FFT/IEC A-weighting reference, not the production accumulator. Tolerance 1.0 dB covers implementation rounding; identical PCM across browsers should stay within 0.1 dB.';
                }
                const absDiff = (typeof expected === 'number' && typeof actual === 'number') ? Math.abs(actual - expected) : 0;
                const pass = (typeof expected === 'number' && typeof actual === 'number')
                    ? absDiff <= tolerance
                    : expected === actual;
                results.push({
                    signal: item.name,
                    sampleRate: item.sampleRate,
                    inputRms: rms,
                    inputDbFs: inputDbFs,
                    unweightedLeq: unweightedLeq,
                    aWeightedLeq: aWeightedLeq,
                    aWeightingCorrection: correction,
                    calibrationOffset: offset,
                    expected: expected,
                    actual: actual,
                    absDiff: absDiff,
                    pass: pass,
                    toleranceNote: note
                });
            });

            const startupRate = 48000;
            const startupBlocks = [];
            const near = this.generateSelfTestSignal('near-zero', startupRate, blockSize);
            const low = this.generateSelfTestSignal('sine', startupRate, blockSize, { freq: 1000, peak: Math.pow(10, (8.2 - offset) / 20) * Math.SQRT2 });
            const normal = this.generateSelfTestSignal('sine', startupRate, blockSize, { freq: 1000, peak: Math.pow(10, (62 - offset) / 20) * Math.SQRT2 });
            startupBlocks.push(near, low, normal);
            this.measureSelfTestBlocks(startupBlocks, startupRate);
            this.startCaptureWarmup();
            this.minValue = Infinity;
            this.maxValue = -Infinity;
            this.validTimeSec = 0;
            this.sessionSumAPowerTime = 0;
            this.sessionSumUnweightedPowerTime = 0;
            for (let i = 0; i < startupBlocks.length; i++) {
                this.processAudioFrame({
                    inputBuffer: {
                        numberOfChannels: 1,
                        getChannelData() { return startupBlocks[i]; }
                    }
                });
            }
            const startupMin = this.minValue;
            results.push({
                signal: 'Startup transient sequence',
                sampleRate: startupRate,
                inputRms: this.independentRms(normal),
                inputDbFs: 20 * Math.log10(this.independentRms(normal)),
                unweightedLeq: this.getSessionUnweightedDigitalDb(),
                aWeightedLeq: this.getSessionAWeightedDigitalDb(),
                aWeightingCorrection: null,
                calibrationOffset: offset,
                expected: 'warmup_excludes_transition',
                actual: startupMin === Infinity ? 'warmup_excludes_transition' : String(startupMin),
                absDiff: 0,
                pass: startupMin === Infinity,
                toleranceNote: 'Startup -93/8.2/62 dB frames must not enter Min while warmup is active.'
            });

            const altRate = 48000;
            const quiet = this.generateSelfTestSignal('sine', altRate, blockSize, { freq: 1000, peak: Math.pow(10, (40 - offset) / 20) * Math.SQRT2 });
            const loud = this.generateSelfTestSignal('sine', altRate, blockSize, { freq: 1000, peak: Math.pow(10, (80 - offset) / 20) * Math.SQRT2 });
            const altBlocks = [];
            for (let i = 0; i < 10; i++) altBlocks.push(quiet);
            for (let i = 0; i < 10; i++) altBlocks.push(loud);
            this.measureSelfTestBlocks(altBlocks, altRate);
            const quietDigital = this.independentAWeightedDigitalDb(quiet, altRate);
            const loudDigital = this.independentAWeightedDigitalDb(loud, altRate);
            const quietPower = Math.pow(10, quietDigital / 10);
            const loudPower = Math.pow(10, loudDigital / 10);
            const expectedLeq = 10 * Math.log10((quietPower * 10 + loudPower * 10) / 20) + offset;
            const actualLeq = this.getSessionLeqDb();
            results.push({
                signal: 'Known alternating power levels',
                sampleRate: altRate,
                inputRms: this.independentRms(loud),
                inputDbFs: 20 * Math.log10(this.independentRms(loud)),
                unweightedLeq: this.getSessionUnweightedDigitalDb(),
                aWeightedLeq: this.getSessionAWeightedDigitalDb(),
                aWeightingCorrection: null,
                calibrationOffset: offset,
                expected: expectedLeq,
                actual: actualLeq,
                absDiff: actualLeq == null ? null : Math.abs(actualLeq - expectedLeq),
                pass: actualLeq != null && Math.abs(actualLeq - expectedLeq) <= 1.5,
                toleranceNote: 'Independent Leq = 10*log10(mean power)+offset. 1.5 dB covers A-weight/window error on the generated 1 kHz blocks.'
            });
        } finally {
            this.selfTestRunning = false;
            this.restoreSelfTestIsolation(isolation);
        }

        this.lastSelfTestResults = {
            generatedAt: Date.now(),
            offset: offset,
            rows: results,
            passCount: results.filter((row) => row.pass).length,
            failCount: results.filter((row) => !row.pass).length
        };
        this.renderSelfTestResults();
        return this.lastSelfTestResults;
    },

    renderSelfTestResults: function() {
        const body = document.getElementById('soundmeter-selftest-body');
        if (!body) return;
        const results = this.lastSelfTestResults;
        if (!results) {
            body.textContent = 'Idle. No microphone permission is required.';
            return;
        }
        if (results.error) {
            body.textContent = results.error;
            return;
        }
        const lines = [
            'DSP self-test  pass=' + results.passCount + ' fail=' + results.failCount,
            'signal | rate | RMS | dBFS | unweighted Leq | A-weighted Leq | A corr | offset | expected | actual | abs diff | result | note'
        ];
        results.rows.forEach((row) => lines.push(this.formatSelfTestRow(row)));
        body.textContent = lines.join('\n');
    },

    copySelfTestResults: function() {
        if (!this.isSelfTestRequested()) return Promise.resolve('');
        const body = document.getElementById('soundmeter-selftest-body');
        const text = body ? body.textContent : '';
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                return navigator.clipboard.writeText(text).then(() => text, () => text);
            }
        } catch (_) {}
        return Promise.resolve(text);
    }
};
