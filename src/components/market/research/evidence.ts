// Frozen results for the 2026-12-18 edition. Values in 万, rates in percent.
// Keep precision for annual differences. Round only for display.
// These observations must not move with the live temperature or quote feeds.
export const sample = { from: "1996-12-18", through: "2026-12-18", sessions: 7548, highs: 531 };

export const nextClose = { higher: 303, flat: 1, lower: 227 };
// Only completed paths are included here. The first-passage counts below also
// include unfinished paths that have already reached the downside threshold.
export const paths = [
  { target: "下次创新高", complete: 530, neverBelow: 303, medianDrop: 0, downFive: 38, downTen: 23 },
  { target: "再涨 10%", complete: 517, neverBelow: 66, medianDrop: 4.18, downFive: 234, downTen: 137 },
];
export const races = [
  { drop: 3, upFirst: 220, downFirst: 311 },
  { drop: 5, upFirst: 283, downFirst: 248 },
  { drop: 10, upFirst: 380, downFirst: 151 },
];

// Daily closing levels, from the 2020-06-10 record through the first close 10% above it.
export const summerPath = [
  10094.26, 9588.48, 9663.78, 9776.89, 9949.37, 9982.48, 10012.05, 10008.64, 10130.33, 10209.82,
  10002.7, 10101.83, 9849.36, 9961.16, 10156.85, 10279.25, 10341.89, 10604.06, 10524.01, 10666.7,
  10754.59, 10836.33, 10602.21, 10689.52, 10701.68, 10626.46, 10645.22, 10952.08, 10833.07, 10870.75,
  10580.59, 10483.13, 10674.38, 10532.5, 10662.98, 10715.51, 10905.88, 11055.08, 11096.54, 11125.44,
];

// Closing account values for each calendar year, including the two partial years.
export const baseline = {
  name: "持续定投", xirr: 12.79, drawdown: -82.90,
  annual: [
    98.185383, 130.887071, 260.185338, 545.362514, 352.245074, 248.453925,
    165.446865, 261.684279, 302.276358, 319.481764, 353.929514, 433.032303,
    260.228840, 415.208595, 508.923295, 534.587484, 636.655145, 873.809984,
    1043.868601, 1144.343313, 1224.476725, 1623.920090, 1617.920513, 2246.204368,
    3330.589732, 4231.198012, 2846.427973, 4392.588856, 5498.958155, 6621.655418,
    7309.586134,
  ],
};

export const variants = [
  {
    id: "A", step: 5, reference: "最高点", drop: 5, xirr: 12.51, drawdown: -82.81,
    cheaper: 30, dearer: 35, open: 0, cash: 0, closedEffect: -462.87, openEffect: 0,
    annual: [
      98.185383, 131.517541, 256.960673, 505.294236, 335.187530, 236.966288,
      158.276461, 250.991573, 290.467704, 307.497705, 341.131803, 417.845138,
      251.402870, 401.657620, 492.767833, 517.995185, 617.272247, 847.644934,
      1013.010450, 1110.884755, 1189.752965, 1526.458853, 1519.571983, 2111.310640,
      3125.883550, 3987.305802, 2682.940892, 4140.963805, 5181.306757, 6224.733094,
      6846.712453,
    ],
  },
  {
    id: "B", step: 5, reference: "卖出价", drop: 5, xirr: 11.85, drawdown: -76.86,
    cheaper: 51, dearer: 3, open: 11, cash: 1163.31, closedEffect: 662.93, openEffect: -2111.39,
    annual: [
      98.185383, 132.016756, 257.192984, 461.525155, 344.886086, 263.522296,
      176.871800, 278.721460, 321.091631, 338.576518, 374.320695, 457.230714,
      274.291664, 436.799989, 534.664536, 561.024757, 667.538808, 915.499964,
      1093.036314, 1197.654375, 1281.684063, 1643.368936, 1657.482856, 2177.198716,
      3037.053197, 3667.846454, 2719.574102, 3849.536436, 4600.952475, 5373.546132,
      5861.121779,
    ],
  },
  {
    id: "C", step: 5, reference: "卖出价", drop: 10, xirr: 11.70, drawdown: -72.85,
    cheaper: 49, dearer: 0, open: 16, cash: 1820.97, closedEffect: 951.20, openEffect: -2597.82,
    annual: [
      98.185383, 132.578324, 250.416059, 419.709352, 335.506689, 263.654125,
      182.781875, 287.534729, 330.824700, 348.454161, 384.868976, 469.748459,
      281.566309, 447.969135, 547.980382, 574.700658, 683.514809, 937.066032,
      1118.470586, 1225.231984, 1310.902122, 1680.525958, 1701.735174, 2196.914614,
      3047.364880, 3607.443029, 2771.814064, 3836.209657, 4524.705377, 5224.984174,
      5662.959442,
    ],
  },
  {
    id: "D", step: 10, reference: "卖出价", drop: 5, xirr: 12.27, drawdown: -80.07,
    cheaper: 29, dearer: 0, open: 5, cash: 427.75, closedEffect: 390.36, openEffect: -1222.92,
    annual: [
      98.185383, 131.651691, 256.882870, 501.087898, 347.623228, 255.417150,
      171.784882, 271.135707, 312.714188, 330.074637, 365.241584, 446.456445,
      268.030234, 427.186487, 523.203327, 549.253642, 653.787951, 896.937627,
      1071.144540, 1173.917787, 1255.731230, 1627.143240, 1631.765077, 2195.530597,
      3115.918719, 3842.620098, 2745.363433, 4006.995833, 4941.485038, 5861.870915,
      6477.025390,
    ],
  },
];

export const entry = {
  month: {
    label: "每月初", count: 348, bestOfFour: 195,
    lump: { months: 1, mean: 116.51, worst: 33.29 },
    plans: [
      { months: 3, mean: 114.94, worst: 38.05, wins: 219 },
      { months: 6, mean: 112.69, worst: 39.97, wins: 245 },
      { months: 12, mean: 108.52, worst: 49.72, wins: 269 },
    ],
    examples: [
      { start: "1998 年 9 月 1 日", once: 197.93, split: 135.27 },
      { start: "2000 年 10 月 2 日", once: 33.29, split: 56.63 },
    ],
  },
  high: {
    label: "新高次日", count: 508, bestOfFour: 283,
    lump: { months: 1, mean: 123.08, worst: 34.96 },
    plans: [
      { months: 3, mean: 121.63, worst: 41.45, wins: 330 },
      { months: 6, mean: 118.56, worst: 42.24, wins: 380 },
      { months: 12, mean: 111.66, worst: 51.50, wins: 430 },
    ],
    examples: [
      { start: "1998 年 11 月 12 日", once: 196.99, split: 141.78 },
      { start: "2000 年 3 月 28 日", once: 34.96, split: 51.50 },
    ],
  },
};

// Withdrawals use a fixed percentage of the initial 100 万, not the current balance.
// The one-year sale comparison, rolling 20-year windows and single full period
// have different denominators. The 2000-03-27 stress case is separate again.
export const withdrawalSample = {
  highs: 508, advanceFewer: 81, monthlyFewer: 427, medianExtra: 11.16, windows: 121,
};
export const withdrawalRates = [2, 3, 4, 5] as const;
export type WithdrawalRate = (typeof withdrawalRates)[number];
type WithdrawalOutcome = {
  failed: number;
  median20: number;
  end30: number;
  peakMonths: number;
  firstMiss: string | null;
};

export const withdrawalPlans = [
  {
    name: "每月现卖",
    results: {
      2: { failed: 0, median20: 726.97, end30: 2662.28, peakMonths: 240, firstMiss: null },
      3: { failed: 7, median20: 597.94, end30: 2330.21, peakMonths: 137, firstMiss: "2011-08-29" },
      4: { failed: 13, median20: 477.43, end30: 1998.14, peakMonths: 100, firstMiss: "2008-07-28" },
      5: { failed: 21, median20: 372.05, end30: 1666.07, peakMonths: 76, firstMiss: "2006-07-27" },
    },
  },
  {
    name: "每年预提",
    results: {
      2: { failed: 0, median20: 720.79, end30: 2632.73, peakMonths: 240, firstMiss: null },
      3: { failed: 7, median20: 587.85, end30: 2285.90, peakMonths: 139, firstMiss: "2011-10-27" },
      4: { failed: 13, median20: 460.37, end30: 1939.06, peakMonths: 103, firstMiss: "2008-10-27" },
      5: { failed: 22, median20: 358.93, end30: 1592.22, peakMonths: 81, firstMiss: "2006-12-27" },
    },
  },
  {
    name: "新高补足一年",
    results: {
      2: { failed: 0, median20: 729.69, end30: 2615.44, peakMonths: 240, firstMiss: null },
      3: { failed: 7, median20: 604.11, end30: 2259.95, peakMonths: 140, firstMiss: "2011-11-28" },
      4: { failed: 12, median20: 486.28, end30: 1904.46, peakMonths: 103, firstMiss: "2008-10-27" },
      5: { failed: 22, median20: 368.46, end30: 1548.98, peakMonths: 79, firstMiss: "2006-10-27" },
    },
  },
  {
    name: "新高补足两年",
    results: {
      2: { failed: 0, median20: 730.83, end30: 2575.76, peakMonths: 240, firstMiss: null },
      3: { failed: 4, median20: 606.82, end30: 2200.43, peakMonths: 154, firstMiss: "2013-01-28" },
      4: { failed: 12, median20: 484.38, end30: 1825.10, peakMonths: 109, firstMiss: "2009-04-27" },
      5: { failed: 21, median20: 366.08, end30: 1449.77, peakMonths: 89, firstMiss: "2007-08-27" },
    },
  },
  {
    name: "只在起初留两年",
    results: {
      2: { failed: 0, median20: 738.63, end30: 2632.90, peakMonths: 240, firstMiss: null },
      3: { failed: 4, median20: 620.00, end30: 2286.14, peakMonths: 153, firstMiss: "2012-12-27" },
      4: { failed: 12, median20: 498.78, end30: 1939.38, peakMonths: 108, firstMiss: "2009-03-27" },
      5: { failed: 22, median20: 384.08, end30: 1592.63, peakMonths: 88, firstMiss: "2007-07-27" },
    },
  },
] satisfies { name: string; results: Record<WithdrawalRate, WithdrawalOutcome> }[];

// Paired differences at the same starting month: refill at highs minus initial reserve only.
export const refillComparison = {
  2: { more: 16, less: 105, same: 0, median: -6.47 },
  3: { more: 16, less: 101, same: 4, median: -9.70 },
  4: { more: 15, less: 94, same: 12, median: -12.93 },
  5: { more: 9, less: 91, same: 21, median: -16.17 },
} satisfies Record<WithdrawalRate, { more: number; less: number; same: number; median: number }>;

export const percentOf = (part: number, total: number) => ((part / total) * 100).toFixed(2) + "%";
export const formatNumber = (n: number) => n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const ending = (s: { annual: number[] }) => s.annual[s.annual.length - 1];
