// Optional reference workflow. These gates apply only to the simultaneous
// comparison, never to the meter's DSP, quality engine or report eligibility.
const REFERENCE = Object.freeze({ seconds:30, coverage:0.95, spread:3, target:3 });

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
        this.gaps = q.gaps;
        this.verify = verify;
        this.energy = this.duration = this.bucket = this.time = 0;
        this.levels = [];
    }

    current(m) {
        return m.isRunning && !m.warmupActive && m.sessionId === this.session &&
            m.roundId === this.round && m.sessionCalibrationOffsetDb === this.offset &&
            m.calibrationInput() === this.input;
    }

    // Integrate the same unsmoothed digital A-power, independently of any
    // prior loud blocks. Split callbacks at each one-second boundary.
    add(power, dt, endMs) {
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
        if (!this.current(m) || !q.canAlign || q.gaps !== this.gaps || q.interruption || q.overload)
            return {error:true};
        if (elapsed < REFERENCE.seconds) return null;
        const coverage = this.duration / Math.max(REFERENCE.seconds, elapsed);
        const digital = m.digitalLevelFromEnergy(this.energy, this.duration);
        const levels = this.levels.slice();
        if (this.time >= .5) levels.push(10 * Math.log10(this.bucket / this.time));
        if (!Number.isFinite(coverage) || coverage < REFERENCE.coverage ||
            !Number.isFinite(digital) || Math.max(...levels) - Math.min(...levels) > REFERENCE.spread + 1e-8)
            return {error:true};
        return Object.freeze({ digital, coverage, duration:this.duration, displayed:digital + this.offset,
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
            if (this.sample && document.hidden) this.clear(copy.retry);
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

    clear(message = '') {
        this.window = this.sample = this.lock = null;
        this.input.value = '';
        this.entry.hidden = this.save.hidden = true;
        this.progress.textContent = '';
        this.message.textContent = message;
    }

    begin(verify) {
        const q = this.m.measurementQuality();
        if (!this.m.isRunning || !q.canAlign) return;
        this.clear();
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
        write(this.status, status + (note ? ' · ' + note : ''));
        if (this.verify.hidden === aligned) this.verify.hidden = !aligned;
        if (this.start.disabled === ready) this.start.disabled = this.verify.disabled = !ready;
        if (this.window && !this.window.current(m)) this.clear(this.copy.retry);
        if (this.sample) {
            const result = this.sample.read(m, q);
            if (result?.error) this.clear(this.copy.retry);
            else if (!result) {
                write(this.progress, (this.sample.verify ? this.copy.verify : this.copy.start) +
                    ' · ' + Math.floor(this.sample.duration) + ' / 30 s');
                return;
            } else {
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
            if (m.isRunning && !ready && (q.everDegraded || q.hadFilteringCandidate || q.reason === 'interruption')) {
                write(this.message, m.qualityMessage(q) + ' · ' + m.translations.signalUI.restart);
            } else if (!ready && !this.message.textContent) write(this.message, this.copy.wait);
            if (ready && this.message.textContent === this.copy.wait) write(this.message, '');
            return;
        }
        const ref = referenceNumber(this.input.value);
        const offset = ref == null ? null : m.parseCalibrationOffsetDb(ref - this.lock.digital);
        const blocked = !ready || offset == null || this.lock.verify;
        if (this.save.disabled !== blocked) this.save.disabled = blocked;
        let text = '';
        if (!ready) text = this.copy.retry;
        else if (ref == null) text = this.input.value ? this.copy.range : '';
        else if (this.lock.verify) {
            const diff = this.lock.displayed - ref;
            text = '\u2066' + this.lock.displayed.toFixed(2) + ' − ' + ref.toFixed(2) + ' = ' + (diff > 0 ? '+' : '') + diff.toFixed(2) + ' dB\u2069 · ' + this.copy.scope;
            if (Math.abs(diff) > REFERENCE.target) text += ' ' + this.copy.retry;
            if (this.validation?.ref !== ref || this.validation?.digital !== this.lock.digital)
                this.validation = Object.freeze({...this.lock, ref, diff});
        } else if (offset == null) text = this.copy.msgOffsetOutOfRange;
        else text = '\u2066' + this.lock.displayed.toFixed(2) + ' → ' + ref.toFixed(2) +
            ' dB · Δ ' + (ref - this.lock.displayed).toFixed(2) + ' dB\u2069';
        write(this.message, text);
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
            else applied = m.saveCalibrationOffsetDb(offsetNew);
            applied = await applied;
            if (applied === false) return;
            this.alignment = reset ? null : Object.freeze({...lock, ref, offsetNew});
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
