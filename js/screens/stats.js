// Istatistik, ayarlar ve yedekleme.
//
// Ilerleme localStorage'da duruyor; tarayici verisi temizlenirse gider.
// Bu yuzden disa/ice aktarma burada.

import { el, dayKey, fmtTime } from '../ui.js';
import { loadAllQuestions } from '../packs.js';
import { downloadBackup, pickAndRestore } from '../backup.js';
import { MAX_QUESTION_MS } from '../timing.js';
import * as store from '../store.js';

function statBox(label, value, hint = null) {
  return el('div', { class: 'stat' },
    el('div', { class: 'k' }, label),
    el('div', { class: 'v' }, String(value)),
    hint ? el('div', { class: 'small muted' }, hint) : null
  );
}

function settingsSection(onChanged) {
  const settings = store.getSettings();

  const dailyInput = el('input', {
    type: 'number', min: '3', max: '40', step: '1', value: String(settings.dailyCount),
    on: {
      change: (event) => {
        const value = Math.min(40, Math.max(3, Number(event.target.value) || 10));
        event.target.value = String(value);
        store.setSetting('dailyCount', value);
        onChanged();
      },
    },
  });

  const minutesInput = el('input', {
    type: 'number', min: '3', max: '60', step: '1', value: String(settings.testMinutes),
    on: {
      change: (event) => {
        const value = Math.min(60, Math.max(3, Number(event.target.value) || 12));
        event.target.value = String(value);
        store.setSetting('testMinutes', value);
        onChanged();
      },
    },
  });

  const instantInput = el('input', {
    type: 'checkbox',
    checked: settings.instantChoices,
    on: { change: (event) => store.setSetting('instantChoices', event.target.checked) },
  });

  const timerInput = el('input', {
    type: 'checkbox',
    checked: settings.showQuestionTimer,
    on: { change: (event) => store.setSetting('showQuestionTimer', event.target.checked) },
  });

  const triageInput = el('input', {
    type: 'checkbox',
    checked: settings.triageWarning,
    on: { change: (event) => store.setSetting('triageWarning', event.target.checked) },
  });

  const triageMinutesInput = el('input', {
    type: 'number', min: '1', max: '3', step: '1', value: String(settings.triageMinutes),
    on: {
      change: (event) => {
        const value = Math.min(3, Math.max(1, Number(event.target.value) || 2));
        event.target.value = String(value);
        store.setSetting('triageMinutes', value);
      },
    },
  });

  return el('div', { class: 'stack' },
    el('h2', { style: 'font-size:1rem' }, 'Ayarlar'),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Günlük soru sayısı'),
        el('div', { class: 'small muted' }, 'Günlük rutinde kaç soru gelsin')),
      dailyInput
    ),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Mini test süresi'),
        el('div', { class: 'small muted' }, 'Dakika cinsinden geri sayım')),
      minutesInput
    ),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Şıkları hemen aç'),
        el('div', { class: 'small muted' },
          'Kapalıyken şıklar "Soru ne istiyor?" satırını açana kadar pasif kalır')),
      instantInput
    ),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Soru sayacını göster'),
        el('div', { class: 'small muted' },
          'Açıkken o sorunun süresi köşede görünür; kapalıyken ölçüm arka planda sürer')),
      timerInput
    ),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Triyaj uyarısı'),
        el('div', { class: 'small muted' },
          'Eşiği aşınca bir kez sade bir hatırlatma çıkar. Sayaç kapalıyken de çalışır')),
      triageInput
    ),
    el('label', { class: 'switch-row' },
      el('span', { class: 'grow' },
        el('div', null, 'Triyaj eşiği'),
        el('div', { class: 'small muted' }, 'Dakika — bir soruda bu süreyi aşınca uyarı çıkar')),
      triageMinutesInput
    )
  );
}

/** "Son yedek" satiri: hatirlatmanin saydigi gunle ayni kaynaktan gelir. */
function lastBackupLine() {
  const { lastAt, sinceDays } = store.backupStatus();
  if (!lastAt) return 'Henüz hiç yedek almadın.';
  if (sinceDays === 0) return 'Son yedek: bugün.';
  if (sinceDays === 1) return 'Son yedek: dün.';
  return `Son yedek: ${sinceDays} gün önce.`;
}

/**
 * Sure kayitlarinin nereden basladigi. Sinira takilip dusen kayit sessizce gitmesin:
 * verinin hangi tarihten itibaren tam oldugu buradan gorunur.
 */
function timingsLine() {
  const { count, oldestAt, dropped } = store.timingsInfo();
  if (count === 0) return null;

  // fmtDay gecmis tarihleri "bugun" diye ozetliyor (ileriye donuk yazilmis);
  // burada aranan tam tersi, kaydin ne kadar geriye gittigi.
  const oldest = oldestAt
    ? new Date(oldestAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })
    : null;
  const text = `Süre kaydı: ${count} kayıt${oldest ? ` · en eskisi ${oldest}` : ''}.`
    + (dropped > 0 ? ` Sınıra takılan ${dropped} eski kayıt düştü.` : '');

  return el('div', { class: 'small muted' }, text);
}

function backupSection(rerender) {
  const status = el('div', { class: 'small muted' }, lastBackupLine());

  const exportButton = el('button', {
    class: 'btn',
    type: 'button',
    on: {
      click: () => {
        downloadBackup();
        status.textContent = 'Yedek indirildi.';
      },
    },
  }, '⬇ Yedeği indir');

  const importButton = el('button', {
    class: 'btn',
    type: 'button',
    on: {
      click: () => {
        pickAndRestore((message, ok) => {
          status.textContent = message;
          if (ok) rerender();
        });
      },
    },
  }, '⬆ Yedekten geri yükle');

  const resetButton = el('button', {
    class: 'btn danger',
    type: 'button',
    on: {
      click: () => {
        const ok = window.confirm(
          'Tüm ilerleme silinecek: çözüm geçmişi, seri, tekrar takvimi, süre kayıtları ve deneme sonuçları. '
          + 'Bu geri alınamaz. Emin misin?'
        );
        if (!ok) return;
        store.resetAll();
        status.textContent = 'İlerleme sıfırlandı.';
        rerender();
      },
    },
  }, 'İlerlemeyi sıfırla');

  return el('div', { class: 'stack' },
    el('h2', { style: 'font-size:1rem' }, 'Yedekleme'),
    el('div', { class: 'small muted' },
      'İlerleme telefonun tarayıcısında saklanıyor. Tarayıcı verilerini temizlersen ya da telefon değiştirirsen gider — arada bir yedek al.'),
    exportButton,
    importButton,
    status,
    timingsLine(),
    el('div', { style: 'height:8px' }),
    resetButton
  );
}

export async function render(ctx) {
  ctx.setTitle('İstatistik ve ayarlar');

  const all = await loadAllQuestions();
  // Yalniz ogrenme sorulari: Yanlislarim'a eklenip cozulen deneme sorulari sayilmaz.
  const summary = store.summary(new Set(all.map((q) => q.id)));
  const streak = store.getStreak();
  const today = dayKey();

  const accuracy = summary.attempts > 0
    ? Math.round((summary.correct / summary.attempts) * 100)
    : 0;
  const dueToday = all.filter((q) => store.isDue(q.id, today)).length;

  const root = el('div', { class: 'stack' });

  root.append(
    el('div', { class: 'stat-grid' },
      statBox('Doğruluk', `%${accuracy}`, `${summary.correct} / ${summary.attempts} deneme`),
      statBox('Denenen soru', `${summary.seen} / ${all.length}`),
      statBox('Pekişen', summary.mastered, '5. kutuya ulaşan'),
      statBox('Tekrar bekleyen', summary.pending, 'yanlış listesinde'),
      statBox('Bugün vadesi gelen', dueToday),
      statBox('Seri', `${streak.current} gün`, `en iyi: ${streak.best}`)
    )
  );

  // Konu bazinda dogruluk
  const byTopic = new Map();
  for (const question of all) {
    const stat = store.getStat(question.id);
    if (!byTopic.has(question.topic)) byTopic.set(question.topic, { correct: 0, attempts: 0, total: 0 });
    const entry = byTopic.get(question.topic);
    entry.total += 1;
    entry.correct += stat.correct;
    entry.attempts += stat.correct + stat.wrong;
  }

  // Konu basina ortalama sure; 15 dakikayi asan kayit (unutulmus ekran) ortalamaya girmez.
  const topicOf = new Map(all.map((q) => [q.id, q.topic]));
  const timeByTopic = new Map();
  for (const record of store.allTimings()) {
    const topic = topicOf.get(record.qid);
    if (!topic || !(record.ms > 0) || record.ms > MAX_QUESTION_MS) continue;
    const entry = timeByTopic.get(topic) || { ms: 0, n: 0 };
    entry.ms += record.ms;
    entry.n += 1;
    timeByTopic.set(topic, entry);
  }

  // En zayif konu basta: ekrana bakinca ilk goruleni calismak yeter.
  const topicRows = [...byTopic.entries()]
    .filter(([, entry]) => entry.attempts > 0)
    .sort(([, a], [, b]) => a.correct / a.attempts - b.correct / b.attempts);

  if (topicRows.length > 0) {
    const list = el('div', { class: 'list' });
    for (const [topic, entry] of topicRows) {
      const percent = Math.round((entry.correct / entry.attempts) * 100);
      const time = timeByTopic.get(topic);
      list.append(
        el('div', { class: 'card' },
          el('div', { style: 'display:flex;justify-content:space-between;gap:10px' },
            el('span', null, topic),
            el('span', { class: 'strong' }, `%${percent}`)),
          el('div', { class: 'meter' },
            el('i', {
              class: percent >= 80 ? 'ok' : percent >= 65 ? 'warn' : 'bad',
              style: `width:${percent}%`,
            })),
          el('div', { class: 'small muted', style: 'margin-top:6px' },
            time ? `Soru başına ${fmtTime(time.ms / time.n / 1000)} · ` : '', `${entry.attempts} cevap`)
        )
      );
    }
    root.append(el('h2', { style: 'font-size:1rem;margin-top:6px' }, 'Konular, en zayıftan başlayarak'), list);
  }

  root.append(
    el('div', { style: 'height:8px' }),
    settingsSection(() => {}),
    el('div', { style: 'height:8px' }),
    backupSection(() => location.reload())
  );

  return root;
}
