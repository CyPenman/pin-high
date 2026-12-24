// Published launch-monitor averages used to calibrate the flight model and to give each
// club a believable launch angle and spin for the player's own speed.
//
// TrackMan tour averages (the long-standing table TrackMan published for the PGA Tour and
// LPGA Tour): ball speed mph, launch deg, spin rpm, max height yd, land angle deg, carry yd.

export const PGA = [
  { club: 'Driver', ball: 167, launch: 10.9, spin: 2686, height: 32, land: 38, carry: 275 },
  { club: '3-wood', ball: 158, launch: 9.2, spin: 3655, height: 30, land: 43, carry: 243 },
  { club: '5-wood', ball: 152, launch: 9.4, spin: 4350, height: 31, land: 47, carry: 230 },
  { club: 'Hybrid', ball: 146, launch: 10.2, spin: 4437, height: 29, land: 47, carry: 225 },
  { club: '3-iron', ball: 142, launch: 10.4, spin: 4630, height: 27, land: 46, carry: 212 },
  { club: '4-iron', ball: 137, launch: 11.0, spin: 4836, height: 28, land: 48, carry: 203 },
  { club: '5-iron', ball: 132, launch: 12.1, spin: 5361, height: 31, land: 49, carry: 194 },
  { club: '6-iron', ball: 127, launch: 14.1, spin: 6231, height: 30, land: 50, carry: 183 },
  { club: '7-iron', ball: 120, launch: 16.3, spin: 7097, height: 32, land: 50, carry: 172 },
  { club: '8-iron', ball: 115, launch: 18.1, spin: 7998, height: 31, land: 50, carry: 160 },
  { club: '9-iron', ball: 109, launch: 20.4, spin: 8647, height: 30, land: 51, carry: 148 },
  { club: 'PW', ball: 102, launch: 24.2, spin: 9304, height: 29, land: 52, carry: 136 },
];

export const LPGA = [
  { club: 'Driver', ball: 140, launch: 13.2, spin: 2611, height: 25, land: 37, carry: 218 },
  { club: '5-wood', ball: 128, launch: 12.1, spin: 4501, height: 26, land: 43, carry: 185 },
  { club: '7-wood', ball: 123, launch: 12.7, spin: 4693, height: 25, land: 46, carry: 174 },
  { club: '4-iron', ball: 116, launch: 14.3, spin: 4801, height: 24, land: 43, carry: 169 },
  { club: '5-iron', ball: 112, launch: 14.8, spin: 5081, height: 23, land: 45, carry: 161 },
  { club: '6-iron', ball: 109, launch: 17.1, spin: 5943, height: 25, land: 46, carry: 152 },
  { club: '7-iron', ball: 104, launch: 19.0, spin: 6699, height: 26, land: 47, carry: 141 },
  { club: '8-iron', ball: 100, launch: 20.8, spin: 7494, height: 25, land: 47, carry: 130 },
  { club: '9-iron', ball: 93, launch: 23.9, spin: 7589, height: 26, land: 47, carry: 119 },
  { club: 'PW', ball: 86, launch: 25.6, spin: 8403, height: 23, land: 48, carry: 107 },
];

// Conditions the tables are taken to represent (tour events: warm, near sea level).
export const TABLE_AIR = { tempC: 25, pressureHpa: 1013.25, rhPct: 50 };
