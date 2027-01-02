/* How a file is shown in a list: its colour, and when it was there last. */
import { lang, t } from './strings';

/* The colour of a file by its kind, as the tiles of the start screen show it. */
export function toneOf(name: string) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (/^(ods|ots|fods|xlsx|xlsm|xltx|xltm|xls|xlt|csv|numbers)$/.test(ext)) return 'text-brand-sheet';
  if (/^(odp|otp|fodp|pptx|pptm|potx|potm|ppsx|ppsm|ppt|pot|pps|key)$/.test(ext)) return 'text-brand-slide';
  if (ext === 'pdf') return 'text-brand-pdf';
  if (/^(txt|md|markdown)$/.test(ext)) return 'text-on-surface-variant';
  return 'text-brand-text';
}

export function ago(time: number) {
  const words = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' });
  const minutes = Math.round((time - Date.now()) / 60000);
  if (minutes > -1) return t('shell.justNow');
  if (minutes > -60) return words.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours > -24) return words.format(hours, 'hour');
  const days = Math.round(hours / 24);
  if (days > -30) return words.format(days, 'day');
  return t('shell.onDate', { date: new Date(time).toLocaleDateString(lang()) });
}

/** The time of today, with the date on any other day. */
export function shortTime(at: number) {
  const date = new Date(at);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(lang(), { timeStyle: 'short', ...(!isToday && { dateStyle: 'medium' }) });
}
