// Local Chrome and Playwright Core. Set SHOTS to a directory outside the site.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
    const browser = await chromium.launch({channel:'chrome'});
    const base = 'http://127.0.0.1:8795/';
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()); });
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.fulfill({status:204}));
        for (const url of ['microphone-test/','js/signal-ui.js?v=5d1','js/reference-alignment.js?v=5d1','js/sound-meter.js?v=5d1','css/style.css','css/meter-ui.css?v=5d1','docs/phase-5/PRD.md','tests/signal-browser.cjs']) {
            const response = await page.request.get(base + url);
            assert.equal(response.status(), /^(docs|tests)/.test(url) ? 404 : 200, url);
        }
        const shot = async name => {
            if (process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')});
        };
        const show = async state => {
            await page.evaluate(state => {
                const m = SoundMeter;
                let time = 0;
                m.nowMs = () => time;
                const ui = m.signalUI;
                if (state==='J1-control') m.signalUI={showAssessment:true,render(){},updateExposure(){}};
                m.isRunning = true;
                m.beginNewStatisticalSession({measuring:true});
                m.syncTransportUi();
                const dt = state==='L' || state.startsWith('J1') ? .04 : .1;
                m.getFrameDurationSec = () => dt;
                function feed(db, count, clipped=false) {
                    const power = 10 ** ((db - m.sessionCalibrationOffsetDb) / 10);
                    m.analyzeFrame = () => ({ valid:true, displayDb:db, dbBeforeClamp:db,
                        unsmoothedDbA:db, rawDbFs:db-m.sessionCalibrationOffsetDb, weightedPower:power, unweightedPower:power, clipped });
                    for(let i=0;i<count;i++){time+=dt*1000; m.processAudioFrame();}
                }
                window.feedReference = feed;
                window.waitReference = ms => { time += ms; };
                if (state==='L') feed(57,150);
                // Synthetic timelines using the reported proportions, not recordings.
                if (state.startsWith('J1')) {
                    const db = state==='J1-high' ? 96 : 50.7;
                    feed(db-1,1);
                    feed(db+.5,1);
                    for(let i=0;i<4;i++){
                        feed(db,300);
                        time+=43.7;
                    }
                    feed(db,302);
                    time+=41.1;
                    m.renderSessionStatistics();
                }
                if (state==='J2') feed(-47.27,600);
                if (state==='J3') { feed(48,406); feed(-10,490); }
                if (state==='J4') feed(51.2,644);
                if (state==='collecting') feed(48,10);
                if (state==='highBurst') { feed(-10,50); feed(96,1); }
                if (state==='high') { feed(-10,50); feed(96,50); }
                if (state==='stable') feed(48.2,100);
                if (state==='limited') {
                    for(let i=0;i<25;i++){feed(48,1);feed(-5,1);}
                }
                if (state==='candidate') {
                    for(let i=0;i<4;i++){feed(-10,8);feed(48,4);}
                    assertCandidate();
                }
                function assertCandidate(){
                    if(!m.measurementQuality().filteringCandidate) throw Error('missing candidate');
                }
                if (state==='unavailable' || state==='recovered') feed(-10,50);
                if (state==='recovered') feed(48,50);
                if (state==='overload') feed(105,50,true);
                m.signalUI=ui;
                m.syncControlButtons();
                document.querySelector('#qualityNotice').scrollIntoView({block:'center',behavior:'instant'});
            },state);
        };
        for (const lang of ['',...'ar cn de el es fr hu id it ja ko pt ru sv tr'.split(' ')]) {
            await page.goto(base+(lang?lang+'/':''),{waitUntil:'domcontentloaded'});
            assert.deepEqual(errors,[]);
            for (const width of [360,390,768,820,1024,1280,1440]) {
                await page.setViewportSize({width,height:width>500?1000:900});
                const mobile = page.locator('#mobile-menu-btn');
                assert.equal(await mobile.isVisible(), width < 1280,lang+width);
                assert.equal(await page.locator('.meter-desktop-nav').isVisible(),width >= 1280);
                if (width < 1280) {
                    await mobile.click();
                    await page.locator('#mobile-menu').waitFor();
                    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),lang+width+' menu');
                    await mobile.click();
                    await page.locator('#mobile-menu').waitFor({state:'hidden'});
                }
                if (!lang && width===768) {
                    await page.evaluate(()=>window.scrollTo(0,0));
                    await shot('en-768-navigation');
                }
                for (const state of ['stable','limited','unavailable','candidate','overload','recovered']) {
                    await show(state);
                    assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),state==='candidate'?'limited':state);
                    assert.ok(await page.evaluate(()=> {
                        const row = document.getElementById('qualityNotice').parentElement;
                        const box = row.getBoundingClientRect();
                        return row.scrollWidth<=row.clientWidth && box.left>=0 && box.right<=innerWidth &&
                            document.documentElement.scrollWidth<=innerWidth;
                    }),lang+width+state);
                    assert.ok(await page.evaluate(()=>
                        ['resetBtn','downloadBtn','startBtn'].every(id=>document.getElementById(id).offsetWidth>0)),lang+width+state);
                    assert.equal(await page.locator('#exposureWarning').isVisible(),state==='stable',lang+width+state);
                    if (state==='candidate') {
                        await page.locator('#signalHelp').focus();
                        await page.keyboard.press('Enter');
                        await page.locator('#signalGuide').waitFor();
                        assert.ok(await page.evaluate(()=>signalGuide.scrollWidth<=signalGuide.clientWidth));
                    }
                    if ((!lang && [360,1440].includes(width)) || (['cn','ar'].includes(lang) && width===390)) {
                        await shot((lang||'en')+'-'+width+'-'+state);
                    }
                    if (state==='candidate') {
                        await page.keyboard.press('Escape');
                        await page.locator('#signalGuide').waitFor({state:'detached'});
                        assert.equal(await page.evaluate(()=>document.activeElement.id),'signalHelp');
                    }
                }
            }
            await show('J1-control');
            const summary = () => page.evaluate(()=>{
                const m = SoundMeter;
                const q = m.measurementQuality();
                return [m.minValue,m.maxValue,m.getSessionLeqDb(),avgValue.textContent,q.exportable,q.canAlign,q.partial,q.gaps];
            });
            const baseline = await summary();
            await show('J1');
            const result = await summary();
            assert.deepEqual(result,baseline);
            assert.ok(await page.evaluate(()=>{
                const q=SoundMeter.measurementQuality();
                return Math.abs(q.total.displayCoverage-.9964)<.00005 &&
                    Math.abs(q.gapSec-.1748)<1e-6 && Math.abs(q.total.missingSec-.2159)<1e-6;
            }));
            assert.deepEqual(result.slice(3),['50.7',true,true,true,4]);
            assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),'stable');
            assert.ok(await page.locator('#openCalibrationBtn').isVisible());
            assert.ok(await page.locator('#signalHelp').isHidden());
            assert.ok(await page.locator('#signalRestart').isHidden());
            if (!lang) await shot('J1');
            assert.ok(await page.evaluate(()=>{
                const m=SoundMeter;
                const before=m.calibrationSource;
                m.calibrationSource='user-aligned';
                m.renderSessionStatistics();
                const aligned=qualityNotice.textContent.includes(m.translations.calibrationCustom);
                m.calibrationSource=before;
                m.renderSessionStatistics();
                return aligned;
            }));
            await page.evaluate(()=>{SoundMeter.stopMeter();SoundMeter.fillReportFromSnapshot(SoundMeter.frozenSnapshot);});
            assert.deepEqual(await summary(),result);
            assert.ok(await page.locator('#exposureWarning').isHidden());
            assert.ok(await page.evaluate(()=>reportIntegrity.textContent===SoundMeter.translations.reportIncomplete));
            await show('J1-high');
            assert.ok(await page.locator('#exposureWarning').isVisible());
            assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),'stable');
            await show('J2');
            assert.ok(await page.evaluate(()=>SoundMeter.getSessionLeqDb()<0 && avgValue.textContent==='--' && !SoundMeter.measurementQuality().exportable));
            await page.click('#signalHelp');
            assert.doesNotMatch(await page.locator('#signalGuide').innerText(),/Windows 11/);
            await page.keyboard.press('Escape');
            await show('J3');
            assert.ok(await page.evaluate(()=>{
                const q=SoundMeter.measurementQuality();
                return !q.filteringCandidate && !q.hadFilteringCandidate && !q.exportable &&
                    Math.abs(q.total.displayCoverage-.4529)<.001;
            }));
            await page.click('#signalHelp');
            assert.match(await page.locator('#signalGuide').innerText(),/Windows 11/);
            assert.ok(await page.evaluate(()=>signalGuide.innerText.includes(SoundMeter.translations.signalUI.filter)));
            if (!lang || lang==='cn' || lang==='ar') await shot('J3-'+(lang||'en'));
            await page.keyboard.press('Escape');
            await show('J4');
            assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),'stable');
            assert.equal(await page.locator('#avgValue').textContent(),'51.2');
            await show('collecting');
            assert.equal(await page.locator('#exposureWarning').isVisible(),false);
            await show('highBurst');
            assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),'unavailable');
            assert.ok(await page.locator('#exposureWarning').isVisible());
            await show('high');
            assert.ok(await page.locator('#exposureWarning').isVisible());
            assert.ok(await page.evaluate(()=>exposureWarning.innerText.includes(SoundMeter.translations.signalUI.current)));
            await show('recovered');
            await page.evaluate(()=>SoundMeter.stopMeter());
            assert.equal(await page.locator('#exposureWarning').isVisible(),false);
            assert.equal(await page.locator('#avgValue').textContent(),'--');
            assert.equal(await page.locator('#downloadBtn').isDisabled(),true);
            if (!lang) await shot('en-1440-stopped');
            await show('stable');
            assert.ok(await page.locator('#exposureWarning').isVisible());
            await page.click('#openCalibrationBtn');
            await page.locator('#calibrationModal').waitFor();
            assert.equal(await page.evaluate(()=>document.activeElement.id),'calibrationCloseBtn');
            await page.keyboard.press('Shift+Tab');
            assert.ok(await page.evaluate(()=>calibrationModal.contains(document.activeElement) && document.activeElement!==calibrationCloseBtn));
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(()=>document.activeElement.id),'calibrationCloseBtn');
            await page.keyboard.press('Escape');
            await page.locator('#calibrationModal').waitFor({state:'hidden'});
            assert.equal(await page.evaluate(()=>document.activeElement.id),'openCalibrationBtn');
            await page.click('#openCalibrationBtn');
            await page.click('#referenceCheck');
            assert.ok(await page.isVisible('#referenceDevice'));
            await page.click('#referenceCheck');
            await page.click('#referenceStart');
            assert.ok(await page.evaluate(()=>calibrationMsg.textContent===SoundMeter.referenceUI.copy.keep));
            await page.evaluate(()=>{
                Object.defineProperty(document,'hidden',{configurable:true,value:true});
                document.dispatchEvent(new Event('visibilitychange'));
                delete document.hidden;
            });
            assert.ok(await page.evaluate(()=>calibrationMsg.textContent===SoundMeter.referenceUI.copy.failures.background_interruption));
            await page.click('#referenceStart');
            if (!lang) {
                await page.evaluate(()=>{ feedReference(50,150); feedReference(58,150); });
                assert.equal(await page.isVisible('#calibrationReferenceDb'),false);
                assert.ok(await page.textContent('#calibrationMsg'));
                assert.match(await page.evaluate(()=>{
                    const m = SoundMeter;
                    m.diag = m.createDiagState();
                    const text = m.buildDiagnosticsText();
                    m.diag = null;
                    return text;
                }),/unstable_level/);
                await page.click('#referenceStart');
                await page.evaluate(()=>feedReference(50,20));
                await page.keyboard.press('Escape');
                assert.ok(await page.evaluate(()=>!SoundMeter.referenceUI.sample));
                await page.click('#openCalibrationBtn');
                await page.click('#referenceStart');
            }
            await page.evaluate(()=>feedReference(66.26,300));
            for (const raw of ['','19','no','131']) {
                await page.fill('#calibrationReferenceDb',raw);
                assert.equal(await page.isEnabled('#calibrationSaveBtn'),false);
            }
            await page.fill('#calibrationReferenceDb',lang==='ar'?'٦٤٫٦':'64,6');
            assert.equal(await page.isEnabled('#calibrationSaveBtn'),true,lang);
            const preview = await page.textContent('#calibrationMsg');
            assert.match(preview,/66.26.*64.60/);
            await page.evaluate(()=>feedReference(70,30));
            assert.equal(await page.textContent('#calibrationMsg'),preview);
            for (const width of [360,390,768,1024,1440]) {
                await page.setViewportSize({width,height:840});
                assert.ok(await page.evaluate(()=>calibrationModal.scrollWidth<=calibrationModal.clientWidth), lang+width);
                if ((!lang && width===1440) || (['cn','ar','de'].includes(lang) && width===390))
                    await shot((lang||'en')+'-reference');
            }
            await page.click('#calibrationSaveBtn');
            await page.click('#soundmeterConfirmCancel');
            assert.equal(await page.textContent('#calibrationMsg'),preview);
            await page.click('#calibrationSaveBtn');
            await page.click('#soundmeterConfirmOk');
            await page.waitForSelector('#calibrationModal',{state:'hidden'});
            assert.ok(await page.evaluate(()=>Math.abs(SoundMeter.sessionCalibrationOffsetDb-118.34)<1e-6 && !SoundMeter.validTimeSec));
            await page.evaluate(()=>feedReference(74.6,60));
            await page.click('#resetBtn');
            await page.click('#soundmeterConfirmOk');
            await page.evaluate(()=>feedReference(74.6,60));
            assert.ok(await page.evaluate(()=>SoundMeter.temporaryAlignment && Math.abs(SoundMeter.sessionCalibrationOffsetDb-118.34)<1e-6));
            await page.click('#openCalibrationBtn');
            await page.click('#referenceVerify');
            await page.evaluate(()=>feedReference(74.6,300));
            await page.fill('#calibrationReferenceDb','70');
            assert.match(await page.textContent('#calibrationMsg'),/4.60/);
            assert.equal(await page.isVisible('#calibrationSaveBtn'),false);
            assert.ok(await page.evaluate(()=>Math.abs(SoundMeter.referenceUI.validation.defaultDb-76.26)<1e-6 &&
                Math.abs(SoundMeter.calibrationOffsetDb-118.34)<1e-6));
            assert.ok((await page.textContent('#calibrationMsg')).includes(await page.evaluate(()=>SoundMeter.referenceUI.copy.complete)));
            if (!lang) await shot('en-verify');
            await page.click('#referenceDone');
            assert.equal(await page.isVisible('#calibrationModal'),false);
            assert.ok(await page.evaluate(()=>Math.abs(SoundMeter.calibrationOffsetDb-118.34)<1e-6));
            await page.click('#openCalibrationBtn');
            await page.click('#calibrationResetBtn');
            await page.click('#soundmeterConfirmOk');
            await page.waitForSelector('#calibrationModal',{state:'hidden'});
            assert.equal(await page.evaluate(()=>SoundMeter.sessionCalibrationOffsetDb),120);
            console.log(lang||'en','OK');
        }
        // Synthetic L2 and L4-B, with a known input and a real quality ledger.
        await page.goto(base);
        await page.evaluate(()=>{SoundMeter.calibrationInput=()=> 'synthetic-input';});
        await show('L');
        await page.click('#openCalibrationBtn');
        await page.click('#referenceStart');
        await page.evaluate(()=>{
            feedReference(67.00437617236,400);
            waitReference(44);
            feedReference(67.00437617236,349);
        });
        assert.equal(await page.evaluate(()=>SoundMeter.referenceUI.lock?.gaps),1);
        await page.fill('#calibrationReferenceDb','65.9');
        const locked = await page.textContent('#calibrationMsg');
        assert.match(locked,/67.00.*65.90/);
        await page.evaluate(()=>{ waitReference(76); feedReference(-5,100); });
        assert.equal(await page.textContent('#calibrationMsg'),locked);
        assert.equal(await page.evaluate(()=>SoundMeter.measurementQuality().canAlign),false);
        await page.click('#calibrationSaveBtn');
        await page.click('#soundmeterConfirmOk');
        await page.waitForSelector('#calibrationModal',{state:'hidden'});
        await page.evaluate(()=>feedReference(69.43,150));
        assert.match(await page.textContent('#qualityNotice'),/Reference aligned/);
        assert.doesNotMatch(await page.textContent('#qualityNotice'),/118/);
        await page.click('#openCalibrationBtn');
        assert.match(await page.textContent('#referenceStatus'),/-1.1/);
        await page.click('#referenceVerify');
        await page.evaluate(()=>{ feedReference(69.43,750); waitReference(64); feedReference(45,1); });
        await page.fill('#calibrationReferenceDb','71.2');
        assert.match(await page.textContent('#calibrationMsg'),/69.43 − 71.20 = -1.77 dB/);
        await shot('L4-verify');
        await page.keyboard.press('Escape');
        await page.evaluate(()=>{feedReference(69.43,150);SoundMeter.stopMeter();});
        const frozen = await page.evaluate(()=>JSON.stringify(SoundMeter.frozenSnapshot));
        assert.ok(Math.abs(JSON.parse(frozen).calibrationOffsetDb-118.89562382764)<1e-7);
        await page.click('#openCalibrationBtn');
        await page.click('#calibrationResetBtn');
        await page.click('#soundmeterConfirmOk');
        await page.waitForSelector('#calibrationModal',{state:'hidden'});
        assert.equal(await page.evaluate(()=>JSON.stringify(SoundMeter.frozenSnapshot)),frozen);
        assert.equal(await page.evaluate(()=>SoundMeter.loadCalibrationOffsetDb()),120);
        assert.match(await page.textContent('#qualityNotice'),/Previous measurement · Reference aligned/);
        await shot('L6-reset');
        await page.evaluate(()=>{ SoundMeter.sessionCalibrationOffsetDb = SoundMeter.calibrationOffsetDb; });
        await show('stable');
        assert.match(await page.textContent('#qualityNotice'),/Signal stable · Default estimate/);
        await page.goto(base);
        await show('limited');
        const before = await page.evaluate(()=>SoundMeter.validTimeSec);
        await page.click('#signalCheck');
        assert.equal(await page.evaluate(()=>SoundMeter.validTimeSec),before);
        await show('recovered');
        const previous = await page.evaluate(()=>SoundMeter.validTimeSec);
        await page.click('#resetBtn');
        await page.click('#soundmeterConfirmCancel');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'resetBtn');
        await page.click('#signalRestart');
        await page.click('#soundmeterConfirmCancel');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'signalRestart');
        assert.equal(await page.evaluate(()=>SoundMeter.validTimeSec),previous);
        await page.click('#signalRestart');
        await page.evaluate(()=>{ document.querySelector('#signalRestart').hidden = true; });
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'resetBtn');
        await show('recovered');
        await page.click('#signalRestart');
        await page.click('#soundmeterConfirmOk');
        assert.equal(await page.evaluate(()=>SoundMeter.validTimeSec),0);
        await page.evaluate(()=>SoundMeter.signalUI.failure(SoundMeter.describeMicError({name:'NotAllowedError'})));
        assert.equal(await page.locator('#qualityNotice').getAttribute('data-state'),'device');
        assert.equal(await page.locator('#exposureWarning').isVisible(),false);
        await shot('permission');
        await page.evaluate(()=>SoundMeter.signalUI.failure(SoundMeter.translations.errorTrackEnded));
        await shot('disconnect');
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
