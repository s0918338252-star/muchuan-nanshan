// 民國 0850809 或西元 1996-08-09 都接受
export function toIso(v) {
  const x = String(v).trim(); let m = /^(\d{2,3})[./-]?(\d{2})[./-]?(\d{2})$/.exec(x), y;
  if (m && x.replace(/\D/g, '').length <= 7) y = +m[1] + 1911; else { m = /^(\d{4})[./-]?(\d{1,2})[./-]?(\d{1,2})$/.exec(x); y = m && +m[1]; }
  if (!m) return '';
  const iso = `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, d = new Date(`${iso}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : '';
}
