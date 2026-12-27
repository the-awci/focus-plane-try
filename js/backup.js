const day = 86400000;
const interval = 14 * day;

export function backupReminder(getState, save, download) {
  const card = document.getElementById('backup-card');
  const last = document.getElementById('backup-last');
  let timer;
  function refresh() {
    clearTimeout(timer);
    const s = getState();
    const due = Math.max((s.lastBackupAt || s.backupSince)+interval, s.remindAfter || 0);
    card.hidden = !s.history.length || Date.now() < due;
    last.textContent = s.lastBackupAt
      ? 'Son dışa aktarma · ' + new Date(s.lastBackupAt).toLocaleDateString('tr-TR')
      : 'Henüz yedek dışa aktarılmadı.';
    if (card.hidden && s.history.length) {
      timer = setTimeout(refresh, Math.min(day,Math.max(1000,due-Date.now()+1)));
    }
  }
  document.getElementById('backup-export').addEventListener('click',download);
  document.getElementById('backup-later').addEventListener('click',() => {
    getState().remindAfter = Date.now()+3*day;
    save();
    refresh();
  });
  return refresh;
}
