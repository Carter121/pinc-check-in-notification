// ==UserScript==
// @name         New Arrivals Changes
// @namespace    com.cartercarling.pinc-check-in-notification
// @version      1.1.1
// @description  Quality-of-life fixes for the PINC shipments page (check-in notifications, table styling, and more)
// @author       Carter
// @match        https://abs-slc.pincsolutions.com/shipments*
// @match        https://example.com
// @icon         https://www.google.com/s2/favicons?sz=64&domain=pincsolutions.com
// @grant        GM_notification
// @grant        GM_getValue
// @grant        GM_setValue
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

  //* Injects CSS via a constructed stylesheet instead of a <style> element or
  //* GM_addStyle, because the site's CSP (style-src) blocks injected inline
  //* styles; adoptedStyleSheets are exempt from that directive.
  //* target is `document` or a shadow root.
  function adoptStyles(target, cssText) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet];
  }

  //* The striping stylesheet is adopted once and stays; the class on tbody is
  //* what turns the striping on and off. Declared here (before the bootstrap
  //* loop runs the feature inits) to avoid a temporal dead zone error.
  let tableStylesInjected = false;

  //* ===========================================================================
  //* Feature registry & bootstrap
  //*
  //* To add a new site fix: write an init function below, then list it here.
  //* Each init may return a cleanup function; that is what makes the feature
  //* toggleable at runtime. Features without a cleanup still work, but turning
  //* them off only takes effect on the next page load.
  //* Each feature runs independently, so one throwing won't stop the others.
  //* ===========================================================================

  const FEATURES = [
    {
      id: 'check-in-notifications',
      label: 'Check-in notifications',
      init: initCheckInNotifications,
    },
    {
      id: 'table-striping',
      label: 'Table striping',
      init: initTableStyling,
    },
  ];

  //* Per-feature runtime state: generation counter guards against rapid
  //* on/off/on toggling while an async init is still starting up
  const featureStates = new Map();

  function storageKey(featureId) {
    return `feature-enabled:${featureId}`;
  }

  function isFeatureEnabled(featureId) {
    //* Features default to on so a fresh install behaves like before
    return GM_getValue(storageKey(featureId), true);
  }

  async function setFeatureRunning(feature, enabled) {
    let state = featureStates.get(feature.id);
    if (!state) {
      state = { generation: 0, cleanup: null };
      featureStates.set(feature.id, state);
    }

    state.generation++;
    const generation = state.generation;

    if (state.cleanup) {
      try {
        state.cleanup();
      } catch (err) {
        console.error(`[bootstrap] ${feature.id} cleanup failed`, err);
      }
      state.cleanup = null;
    }

    if (!enabled) return;

    try {
      const cleanup = await feature.init();

      //* If the feature was toggled again while init was in flight, this
      //* activation is stale; undo it immediately instead of storing it
      if (state.generation !== generation) {
        if (typeof cleanup === 'function') cleanup();
        return;
      }

      state.cleanup = typeof cleanup === 'function' ? cleanup : null;
    } catch (err) {
      console.error(`[bootstrap] ${feature.id} failed`, err);
    }
  }

  for (const feature of FEATURES) {
    if (isFeatureEnabled(feature.id)) {
      setFeatureRunning(feature, true);
    }
  }

  initSettingsPanel();

  //* ===========================================================================
  //* Settings panel: fixed gear button that expands into per-feature toggles.
  //* Lives in a Shadow DOM so page CSS can't affect it and vice versa, and uses
  //* position: fixed so it is reachable without scrolling.
  //* ===========================================================================

  function initSettingsPanel() {
    const { log } = createLogger('settings');

    const host = document.createElement('div');
    host.id = 'pinc-userscript-settings';

    const shadow = host.attachShadow({ mode: 'closed' });

    //* Positioning lives on :host inside the shadow sheet so no inline style
    //* attribute is needed. Max z-index so page overlays can't cover the button.
    adoptStyles(
      shadow,
      `
      :host {
        all: initial;
        position: fixed;
        bottom: 16px;
        right: 16px;
        z-index: 2147483647;
      }

      * {
        box-sizing: border-box;
        font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      }

      .gear-button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border: 1px solid rgba(0, 0, 0, 0.15);
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.85);
        color: #555;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
        opacity: 0.6;
        transition: opacity 0.15s ease;
      }

      .gear-button:hover,
      .gear-button.open {
        opacity: 1;
      }

      .panel {
        position: absolute;
        bottom: 44px;
        right: 0;
        min-width: 220px;
        padding: 10px 12px;
        border: 1px solid rgba(0, 0, 0, 0.15);
        border-radius: 8px;
        background: #ffffff;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
        display: none;
      }

      .panel.open {
        display: block;
      }

      .panel-title {
        margin: 0 0 8px;
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #888;
      }

      .feature-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 0;
        font-size: 13px;
        color: #333;
        cursor: pointer;
        user-select: none;
      }

      .feature-row input {
        margin: 0;
        cursor: pointer;
      }
    `,
    );

    const gearButton = document.createElement('button');
    gearButton.className = 'gear-button';
    gearButton.type = 'button';
    gearButton.textContent = '⚙';
    gearButton.title = 'New Arrivals Changes settings';
    gearButton.setAttribute('aria-label', 'New Arrivals Changes settings');

    const panel = document.createElement('div');
    panel.className = 'panel';

    const title = document.createElement('p');
    title.className = 'panel-title';
    title.textContent = 'New Arrivals Changes';
    panel.appendChild(title);

    for (const feature of FEATURES) {
      const row = document.createElement('label');
      row.className = 'feature-row';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = isFeatureEnabled(feature.id);
      checkbox.addEventListener('change', () => {
        GM_setValue(storageKey(feature.id), checkbox.checked);
        log(`${feature.id} ${checkbox.checked ? 'enabled' : 'disabled'}`);
        setFeatureRunning(feature, checkbox.checked);
      });

      const labelText = document.createElement('span');
      labelText.textContent = feature.label;

      row.appendChild(checkbox);
      row.appendChild(labelText);
      panel.appendChild(row);
    }

    gearButton.addEventListener('click', () => {
      const open = panel.classList.toggle('open');
      gearButton.classList.toggle('open', open);
    });

    //* Clicking anywhere outside the widget closes the panel
    document.addEventListener('click', (event) => {
      if (!panel.classList.contains('open')) return;
      if (event.composedPath().includes(host)) return;
      panel.classList.remove('open');
      gearButton.classList.remove('open');
    });

    shadow.appendChild(gearButton);
    shadow.appendChild(panel);
    document.body.appendChild(host);
    log('Settings panel ready');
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

    const intervalId = setInterval(async () => {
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

    //* Cleanup: stop polling. Re-enabling reseeds from the current arrivals list.
    return () => {
      clearInterval(intervalId);
      log('Feature stopped');
    };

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

    if (!tableStylesInjected) {
      adoptStyles(
        document,
        `
        tbody.${className} {
          background-color: #ffffff;
        }

        tbody.${className} tr:nth-child(even) {
          background-color: #e0e0e0 !important;
        }
      `,
      );
      tableStylesInjected = true;
    }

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

    //* Cleanup: unstripe the table
    return () => {
      tbodyEl.classList.remove(className);
      log('Removed table styling');
    };
  }
})();
