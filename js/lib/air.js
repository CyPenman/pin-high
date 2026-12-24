// Air properties for ball flight: density (with humidity), viscosity and pressure from altitude.
// Everything is SI: °C in, kg/m³ and Pa·s out, pressures in hPa.

const RD = 287.058; // J/(kg·K), dry air
const RV = 461.495; // J/(kg·K), water vapour

/** Saturation vapour pressure over water, hPa (Tetens). */
export function saturationVapourPressure(tempC) {
  return 6.1078 * Math.pow(10, (7.5 * tempC) / (tempC + 237.3));
}

/**
 * Density of moist air, kg/m³.
 * @param {number} tempC air temperature
 * @param {number} pressureHpa station (surface) pressure, not sea-level pressure
 * @param {number} rhPct relative humidity, 0–100
 */
export function airDensity(tempC, pressureHpa, rhPct = 50) {
  const tk = tempC + 273.15;
  const pv = (Math.max(0, Math.min(100, rhPct)) / 100) * saturationVapourPressure(tempC);
  const pd = pressureHpa - pv;
  return (pd * 100) / (RD * tk) + (pv * 100) / (RV * tk);
}

/** Dynamic viscosity of air, Pa·s (Sutherland's law). */
export function airViscosity(tempC) {
  const t = tempC + 273.15;
  return 1.716e-5 * Math.pow(t / 273.15, 1.5) * ((273.15 + 110.4) / (t + 110.4));
}

/** Station pressure from sea-level pressure and altitude (standard atmosphere lapse), hPa. */
export function stationPressure(mslHpa, altitudeM) {
  return mslHpa * Math.pow(1 - 2.25577e-5 * altitudeM, 5.25588);
}

/** Standard atmosphere pressure at an altitude, hPa. */
export function standardPressure(altitudeM) {
  return stationPressure(1013.25, altitudeM);
}

/**
 * Build the air state the flight model needs.
 * @param {{tempC:number, pressureHpa:number, rhPct?:number}} w
 */
export function airState(w) {
  return {
    rho: airDensity(w.tempC, w.pressureHpa, w.rhPct ?? 50),
    mu: airViscosity(w.tempC),
  };
}
