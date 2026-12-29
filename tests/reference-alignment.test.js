'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup(storage = new Map()) {
    const localStorage = {
        getItem:key => storage.get(key) ?? null,
        setItem:(key, value) => storage.set(key, String(value)),
        removeItem:key => storage.delete(key)
    };
    const {m, ReferenceWindow, referenceNumber} = vm.runInNewContext(
        ['sound-meter','reference-alignment'].map(name => fs.readFileSync('js/'+name+'.js','utf8')).join('\n') +
        '\n({m:SoundMeter, ReferenceWindow, referenceNumber})',
        {localStorage, window:{location:{hostname:'test',search:''}}, URLSearchParams, console});
    let input = 'test-input-a';
    m.mediaStream = {getAudioTracks:()=>[{getSettings:()=>({deviceId:input})}]};
    m.isRunning = true;
    m.warmupActive = false;
    m.nowMs = () => 0;
    const q = {canAlign:true, gaps:0};
    const sample = new ReferenceWindow(m,q,false);
    return {m, q, sample, referenceNumber, storage, localStorage, switchTo:id=>{input=id;}};
}

test('H1 arithmetic uses a locked, independent digital Leq and is idempotent', () => {
    for (const offset of [110,118.34,100]) {
        const {m,q,sample} = setup();
        m.sessionCalibrationOffsetDb = sample.offset = offset;
        m.sessionSumAPowerTime = 999;
        for (let i=0;i<704;i++) sample.add(10 ** ((56.26-110)/10),2048/48000);
        m.nowMs = () => 30000;
        const lock = sample.read(m,q);
        assert.ok(Object.isFrozen(lock));
        assert.ok(Math.abs(lock.defaultDb-66.26)<1e-8);
        assert.ok(Math.abs(64.6-lock.digital-118.34)<1e-8);
        assert.ok(Math.abs(offset+64.6-lock.displayed-118.34)<1e-8);
        assert.ok(Math.abs(lock.duration-30)<1e-8);
        assert.equal(m.sessionSumAPowerTime,999);
    }
});

test('input and offset ranges reject rather than clamp', () => {
    const {m,referenceNumber} = setup();
    assert.equal(referenceNumber('٦٤٫٦'),64.6);
    for (const bad of ['',null,undefined,NaN,Infinity,'2e1','64.5 dB','20.4.3','19.99','130.01'])
        assert.equal(referenceNumber(bad),null);
    for (const valid of ['20','64,6','130']) assert.equal(referenceNumber(valid),Number(valid.replace(',','.')));
    for (const bad of [59.999,200.001]) assert.equal(m.parseCalibrationOffsetDb(bad),null);
    for (const valid of [60,200]) assert.equal(m.parseCalibrationOffsetDb(valid),valid);
});

test('30 s simultaneous window rejects insufficient coverage, changing levels or unusable energy', () => {
    for (const [duration,step,ok] of [[28.49,0,false],[28.5,0,true],[30,3,true],[30,3.01,false],[30,NaN,false]]) {
        const {m,q,sample} = setup();
        sample.add(1e-6,15);
        sample.add(1e-6*10**(step/10),duration-15);
        m.nowMs = () => 30000;
        assert.equal(!sample.read(m,q).error,ok);
    }
});

test('capture gates and identity changes invalidate a pending sample', () => {
    for (const change of [{canAlign:false},{gaps:1},{overload:true},{interruption:'background_gap'}]) {
        const {m,q,sample} = setup();
        assert.equal(sample.read(m,q),null);
        assert.ok(sample.read(m,{...q,...change}).error);
    }
    for (const change of [{isRunning:false},{sessionId:888},{roundId:888},{warmupActive:true},{sessionCalibrationOffsetDb:121}]) {
        const {m,q,sample} = setup();
        assert.ok(sample.read(Object.assign(m,change),q).error);
    }
    const {m,q,sample,switchTo} = setup();
    switchTo('test-input-b');
    assert.ok(sample.read(m,q).error);
});

test('reload, input switch and return keep v3 settings intact until explicit reset', () => {
    const {m,storage} = setup();
    m.isRunning = false;
    m.applySavedCalibration(118.34);
    const before = [...storage];
    const next = setup(storage);
    assert.equal(next.m.loadCalibrationOffsetDb(),118.34);
    for (const id of ['test-input-b','default','']) {
        next.switchTo(id);
        assert.equal(next.m.loadCalibrationOffsetDb(),120);
        assert.ok(next.m.calibrationNeedsRealign);
        assert.deepEqual([...storage],before);
    }
    next.switchTo('test-input-a');
    assert.equal(next.m.loadCalibrationOffsetDb(),118.34);
    next.m.isRunning = false;
    next.m.showToast = ()=>{};
    next.m.applyResetCalibration();
    assert.equal(storage.has(m.calibrationInputKey),false);
    assert.equal(next.m.loadCalibrationOffsetDb(),120);
});

test('unknown input cannot silently transfer to another capture', () => {
    const {m,storage,switchTo} = setup();
    switchTo('default');
    m.isRunning = false;
    m.applySavedCalibration(115);
    const next = setup(storage);
    next.switchTo('default');
    assert.equal(next.m.loadCalibrationOffsetDb(),120);
    assert.equal(storage.size,0);
    assert.equal(next.m.calibrationSource,'default');
});

test('unbound legacy settings remain unmodified across a known input switch', () => {
    for (const version of ['2','3']) {
        const {m,storage,switchTo} = setup();
        storage.set(m.calibrationStorageKey,'105');
        storage.set(m.calibrationVersionKey,version);
        assert.equal(m.loadCalibrationOffsetDb(),105);
        switchTo('test-input-b');
        assert.equal(m.loadCalibrationOffsetDb(),120);
        assert.equal(storage.size,2);
        assert.equal(storage.get(m.calibrationVersionKey),version);
    }
});

test('denied or partial writes retain the old record and use the new setting in memory', () => {
    const {m,storage,localStorage,switchTo} = setup();
    m.isRunning = false;
    m.applySavedCalibration(106);
    const before = [...storage];
    const write = localStorage.setItem;
    localStorage.setItem = (k,v)=>{ if (k===m.calibrationStorageKey) throw Error('quota'); write(k,v); };
    m.applySavedCalibration(122);
    assert.deepEqual([...storage],before);
    assert.equal(m.loadCalibrationOffsetDb(),122);
    switchTo('test-input-b');
    assert.equal(m.loadCalibrationOffsetDb(),120);
    localStorage.getItem = ()=>{throw Error('denied');};
    m.showToast = ()=>{};
    m.applyResetCalibration();
    assert.equal(m.loadCalibrationOffsetDb(),120);
});

test('device switch during asynchronous save confirmation cannot commit', async () => {
    const {m,switchTo,storage} = setup();
    m.measurementQuality = ()=>({canAlign:true});
    m.confirmCalibrationRoundRestart = ()=>Promise.resolve(true);
    const pending = m.saveCalibrationOffsetDb(117);
    switchTo('test-input-b');
    assert.equal(await pending,false);
    assert.equal(storage.size,0);
});

test('callbacks crossing both boundaries only contribute overlapping time', () => {
    const {m,q,sample} = setup();
    sample.add(1e-6,.1,50);
    sample.add(1e-6,29.9,29950);
    sample.add(1e-6,.1,30050);
    m.nowMs = () => 30050;
    assert.ok(Math.abs(sample.read(m,q).duration - 30)<1e-7);
});

test('restoring defaults after Stop never changes frozen alignment or average', () => {
    const {m} = setup();
    m.isRunning = false;
    m.applySavedCalibration(117.5);
    m.frozenSnapshot = Object.freeze({calibrationOffsetDb:117.5, leqDb:65.1});
    m.showToast = ()=>{};
    m.applyResetCalibration();
    assert.equal(m.sessionCalibrationOffsetDb,117.5);
    assert.equal(m.frozenSnapshot.calibrationOffsetDb,117.5);
    assert.equal(m.frozenSnapshot.leqDb,65.1);
    assert.equal(m.loadCalibrationOffsetDb(),120);
});

for (const [gaps,accepted] of [
    [[.044],true], [[.1,.1,.1,.1,.1],true], [[.101],false], [[.1,.1,.1,.1,.1,.001],false]
]) test('window gap budget '+gaps.join('+'),()=>{
    const {m,q,sample} = setup();
    let result;
    for (const gap of gaps) {
        q.gaps++;
        q.gapSec = (q.gapSec || 0) + gap;
        q.canAlign = false;
        result = sample.read(m,q);
        if (result) break;
    }
    if (!accepted) return assert.equal(result.error,'excessive_gap');
    sample.add(1e-6,30-q.gapSec);
    m.nowMs = ()=>30000;
    const lock = sample.read(m,q);
    assert.equal(lock.gaps,gaps.length);
    assert.ok(lock.digitalCoverage<1 && lock.displayCoverage>=.95);
    assert.ok(Math.abs(lock.digital+60)<1e-7);
});

test('historical gaps are excluded, actual invalid and out-of-range blocks fail',()=>{
    for (const kind of ['below','above','invalid','valid']) {
        const {m,q,sample} = setup();
        Object.assign(q,{gaps:20,gapSec:1.251,canAlign:true});
        const w = new sample.constructor(m,q,false);
        q.total = {[kind]:1};
        w.add(1e-6,30);
        m.nowMs = ()=>30000;
        const result = w.read(m,q);
        if (kind==='valid') assert.equal(result.gapSec,0);
        else assert.equal(result.error,kind==='invalid'?'invalid_audio':'out_of_range');
    }
});

test('unknown aliases preserve every known input storage key across Reset and release',()=>{
    for (const id of ['','default','communications']) {
        const {m,storage,switchTo} = setup();
        m.isRunning = false;
        m.applySavedCalibration(118.34);
        const before = [...storage];
        switchTo(id);
        m.isRunning = true;
        m.beginNewStatisticalSession = ()=>{};
        m.restartRoundKeepingCapture = ()=>{m.sessionCalibrationOffsetDb=m.calibrationOffsetDb;};
        m.applySavedCalibration(115);
        m.showToast = ()=>{};
        assert.ok(m.resetMeasurement());
        assert.equal(m.calibrationOffsetDb,115);
        assert.equal(m.sessionCalibrationOffsetDb,115);
        assert.deepEqual([...storage],before);
        m.mediaStream=null;
        m.releaseCaptureResources();
        assert.equal(m.calibrationOffsetDb,120);
        assert.deepEqual([...storage],before);
        assert.equal(setup(storage).m.loadCalibrationOffsetDb(),118.34);
    }
});

test('locked save rechecks identity across confirmation without requiring live canAlign',async()=>{
    for (const key of ['none','roundId','sessionId','isRunning','calibrationOffsetDb','captureInterrupt','input']) {
        const {m,sample,q,switchTo} = setup();
        sample.add(10**(-53/10),30);
        m.nowMs = ()=>30000;
        const lock=sample.read(m,q);
        m.referenceUI={lock,candidate:()=>118.9};
        m.measurementQuality=()=>({canAlign:false});
        m.confirmCalibrationRoundRestart=()=>Promise.resolve(true);
        m.applySavedCalibration=()=>true;
        const pending=m.saveCalibrationOffsetDb(118.9,lock);
        if (key==='input') switchTo('test-input-b');
        else if (key!=='none') m[key]=key==='isRunning'?false:999;
        assert.equal(await pending,key==='none',key);
    }
});

test('120 default retains absolute reference settings and restores 120 only on explicit reset',()=>{
    for(const value of [118.8956,121.056]) {
        const {m,storage}=setup();
        assert.equal(m.loadCalibrationOffsetDb(),120);
        storage.set(m.calibrationStorageKey,String(value));
        storage.set(m.calibrationVersionKey,'3');
        m.calibrationOffsetDb=m.sessionCalibrationOffsetDb=m.loadCalibrationOffsetDb();
        m.beginNewStatisticalSession=()=>{};
        m.showToast=()=>{};
        m.resetMeasurement();
        assert.equal(m.sessionCalibrationOffsetDb,value);
        m.isRunning=false;
        m.applyResetCalibration();
        assert.equal(m.loadCalibrationOffsetDb(),120);
    }
});

test('unchanged power gives a constant 10 dB shift, including the older device overestimate risk',()=>{
    const {m}=setup();
    m.validTimeSec=1;
    const readings=offset=>[-75,-25].map(db=>{
        m.sessionCalibrationOffsetDb=offset;
        m.sessionSumAPowerTime=10**(db/10);
        return m.getSessionLeqDb();
    });
    assert.deepEqual(readings(110),[35,85]);
    assert.deepEqual(readings(m.getDefaultCalibrationOffsetDb()),[45,95]);
});
