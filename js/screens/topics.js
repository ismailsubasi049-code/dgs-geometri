// Konu secimi - uc duzeyli: ders -> konu -> alt konu. Liste data/index.json'dan turer;
// yeni paket eklenince kendiliginden buyur. Alt konusu olan konu ara bir listeye acilir,
// olmayan dogrudan oturuma.
//
// Rota: #/konular/{branchId}/{topicId}. Ders parcasi olmayan eski baglantilar
// (#/konular/{topicId}) da calismaya devam eder.

import { el, emptyState } from '../ui.js';
import { listBranches, listTopics, loadAllQuestions } from '../packs.js';
import { loadLesson } from '../formulas.js';
import { getStat, MAX_BOX } from '../store.js';
import { isActive } from '../scheduler.js';

/**
 * Bir soru listesinin ilerleme ozeti.
 * remaining: su an havuza girecek soru sayisi.
 * pending: son denemesi yanlis olanlar - havuz bos olsa bile "tamamlandi" denemez.
 */
function progressOf(questions) {
  const entry = { total: questions.length, seen: 0, mastered: 0, remaining: 0, pending: 0 };
  for (const question of questions) {
    const stat = getStat(question.id);
    if (stat.seen > 0) entry.seen += 1;
    if (stat.box >= MAX_BOX) entry.mastered += 1;
    if (stat.lastWrong) entry.pending += 1;
    if (isActive(question)) entry.remaining += 1;
  }
  const share = (n) => (entry.total > 0 ? Math.round((n / entry.total) * 100) : 0);
  // Cubuk iki parcali: pekisen (koyu) + cozulmus ama henuz pekismemis (acik).
  entry.percent = share(entry.mastered);
  entry.seenPercent = share(entry.seen) - entry.percent;
  return entry;
}

/** Ilerleme cubuklu liste satiri. */
function progressRow({ title, sub, progress, disabled, onClick }) {
  return el('button', {
    class: 'row-item',
    type: 'button',
    disabled: Boolean(disabled),
    on: { click: onClick },
  },
    el('span', { class: 'grow' },
      el('div', { style: 'font-weight:600' }, title),
      el('div', { class: 'small muted' }, sub),
      el('div', { class: 'meter' }, 
        el('i', { class: 'ok', style: `width:${progress.percent}%` }),
        el('i', { class: 'seen', style: `width:${progress.seenPercent}%` }))
    ),
    el('span', { class: 'muted' }, '›')
  );
}

/** Cubugun iki rengi ne demek; listenin ustunde tek satir. */
function legend() {
  return el('div', { class: 'meter-legend small muted' },
    el('span', null, el('i', { class: 'ok' }), 'pekişti'),
    el('span', null, el('i', { class: 'seen' }), 'çözüldü'),
    el('span', null, el('i', null), 'çözülmedi'));
}

/** En ust duzey: ders listesi. Yalnizca derin baglantiyla #/konular'a gelinirse gorunur. */
function renderBranchList(ctx, branches, topics) {
  const list = el('div', { class: 'list' });

  for (const branch of branches) {
    const own = topics.filter((topic) => topic.branchId === branch.id);
    const count = own.reduce((sum, topic) => sum + topic.count, 0);

    list.append(
      el('button', {
        class: 'row-item',
        type: 'button',
        disabled: own.length === 0,
        on: { click: () => ctx.navigate(`#/konular/${encodeURIComponent(branch.id)}`) },
      },
        el('span', null, branch.emoji || '📘'),
        el('span', { class: 'grow' },
          el('div', { style: 'font-weight:600' }, branch.title),
          el('div', { class: 'small muted' }, own.length > 0
            ? `${own.length} konu · ${count} soru`
            : 'Soru paketleri henüz eklenmedi')
        ),
        el('span', { class: 'muted' }, '›')
      )
    );
  }

  return el('div', { class: 'stack' },
    el('div', { class: 'small muted' }, 'Hangi dersten çalışacaksın?'),
    list
  );
}

/** Orta duzey: bir dersin konu listesi. */
function renderTopicList(ctx, branchId, topics, byTopicId) {
  const list = el('div', { class: 'list' });

  for (const topic of topics) {
    const questions = byTopicId.get(topic.topicId) || [];
    const progress = progressOf(questions);
    const hasSubtopics = topic.subtopics.length > 0;

    const parts = [];
    parts.push(`${progress.seen} / ${progress.total} çözüldü`);
    if (progress.pending > 0) parts.push(`${progress.pending} yanlış`);

    list.append(progressRow({
      title: topic.topic,
      sub: parts.join(' · '),
      progress,
      disabled: progress.total === 0,
      onClick: () => ctx.navigate(hasSubtopics
        ? `#/konular/${encodeURIComponent(branchId)}/${encodeURIComponent(topic.topicId)}`
        : `#/oturum/konu/${encodeURIComponent(topic.topic)}`),
    }));
  }

  return el('div', { class: 'stack' },
    legend(),
    list
  );
}

/** Alt duzey: bir konunun alt konulari. */
function renderSubtopicList(ctx, topic, questions, lesson) {
  const bySubtopic = new Map();
  for (const question of questions) {
    if (!question.subtopicId) continue;
    if (!bySubtopic.has(question.subtopicId)) bySubtopic.set(question.subtopicId, []);
    bySubtopic.get(question.subtopicId).push(question);
  }

  const whole = progressOf(questions);
  const list = el('div', { class: 'list' });

  // Anlatimi olan konuda once okuma, sonra soru.
  if (lesson) {
    list.append(el('button', {
      class: 'row-item lesson-row',
      type: 'button',
      on: {
        click: () => ctx.navigate(
          `#/oku/${encodeURIComponent(topic.branchId)}/${encodeURIComponent(topic.topicId)}`),
      },
    },
      el('span', { class: 'grow' },
        el('div', { class: 'strong' }, 'Önce oku'),
        el('div', { class: 'small muted' },
          `${lesson.sections.length} bölüm, her birinde çözümlü örnek`
          + (lesson.minutes ? ` · ${lesson.minutes} dk` : ''))),
      el('span', { class: 'muted' }, '›')));
  }

  // Once "tamami" satiri: alt konu ayrimi yapmadan konunun tumunu cozmek icin.
  list.append(progressRow({
    title: 'Tüm konu',
    sub: `${whole.total} soru karışık · ${whole.remaining} çalışılacak`,
    progress: whole,
    disabled: whole.total === 0,
    onClick: () => ctx.navigate(`#/oturum/konu/${encodeURIComponent(topic.topic)}`),
  }));

  for (const { subtopicId, subtopic } of topic.subtopics) {
    const own = bySubtopic.get(subtopicId) || [];
    const progress = progressOf(own);

    // Havuz bosken bile yanlisi olan sorular varsa "tamamlandi" demek yaniltici olur;
    // onlar ayni gun geri gelmiyor ama tekrar sirasinda bekliyor.
    const tail = `${progress.seen} / ${progress.total} çözüldü`;
    let sub;
    if (progress.remaining > 0) sub = progress.pending > 0 ? `${tail} · ${progress.pending} yanlış` : tail;
    else if (progress.pending > 0) sub = `${progress.pending} yanlış tekrar bekliyor · ${tail}`;
    else sub = `Tamamlandı · ${tail}`;

    list.append(progressRow({
      title: subtopic,
      sub,
      progress,
      disabled: progress.total === 0,
      onClick: () => ctx.navigate(`#/oturum/altkonu/${encodeURIComponent(subtopicId)}`),
    }));
  }

  return el('div', { class: 'stack' },
    legend(),
    list
  );
}

export async function render(ctx) {
  const [branches, topics, all] = await Promise.all([
    listBranches(), listTopics(), loadAllQuestions(),
  ]);

  // Konu basina gercek soru listesi (index.json'daki count yerine yuklenen veri).
  const byTopicId = new Map();
  for (const question of all) {
    const key = question.topicId || question.topic;
    if (!byTopicId.has(key)) byTopicId.set(key, []);
    byTopicId.get(key).push(question);
  }

  const [first, second] = ctx.params;
  const branch = first ? branches.find((b) => b.id === first) : null;

  // Ders parcasi olmayan eski baglanti: ilk parca dogrudan konu kimligi olabilir.
  const topicId = second || (branch ? null : first);
  const topic = topicId ? topics.find((t) => t.topicId === topicId) : null;

  if (topic && topic.subtopics.length > 0) {
    ctx.setTitle(topic.topic);
    const lesson = await loadLesson(topic.topicId).catch(() => null);
    return renderSubtopicList(ctx, topic, byTopicId.get(topic.topicId) || [], lesson);
  }

  if (branch) {
    ctx.setTitle(branch.title);
    const own = topics.filter((t) => t.branchId === branch.id);

    if (own.length === 0) {
      return el('div', { class: 'stack' },
        emptyState('🧩', `${branch.title} soru paketleri henüz eklenmedi`,
          'Formül kartları hazır — konuya oradan bakabilirsin.'),
        el('button', {
          class: 'btn primary',
          on: { click: () => ctx.navigate(`#/formuller/${encodeURIComponent(branch.id)}`) },
        }, `${branch.title} formülleri`)
      );
    }

    return renderTopicList(ctx, branch.id, own, byTopicId);
  }

  ctx.setTitle('Konu seç');

  if (topics.length === 0) {
    return el('div', { class: 'stack' },
      emptyState('📭', 'Konu bulunamadı', 'Yüklü bir soru paketi yok.'),
      el('button', { class: 'btn primary', on: { click: () => ctx.goHome() } }, 'Ana ekrana dön')
    );
  }

  return renderBranchList(ctx, branches, topics);
}
