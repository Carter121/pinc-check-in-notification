// ==UserScript==
// @name         New Arrivals Notification
// @namespace    com.cartercarling.pinc-check-in-notification
// @version      1.0.0
// @description  Sends a desktop notification when new arrivals check in on PINC Solutions
// @author       Carter
// @match        https://abs-slc.pincsolutions.com/shipments*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=pincsolutions.com
// @grant        GM_notification
// @updateURL    https://carter121.github.io/pinc-check-in-notification/pinc-check-in-notification.user.js
// @downloadURL  https://carter121.github.io/pinc-check-in-notification/pinc-check-in-notification.user.js
// ==/UserScript==

(async function () {
  'use strict';

  const REFRESH_INTERVAL = 60_000;
  const notifiedShipments = new Set();

  //* Load initial shipments so we don't notify for existing shipments
  const initialShipments = await getShipments();
  initialShipments.forEach((shipment) => notifiedShipments.add(shipment.shipment_id));

  if (Notification.permission !== 'granted') {
    Notification.requestPermission();
  }

  setInterval(async () => {
    const shipments = (await getShipments()).filter(
      (shipment) => !notifiedShipments.has(shipment.shipment_id),
    );

    if (shipments.length > 0) {
      notify(shipments.length);
    }

    shipments.forEach((shipment) => notifiedShipments.add(shipment.shipment_id));
  }, REFRESH_INTERVAL);
})();

function getShipments() {
  return fetch('https://abs-slc.pincsolutions.com/shipments.json?view_type=arrivals').then((res) =>
    res.json(),
  );
}

function notify(num) {
  const text = num === 1 ? '1 person checked in!' : `${num} people checked in!`;
  GM_notification({ title: 'Check In Alert', text, timeout: 5000, onclick: () => window.focus() });
}
