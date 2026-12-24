// Phone sensors: GPS position and compass heading, each with a clean stop().

/** Watch the position. cb({lat, lon, acc, t}) on each fix, onErr(message) on failure. */
export function watchPosition(cb, onErr) {
  if (!('geolocation' in navigator)) {
    onErr?.('This browser has no location service.');
    return () => {};
  }
  let id = null;
  try {
    id = navigator.geolocation.watchPosition(
      (p) => cb({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp }),
      (e) => onErr?.(e.code === 1 ? 'Location permission was refused.' : 'No GPS fix yet.'),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
    );
  } catch {
    onErr?.('Location is blocked here.');
  }
  return () => id != null && navigator.geolocation.clearWatch(id);
}

/** One position, as a promise. */
export function getPosition(timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser has no location service.'));
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp }),
        (e) => reject(new Error(e.code === 1 ? 'Location permission was refused.' : 'Could not get a GPS fix.')),
        { enableHighAccuracy: true, maximumAge: 20000, timeout },
      );
    } catch {
      reject(new Error('Location is blocked here.'));
    }
  });
}

function screenAngle() {
  return (screen.orientation && screen.orientation.angle) || window.orientation || 0;
}

/**
 * Compass heading in degrees from true-ish north (magnetic on most phones; UK declination is
 * about 0–2°, which is noise next to aiming by hand). cb(heading). Returns stop().
 * Must be started from a tap on iOS (permission prompt).
 */
export async function startCompass(cb, onErr) {
  const D = window.DeviceOrientationEvent;
  if (!D) {
    onErr?.('No compass on this device.');
    return () => {};
  }
  if (typeof D.requestPermission === 'function') {
    try {
      if ((await D.requestPermission()) !== 'granted') {
        onErr?.('Compass permission was refused.');
        return () => {};
      }
    } catch {
      onErr?.('Compass permission was refused.');
      return () => {};
    }
  }
  let got = false;
  const handler = (e) => {
    let hd = null;
    if (typeof e.webkitCompassHeading === 'number') hd = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) hd = 360 - e.alpha;
    if (hd == null) return;
    got = true;
    cb((((hd + screenAngle()) % 360) + 360) % 360);
  };
  const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(evt, handler);
  const timer = setTimeout(() => !got && onErr?.('No compass reading. Set the direction by hand.'), 2500);
  return () => {
    clearTimeout(timer);
    window.removeEventListener(evt, handler);
  };
}

/** Keep the screen awake during a round where supported. */
export async function wakeLock() {
  try {
    if ('wakeLock' in navigator) return await navigator.wakeLock.request('screen');
  } catch {
    /* not allowed: fine */
  }
  return null;
}
