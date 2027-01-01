// Hangi soru ne zaman gelecek? Dort modun soru listesini bu dosya kurar.
// Ogrenme modlarinda sira: once vadesi gelen tekrarlar, sonra geri kalanlar; her iki
// bolum de kendi icinde kolay -> orta -> zor.
// Ilk kez cozulen bolumde siralama birimi tek soru degil BLOK: ayni ortak koke bagli
// sorular ardisik kalir (orderUnitsByDifficulty). Tekrar bolumu blok tanimaz.
// Dogru cozulmus sorular Leitner vadesi gelene kadar havuza girmez.
// Sureli mini test bunun disindadir, orada sorular karisik gelir.

import { loadAllQuestions, loadExamQuestions, listTopics, getExamDate } from './packs.js';
import * as store from './store.js';
import { dayKey, daysBetween, seededRandom, hashSeed, shuffle } from './ui.js';

/** Tekrar onceligi: vadesi en cok gecmis ve en zayif kutudaki once gelsin. */
function dueOrder(a, b, today) {
  const sa = store.getStat(a.id);
  const sb = store.getStat(b.id);
  const overdueA = daysBetween(sa.due, today);
  const overdueB = daysBetween(sb.due, today);
  if (overdueA !== overdueB) return overdueB - overdueA;
  return sa.box - sb.box;
}

/** Zorluk blogu: 1 kolay, 2 orta, 3 zor. Alan yoksa ya da bozuksa orta sayilir. */
export function difficultyOf(question) {
  const value = Number(question.difficulty);
  if (!Number.isFinite(value)) return 2;
  return Math.min(3, Math.max(1, Math.round(value)));
}

/** Zorluk kovalari: [kolaylar, ortalar, zorlar]. Kova ICI sirayi cagiran belirler. */
function difficultyBuckets(questions) {
  const buckets = [[], [], []];
  for (const question of questions) buckets[difficultyOf(question) - 1].push(question);
  return buckets;
}

/**
 * Siralama birimi: bagimsiz soru tek basina bir birim, ayni bloga bagli sorular
 * TEK birim. Blok listede ILK sorusunun yerini tutar ve ic sirasi kaynak dosyadaki
 * sira olarak kalir. Blogun zorlugu icindeki EN YUKSEK zorluktur - kolay bir soruyla
 * baslayan uclu blok, son sorusu zorsa yine de zor kovasina girer.
 *
 * Bloksuz pakette her soru kendi birimi olur: birim dizisi girdiyle birebir ayni
 * uzunlukta ve ayni sirada doner, zorluklari da sorunun kendi zorlugudur. Blok
 * tanimayan paketlerin siralamasi bu yuzden soru soru ayni kalir.
 */
function orderingUnits(questions) {
  const units = [];
  const byBlock = new Map();

  for (const question of questions) {
    const blockId = question.block ? question.block.id : null;
    const known = blockId ? byBlock.get(blockId) : null;
    if (known) {
      known.questions.push(question);
      known.difficulty = Math.max(known.difficulty, difficultyOf(question));
      continue;
    }
    const unit = { questions: [question], difficulty: difficultyOf(question) };
    units.push(unit);
    if (blockId) byBlock.set(blockId, unit);
  }

  return units;
}

/**
 * Kolay -> orta -> zor; kova icindeki sira rastgele, ama karilan sey soru degil BIRIM.
 * Blok kardesleri boylece hep ardisik gelir,
 * kok bir kez okunur - gercek sinavdaki gibi.
 */
function orderUnitsByDifficulty(questions, rand = Math.random) {
  const buckets = [[], [], []];
  for (const unit of orderingUnits(questions)) buckets[unit.difficulty - 1].push(unit);
  return buckets
    .flatMap((bucket) => shuffle(bucket, rand))
    .flatMap((unit) => unit.questions);
}

/**
 * Ayni kolay -> orta -> zor duzeni, ama blok icinde rastgelelik yok: vadesi gelen
 * tekrarlarda esit zorluktakiler dueOrder'a gore gelir (once en cok gecikmis,
 * esitlikte en zayif kutu). Kovalar difficultyBuckets'in urettigi yeni diziler,
 * yerinde siralamak cagiranin listesini bozmaz.
 */
function orderDueByDifficulty(questions, today) {
  return difficultyBuckets(questions)
    .flatMap((bucket) => bucket.sort((a, b) => dueOrder(a, b, today)));
}

/**
 * Havuzda kalmayi hak eden soru: ya hic denenmemis ya da Leitner vadesi gelmis.
 * Cevaplanan soru - dogru da olsa yanlis da olsa - en erken ertesi gun geri doner.
 * Yanlisini ayni gun calismak isteyen "Yanlislarim" moduna girer; o mod vadeye bakmaz.
 */
export function isActive(question, today = dayKey()) {
  return store.getStat(question.id).seen === 0 || store.isDue(question.id, today);
}

/**
 * Bu soru vadesi gelmis bir tekrar mi? Ogrenme havuzunu ikiye bolen kural budur;
 * soru ekrani da hangi bolumde oldugunu buradan ogrenir, kural iki yere kopyalanmasin.
 */
export function isRepeat(question, today = dayKey()) {
  return store.isDue(question.id, today);
}

/** Bir listedeki en yakin tekrar gunu; hicbiri planlanmamissa null. */
export function nextDueDay(questions) {
  let earliest = null;
  for (const question of questions) {
    const { due } = store.getStat(question.id);
    if (!due) continue;
    if (earliest === null || due < earliest) earliest = due;
  }
  return earliest;
}

/**
 * Ogrenme modlarinin sirasi: once Leitner'da tekrar zamani gelmis sorular, ardindan
 * geri kalanlar - ve her iki bolum kendi icinde kolaydan zora. Yani kolay tekrarlar,
 * orta tekrarlar, zor tekrarlar, sonra kolay yeniler, orta yeniler, zor yeniler.
 * Leitner onceligi degismez: hangi sorularin gelecegi ayni, yalnizca siralari degisir.
 * Sureli test bunu kullanmaz.
 * includeAll, "yine de bastan coz" yolu icin filtreyi devre disi birakir.
 *
 * Iki bolum ayni duzeni FARKLI birimle kurar. Tekrar bolumu soru soru dizilir: blok
 * bir ogrenme birimi degildir, kardes sorular ayri gunlerde geri doner ve tek basina
 * gelir - kok soru nesnesinde durdugu icin yaninda gelmeye devam eder. Geri kalan
 * bolum - paketi ilk kez cozme - blok birimlidir, blok sorulari ardisik gelir.
 * Bir blogun bir kismi vadeye dusmusse blok kendiliginden ikiye ayrilir: o sorular
 * tekrar bolumunde tek tek, gorulmemis kardesleri geri kalan bolumde gelir.
 */
function orderForLearning(questions, { today = dayKey(), rand = Math.random, includeAll = false } = {}) {
  const pool = includeAll ? questions : questions.filter((q) => isActive(q, today));

  const due = [];
  const rest = [];
  for (const question of pool) {
    if (isRepeat(question, today)) due.push(question);
    else rest.push(question);
  }

  // Vadesi gelen tekrar, geri kalanin onunde gelir; kendi icinde de kolaydan zora.
  return [...orderDueByDifficulty(due, today), ...orderUnitsByDifficulty(rest, rand)];
}

// ---------- gunluk rutin ----------

const LOGIC_TOPIC = 'sayisal-mantik';

/**
 * Gunluk setin agirliklari. weights: 10 soruda pay. repeat: grubun payinda tekrara
 * ayrilan en buyuk oran; kalan yer once yeni soruya gider (yazilmazsa REPEAT_SHARE).
 * fill: payini dolduramayan grubun yeri hangi sirayla baska gruplara gecer.
 * "sinav" paylari data/packs/_format_profili.md'den: mantik ~%36, geometri ~%14.
 */
export const DAILY_MIXES = {
  mat: {
    label: 'Matematik',
    weights: { mat: 5, mantik: 3, geo: 2 },
    repeat: { geo: 1 }, // geometri burada yalnizca unutulmasin diye var
    fill: ['mat', 'mantik', 'geo'],
  },
  geo: {
    label: 'Geometri',
    weights: { mat: 2, mantik: 1, geo: 7 },
    fill: ['geo', 'mat', 'mantik'],
  },
  sinav: {
    label: 'Sınav gibi',
    weights: { mat: 5, mantik: 3.6, geo: 1.4 },
    fill: ['mantik', 'mat', 'geo'],
  },
};
export const GROUP_LABELS = { mat: 'matematik', mantik: 'mantık', geo: 'geometri' };
const REPEAT_SHARE = 0.5;

/** "Kisa gun": vakit yokken cozulen kucuk set. Once tekrarlar gelir ki birikmesinler. */
export const SHORT_DAY = 5;

/** Bugun kisa gun mu? Secim gunluk kayitta durur, ertesi gun kendiliginden kalkar. */
function isShortDay(record, settings) {
  return Boolean(record && record.short) && settings.dailyCount > SHORT_DAY;
}

/** Kisa gunu acar ya da kapatir. Bugunun setine baslandiysa dokunmaz; false doner. */
export function setShortDay(on) {
  const record = store.getDaily(dayKey());
  if (record && record.done > 0) return false;
  store.setDaily(dayKey(), { ids: [], short: Boolean(on) });
  return true;
}

function mixKey(value) {
  return Object.hasOwn(DAILY_MIXES, value) ? value : 'mat';
}

/** Soru -> 'mat' | 'mantik' | 'geo'. Sayisal mantik sinavda ayri agirlikta, ayri sayilir. */
async function groupResolver() {
  const branches = new Map((await listTopics()).map((topic) => [topic.topicId, topic.branchId]));
  return (question) => {
    if (question.topicId === LOGIC_TOPIC) return 'mantik';
    return branches.get(question.topicId) === 'geo' ? 'geo' : 'mat';
  };
}

/** Hedef sayiyi agirliklara boler; kusurat en buyuk kalana gider, toplam hep tutar. */
export function dailyPlan(mix, target) {
  const { weights } = DAILY_MIXES[mixKey(mix)];
  const sum = Object.values(weights).reduce((total, weight) => total + weight, 0);
  const rows = Object.entries(weights).map(([group, weight]) => {
    const exact = (weight / sum) * target;
    return { group, count: Math.floor(exact), left: exact - Math.floor(exact) };
  });
  let missing = target - rows.reduce((total, row) => total + row.count, 0);
  for (const row of [...rows].sort((a, b) => b.left - a.left)) {
    if (missing-- <= 0) break;
    row.count += 1;
  }
  return Object.fromEntries(rows.map((row) => [row.group, row.count]));
}

/**
 * Gunluk tekrar onceligi: son denemesi yanlis olan, sonra pekismemis olan, en son
 * pekismis (son kutudaki) soru; esitlikte dueOrder.
 */
function dailyDueOrder(a, b, today) {
  const rank = (question) => {
    const stat = store.getStat(question.id);
    if (stat.lastWrong) return 0;
    return stat.box >= store.MAX_BOX ? 2 : 1;
  };
  return rank(a) - rank(b) || dueOrder(a, b, today);
}

/**
 * Yeni sorularin sirasi. Blok kardesleri ardisik; dun yarim kalan blok basta, yoksa kok
 * haftalar sonra yeniden okunurdu. Sinav karisiminda zorluk sirasi yok, digerlerinde
 * kolaydan zora.
 */
function orderNew(unseen, everything, mixed, rand) {
  const started = new Set(everything
    .filter((q) => q.block && store.getStat(q.id).seen > 0)
    .map((q) => q.block.id));
  const open = unseen.filter((q) => q.block && started.has(q.block.id));
  const fresh = unseen.filter((q) => !(q.block && started.has(q.block.id)));
  const order = (list) => (mixed
    ? shuffle(orderingUnits(list), rand).flatMap((unit) => unit.questions)
    : orderUnitsByDifficulty(list, rand));
  return [...order(open), ...order(fresh)];
}

/**
 * Gunluk rutin. Ayni gun icinde hep ayni soru setini dondurur (tarih tohumlu),
 * boylece uygulamayi kapatip acmak seti degistirmez. Tek istisna: hic cevap verilmemisken
 * agirlik ya da soru sayisi degistirilirse set yeniden kurulur.
 */
export async function buildDaily() {
  const all = await loadAllQuestions();
  const today = dayKey();
  const settings = store.getSettings();
  const mix = mixKey(settings.dailyMix);
  const record = store.getDaily(today);
  const short = isShortDay(record, settings);
  const target = short ? SHORT_DAY : settings.dailyCount;

  // Bugunun seti zaten belirlenmisse ona sadik kal.
  if (record && Array.isArray(record.ids) && record.ids.length > 0
    && (record.done > 0 || (record.mix === mix && record.target === target))) {
    const byId = new Map(all.map((q) => [q.id, q]));
    const questions = record.ids.map((id) => byId.get(id)).filter(Boolean);
    if (questions.length > 0) return { questions, day: today, record };
  }

  const rand = seededRandom(hashSeed(`${today}:${mix}`));
  const groupOf = await groupResolver();
  const { repeat = {}, fill } = DAILY_MIXES[mix];
  const plan = dailyPlan(mix, target);

  const pools = {};
  for (const group of fill) {
    const own = all.filter((q) => groupOf(q) === group);
    pools[group] = {
      due: own.filter((q) => store.isDue(q.id, today)).sort((a, b) => dailyDueOrder(a, b, today)),
      fresh: orderNew(own.filter((q) => store.getStat(q.id).seen === 0), own, mix === 'sinav', rand),
    };
  }

  const repeats = [];
  const news = [];
  const take = (list, count, into) => {
    const part = list.splice(0, Math.max(0, count));
    into.push(...part);
    return part.length;
  };

  // 1. Her grup kendi payi kadar: sinirli tekrar, sonra yeni, yer kalirsa yine tekrar.
  for (const group of fill) {
    const { due, fresh } = pools[group];
    let left = plan[group];
    // Tek sayili payda yarim soru gunden gune degisen yuvarlamayla dagitilir.
    const share = short ? 1 : repeat[group] ?? REPEAT_SHARE;
    const cap = Math.min(left, Math.floor(left * share + rand()));
    left -= take(due, cap, repeats);
    left -= take(fresh, left, news);
    take(due, left, repeats);
  }
  // 2. Payini dolduramayan grubun yeri digerlerine: once yeni, sonra tekrar.
  const room = () => target - repeats.length - news.length;
  for (const group of fill) take(pools[group].fresh, room(), news);
  for (const group of fill) take(pools[group].due, room(), repeats);

  const picked = [...orderDueForDaily(repeats, today), ...news];

  // 3. Gorulmus ama vadesi gelmemisler yalnizca hedefi doldurur; zayif kutu once gelsin.
  // Bugun cevaplanmislar disarida kalir - ayni gun icinde ayni soru bir daha gelmemeli.
  if (picked.length < target) {
    const rest = shuffle(
      all.filter((q) => {
        const stat = store.getStat(q.id);
        return stat.seen > 0 && stat.lastSeen !== today && !store.isDue(q.id, today);
      }),
      rand
    ).sort((a, b) => store.getStat(a.id).box - store.getStat(b.id).box);
    picked.push(...rest.slice(0, target - picked.length));
  }

  const saved = store.setDaily(today, {
    ids: picked.map((q) => q.id), done: 0, correct: 0, mix, target,
  });
  return { questions: picked, day: today, record: saved };
}

/** Gunluk setin tekrar bolumu: secim onceligi ne olursa olsun kolaydan zora cozulur. */
function orderDueForDaily(questions, today) {
  return difficultyBuckets(questions)
    .flatMap((bucket) => bucket.sort((a, b) => dailyDueOrder(a, b, today)));
}

/**
 * Son denemesi yanlis olan sorular; en eski gorulen basta.
 *
 * Kapsam verilirse once ona indirgenir - alt konu kimligi konu adindan onceliklidir.
 * Kapsamsiz cagri (ana ekrandaki "Sadece yanlislarim") tum sorulari tarar.
 * Ilerleme kaydinda konu bilgisi yok ama gerek de yok: loadPack her soruya
 * topic/subtopicId yapistirdigi icin filtre yuklu listede yapilir.
 *
 * label, kapsam suzgecinden SONRA ama lastWrong suzgecinden ONCE alinir; boylece
 * listede hic yanlis kalmasa da ekran dogru baslikla acilir.
 *
 * Kapsamsiz liste deneme sorularini da tarar: deneme yanlislari yalnizca sonuc
 * ekranindan elle eklendiginde lastWrong tasir (store.addExamWrongs).
 */
export async function buildWrongQueue({ topic = null, subtopicId = null } = {}) {
  const all = await loadAllQuestions();

  let own = subtopicId || topic ? all : [...all, ...(await loadExamQuestions())];
  let label = null;
  if (subtopicId) {
    own = all.filter((q) => q.subtopicId === subtopicId);
    label = own.length > 0 ? own[0].subtopic : null;
  } else if (topic) {
    own = all.filter((q) => q.topic === topic);
    label = topic;
  }

  const questions = own
    .filter((q) => store.getStat(q.id).lastWrong)
    .sort((a, b) => {
      const sa = store.getStat(a.id).lastSeen || '';
      const sb = store.getStat(b.id).lastSeen || '';
      return sa.localeCompare(sb);
    });

  return { questions, label };
}

/**
 * Sureli mini test: her seferinde farkli, konulara yayilmis 10 soru.
 * Bilerek zorluk siralamasi YOK - sinav kosulunu taklit etmesi icin karisik gelir.
 */
export async function buildTest(count = 10) {
  const all = await loadAllQuestions();

  // Konu basina gruplayip sirayla cekmek, testin tek konuya yigilmasini onler.
  const byTopic = new Map();
  for (const question of shuffle(all)) {
    if (!byTopic.has(question.topic)) byTopic.set(question.topic, []);
    byTopic.get(question.topic).push(question);
  }

  const buckets = shuffle([...byTopic.values()]);
  const picked = [];
  let index = 0;
  while (picked.length < count && buckets.some((b) => b.length > index)) {
    for (const bucket of buckets) {
      if (picked.length >= count) break;
      if (bucket.length > index) picked.push(bucket[index]);
    }
    index++;
  }

  return shuffle(picked);
}

/**
 * Ogrenme havuzunu ve ekranin bos durumu ayirt etmesi icin gereken sayilari dondurur.
 * total: filtre oncesi soru sayisi, nextDue: havuz bossa bir sonraki tekrar gunu,
 * pending: son denemesi yanlis olan soru sayisi - "hepsini dogru cozdun" demeden once bakilir.
 */
function learningSet(own, includeAll, label) {
  return {
    questions: orderForLearning(own, { includeAll }),
    total: own.length,
    nextDue: nextDueDay(own),
    pending: own.filter((q) => store.getStat(q.id).lastWrong).length,
    label,
  };
}

/** Konu secip serbest cozme. */
export async function buildTopicSet(topic, { includeAll = false } = {}) {
  const all = await loadAllQuestions();
  return learningSet(all.filter((q) => q.topic === topic), includeAll, topic);
}

/** Tek bir alt konuya odaklanma. */
export async function buildSubtopicSet(subtopicId, { includeAll = false } = {}) {
  const all = await loadAllQuestions();
  const own = all.filter((q) => q.subtopicId === subtopicId);
  return learningSet(own, includeAll, own.length > 0 ? own[0].subtopic : null);
}

/** Ana ekranin ihtiyac duydugu sayilar. */
export async function overview() {
  const all = await loadAllQuestions();
  const today = dayKey();
  const settings = store.getSettings();
  const record = store.getDaily(today);

  // Rozet "Sadece yanlislarim" listesiyle ayni sayiyi versin: elle eklenen deneme
  // yanlislari da sayilir. Istatistik ozeti ise yalnizca ogrenme sorularindan.
  const examQuestions = await loadExamQuestions();
  const wrongCount = [...all, ...examQuestions].filter((q) => store.getStat(q.id).lastWrong).length;
  const dueCount = all.filter((q) => store.isDue(q.id, today)).length;
  // Bugunun setine baslandiysa onun boyu ve karisimi; ayar gun ortasinda degisse de tutar.
  const dailyStarted = Boolean(record) && record.done > 0 && record.ids.length > 0;
  const shortDay = isShortDay(record, settings);
  const dailyTarget = shortDay ? SHORT_DAY : settings.dailyCount;
  const dailyTotal = dailyStarted ? record.ids.length : Math.min(dailyTarget, all.length);

  return {
    total: all.length,
    examDate: await getExamDate(),
    topics: await listTopics(),
    wrongCount,
    dueCount,
    dailyDone: record ? record.done : 0,
    dailyCorrect: record ? record.correct : 0,
    dailyTotal,
    dailyTarget,
    shortDay,
    dailyStarted,
    dailyMix: mixKey(settings.dailyMix),
    dailyMixToday: dailyStarted ? record.mix || null : null,
    streak: store.getStreak(),
    settings,
    summary: store.summary(new Set(all.map((q) => q.id))),
  };
}
