// Ana ekran: gunun durumu, seri, calisma modlari ve ders basina konu/formul girisleri.
//
// Ders (Matematik / Geometri) ayrimi veriden gelir: uc ders eklenirse bu dosya degismez.

import { el, fmtNet, dayKey, daysBetween } from '../ui.js';
import {
  overview, dailyPlan, setShortDay, DAILY_MIXES, GROUP_LABELS, SHORT_DAY,
} from '../scheduler.js';
import { listBranches, listExams, loadAllQuestions } from '../packs.js';
import { listFormulaBranches, listFormulaSets } from '../formulas.js';
import {
  isPersistent, listExamResults, getStat, getActiveExam, setSetting,
} from '../store.js';
import { scoreOf } from '../exam.js';
import { backupReminder } from '../backup.js';

/** Iki index dosyasindaki ders listelerini sirayi bozmadan birlestirir. */
function mergeBranches(fromPacks, fromFormulas) {
  const merged = [...fromPacks];
  for (const branch of fromFormulas) {
    if (!merged.some((entry) => entry.id === branch.id)) merged.push(branch);
  }
  return merged;
}

/** Gunluk rutinin agirligi. Sete baslandiysa secim yarinki setten itibaren gecerlidir. */
function mixPicker(data) {
  let mix = data.dailyMix;
  const note = el('div', { class: 'small muted' });
  const buttons = Object.entries(DAILY_MIXES).map(([key, { label }]) => el('button', {
    class: 'mix-btn',
    type: 'button',
    on: {
      click: () => {
        mix = key;
        setSetting('dailyMix', key);
        sync();
      },
    },
  }, label));

  function sync() {
    Object.keys(DAILY_MIXES).forEach((key, i) => {
      buttons[i].setAttribute('aria-pressed', key === mix ? 'true' : 'false');
    });
    const later = data.dailyStarted && mix !== data.dailyMixToday;
    const plan = dailyPlan(mix, later ? data.settings.dailyCount : data.dailyTarget);
    const text = ['mat', 'mantik', 'geo'].map((group) => `${plan[group]} ${GROUP_LABELS[group]}`).join(' · ');
    note.textContent = later ? `Yarından itibaren: ${text}` : text;
  }

  sync();
  return el('div', { class: 'mix' },
    el('div', { class: 'mix-row', role: 'group', 'aria-label': 'Günlük rutinin ağırlığı' }, buttons), note);
}

/**
 * Vakit olmayan gun icin: tek dokunusla 5 soruluk set acilir. Sete baslandiktan sonra
 * cikmaz - yarim kalan rutin zaten kaldigi yerden devam ediyor.
 */
function shortDayButton(ctx, data) {
  if (data.total === 0 || data.dailyDone > 0 || data.settings.dailyCount <= SHORT_DAY) return null;
  return el('button', {
    class: 'btn short-day',
    type: 'button',
    on: {
      click: () => {
        setShortDay(!data.shortDay);
        ctx.navigate(data.shortDay ? location.hash : '#/oturum/gunluk');
      },
    },
  }, data.shortDay
    ? `Normal güne dön: ${data.settings.dailyCount} soru`
    : `Kısa gün: ${SHORT_DAY} soru`);
}

export async function render(ctx) {
  ctx.setTitle('DGS Matematik');

  const data = await overview();
  // Formuller bolumu soru paketlerinden bagimsiz; okunamazsa ana ekran yine acilir.
  const [packBranches, formulaSets, formulaBranches, exams] = await Promise.all([
    listBranches().catch(() => []),
    listFormulaSets().catch(() => []),
    listFormulaBranches().catch(() => []),
    listExams().catch(() => []),
  ]);
  const questions = await loadAllQuestions();
  const examResults = listExamResults();
  const branches = mergeBranches(packBranches, formulaBranches);

  const root = el('div', { class: 'stack' });

  if (!isPersistent()) {
    root.append(el('div', { class: 'error small' },
      'Son kayıt denemesi başarısız oldu — tarayıcı depolamayı engelliyor olabilir. '
      + 'Uygulama yazmayı denemeye devam ediyor ama çözdüklerin kalıcı olmayabilir.'));
  }

  // Haftada bir: uzun suredir yedek alinmadiysa hatirlat.
  const reminder = backupReminder();
  if (reminder) root.append(reminder);

  // ---------- gunun durumu: tek ana eylem ----------

  const dailyDone = Math.min(data.dailyDone, data.dailyTotal);
  const dailyPercent = data.dailyTotal > 0 ? (dailyDone / data.dailyTotal) * 100 : 0;
  const dailyFinished = data.dailyTotal > 0 && dailyDone >= data.dailyTotal;
  const daysLeft = data.examDate ? daysBetween(dayKey(), data.examDate) : null;

  root.append(
    el('div', { class: 'hero' },
      el('div', { class: 'hero-top' },
        daysLeft !== null && daysLeft >= 0
          ? el('span', null, daysLeft === 0 ? 'Sınav bugün' : ['Sınava ', el('strong', null, `${daysLeft} gün`)])
          : el('span', null, 'Bugün'),
        el('span', null, '🔥 ', el('strong', null, `${data.streak.current} gün`), ' seri')
      ),
      el('div', { class: 'hero-main' },
        el('div', { class: 'big' }, `${dailyDone} / ${data.dailyTotal}`),
        el('div', { class: 'small muted' }, dailyFinished
          ? `${data.shortDay ? 'Kısa gün' : 'Bugünkü rutin'} tamam, ${data.dailyCorrect} doğru`
          : data.shortDay ? 'kısa gün' : 'bugünkü soru')
      ),
      el('div', { class: 'progressbar' }, el('i', { style: `width:${dailyPercent}%` })),
      mixPicker(data),
      el('button', {
        class: `btn ${dailyFinished ? '' : 'primary'}`,
        type: 'button',
        disabled: data.total === 0,
        on: { click: () => ctx.navigate('#/oturum/gunluk') },
      }, dailyFinished ? 'Günlük rutini tekrar aç' : dailyDone > 0 ? 'Devam et' : data.shortDay ? 'Kısa güne başla' : 'Günlük rutine başla'),
      shortDayButton(ctx, data)
    )
  );

  // ---------- kisa yollar ----------

  const tile = ({ value, title, disabled, hash }) => el('button', {
    class: 'tile', type: 'button', disabled: Boolean(disabled), on: { click: () => ctx.navigate(hash) },
  }, el('span', { class: 'tile-value' }, value), el('span', { class: 'tile-title' }, title));

  root.append(
    el('div', { class: 'tiles' },
      tile({
        value: String(data.wrongCount), title: 'Yanlışlarım',
        disabled: data.wrongCount === 0, hash: '#/oturum/yanlis',
      }),
      tile({
        value: `${data.settings.testMinutes} dk`, title: '10 soruluk mini test',
        disabled: data.total === 0, hash: '#/oturum/test',
      }))
  );

  // ---------- denemeler ----------

  if (exams.length > 0) {
    const last = examResults[0] ? scoreOf(examResults[0]) : null;
    const active = exams.map((exam) => getActiveExam(exam.id)).find(Boolean);
    const before = examResults[1] ? scoreOf(examResults[1]) : null;
    root.append(
      el('button', { class: 'row-item', type: 'button', on: { click: () => ctx.navigate('#/denemeler') } },
        el('span', { class: 'grow' },
          el('div', { class: 'strong' }, 'Deneme sınavları'),
          el('div', { class: 'small muted' }, active
            ? `Yarım deneme var: ${active.answered} / ${active.total} cevaplı`
            : last
            ? (before ? `Son iki net: ${fmtNet(before.net)} → ${fmtNet(last.net)}` : `Son net: ${fmtNet(last.net)}`)
            : `${exams.length} deneme, henüz çözülmedi`)),
        el('span', { class: 'muted' }, '›'))
    );
  }

  // ---------- ders basina tek kart: ilerleme + konu ve formul girisi ----------

  for (const branch of branches) {
    const topics = data.topics.filter((topic) => topic.branchId === branch.id);
    const sets = formulaSets.filter((set) => set.branchId === branch.id);
    if (topics.length === 0 && sets.length === 0) continue;

    const names = new Set(topics.map((topic) => topic.topicId));
    const own = questions.filter((q) => names.has(q.topicId));
    const seen = own.filter((q) => getStat(q.id).seen > 0).length;

    root.append(
      el('div', { class: 'card branch-card' },
        el('div', { class: 'branch-head' },
          el('span', { class: 'strong' }, branch.title),
          el('span', { class: 'small muted' }, `${seen} / ${own.length} soru çözüldü`)),
        el('div', { class: 'meter' },
          el('i', { style: `width:${own.length > 0 ? (seen / own.length) * 100 : 0}%` })),
        el('div', { class: 'btn-row' },
          el('button', {
            class: 'btn', type: 'button', disabled: topics.length === 0,
            on: { click: () => ctx.navigate(`#/konular/${encodeURIComponent(branch.id)}`) },
          }, 'Konular'),
          sets.length > 0
            ? el('button', {
                class: 'btn', type: 'button',
                on: { click: () => ctx.navigate(`#/formuller/${encodeURIComponent(branch.id)}`) },
              }, 'Formüller')
            : null))
    );
  }

  // ---------- alt satir ----------

  root.append(
    el('button', {
      class: 'row-item',
      type: 'button',
      style: 'margin-top:6px',
      on: { click: () => ctx.navigate('#/istatistik') },
    },
      el('span', { class: 'grow' },
        el('div', null, 'İstatistik ve ayarlar'),
        el('div', { class: 'small muted' },
          `${data.summary.seen} soru denendi · ${data.summary.mastered} tanesi pekişti`)
      ),
      el('span', { class: 'muted' }, '›')
    )
  );

  if (data.total === 0) {
    root.append(el('div', { class: 'error small' },
      'Hiç soru yüklenemedi. data/index.json ve paket dosyalarını kontrol et.'));
  }

  return root;
}
