// Soru paketlerini yukler ve bellekte tutar.
//
// Genisleme noktasi: data/index.json. Yeni bir paket eklemek icin data/packs/ altina JSON
// koymak ve index.json'a bir kayit satiri yazmak yeterli - bu dosya dahil hicbir kod degismez.
//
// Bir paketin sorulari ortak koklu bloklar halinde de yazilabilir: paketin ustundeki blocks
// dizisi kokleri bir kez tanimlar, soru blockId ile bagi kurar. Kok yukleme sirasinda soruya
// cozulerek yapistirilir (block alani), boylece her tuketici kendi kendine yeten soru alir.
//
// Bir paket ya bir konunun tamami (duz konu) ya da bir alt konudur. Alt konu paketinde
// index.json kaydinda subtopicId/subtopic alanlari bulunur; duz konuda bulunmaz.
//
// Konularin ustunde bir ders (brans) duzeyi var: index.json'daki branches dizisi. Her konu
// bir branchId tasir; yazmayan konu geometri sayilir, boylece eski veri kirilmaz.
//
// Deneme paketi (index kaydinda mode: "deneme") ogrenme havuzunun DISINDADIR:
// loadAllQuestions ve listTopics onu atlar, boylece gunluk rutin, mini test, Yanlislarim,
// konu listeleri ve istatistik deneme sorularini hic gormez. Deneme yalnizca loadExam ile
// yuklenir ve kaynak sirasiyla cozulur (js/exam.js).

const INDEX_URL = './data/index.json';
const DATA_ROOT = './data/';

/** branchId yazmayan eski kayitlarin dustugu ders. */
const DEFAULT_BRANCH = 'geo';

let indexPromise = null;
const packPromises = new Map();
const questionsById = new Map();
/** Paket duzeyindeki soru disi alanlar (deneme bolumleri): packId -> { sections, durationMin } */
const packMeta = new Map();

/** Deneme paketi mi? Karar index kaydindan verilir; paket dosyasindaki mode dekoratif. */
export function isExam(entry) {
  return Boolean(entry) && entry.mode === 'deneme';
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${url} yüklenemedi (HTTP ${response.status})`);
  return response.json();
}

/** data/index.json - paket kayitlari. */
export function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson(INDEX_URL).then((data) => {
      const packs = Array.isArray(data.packs) ? data.packs : [];
      // topics dizisi konu sirasini ve kararli konu id'sini verir; yoksa paketlerden turetilir.
      const topics = Array.isArray(data.topics) ? data.topics : [];
      const branches = Array.isArray(data.branches) ? data.branches : [];
      return {
        schemaVersion: data.schemaVersion || 1, examDate: data.examDate || null, branches, topics, packs,
      };
    }).catch((error) => {
      indexPromise = null; // sonraki denemede tekrar sansi olsun
      throw error;
    });
  }
  return indexPromise;
}

/**
 * Paketin ortak kok bloklari: id -> { id, label, stem, figure }.
 * Kimligi ya da kok metni olmayan blok kullanilamaz; atlanir. Blok yazmayan paket
 * (bagimsiz sorulardan olusan her paket) bos bir Map alir, asagisi degismez.
 */
function indexBlocks(data, packId) {
  const blocks = new Map();
  const raw = Array.isArray(data.blocks) ? data.blocks : [];

  for (const block of raw) {
    if (!block || !block.id || !block.stem) {
      console.warn(`Blok atlandı (${packId} / ${(block && block.id) || '?'}): id ya da stem yok`);
      continue;
    }
    blocks.set(block.id, {
      id: block.id,
      label: block.label || null,
      stem: block.stem,
      figure: block.figure || null,
    });
  }
  return blocks;
}

/** Bir sorunun kullanilabilir olmasi icin gereken en az alanlar. */
function isValidQuestion(question, packId, blocks) {
  const problems = [];
  if (!question.id) problems.push('id yok');
  if (!question.stem) problems.push('stem yok');
  if (!question.asks) problems.push('asks yok');
  if (!Array.isArray(question.choices) || question.choices.length < 2) problems.push('choices eksik');
  if (!Number.isInteger(question.answer)) problems.push('answer tam sayı değil');
  else if (Array.isArray(question.choices) &&
           (question.answer < 0 || question.answer >= question.choices.length)) {
    problems.push('answer aralık dışı');
  }
  // Blogu bulunamayan soru koksuz kalirdi; koksuz bir blok sorusu cevaplanamaz,
  // o yuzden eksik zorunlu alan gibi disarida birakilir.
  if (question.blockId && !blocks.has(question.blockId)) {
    problems.push(`blockId bulunamadı (${question.blockId})`);
  }

  if (problems.length > 0) {
    console.warn(`Soru atlandı (${packId} / ${question.id || '?'}): ${problems.join(', ')}`);
    return false;
  }
  return true;
}

/** Tek bir paketi yukler; sorular id ile aranabilir hale gelir. */
export function loadPack(entry) {
  const id = entry.id;
  if (!packPromises.has(id)) {
    const promise = fetchJson(DATA_ROOT + entry.file).then((data) => {
      const blocks = indexBlocks(data, id);
      const raw = Array.isArray(data.questions) ? data.questions : [];
      const questions = raw.filter((q) => isValidQuestion(q, id, blocks)).map((q) => ({
        ...q,
        packId: id,
        topic: q.topic || entry.topic || entry.title,
        topicId: q.topicId || entry.topicId || null,
        // Alt konu paketinde her sorunun alt konusu paketten devralinir.
        subtopicId: q.subtopicId || entry.subtopicId || null,
        subtopic: q.subtopic || entry.subtopic || null,
        // Ortak kok burada cozulur: soru nesnesi tek basina tasinabilir hale gelir
        // (kaydedilmis oturum, Yanlislarim, mini test - hepsi soruyu baglamsiz alir).
        block: q.blockId ? blocks.get(q.blockId) : null,
      }));
      for (const question of questions) questionsById.set(question.id, question);
      packMeta.set(id, {
        sections: Array.isArray(data.sections) ? data.sections : [],
        durationMin: Number(data.durationMin) || null,
      });
      return questions;
    }).catch((error) => {
      packPromises.delete(id);
      throw error;
    });
    packPromises.set(id, promise);
  }
  return packPromises.get(id);
}

/**
 * Ogrenme havuzundaki tum paketleri yukler (deneme paketleri haric - bkz. dosya basi).
 * Bir paket bozuksa digerleri yine calisir.
 */
export async function loadAllQuestions() {
  const packs = (await loadIndex()).packs.filter((pack) => !isExam(pack));
  const results = await Promise.allSettled(packs.map(loadPack));

  const questions = [];
  for (let i = 0; i < results.length; i++) {
    if (results[i].status === 'fulfilled') {
      questions.push(...results[i].value);
    } else {
      console.error(`Paket yüklenemedi: ${packs[i].id}`, results[i].reason);
    }
  }
  return questions;
}

/** Sinav gunu (YYYY-MM-DD) ya da null; ana ekrandaki geri sayim icin. */
export async function getExamDate() {
  return (await loadIndex()).examDate;
}

/** Yalnizca belirli paketlerin sorulari. */
export async function loadQuestionsFromPacks(packIds) {
  const { packs } = await loadIndex();
  const wanted = packs.filter((p) => packIds.includes(p.id));
  const lists = await Promise.all(wanted.map(loadPack));
  return lists.flat();
}

/**
 * Ders listesi. branches yazilmamissa konularin branchId'lerinden turetilir, boylece
 * eski bir index.json ile de calisir.
 * Donen her kayit: { id, title, emoji }
 */
export async function listBranches() {
  const { branches, topics } = await loadIndex();
  if (branches.length > 0) return branches;

  const seen = new Map();
  for (const topic of topics) {
    const id = topic.branchId || DEFAULT_BRANCH;
    if (!seen.has(id)) seen.set(id, { id, title: id, emoji: '📘' });
  }
  return [...seen.values()];
}

/**
 * Konu basina paket, alt konu ve soru sayisi - konu secim ekrani bunu kullanir.
 * Donen her kayit: { topicId, topic, branchId, packIds, count, subtopics[] }
 * subtopics bos ise o konu duzdur (alt konusu yoktur).
 */
export async function listTopics() {
  const { topics, packs } = await loadIndex();
  const byId = new Map();

  // Once index.json'daki sirayi kur, sonra paketleri ilgili konuya dagit.
  for (const topic of topics) {
    byId.set(topic.id, {
      topicId: topic.id,
      topic: topic.title,
      branchId: topic.branchId || DEFAULT_BRANCH,
      packIds: [],
      count: 0,
      subtopics: [],
    });
  }

  for (const pack of packs) {
    // Deneme konu listesine girmez; ana ekranda kendi kartiyla acilir.
    if (isExam(pack)) continue;
    const title = pack.topic || pack.title;
    // topicId yoksa (eski sema) gorunen ad kimlik yerine gecer.
    const id = pack.topicId || title;
    if (!byId.has(id)) {
      byId.set(id, {
        topicId: id,
        topic: title,
        branchId: pack.branchId || DEFAULT_BRANCH,
        packIds: [],
        count: 0,
        subtopics: [],
      });
    }

    const entry = byId.get(id);
    const count = pack.count || 0;
    entry.packIds.push(pack.id);
    entry.count += count;

    // Birden cok alt konuya yayilan paket index kaydinda subtopics[] listesi tasir;
    // her ogesi bir satir acar. Satir sayimi sorulardan yapildigi icin count yok.
    const rows = Array.isArray(pack.subtopics) && pack.subtopics.length > 0
      ? pack.subtopics.map((item) => ({ ...item, count: null }))
      : (pack.subtopicId ? [{ subtopicId: pack.subtopicId, subtopic: pack.subtopic, count }] : []);
    for (const row of rows) {
      if (!row.subtopicId || entry.subtopics.some((s) => s.subtopicId === row.subtopicId)) continue;
      entry.subtopics.push({
        subtopicId: row.subtopicId,
        subtopic: row.subtopic || pack.title,
        packId: pack.id,
        count: row.count,
      });
    }
  }

  // topics'te yazili ama paketi olmayan konu listede gorunmesin.
  return [...byId.values()].filter((entry) => entry.packIds.length > 0);
}

/**
 * Deneme paketlerinin index kayitlari, index sirasiyla. Konunun dali da eklenir
 * (ana ekran denemeyi kendi dalinin altinda gosterir).
 * Donen her kayit: index kaydi + { branchId, durationMin }
 */
export async function listExams() {
  const { topics, packs } = await loadIndex();
  return packs.filter(isExam).map((pack) => {
    const topic = topics.find((t) => t.id === pack.topicId);
    return {
      ...pack,
      branchId: (topic && topic.branchId) || pack.branchId || DEFAULT_BRANCH,
      durationMin: Number(pack.durationMin) || null,
    };
  });
}

/**
 * Tek bir denemeyi cozulmeye hazir yukler. Sorular dosyadaki sirayla gelir - deneme
 * sirasi sabittir, karistirilmaz. Sure index kaydindan, yoksa paket dosyasindan.
 * Paket bulunamazsa null.
 */
export async function loadExam(packId) {
  const exams = await listExams();
  const entry = exams.find((pack) => pack.id === packId);
  if (!entry) return null;

  const questions = await loadPack(entry);
  const meta = packMeta.get(packId) || { sections: [], durationMin: null };
  return {
    entry,
    questions,
    sections: meta.sections,
    durationMin: entry.durationMin || meta.durationMin || questions.length * 1.5,
  };
}

/**
 * Tum deneme paketlerinin sorulari. Yalnizca Yanlislarim kullanir: sonuc ekranindan
 * elle eklenen deneme yanlislari orada cozulur. Bozuk paket digerlerini engellemez.
 */
export async function loadExamQuestions() {
  const exams = await listExams();
  const results = await Promise.allSettled(exams.map(loadPack));
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
}

/** Yuklenmis sorulardan id ile arama. Once ilgili paketin yuklenmis olmasi gerekir. */
export function getLoadedQuestion(id) {
  return questionsById.get(id) || null;
}

/** Verilen id'lerin sorularini dondurur; eksik olanlari (silinmis paket) atlar. */
export async function resolveQuestions(ids) {
  if (ids.some((id) => !questionsById.has(id))) await loadAllQuestions();
  return ids.map((id) => questionsById.get(id)).filter(Boolean);
}
