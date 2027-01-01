const paths={
 dash:'M3 4q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1ZM14 4q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1ZM3 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1ZM14 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1Z',
 market:'M4 17v-6m5 9V4m6 13V8m5 12V3',quota:'M21 11a9 9 0 1 1-8-8m4 9a5 5 0 1 1-5-5m0 5 9-9m-3 0h3v3',
 invest:'M4 5h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM2 10h20M6 15h5',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
 eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 hide:'M4 4l16 16M8 6Q15 3 22 12l-3 3M5 8l-3 4q6 9 14 5',
 bell:'M6 9a6 6 0 1 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8Zm4 11q2 2 4 0',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M7 14h1m4 0h1m4 0h.1M7 17h1m4 0h1',
 arrow:'M5 12h14m-6-6 6 6-6 6',back:'M19 12H5m6-6-6 6 6 6',chev:'M9 6l6 6-6 6',x:'M6 6l12 12M6 18 18 6',plus:'M12 5v14M5 12h14',
 expand:'M7 17 18 6M8 6h10v10',split:'M9 3a9 9 0 1 0 12 12H9ZM13 2v9h9a9 9 0 0 0-9-9Z',
 history:'M3 11a9 9 0 1 1 2 7M3 6v6h6M12 7v5l4 2',
 swap:'M3 8h17l-4-4M21 16H4l4 4',
 book:'M6 3h12q2 0 2 2v15q0 1-1 1H5q-1 0-1-1V5q0-2 2-2Zm2 5h8m-8 4h8m-8 4h4',
 screen:'M4 4h16q2 0 2 2v10q0 1-2 1H4q-2 0-2-1V6q0-2 2-2Zm8 13v4m-5 0h10',
 mobile:'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Zm3 17h2',
 zoom:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M7 10h6m-3-3v6',fit:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',down:'M6 9l6 6 6-6',
 check:'M4 12l5 5L20 6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
 map:'M9 3h6v5H9ZM3 16h6v5H3Zm12 0h6v5h-6ZM12 8v4m-6 4v-4h12v4',
 calc:'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 6h8v3H8ZM8 13h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1m4 0h.1',more:'M5 12h.1M12 12h.1M19 12h.1'
};

export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" width="1.24em" height="1.24em" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={name === "more" ? 3.6 : 1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
