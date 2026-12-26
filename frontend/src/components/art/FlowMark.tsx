/** Each drawing uses a 32-unit grid. The accent is drawn last so the action reads at small sizes. */
const drawings = {
  signin:['M6 5h13v22H6z M10 16h1','M29 16H15m5-5-5 5 5 5'],
  verify:['M5 7h22v18H5z M8 12h8','m13 19 3 3 7-8'],
  sent:['M3 8h26v17H3z','m4 9 12 9L28 9'],
  resend:['M4 14h19v13H4z M5 15l9 6 8-6','M17 9a8 8 0 0112 4m0-7v7h-7'],
  validation:['M16 4 29 27H3z','M16 12v7m0 3v1'],
  failure:['M10 4h12l7 7v10l-7 7H10l-7-7V11z','m12 12 8 8m0-8-8 8'],
  success:['M16 3a13 13 0 100 26 13 13 0 000-26z','m9 16 5 5 10-11'],
  payroll:['M4 5h24v22H4z M4 12h24 M10 12v15','M14 17h9m-9 5h6'],
  treasury:['M3 12 16 4l13 8z M5 26h22','M8 15v8m8-8v8m8-8v8'],
  cheques:['M3 7h26v18H3z M22 8v16','M7 13h9m-9 5h6'],
  audit:['M6 3h15l5 5v12 M7 28V3 M10 10h8','M19 15a5 5 0 100 10 5 5 0 000-10zm4 9 5 5'],
  agents:['M5 5h8v8H5z M20 19h8v8h-8z','M9 16v7h8m7-7V9h-8'],
  issued:['M3 7h24v17H3z M8 12h9','m17 22 4 4 9-11'],
  locked:['M7 14h18v14H7z M10 13V9a6 6 0 0112 0v4','M16 19v4'],
  unlocked:['M6 15h19v12H6z M10 15V9a6 6 0 0112-1','M15 20v3'],
  veto:['M8 27V14l3-1V6l3-1 2 8V4h3l2 9V7l3 1 1 12-4 7z','M4 28h23'],
  redeemed:['M5 4h22v24l-4-2-4 2-4-2-4 2-6-2z','m10 14 4 4 8-9'],
  cancelled:['M4 7h24v18H4z','m9 21 14-11'],
  refunded:['M4 16h23v12H4z M9 22h8','M25 13a11 11 0 00-18-4m0-5v6h6'],
  gift:['M4 13h24v5H4z M7 18v10h18V18','M16 28V12c-12 1-11-12-4-7l4 7c9-13 15-4 5 0z'],
  claimed:['M4 14h22v5H4z M7 19v8h13','m18 23 4 4 7-8 M16 7v6m-5-5 3 3m7-3-3 3'],
  closed:['M4 11h24v16H4z M4 16h24','M11 7h10m-8 14h6'],
  fee:['M4 6h24v21H4z M8 11h6','m12 23 9-11m-9 3h.5m8 6h.5'],
  config:['M4 8h24M4 16h24M4 24h24','M10 5v6m12 2v6m-9 2v6'],
  paused:['M4 16a12 12 0 1024 0 12 12 0 10-24 0z','M12 11v10m8-10v10'],
  resumed:['M4 16a12 12 0 1024 0 12 12 0 10-24 0z','m13 10 9 6-9 6z'],
  funding:['M4 17v10h24V17 M8 22h5','M16 3v16m-6-6 6 6 6-6'],
  history:['M5 12a12 12 0 112 13 M4 5v8h8','M17 9v8l6 3'],
  report:['M7 3h13l6 7v18H7z M20 4v7h6','M11 23v-4m5 4v-7m5 7v-9'],
  privateRun:['M3 6h21v18H3z M7 11h7','M16 19h13v10H16z M19 18v-3a4 4 0 018 0v3'],
  passkey:['M5 14a7 7 0 1014 0 7 7 0 10-14 0z M10 14h1','M18 18l10 10m-6-6 3-3m0 6 3-3'],
  reserve:['M4 14h24v13H4z M8 19h4','M9 11V7h15v4m-11-7h8'],
  inbox:['M4 21 8 7h16l4 14v6H4z','M5 19h7l2 4h5l2-4h6'],
  network:['M16 3a13 13 0 100 26 13 13 0 000-26z M4 16h24','M16 4c-8 6-8 18 0 24 8-6 8-18 0-24z'],
  missing:['M4 6h23v15H4z M8 11h6','M21 18a4 4 0 100 8 4 4 0 000-8zm3 7 4 4'],
  recipients:['M12 5a5 5 0 100 10 5 5 0 000-10z M3 27c0-13 18-13 18 0','M24 12v9m-4-4h9'],
  expired:['M7 4h18M7 28h18 M9 5c0 8 4 8 7 11-3 3-7 3-7 11m14-22c0 8-4 8-7 11 3 3 7 3 7 11','M13 9h6m-7 15 4-4 4 4'],
  notification:['M5 23h22l-3-5v-5a8 8 0 00-16 0v5z','M13 26q3 5 6 0'],
  transfer:['M3 10h23l-6-6','M29 22H6l6 6'],
} as const;
export type MarkName=keyof typeof drawings;
export function FlowMark({name,className=''}:{name:MarkName;className?:string}){
  const [outline,action]=drawings[name];
  return <svg className={'flow-mark '+className} data-mark={name} aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={outline}/><path className="mark-action" d={action} pathLength="1"/>
  </svg>;
}
