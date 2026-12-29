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
        for (const url of ['microphone-test/','js/signal-ui.js?v=5b2','js/sound-meter.js?v=5b2','css/style.css','css/meter-ui.css?v=5b2','docs/phase-5/PRD.md','tests/signal-browser.cjs']) {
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
                m.isRunning = true;
                m.beginNewStatisticalSession({measuring:true});
                m.syncTransportUi();
                m.getFrameDurationSec = () => .1;
                function feed(db, count, clipped=false) {
                    const power = 10 ** ((db - 110) / 10);
                    m.analyzeFrame = () => ({ valid:true, displayDb:db, dbBeforeClamp:db,
                        unsmoothedDbA:db, rawDbFs:db-110, weightedPower:power, unweightedPower:power, clipped });
                    for(let i=0;i<count;i++){time+=100; m.processAudioFrame();}
                }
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
            console.log(lang||'en','OK');
        }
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
