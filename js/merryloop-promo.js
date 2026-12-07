/**
 * Seasonal MerryLoop promo (remove after 2026-12-26).
 * Banner starts hidden; shown only before end date.
 */
(function () {
    var IMPRESSION_KEY = 'rsm_merryloop_promo_impression_xmas2026';
    // Hide from Dec 26, 2026 00:00 local time
    var END_MS = new Date(2026, 11, 26).getTime();

    var banner = document.getElementById('merryloop-promo');
    if (!banner) return;

    function track(eventName, params) {
        if (typeof gtag !== 'function') return;
        try {
            gtag('event', eventName, params || {});
        } catch (e) {
            // ignore analytics failures
        }
    }

    function placementMeta() {
        return {
            event_category: 'promo',
            campaign: 'christmas2026',
            placement: banner.getAttribute('data-placement') || 'unknown',
            locale: banner.getAttribute('data-locale') || 'unknown'
        };
    }

    if (Date.now() >= END_MS) {
        banner.remove();
        return;
    }

    banner.classList.remove('hidden');

    try {
        if (!sessionStorage.getItem(IMPRESSION_KEY)) {
            sessionStorage.setItem(IMPRESSION_KEY, '1');
            track('promo_impression', placementMeta());
        }
    } catch (e) {
        track('promo_impression', placementMeta());
    }

    banner.querySelectorAll('[data-merryloop-cta]').forEach(function (cta) {
        cta.addEventListener('click', function () {
            track('promo_click', placementMeta());
        });
    });
})();
