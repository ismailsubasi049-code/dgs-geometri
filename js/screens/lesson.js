// "Once oku": bir konunun kisa anlatimi. Icerik data/formuller/<konu>.json -> lesson.
//
// Rota: #/oku/{branchId}/{topicId}. Her bolum: baslik, sekil, metin, cozumu kapali gelen
// bir ornek ve o bolumun alt konusuna giden "simdi coz" dugmesi.

import { el, emptyState, richText } from '../ui.js';
import { parseFigure } from '../svg.js';
import { loadLesson } from '../formulas.js';
import { loadAllQuestions } from '../packs.js';
import { getStat } from '../store.js';

function figureBox(source, label) {
  const figure = parseFigure(source, label);
  return figure ? el('div', { class: 'figure' }, figure) : null;
}

function exampleBox(example) {
  if (!example || !example.stem) return null;
  return el('div', { class: 'lesson-example' },
    el('div', { class: 'label' }, 'Örnek'),
    figureBox(example.stemFigure, 'Örnek sorunun şekli'),
    el('div', { class: 'lesson-text', html: richText(example.stem) }),
    el('details', { class: 'example-item' },
      el('summary', null, 'Çözümü göster'),
      figureBox(example.figure, 'Örnek çözümün şekli'),
      el('div', { class: 'example-solution', html: richText(example.solution || '') })));
}

export async function render(ctx) {
  const [, topicId = ctx.params[0]] = ctx.params;
  const [lesson, all] = await Promise.all([
    loadLesson(topicId).catch(() => null), loadAllQuestions(),
  ]);

  if (!lesson) {
    ctx.setTitle('Önce oku');
    return el('div', { class: 'stack' },
      emptyState('📖', 'Anlatım bulunamadı', 'Bu konunun kısa anlatımı henüz yazılmadı.'),
      el('button', { class: 'btn primary', on: { click: () => ctx.goHome() } }, 'Ana ekrana dön'));
  }

  ctx.setTitle(`${lesson.title} · önce oku`);
  const root = el('div', { class: 'stack' },
    lesson.intro ? el('div', { class: 'lesson-text', html: richText(lesson.intro) }) : null);

  lesson.sections.forEach((section, i) => {
    const own = all.filter((q) => section.subtopicId && q.subtopicId === section.subtopicId);
    const left = own.filter((q) => getStat(q.id).seen === 0).length;
    root.append(
      el('section', { class: 'card stack lesson-section' },
        el('h2', null, `${i + 1}. ${section.title}`),
        figureBox(section.figure, section.title),
        el('div', { class: 'lesson-text', html: richText(section.body) }),
        exampleBox(section.example),
        own.length > 0
          ? el('button', {
              class: `btn ${left > 0 ? 'primary' : ''}`,
              type: 'button',
              on: {
                click: () => ctx.navigate(`#/oturum/altkonu/${encodeURIComponent(section.subtopicId)}`),
              },
            }, left > 0 ? `Şimdi çöz: ${left} soru` : 'Bu bölümün soruları')
          : null));
  });
  return root;
}
