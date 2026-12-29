// Optional reference workflow. These gates apply only to the simultaneous
// comparison, never to the meter's DSP, quality engine or report eligibility.
const REFERENCE = Object.freeze({ seconds:30, coverage:0.95, spread:3, target:3, maxGap:.1, gapBudget:.5 });

function referenceNumber(raw) {
    const text = String(raw).trim().replace(/[٠-٩]/g, digit => digit.charCodeAt(0) - 0x660)
        .replace(/[,٫]/, '.');
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
    const value = Number(text);
    return value >= 20 && value <= 130 ? value : null;
}

class ReferenceWindow {
    constructor(m, q, verify) {
        this.session = m.sessionId;
        this.round = m.roundId;
        this.input = m.calibrationInput();
        this.offset = m.sessionCalibrationOffsetDb;
        this.start = m.nowMs();
        this.config = m.calibrationOffsetDb;
        this.interrupt = m.captureInterrupt;
        this.previous = this.counters(m,q);
        this.gaps = this.gapSec = this.maxGap = this.excluded = 0;
        this.admitted = q.canAlign;
        this.verify = verify;
        this.energy = this.duration = this.bucket = this.time = 0;
        this.levels = [];
    }

    counters(m,q) {
        // The global readout also counts pending callbacks. Only consume
        // committed gap increments, once per callback, not every ticker read.
        const ledger = m.quality || q;
        return {count:ledger.gaps, seconds:ledger.gapSec ?? 0,
            invalid:q.total?.invalid ?? 0, outside:(q.total?.above ?? 0) + (q.total?.below ?? 0)};
    }

    static failure(m, w) {
        if (m.calibrationInput() !== w.input) return 'input_changed';
        if (!m.isRunning || m.warmupActive || m.sessionId !== w.session || m.roundId !== w.round)
            return 'session_changed';
        if (m.sessionCalibrationOffsetDb !== w.offset || m.calibrationOffsetDb !== w.config)
            return 'configuration_changed';
        const track = m.getActiveTrack();
        if (m.captureInterrupt !== w.interrupt || track?.readyState === 'ended' || track?.muted ||
            ['closed','suspended','interrupted'].includes(m.audioContext?.state)) return 'capture_interruption';
        return null;
    }

    current(m) { return !ReferenceWindow.failure(m,this); }

    metrics() {
        const spread = this.levels.slice();
        if (this.time >= .5) spread.push(10 * Math.log10(this.bucket / this.time));
        return {duration:this.duration, digitalCoverage:this.duration / REFERENCE.seconds,
            displayCoverage:(this.duration - this.excluded) / REFERENCE.seconds,
            gaps:this.gaps, gapSec:this.gapSec, maxGap:this.maxGap,
            spread:spread.length ? Math.max(...spread) - Math.min(...spread) : null};
    }

    // Integrate the same unsmoothed digital A-power, independently of any
    // prior loud blocks. Split callbacks at each one-second boundary.
    add(power, dt, endMs, display = true) {
        // Only the portion after the click belongs to the first callback.
        if (Number.isFinite(endMs)) {
            const elapsed = (endMs - this.start) / 1000;
            if (!this.duration) dt = Math.min(dt, elapsed);
            dt -= Math.max(0, elapsed - REFERENCE.seconds);
        }
        while (dt > 1e-9 && this.levels.length < REFERENCE.seconds) {
            const part = Math.min(dt, 1 - this.time);
            this.energy += power * part;
            this.duration += part;
            if (!display) this.excluded += part;
            this.bucket += power * part;
            this.time += part;
            dt -= part;
            if (this.time >= 1 - 1e-9) {
                this.levels.push(10 * Math.log10(this.bucket / this.time));
                this.bucket = this.time = 0;
            }
        }
    }

    read(m, q) {
        const elapsed = (m.nowMs() - this.start) / 1000;
        const identity = ReferenceWindow.failure(m,this);
        if (identity) return {error:identity};
        const now = this.counters(m,q);
        const prev = this.previous;
        this.previous = now;
        if (now.count !== prev.count) {
            const gap = now.seconds - prev.seconds;
            if (now.count !== prev.count + 1 || !(gap > 0)) return {error:'excessive_gap'};
            this.gaps++;
            this.gapSec += gap;
            this.maxGap = Math.max(this.maxGap,gap);
        }
        if (q.overload) return {error:'clipping'};
        if (now.invalid !== prev.invalid) return {error:'invalid_audio'};
        if (now.outside !== prev.outside) return {error:'out_of_range'};
        if (q.interruption || q.reason === 'interruption') return {error:'capture_interruption'};
        if (this.maxGap > REFERENCE.maxGap + 1e-8 || this.gapSec > REFERENCE.gapBudget + 1e-8)
            return {error:'excessive_gap'};
        // Admission uses canAlign. During capture, a pure scheduling gap can
        // temporarily reset the global recovery clock. Check actual faults
        // independently, even after a tolerated gap.
        if (!this.admitted || q.everDegraded || q.hadFilteringCandidate || q.displayConflict ||
            q.filteringCandidate || q.reason || (q.state && q.state !== 'stable') ||
            (!q.canAlign && !this.gaps && !q.recentGap)) return {error:'invalid_audio'};
        if (elapsed < REFERENCE.seconds) return null;
        const tail = Math.max(0, (this.start + REFERENCE.seconds * 1000 - m.lastAudioCallbackAt) / 1000);
        if (m.quality && tail > 2 * m.quality.lastDt) {
            this.gaps++;
            this.gapSec += tail;
            this.maxGap = Math.max(this.maxGap,tail);
            if (this.maxGap > REFERENCE.maxGap + 1e-8 || this.gapSec > REFERENCE.gapBudget + 1e-8)
                return {error:'excessive_gap'};
        }
        const metrics = this.metrics();
        const digital = m.digitalLevelFromEnergy(this.energy, this.duration);
        if (!Number.isFinite(digital) || metrics.digitalCoverage < REFERENCE.coverage ||
            metrics.displayCoverage < REFERENCE.coverage) return {error:'insufficient_coverage'};
        if (metrics.spread > REFERENCE.spread + 1e-8) return {error:'unstable_level'};
        return Object.freeze({digital, coverage:metrics.digitalCoverage, ...metrics,
            session:this.session, round:this.round, offset:this.offset, config:this.config,
            input:this.input, interrupt:this.interrupt, displayed:digital + this.offset,
            defaultDb:digital + m.getDefaultCalibrationOffsetDb(), verify:this.verify });
    }
}

class ReferenceAlignment {
    constructor(m, copy) {
        this.m = m;
        this.copy = copy;
        const el = id => document.getElementById(id);
        this.modal = el('calibrationModal');
        this.input = el('calibrationReferenceDb');
        this.entry = el('referenceEntry');
        this.start = el('referenceStart');
        this.verify = el('referenceVerify');
        this.done = el('referenceDone');
        this.save = el('calibrationSaveBtn');
        this.reset = el('calibrationResetBtn');
        this.message = el('calibrationMsg');
        this.progress = el('referenceProgress');
        this.status = el('referenceStatus');
        const check = el('referenceCheck');
        const device = el('referenceDevice');
        device.textContent = m.translations.signalUI.device;
        check.onclick = () => {
            device.hidden = !device.hidden;
            check.setAttribute('aria-expanded', String(!device.hidden));
        };
        document.addEventListener('visibilitychange', () => {
            if (this.sample && document.hidden) this.fail('background_interruption');
        });
        const closeCalibrationModal = () => {
            if (m.dialogOpen) return;
            this.clear();
            this.modal.classList.add('hidden');
        };
        el('openCalibrationBtn').onclick = () => {
            this.clear();
            device.hidden = true;
            check.setAttribute('aria-expanded','false');
            this.modal.classList.remove('hidden');
            this.tick(m.measurementQuality());
        };
        this.done.onclick = closeCalibrationModal;
        el('calibrationCloseBtn').onclick = closeCalibrationModal;
        this.modal.onclick = e => {
            if (e.target === this.modal.firstElementChild) closeCalibrationModal();
        };
        this.modal.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeCalibrationModal();
        });
        this.start.onclick = () => this.begin(false);
        this.verify.onclick = () => this.begin(true);
        this.input.oninput = () => this.tick(m.measurementQuality());
        this.save.onclick = () => this.apply(false);
        this.reset.onclick = () => this.apply(true);
    }

    fail(reason) {
        this.lastFailure = reason;
        this.lastMetrics = this.window?.metrics();
        this.state = 'failed';
        this.clear(this.copy.failures[reason] || this.copy.retry);
    }

    diagnostics() {
        const data = this.window?.metrics() || this.lastMetrics || {};
        // Whitelist scalar values. Never serialize window or lock identity.
        return {mode:this.mode || 'idle', state:this.state || 'waiting', ...data,
            lockedDigitalLeq:this.lock?.digital ?? this.lastDigital ?? null,
            lockedDisplayedLeq:this.lock?.displayed ?? this.lastDisplayed ?? null,
            lastFailure:this.lastFailure || null, verificationDifference:this.validation?.diff ?? null};
    }

    clear(message = '') {
        if (!message) this.state = 'waiting';
        this.window = this.sample = this.lock = null;
        this.input.value = '';
        this.done.hidden = this.entry.hidden = this.save.hidden = true;
        this.progress.textContent = '';
        this.message.textContent = message;
    }

    begin(verify) {
        const q = this.m.measurementQuality();
        if (!this.m.isRunning || !q.canAlign) return;
        this.clear();
        this.validation = null;
        this.message.textContent = this.copy.keep;
        this.state = 'collecting';
        this.mode = verify ? 'verify' : 'align';
        this.lastDigital = this.lastDisplayed = null;
        this.window = this.sample = new ReferenceWindow(this.m, q, verify);
        this.tick(q);
    }

    tick(q) {
        const m = this.m;
        if (this.modal.classList.contains('hidden') || this.pending) return;
        const write = (el, text) => { if (el.textContent !== text) el.textContent = text; };
        const ready = m.isRunning && !m.warmupActive && q.canAlign;
        const aligned = m.calibrationSource === 'user-aligned';
        const status = m.calibrationSource === 'default' && !m.calibrationNeedsRealign
            ? m.translations.signalUI.estimate : m.calibrationStatusLabel();
        const note = m.memoryAlignment !== undefined ? this.copy.memory :
            m.isRunning && !m.calibrationInput() ? this.copy.unknown : '';
        const delta = m.calibrationOffsetDb - m.getDefaultCalibrationOffsetDb();
        const correction = aligned ? ' · Δ ' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' dB' : '';
        write(this.status, status + correction + (note ? ' · ' + note : ''));
        if (this.verify.hidden === aligned) this.verify.hidden = !aligned;
        if (this.start.disabled === ready) this.start.disabled = this.verify.disabled = !ready;
        const invalid = this.window && ReferenceWindow.failure(m,this.lock || this.window);
        if (invalid) this.fail(invalid);
        if (this.sample) {
            const result = this.sample.read(m, q);
            if (result?.error) this.fail(result.error);
            else if (!result) {
                write(this.progress, (this.sample.verify ? this.copy.verify : this.copy.start) +
                    ' · ' + Math.floor(this.sample.duration) + ' / 30 s');
                return;
            } else {
                this.state = 'locked';
                this.lastMetrics = this.sample.metrics();
                this.lastDigital = result.digital;
                this.lastDisplayed = result.displayed;
                this.message.textContent = '';
                this.lock = result;
                this.sample = null;
                this.entry.hidden = false;
                this.save.hidden = result.verify;
                write(this.progress, (result.verify ? this.copy.verify : this.copy.start) +
                    ' · LAeq ' + result.displayed.toFixed(2) + ' dB');
                this.input.focus();
            }
        }
        if (!this.lock) {
            if (this.state === 'failed') return;
            if (m.isRunning && !ready && (q.everDegraded || q.hadFilteringCandidate || q.reason === 'interruption')) {
                write(this.message, m.qualityMessage(q) + ' · ' + m.translations.signalUI.restart);
            } else if (!ready && !this.message.textContent) write(this.message, this.copy.wait);
            if (ready && this.message.textContent === this.copy.wait) write(this.message, '');
            return;
        }
        const ref = referenceNumber(this.input.value);
        const offset = ref == null ? null : m.parseCalibrationOffsetDb(ref - this.lock.digital);
        const blocked = offset == null || this.lock.verify;
        if (this.save.disabled !== blocked) this.save.disabled = blocked;
        const complete = this.lock.verify && ref != null;
        if (this.done.hidden === complete) this.done.hidden = !complete;
        this.state = complete ? 'complete' : 'locked';
        let text = '';
        if (ref == null) text = this.input.value ? this.copy.range : '';
        else if (this.lock.verify) {
            const diff = this.lock.displayed - ref;
            text = '\u2066' + this.lock.displayed.toFixed(2) + ' − ' + ref.toFixed(2) + ' = ' + (diff > 0 ? '+' : '') + diff.toFixed(2) + ' dB\u2069 · ' + this.copy.complete + ' ' + this.copy.scope;
            if (Math.abs(diff) > REFERENCE.target) text += ' ' + this.copy.retry;
            if (this.validation?.ref !== ref || this.validation?.displayed !== this.lock.displayed)
                this.validation = Object.freeze({defaultDb:this.lock.defaultDb, displayed:this.lock.displayed, ref, diff});
        } else if (offset == null) text = this.copy.msgOffsetOutOfRange;
        else text = '\u2066' + this.lock.displayed.toFixed(2) + ' → ' + ref.toFixed(2) +
            ' dB · Δ ' + (ref - this.lock.displayed).toFixed(2) + ' dB\u2069';
        write(this.message, text);
    }

    candidate(lock) {
        const ref = referenceNumber(this.input.value);
        return ref == null ? null : this.m.parseCalibrationOffsetDb(ref - lock.digital);
    }

    async apply(reset) {
        if (this.pending) return;
        const m = this.m;
        const ref = referenceNumber(this.input.value);
        const lock = this.lock;
        if (!reset && (!lock || lock.verify || ref == null || !this.window.current(m))) return;
        const offsetNew = reset ? null : m.parseCalibrationOffsetDb(ref - lock.digital);
        if (!reset && offsetNew == null) return;
        this.pending = true;
        try {
            let applied;
            if (reset) applied = m.resetCalibrationOffsetDb();
            else applied = m.saveCalibrationOffsetDb(offsetNew, lock);
            applied = await applied;
            if (applied === false) return;
            this.alignment = reset ? null : Object.freeze({defaultDb:lock.defaultDb, digital:lock.digital,
                displayed:lock.displayed, ref, offsetNew});
            this.validation = null;
            this.clear();
            this.modal.classList.add('hidden');
            m.renderSessionStatistics();
            if (m.memoryAlignment !== undefined) m.showNotice(this.copy.memory);
            else if (!reset && !m.calibrationInput()) m.showNotice(this.copy.unknown);
        } finally {
            this.pending = false;
            this.tick(m.measurementQuality());
        }
    }
}
