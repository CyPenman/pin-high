// Golf ball flight model: a point-mass ball with drag, Magnus lift, spin decay and a
// height-dependent wind, integrated with fourth-order Runge–Kutta.
//
// Frame: x points down the target line, y points LEFT, z points up (right-handed).
// The aerodynamic coefficients are fitted to TrackMan tour averages by tools/calibrate.mjs;
// the fitted values live in AERO below. See docs/SPEC.md, "Ball-flight model".

export const BALL = {
  mass: 0.04593, // kg (rules maximum, 1.620 oz)
  diameter: 0.04267, // m (rules minimum, 1.680 in)
};
BALL.radius = BALL.diameter / 2;
BALL.area = Math.PI * BALL.radius * BALL.radius;

const G = 9.80665;

/**
 * Fitted aerodynamic model (tools/calibrate.mjs, against TrackMan tour averages).
 *   CD = cd0 + cdS·S + cdS2·S²    drag: rises with spin, levelling off at high spin
 *   CL = cl1·S / (S + cl2)        lift: rises with spin, then levels off
 *   ω(t) = ω0·exp(−t/tau)         spin decays through the flight (tau held at 25 s, not fitted)
 * S = rω/v, the spin parameter. The coefficients depend on spin parameter only: fitting a
 * Reynolds-number term to tour averages tied it to club speed and made thin air (altitude)
 * fly no further, which is wrong, so density acts purely through ρ.
 */
export const AERO = {
  cd0: 0.176,
  cdS: 0.7226,
  cdS2: -0.505,
  cl1: 0.6044,
  cl2: 0.2477,
  tau: 25,
};

export const WIND_REF_HEIGHT = 10; // m, height forecast wind is given at
export const DEFAULT_Z0 = 0.03; // m, roughness length of open, mown grass

/** Fraction of the 10 m wind felt at height z (logarithmic boundary layer). */
export function windFactor(z, z0 = DEFAULT_Z0) {
  const zz = Math.max(z, 1);
  return Math.log(zz / z0) / Math.log(WIND_REF_HEIGHT / z0);
}

export function dragCoefficient(S, p = AERO) {
  const s = Math.min(S, 0.7); // the quadratic peaks near here; hold it level beyond
  const cd = p.cd0 + p.cdS * s + p.cdS2 * s * s;
  return Math.min(0.7, Math.max(0.12, cd));
}

export function liftCoefficient(S, p = AERO) {
  if (S <= 0) return 0;
  return (p.cl1 * S) / (S + p.cl2);
}

const RPM = (2 * Math.PI) / 60;
const DEG = Math.PI / 180;

/**
 * Simulate one shot.
 * @param {{speed:number, launchDeg:number, spinRpm:number, azimuthDeg?:number, spinAxisDeg?:number}} launch
 *   speed in m/s; azimuth is the start direction (positive = right of target); spin axis tilt
 *   positive = curves right (fade for a right-hander).
 * @param {{rho:number, mu?:number, wind?:{x:number,y:number}, z0?:number, profile?:boolean}} env
 *   wind is the 10 m wind as the direction the air moves, in the shot frame (x = helping, y = to the left), m/s.
 *   profile: false makes the wind the same at every height (for comparing with studies that do that).
 * @param {{targetZ?:number, trace?:boolean, dt?:number, aero?:object}} [opts]
 *   targetZ: height of the landing area relative to the ball, m (uphill positive).
 * @returns {{carry:number, lateral:number, apex:number, landAngle:number, time:number,
 *   landSpeed:number, reached:boolean, points?:number[][]}}
 *   carry is the distance down the target line, lateral positive = right of the line.
 */
export function simulate(launch, env, opts = {}) {
  const p = opts.aero || AERO;
  const dt = opts.dt || 0.02;
  const targetZ = opts.targetZ || 0;
  const rho = env.rho;
  const z0 = env.z0 || DEFAULT_Z0;
  const prof = env.profile !== false;
  const w10x = env.wind ? env.wind.x : 0;
  const w10y = env.wind ? env.wind.y : 0;
  const k = (0.5 * rho * BALL.area) / BALL.mass;

  const la = launch.launchDeg * DEG;
  const az = -(launch.azimuthDeg || 0) * DEG; // right of target = negative y
  const omega0 = launch.spinRpm * RPM;
  // Spin axis: pure backspin is about −y. Tilt it about the direction of travel.
  const tilt = (launch.spinAxisDeg || 0) * DEG;
  // Unit spin axis in a frame aligned with the start direction, then rotated by azimuth.
  // Backspin axis (0,-1,0); tilting positive makes the Magnus force lean to the right (−y).
  let ax = 0;
  let ay = -Math.cos(tilt);
  const azz = -Math.sin(tilt);
  // rotate (ax, ay) by the azimuth about z
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  const axr = ax * ca - ay * sa;
  const ayr = ax * sa + ay * ca;
  ax = axr;
  ay = ayr;

  // state
  let x = 0,
    y = 0,
    z = 0;
  let vx = launch.speed * Math.cos(la) * ca;
  let vy = launch.speed * Math.cos(la) * sa;
  let vz = launch.speed * Math.sin(la);
  let t = 0;
  let apex = 0;
  let aboveTarget = targetZ <= 0;
  const points = opts.trace ? [[0, 0, 0]] : null;

  // acceleration at a state; writes into acc[]
  const acc = new Float64Array(3);
  function accel(px, py, pz, ux, uy, uz, tt) {
    const f = prof ? windFactor(pz, z0) : 1;
    const rx = ux - w10x * f;
    const ry = uy - w10y * f;
    const rz = uz;
    const V = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1e-9;
    const om = omega0 * Math.exp(-tt / p.tau);
    const S = (BALL.radius * om) / V;
    const cd = dragCoefficient(S, p);
    const cl = liftCoefficient(S, p);
    // lift direction: axis × v_rel, normalised
    let lx = ay * rz - azz * ry;
    let ly = azz * rx - ax * rz;
    let lz = ax * ry - ay * rx;
    const ln = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1e-9;
    lx /= ln;
    ly /= ln;
    lz /= ln;
    const kv = k * V;
    acc[0] = -kv * cd * rx + kv * V * cl * lx;
    acc[1] = -kv * cd * ry + kv * V * cl * ly;
    acc[2] = -kv * cd * rz + kv * V * cl * lz - G;
  }

  let px = 0,
    py = 0,
    pz = 0,
    pvx = vx,
    pvy = vy,
    pvz = vz,
    pt = 0;
  let step = 0;
  while (t < 25) {
    px = x;
    py = y;
    pz = z;
    pvx = vx;
    pvy = vy;
    pvz = vz;
    pt = t;
    // RK4
    accel(x, y, z, vx, vy, vz, t);
    const k1vx = acc[0],
      k1vy = acc[1],
      k1vz = acc[2];
    const h2 = dt / 2;
    accel(x + vx * h2, y + vy * h2, z + vz * h2, vx + k1vx * h2, vy + k1vy * h2, vz + k1vz * h2, t + h2);
    const k2vx = acc[0],
      k2vy = acc[1],
      k2vz = acc[2];
    const v2x = vx + k1vx * h2,
      v2y = vy + k1vy * h2,
      v2z = vz + k1vz * h2;
    accel(x + v2x * h2, y + v2y * h2, z + v2z * h2, vx + k2vx * h2, vy + k2vy * h2, vz + k2vz * h2, t + h2);
    const k3vx = acc[0],
      k3vy = acc[1],
      k3vz = acc[2];
    const v3x = vx + k2vx * h2,
      v3y = vy + k2vy * h2,
      v3z = vz + k2vz * h2;
    const v4x = vx + k3vx * dt,
      v4y = vy + k3vy * dt,
      v4z = vz + k3vz * dt;
    accel(x + v3x * dt, y + v3y * dt, z + v3z * dt, v4x, v4y, v4z, t + dt);
    const k4vx = acc[0],
      k4vy = acc[1],
      k4vz = acc[2];
    x += (dt / 6) * (vx + 2 * v2x + 2 * v3x + v4x);
    y += (dt / 6) * (vy + 2 * v2y + 2 * v3y + v4y);
    z += (dt / 6) * (vz + 2 * v2z + 2 * v3z + v4z);
    vx += (dt / 6) * (k1vx + 2 * k2vx + 2 * k3vx + k4vx);
    vy += (dt / 6) * (k1vy + 2 * k2vy + 2 * k3vy + k4vy);
    vz += (dt / 6) * (k1vz + 2 * k2vz + 2 * k3vz + k4vz);
    t += dt;
    step++;
    if (z > apex) apex = z;
    if (z >= targetZ) aboveTarget = true;
    if (points && step % 5 === 0) points.push([x, -y, z]);

    if (vz < 0 && z <= targetZ && aboveTarget) {
      // interpolate the crossing of targetZ
      const f = (pz - targetZ) / (pz - z || 1e-9);
      const lx = px + (x - px) * f;
      const ly = py + (y - py) * f;
      const lvx = pvx + (vx - pvx) * f;
      const lvy = pvy + (vy - pvy) * f;
      const lvz = pvz + (vz - pvz) * f;
      const hs = Math.sqrt(lvx * lvx + lvy * lvy);
      if (points) points.push([lx, -ly, targetZ]);
      return {
        carry: lx,
        lateral: -ly,
        apex,
        landAngle: Math.atan2(-lvz, hs) / DEG,
        landSpeed: Math.sqrt(hs * hs + lvz * lvz),
        time: pt + (t - pt) * f,
        reached: true,
        points: points || undefined,
      };
    }
    if (vz < 0 && !aboveTarget) {
      // never got as high as the target: it falls short, into the slope
      return {
        carry: x,
        lateral: -y,
        apex,
        landAngle: Math.atan2(-vz, Math.hypot(vx, vy)) / DEG,
        landSpeed: Math.hypot(vx, vy, vz),
        time: t,
        reached: false,
        points: points || undefined,
      };
    }
  }
  return { carry: x, lateral: -y, apex, landAngle: 0, landSpeed: 0, time: t, reached: false };
}

export const MPH = 0.44704; // m/s per mph
export const YD = 0.9144; // m per yard
export const FT = 0.3048; // m per foot
