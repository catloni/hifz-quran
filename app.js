// Surah list (number -> Arabic name)
const SURAHS = [
"الفاتحة","البقرة","آل عمران","النساء","المائدة","الأنعام","الأعراف","الأنفال","التوبة","يونس",
"هود","يوسف","الرعد","إبراهيم","الحجر","النحل","الإسراء","الكهف","مريم","طه",
"الأنبياء","الحج","المؤمنون","النور","الفرقان","الشعراء","النمل","القصص","العنكبوت","الروم",
"لقمان","السجدة","الأحزاب","سبأ","فاطر","يس","الصافات","ص","الزمر","غافر",
"فصلت","الشورى","الزخرف","الدخان","الجاثية","الأحقاف","محمد","الفتح","الحجرات","ق",
"الذاريات","الطور","النجم","القمر","الرحمن","الواقعة","الحديد","المجادلة","الحشر","الممتحنة",
"الصف","الجمعة","المنافقون","التغابن","الطلاق","التحريم","الملك","القلم","الحاقة","المعارج",
"نوح","الجن","المزمل","المدثر","القيامة","الإنسان","المرسلات","النبأ","النازعات","عبس",
"التكوير","الانفطار","المطففين","الانشقاق","البروج","الطارق","الأعلى","الغاشية","الفجر","البلد",
"الشمس","الليل","الضحى","الشرح","التين","العلق","القدر","البينة","الزلزلة","العاديات",
"القارعة","التكاثر","العصر","الهمزة","الفيل","قريش","الماعون","الكوثر","الكافرون","النصر",
"المسد","الإخلاص","الفلق","الناس"
];

const $ = (id) => document.getElementById(id);

let verses = []; // {num, text, words: [raw], norm: [normalized]}
let flat = [];   // flat list of {ayahIndex, wordIndex, raw, norm, status}
let pos = 0;     // current expected position in flat
let listening = false;
let recognition = null;
let correctCount = 0;

// Common ASR confusions in Arabic (letters speech recognizers mix up)
const CONFUSIONS = [
  ['ث','س'], ['ذ','ز'], ['ظ','ط'], ['ض','د'], ['ق','ك'], ['ه','ة'], ['أ','ا'], ['إ','ا'], ['آ','ا'],
];

function normArabic(s) {
  let t = (s || '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u06E1-\u06E8]/g, '')  // tashkeel + quranic marks
    .replace(/ـ/g, '')                       // tatweel
    .replace(/ٱ/g, 'ا')                      // alef wasla
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
  // collapse common confusions to a canonical form for fuzzy matching
  for (const [a, b] of CONFUSIONS) {
    const re = new RegExp('[' + a + b + ']', 'g');
    t = t.replace(re, a);
  }
  return t;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i-1] === b[j-1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

function similar(a, b) {
  if (!a || !b) return 0;
  const d = levenshtein(a, b);
  const len = Math.max(a.length, b.length);
  return 1 - d / len;
}

function tokenize(text) {
  return text.split(/\s+/).filter(Boolean);
}

async function loadVerses() {
  const surah = parseInt($('surah').value, 10);
  const from = parseInt($('from').value, 10);
  const to = parseInt($('to').value, 10);
  if (!surah || !from || !to || from > to) {
    alert('تحقق من أرقام السورة والآيات');
    return;
  }
  $('loadBtn').disabled = true;
  $('loadBtn').textContent = 'جاري التحميل...';
  try {
    const res = await fetch(`https://api.alquran.cloud/v1/surah/${surah}/quran-uthmani`);
    const j = await res.json();
    const ayahs = j.data.ayahs;
    const selected = ayahs.filter(a => a.numberInSurah >= from && a.numberInSurah <= to);
    verses = selected.map(a => {
      const words = tokenize(a.text);
      return { num: a.numberInSurah, text: a.text, words, norm: words.map(normArabic) };
    });
    buildFlat();
    render();
    updateStatus();
  } catch (e) {
    alert('تعذر تحميل الآيات. تحقق من الاتصال.');
    console.error(e);
  } finally {
    $('loadBtn').disabled = false;
    $('loadBtn').textContent = 'تحميل';
  }
}

function buildFlat() {
  flat = [];
  verses.forEach((v, vi) => {
    v.words.forEach((w, wi) => {
      flat.push({ vi, wi, raw: w, norm: v.norm[wi], status: 'hidden' });
    });
  });
  pos = 0;
  correctCount = 0;
}

function render() {
  const box = $('verseBox');
  box.innerHTML = '';
  verses.forEach((v, vi) => {
    const num = document.createElement('span');
    num.className = 'ayah-num';
    num.textContent = v.num;
    box.appendChild(num);
    v.words.forEach((w, wi) => {
      const idx = flatIndex(vi, wi);
      const span = document.createElement('span');
      span.className = 'word ' + flat[idx].status;
      span.textContent = (flat[idx].status === 'hidden') ? '____' : flat[idx].raw;
      // store for update
      span.dataset.idx = idx;
      box.appendChild(span);
      box.appendChild(document.createTextNode(' '));
    });
    box.appendChild(document.createElement('br'));
  });
}

function flatIndex(vi, wi) {
  // find in flat
  for (let i = 0; i < flat.length; i++) {
    if (flat[i].vi === vi && flat[i].wi === wi) return i;
  }
  return -1;
}

function updateWord(idx) {
  const spans = document.querySelectorAll(`.word[data-idx="${idx}"]`);
  spans.forEach(sp => {
    sp.className = 'word ' + flat[idx].status;
    sp.textContent = (flat[idx].status === 'hidden') ? '____' : flat[idx].raw;
  });
}

function updateStatus() {
  const total = flat.length;
  $('progress').textContent = `${correctCount} / ${total}`;
  $('remaining').textContent = total - pos >= 0 ? (total - pos) : 0;
  const fill = $('barFill');
  if (fill) fill.style.width = (total ? (correctCount / total * 100) : 0) + '%';
}

const LOOKAHEAD = 5;
const MATCH_THRESHOLD = 0.72;

function processSpoken(text) {
  const words = normArabic(text).split(' ').filter(Boolean);
  $('transcript').textContent = text;
  for (const sw of words) {
    if (pos >= flat.length) break;
    // find best match in lookahead window (fuzzy)
    let found = -1;
    let bestScore = MATCH_THRESHOLD;
    const limit = Math.min(pos + LOOKAHEAD, flat.length);
    for (let i = pos; i < limit; i++) {
      const sc = similar(flat[i].norm, sw);
      if (sc > bestScore) { bestScore = sc; found = i; }
    }
    if (found !== -1) {
      for (let i = pos; i < found; i++) {
        if (flat[i].status === 'hidden') {
          flat[i].status = 'skipped';
          updateWord(i);
        }
      }
      if (flat[found].status !== 'correct') {
        flat[found].status = 'correct';
        updateWord(found);
        correctCount++;
      }
      pos = found + 1;
    } else {
      // mismatch: mark current expected word wrong, advance
      if (flat[pos].status === 'hidden') {
        flat[pos].status = 'wrong';
        updateWord(pos);
      }
      pos++;
    }
    updateStatus();
  }
}

function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert('متصفحك لا يدعم التعرف على الصوت. استخدم Chrome.');
    return;
  }
  recognition = new SR();
  recognition.lang = 'ar-SA';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  recognition.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const alt = e.results[i][0].transcript;
      if (e.results[i].isFinal) {
        // try all alternatives, pick best match count
        let best = alt;
        processSpoken(best);
      } else {
        interim += alt + ' ';
      }
    }
    if (interim.trim()) $('transcript').textContent = interim.trim();
  };
  recognition.onerror = (e) => {
    console.error('speech error', e.error);
    if (e.error === 'not-allowed') {
      alert('يرجى السماح باستخدام الميكروفون.');
      stopListening();
    }
  };
  recognition.onend = () => {
    if (listening) {
      try { recognition.start(); } catch (_) {}
    }
  };
  try {
    recognition.start();
    listening = true;
    $('micBtn').classList.add('listening');
    $('micBtn').textContent = '⏹ إيقاف';
  } catch (e) {
    console.error(e);
  }
}

function stopListening() {
  listening = false;
  if (recognition) {
    try { recognition.stop(); } catch (_) {}
    recognition = null;
  }
  $('micBtn').classList.remove('listening');
  $('micBtn').textContent = '🎤 ابدأ التسميع';
}

function resetPractice() {
  stopListening();
  buildFlat();
  render();
  updateStatus();
  $('transcript').textContent = '';
}

function revealAll() {
  stopListening();
  flat.forEach((w, i) => {
    if (w.status === 'hidden') { w.status = 'correct'; }
    updateWord(i);
  });
  correctCount = flat.filter(w => w.status === 'correct').length;
  pos = flat.length;
  updateStatus();
}

// init surah dropdown
function initSurahSelect() {
  const sel = $('surah');
  SURAHS.forEach((name, i) => {
    const opt = document.createElement('option');
    opt.value = i + 1;
    opt.textContent = `${i + 1}. ${name}`;
    sel.appendChild(opt);
  });
  sel.value = 1;
}

document.addEventListener('DOMContentLoaded', () => {
  initSurahSelect();
  $('loadBtn').addEventListener('click', loadVerses);
  $('micBtn').addEventListener('click', () => {
    if (listening) stopListening(); else startListening();
  });
  $('resetBtn').addEventListener('click', resetPractice);
  $('revealBtn').addEventListener('click', revealAll);
});
