// ==UserScript==
// @name         New Arrivals Changes
// @namespace    com.cartercarling.pinc-check-in-notification
// @version      1.0.2
// @description  Quality-of-life fixes for the PINC Solutions shipments page (check-in notifications, table styling, and more)
// @author       Carter
// @match        https://abs-slc.pincsolutions.com/shipments*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=pincsolutions.com
// @grant        GM_notification
// @grant        GM_addStyle
// @updateURL    https://carter121.github.io/pinc-check-in-notification/pinc-check-in-notification.user.js
// @downloadURL  https://carter121.github.io/pinc-check-in-notification/pinc-check-in-notification.user.js
// ==/UserScript==

(function () {
  'use strict';

  //* ===========================================================================
  //* Shared config & utilities
  //* ===========================================================================

  //* Set to false to silence routine per-feature logs (warnings and errors still print)
  const DEBUG = false;

  //* Each feature gets its own scoped logger so console output is attributable, e.g. [check-in]
  function createLogger(scope) {
    const prefix = `[${scope}]`;
    return {
      log: (...args) => DEBUG && console.log(prefix, ...args),
      warn: (...args) => console.warn(prefix, ...args),
      error: (...args) => console.error(prefix, ...args),
    };
  }

  //* ===========================================================================
  //* Feature registry & bootstrap
  //*
  //* To add a new site fix: write an init function below, then list it here.
  //* Each feature runs independently, so one throwing won't stop the others.
  //* ===========================================================================

  const FEATURES = [initCheckInNotifications, initTableStyling];

  for (const feature of FEATURES) {
    try {
      const result = feature();
      //* Async features surface late failures via a rejected promise
      if (result instanceof Promise) {
        result.catch((err) => console.error(`[bootstrap] ${feature.name} failed`, err));
      }
    } catch (err) {
      console.error(`[bootstrap] ${feature.name} failed`, err);
    }
  }

  //* ===========================================================================
  //* Feature: desktop notifications when new arrivals check in
  //* ===========================================================================

  async function initCheckInNotifications() {
    const { log, warn, error } = createLogger('check-in');

    const REFRESH_INTERVAL = 60_000;
    const SHIPMENTS_URL = 'https://abs-slc.pincsolutions.com/shipments.json?view_type=arrivals';

    const notifiedShipments = new Set();
    let pollCount = 0;

    log('Feature starting', {
      url: location.href,
      refreshInterval: REFRESH_INTERVAL,
      notificationPermission:
        typeof Notification === 'undefined' ? 'unavailable' : Notification.permission,
      gmNotificationAvailable: typeof GM_notification === 'function',
    });

    if (typeof GM_notification !== 'function') {
      error(
        'GM_notification is not available. Check that @grant GM_notification is present and the userscript manager is running.',
      );
    }

    //* Load initial shipments so we don't notify for existing shipments
    const initialShipments = await getShipments('initial load');
    initialShipments.forEach((shipment) => notifiedShipments.add(shipment.shipment_id));
    log(
      `Seeded ${notifiedShipments.size} existing shipment(s); these will not trigger notifications`,
    );

    if (initialShipments.length === 0) {
      warn(
        'Initial load returned zero shipments. If the arrivals list is not actually empty, the fetch is likely failing or the response shape changed.',
      );
    }

    if (typeof Notification === 'undefined') {
      error('Notification API is unavailable in this context');
    } else if (Notification.permission === 'denied') {
      error(
        'Notification permission is denied. Desktop notifications will not appear until this is re-enabled in browser site settings.',
      );
    } else if (Notification.permission !== 'granted') {
      log('Requesting notification permission');
      Notification.requestPermission().then((permission) =>
        log('Notification permission is now:', permission),
      );
    }

    setInterval(async () => {
      const cycle = ++pollCount;
      log(`Poll #${cycle} starting`);

      const allShipments = await getShipments(`poll #${cycle}`);
      const newShipments = allShipments.filter(
        (shipment) => !notifiedShipments.has(shipment.shipment_id),
      );

      log(
        `Poll #${cycle}: ${allShipments.length} shipment(s) returned, ${newShipments.length} new`,
        newShipments.length > 0 ? newShipments.map((shipment) => shipment.shipment_id) : '',
      );

      if (newShipments.length > 0) {
        notify(newShipments.length);
      }

      newShipments.forEach((shipment) => notifiedShipments.add(shipment.shipment_id));
    }, REFRESH_INTERVAL);

    //* Always resolves to an array so a transient failure skips a cycle instead of killing the interval.
    //* A logged-out session redirects to an HTML login page, so a non-JSON body is the signal to re-auth.
    async function getShipments(context) {
      const startedAt = performance.now();

      try {
        const res = await fetch(SHIPMENTS_URL);
        const elapsed = Math.round(performance.now() - startedAt);

        log(`Fetch (${context}) responded ${res.status} ${res.statusText} in ${elapsed}ms`);

        if (!res.ok) {
          error(
            `Fetch (${context}) failed with HTTP ${res.status}. Are you still logged in to PINC?`,
          );
          return [];
        }

        const body = await res.text();
        const contentType = res.headers.get('content-type') || 'unknown';

        let data;
        try {
          data = JSON.parse(body);
        } catch (parseError) {
          error(
            `Fetch (${context}) returned non-JSON (content-type: ${contentType}). You are probably logged out; open the shipments page and sign in again.`,
            { parseError, bodyPreview: body.slice(0, 200) },
          );
          return [];
        }

        if (!Array.isArray(data)) {
          error(
            `Fetch (${context}) returned JSON that is not an array. The API response shape may have changed.`,
            {
              type: typeof data,
              keys: data && typeof data === 'object' ? Object.keys(data) : null,
              data,
            },
          );
          return [];
        }

        const missingIds = data.filter((shipment) => shipment?.shipment_id === undefined).length;
        if (missingIds > 0) {
          warn(
            `${missingIds} of ${data.length} shipment(s) have no shipment_id; they may notify repeatedly.`,
          );
        }

        return data;
      } catch (fetchError) {
        error(
          `Fetch (${context}) threw after ${Math.round(performance.now() - startedAt)}ms`,
          fetchError,
        );
        return [];
      }
    }

    function notify(num) {
      const text = num === 1 ? '1 person checked in!' : `${num} people checked in!`;
      log('Sending notification:', text);

      try {
        GM_notification({
          title: 'Check In Alert',
          text,
          timeout: 5000,
          onclick: () => {
            log('Notification clicked');
            window.focus();
          },
        });
      } catch (notifyError) {
        error('GM_notification threw', notifyError);
      }
    }
  }

  //* ===========================================================================
  //* Feature: zebra-stripe the arrivals table so rows are easier to scan
  //* ===========================================================================

  function initTableStyling() {
    const { log, warn } = createLogger('table-style');
    const className = 'custom-table-colors';

    GM_addStyle(`
      tbody.${className} {
        background-color: #ffffff;
      }

      tbody.${className} tr:nth-child(even) {
        background-color: #e0e0e0 !important;
      }
    `);

    const tableEl = document.querySelector('.grid-table');
    if (!tableEl) {
      warn('Table styling skipped: no .grid-table element found');
      return;
    }

    const tbodyEl = tableEl.querySelector('tbody');
    if (!tbodyEl) {
      warn('Table styling skipped: .grid-table has no tbody');
      return;
    }

    tbodyEl.classList.add(className);
    log('Applied table styling');
  }
})();
