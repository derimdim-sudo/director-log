import React, { useState, useEffect, useRef, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  initializeFirestore, collection, addDoc, query, onSnapshot, serverTimestamp, 
  deleteDoc, doc, updateDoc, limit, orderBy, where, runTransaction, getDocs, increment, writeBatch 
} from 'firebase/firestore';
import { 
  getAuth, 
  signInAnonymously,
  onAuthStateChanged
} from 'firebase/auth'; 
import { 
  BookOpen, Clock, CheckCircle, 
  PenTool, User, Building2, Save, Search, 
  Trash2, CheckSquare, RefreshCcw, AlertCircle, 
  Filter, Download, X, StickyNote,
  ChevronDown, Check, Edit, 
  AlertTriangle, FileText, Eraser,
  Camera, ImagePlus, Sparkles, KeyRound, Loader2, Eye, EyeOff, ExternalLink, Hash, Plus, RotateCcw, ListFilter, FileWarning, Ban, UserCheck, Calendar, ListChecks, Square, Wallet, MessageSquare, Send
} from 'lucide-react';

// ------------------------------------------------------------------
// 🔴 FIREBASE CONFIG (ใช้งานจริง) 🔴
// ------------------------------------------------------------------
const firebaseConfig = {
  apiKey: "AIzaSyBApk3_3eJHPrzIidDyhTOCkaOxkE90QZ4",
  authDomain: "director-book-log.firebaseapp.com",
  projectId: "director-book-log",
  storageBucket: "director-book-log.firebasestorage.app",
  messagingSenderId: "183084714920",
  appId: "1:183084714920:web:d72d28e6c95bdb82002b9d",
  measurementId: "G-ZCY2MW3KC6"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// ⚡ เปิดโหมด Auto-Detect Long Polling แก้ปัญหาเน็ตมือถือ 4G/5G และ Wi-Fi หน่วยงานค้างเวลากดบันทึก Transaction
const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
});

// --- Constants ---
const DEPARTMENTS = [
  "ฝ่ายบริหาร", "ส่วนทัณฑปฏิบัติ", "ส่วนปกครองผู้ต้องขัง", "ส่วนรักษาการณ์",
  "ส่วนสวัสดิการฯ", "ส่วนสถานพยาบาล", "ส่วนพัฒนาผู้ต้องขัง 1", "ส่วนพัฒนาผู้ต้องขัง 2", "หน่วยงานภายนอก/อื่นๆ"
];

// ✍️ ข้อมูลผู้ลงนาม (กรณี ผอ. ปฏิบัติราชการปกติ vs มอบหมายรักษาราชการแทน)
const DEFAULT_DIRECTOR_SIGNER = "นางสุนันทา คงพากเพียร (ผู้อำนวยการทัณฑสถานวัยหนุ่มกลาง)";
const LEGACY_DIRECTOR_SIGNER = "ผู้อำนวยการทัณฑสถานวัยหนุ่มกลาง";
const ACTING_BENYAPHA_FULL = "นางสาวเบญญาภา ศรีษะเสือ (นักวิชาการตรวจสอบภายในชำนาญการพิเศษ รักษาราชการแทน ผู้อำนวยการทัณฑสถานวัยหนุ่มกลาง)";
const ACTING_BENYAPHA_SHORT = "รักษาราชการแทน: นางสาวเบญญาภา ศรีษะเสือ";
const ACTING_JIRA_FULL = "นางจิรา สง่าพันธ์ (ผู้อำนวยการส่วนทัณฑปฏิบัติ รักษาราชการแทน ผู้อำนวยการทัณฑสถานวัยหนุ่มกลาง)";
const ACTING_JIRA_SHORT = "รักษาราชการแทน: นางจิรา สง่าพันธ์";

const SIGNER_PRESETS = [
  { id: 'director', shortLabel: 'ผอ.สุนันทา (ปกติ)', fullLabel: DEFAULT_DIRECTOR_SIGNER },
  { id: 'benyapha', shortLabel: 'รก.ผอ.เบญญาภา', fullLabel: ACTING_BENYAPHA_FULL },
  { id: 'jira', shortLabel: 'รก.ผอ.จิรา', fullLabel: ACTING_JIRA_FULL },
  { id: 'other', shortLabel: 'ผู้ลงนามท่านอื่น', fullLabel: '' },
];

const isActingSigner = (signerText) => {
  return Boolean(
    signerText &&
    signerText !== DEFAULT_DIRECTOR_SIGNER &&
    signerText !== LEGACY_DIRECTOR_SIGNER &&
    !signerText.includes('สุนันทา')
  );
};

const formatSignerBadge = (signerText) => {
  if (!isActingSigner(signerText)) return '';
  if (signerText.includes('เบญญาภา')) return ACTING_BENYAPHA_SHORT;
  if (signerText.includes('จิรา')) return ACTING_JIRA_SHORT;
  return `ผู้ลงนามแทน: ${signerText}`;
};

// 📅 คำนวณปี พ.ศ. ตามปีปฏิทินราชการสารบรรณ (1 ม.ค. – 31 ธ.ค. เริ่มรันเลข 1 ใหม่ทุกวันที่ 1 มกราคม)
const getCalendarYearBE = (date = new Date()) => {
  return date.getFullYear() + 543;
};

const CURRENT_YEAR_BE = getCalendarYearBE(); // เช่น ธ.ค. 2026 -> 2569, ม.ค. 2027 -> 2570
const CURRENT_YEAR_SHORT = String(CURRENT_YEAR_BE).slice(-2); // "69" (และเป็น "70" อัตโนมัติในวันที่ 1 ม.ค. 2570)

// ตรวจสอบปี พ.ศ. ของรายการเอกสารตามปีปฏิทิน
const getDocYearBE = (doc) => {
  if (doc.calendarYear) return Number(doc.calendarYear);
  const d = doc.receivedAt instanceof Date ? doc.receivedAt : new Date();
  return getCalendarYearBE(d);
};

// แสดงเลขรับในรูปแบบ ".../69" (และ ".../70" เมื่อขึ้นปี พ.ศ. 2570)
const formatDocNumber = (doc) => {
  if (doc.displayNumber) return doc.displayNumber;
  if (!doc.runningNumber) return '-';
  const yrShort = String(getDocYearBE(doc)).slice(-2);
  return `${doc.runningNumber}/${yrShort}`;
};

// Theme Colors (Deep Twilight - Clear & Readable)
const URGENCY_LEVELS = [
  { id: 'normal', label: 'ปกติ', color: 'bg-slate-700/40 text-slate-200 border-slate-500/30 hover:bg-slate-600/50' },
  { id: 'urgent', label: 'ด่วน', color: 'bg-orange-500/15 text-orange-200 border-orange-500/30 hover:bg-orange-500/25' },
  { id: 'very_urgent', label: 'ด่วนมาก', color: 'bg-rose-500/15 text-rose-200 border-rose-500/30 hover:bg-rose-500/25' },
  { id: 'most_urgent', label: 'ด่วนที่สุด', color: 'bg-red-500/25 text-red-100 border-red-500/40 hover:bg-red-500/35 shadow-[0_0_15px_rgba(239,68,68,0.2)]' }
];

const STATUS_LEVELS = {
  'pending': { label: 'รอเสนอ', color: 'bg-amber-500/15 text-amber-200 border border-amber-500/30', icon: Clock, titleColor: 'text-slate-100', borderColor: 'border-amber-500/30' },
  'signed': { label: 'เซ็นแล้ว', color: 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30', icon: CheckSquare, titleColor: 'text-emerald-300', borderColor: 'border-emerald-500/30' },
  'revision': { label: 'ส่งกลับแก้ไข', color: 'bg-orange-500/20 text-orange-200 border border-orange-500/35', icon: FileWarning, titleColor: 'text-orange-200', borderColor: 'border-orange-500/35' },
  'returned': { label: 'คืนเรื่อง', color: 'bg-red-500/15 text-red-200 border border-red-500/30', icon: RefreshCcw, titleColor: 'text-red-300', borderColor: 'border-red-500/30' },
  'cancelled': { label: 'ยกเลิกเรื่อง', color: 'bg-slate-600/30 text-slate-300 border border-slate-500/40', icon: Ban, titleColor: 'text-slate-400 line-through', borderColor: 'border-slate-600/40' },
};

const STATUS_OPTIONS = [
  { value: 'all', label: 'ทุกสถานะ' },
  ...Object.entries(STATUS_LEVELS).map(([key, cfg]) => ({ value: key, label: cfg.label }))
];

// --- Helper: Compress Image before sending to Gemini Vision API (คมชัดสูงสำหรับอ่านฟอนต์เลขไทยสารบรรณ) ---
const compressImageToBase64 = (file, maxDim = 1850, quality = 0.86) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพได้"));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error("รูปแบบไฟล์รูปภาพไม่ถูกต้อง"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Data = dataUrl.split(',')[1];
        resolve({ base64Data, mimeType: 'image/jpeg', previewUrl: dataUrl });
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
};

// 🔢 ฟังก์ชันแปลงเลขไทย (๐-๙) เป็นเลขอารบิก (0-9) ด้วยโค้ดคณิตศาสตร์ 100% (ไม่มีวันแปลงสลับหลักผิด!)
const THAI_DIGIT_MAP = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
};

const convertThaiDigitsToArabic = (text, preserveZoneNumber = false) => {
  if (typeof text !== 'string' || !text) return '';
  if (!preserveZoneNumber) {
    return text.replace(/[๐-๙]/g, (ch) => THAI_DIGIT_MAP[ch] ?? ch);
  }
  // ในหัวข้อเรื่อง (subject) หากต้องการคงคำว่า "แดน ๑" - "แดน ๙" ตามราชการก็ได้ หรือแปลงเลขวันที่/จำนวนเงินทั้งหมดเป็นอารบิก
  const placeholders = [];
  const masked = text.replace(/แดน\s*[๐-๙]+/g, (match) => {
    placeholders.push(match);
    return `__ZONE_${placeholders.length - 1}__`;
  });
  const converted = masked.replace(/[๐-๙]/g, (ch) => THAI_DIGIT_MAP[ch] ?? ch);
  return converted.replace(/__ZONE_(\d+)__/g, (_, idx) => placeholders[Number(idx)] || '');
};

const normalizeThaiMonthShort = (dateStr) => {
  if (typeof dateStr !== 'string' || !dateStr) return '';
  const converted = convertThaiDigitsToArabic(dateStr, false).trim();
  const monthPairs = [
    ['มกราคม', 'ม.ค.'], ['กุมภาพันธ์', 'ก.พ.'], ['มีนาคม', 'มี.ค.'], ['เมษายน', 'เม.ย.'],
    ['พฤษภาคม', 'พ.ค.'], ['มิถุนายน', 'มิ.ย.'], ['กรกฎาคม', 'ก.ค.'], ['สิงหาคม', 'ส.ค.'],
    ['กันยายน', 'ก.ย.'], ['ตุลาคม', 'ต.ค.'], ['พฤศจิกายน', 'พ.ย.'], ['ธันวาคม', 'ธ.ค.'],
  ];
  let out = converted.replace(/^วันที่\s*/g, '').replace(/เดือน\s*/g, '').replace(/พ\.ศ\.\s*/g, '');
  for (const [fullM, shortM] of monthPairs) {
    out = out.replace(new RegExp(fullM, 'g'), shortM);
  }
  return out.replace(/\s+/g, ' ').trim();
};

// --- Helper: Auto-discover available Gemini Flash-Lite / Vision models (Ultra Cost-Optimized) ---
let cachedWorkingModel = null;
let cachedDiscoveredModels = null;
let cachedKeyUsed = null;
const exhaustedModels = new Set();

const getAvailableGeminiModels = async (cleanKey) => {
  // จำรายชื่อโมเดลไว้ในหน่วยความจำ ไม่ต้องเรียกเช็กซ้ำทุกครั้งที่กดสแกน
  if (cachedDiscoveredModels && cachedKeyUsed === cleanKey) {
    return cachedDiscoveredModels;
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`
    );
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 400 || res.status === 403 || msg.toLowerCase().includes('api key')) {
        throw new Error(`API Key ใช้งานไม่ได้ (${msg})`);
      }
      return [];
    }

    const supported = (data.models || [])
      .filter(m => {
        const n = (m.name || '').toLowerCase();
        return (
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          !n.includes('tts') &&
          !n.includes('imagen') &&
          !n.includes('embedding') &&
          !n.includes('audio') &&
          !n.includes('robotics') &&
          !n.includes('computer-use') &&
          !n.includes('thinking') &&
          !n.includes('learnlm') &&
          !n.includes('gemma') &&
          !n.includes('omni')
        );
      })
      .map(m => m.name.replace(/^models\//, ''));

    // 🎯 จัดลำดับให้รุ่นสายตาคมชัดสูงสุด (gemini-2.5-flash ตัวเต็ม) ขึ้นเป็นอันดับ 1 เพื่ออ่านฟอนต์เลขไทย TH Sarabun ได้แม่นยำคมกริบ!
    supported.sort((a, b) => {
      const score = (name) => {
        const isPreview = name.includes('preview') || name.includes('exp');
        if (name === 'gemini-2.5-flash') return 1;
        if (name === 'gemini-2.0-flash') return 2;
        if (!isPreview && name.includes('flash') && !name.includes('lite') && !name.includes('pro')) return 3;
        if (name === 'gemini-2.5-flash-lite') return 4;
        if (name === 'gemini-2.0-flash-lite') return 5;
        if (name.includes('flash') && !name.includes('pro')) return 6;
        return 10;
      };
      return score(a) - score(b);
    });

    cachedDiscoveredModels = supported;
    cachedKeyUsed = cleanKey;
    return supported;
  } catch (err) {
    if (err.message.includes('API Key')) throw err;
    return [];
  }
};

const extractJsonObject = (rawText) => {
  if (!rawText) throw new Error("AI ไม่ได้ส่งข้อความตอบกลับ");
  const cleaned = rawText.replace(/```json|```/gi, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(cleaned);
};

const analyzeDocumentWithGemini = async (apiKey, pages) => {
  const cleanKey = apiKey.trim();
  const pageCount = pages.length;
  const prompt = `คุณคือผู้เชี่ยวชาญงานสารบรรณราชการไทย อ่านรูปเอกสารและปกแฟ้มทั้ง ${pageCount} หน้านี้ (ตรวจดูทุกหน้าควบคู่กัน เช่น หากมีรูปปกแฟ้มที่มีป้ายชื่อพิมพ์ชัดๆ ให้ใช้เทียบสะกดชื่อ-นามสกุลและสังกัดให้แม่นยำ 100%) แล้วตอบเป็น JSON เท่านั้น:

🔍 กฎเหล็กในการอ่านตัวเลขไทยตัวพิมพ์ (ฟอนต์ TH Sarabun / สารบรรณราชการ) ห้ามเดาและห้ามแปลงเลขในใจ:
- ให้ "คัดลอกตัวเลขไทยตามรูปร่างที่พิมพ์บนกระดาษตรงๆ (๐ ๑ ๒ ๓ ๔ ๕ ๖ ๗ ๘ ๙)" ออกมาได้เลย ไม่ต้องแปลงเป็นอารบิกเอง (เดี๋ยวโปรแกรมจะแปลง ๐-๙ เป็น 0-9 ให้เอง เพื่อไม่ให้แปลงสลับหลักผิด!)
- สังเกตจุดต่างของฟอนต์พิมพ์เลขไทยให้ขาด:
  • ๐ (ศูนย์) = วงกลมเกลี้ยง ไม่มีหัวม้วนด้านใน vs ๑ (หนึ่ง) = มีหัวม้วนกลมด้านในซ้ายแล้วโค้งครอบลงขวา
  • ๒ (สอง) = มีหัวซ้าย หยักขึ้นลง ๒ ยอด มีหางตั้งขึ้นขวา
  • ๓ (สาม) = โค้งสองหยักมนเหมือนตัว m ไม่มีหางยาวชี้ขึ้นขวา vs ๗ (เจ็ด) = มีหยักกลางแล้ว "มีหางยาวลากชี้เฉียงขึ้นขวาบน" (ระวังมาก! ๓ ไม่มีหางชี้ขึ้น ส่วน ๗ มีหางชี้ขึ้นขวาเหมือนเลข ๒)
  • ๔ (สี่) = ด้านซ้ายม้วนตวัดโค้งเปิดด้านบน หางชี้เฉียงขึ้นขวาบน ไม่มีม้วนขมวดกลมทับเส้นบน vs ๕ (ห้า) = เหมือน ๔ แต่ตรงปลายบนมี "วงกลมขมวดม้วนปมชัดเจน"
  • ๖ (หก) = หัวกลมอยู่ล่างซ้าย โค้งขึ้นแล้วหางสะบัดออกซ้ายบน vs ๙ (เก้า) = หัวกลมอยู่ล่างซ้าย หยักแหลมด้านล่างแล้วหางชี้เฉียงขึ้นขวาบน
  • ๘ (แปด) = หยักคู่ด้านล่างคล้ายหัวใจคว่ำ ไม่มีหางยาวชี้ขึ้น
- ตรวจทานความสมเหตุสมผลซ้ำเสมอ: เช่น ยอดเงินรวมในตารางต้องตรงกับตัวอักษรภาษาไทยในวงเล็บ "(...บาทถ้วน)" ถ้ามีวงเล็บตัวอักษรกำกับ เช่น "(หนึ่งหมื่นห้าพันหกสิบบาทถ้วน)" ให้ใช้ยืนยันตัวเลข 15,060 ให้ตรงกัน 100%! และวันที่ต้องเป็นไปได้จริง (1-31, พ.ศ. ๒๕๖๙ หรือ ๒๕๗๐)

📋 กฎพิเศษสำหรับ "ใบลา" ทุกประเภท (ใบลาพักผ่อน / ใบลาป่วย / ใบลากิจส่วนตัว / ใบลาคลอด ฯลฯ):
- ต้องระบุ "ชื่อ-นามสกุลผู้ขอลา" ต่อท้ายหัวข้อ subject เสมอ! เช่น "ขออนุญาตลาพักผ่อน (นายปวริศ ฤทธิไกร)" โดยเทียบจากช่อง "ข้าพเจ้า...", วงเล็บใต้ลายเซ็น และป้ายชื่อบนปกแฟ้ม
- ในช่อง note ของใบลา ให้ระบุ: ตำแหน่ง (ถ้ามี), ลาตั้งแต่วันที่เท่าไรถึงเท่าไร และมีกำหนดกี่วันทำการ

รูปแบบ JSON ที่ต้องตอบกลับ (ใส่ช่อง _rawNumbersCheck ก่อนเพื่อทวนตัวเลขตามตาเห็น):
{
  "_rawNumbersCheck": "ทวนตัวเลขสำคัญตามที่เห็นบนกระดาษตรงๆ เช่น วันที่มุมขวาบน, ช่วงวันลา, จำนวนรายการ, ยอดเงินรวม + คำอ่านในวงเล็บ(ถ้ามี)",
  "subject": "ข้อความหัวข้อ 'เรื่อง' ครบถ้วน ห้ามใส่คำว่า เรื่อง นำหน้า และห้ามย่อ ... (กรณีใบลาทุกชนิด ต้องต่อท้ายด้วย '(ชื่อ-นามสกุลผู้ลา)' เสมอ)",
  "docDate": "วันที่ที่เขียนหนังสือ/บันทึกข้อความมุมขวาบน คัดลอกตามจริง เช่น '๑๔ ธ.ค. ๒๕๖๙' หรือ '9 ธ.ค. 2569' | แต่ถ้าในกระดาษเว้นว่างไว้ เช่น 'วันที่ .... ธันวาคม ๒๕๖๙' หรือไม่มีวันที่ ให้ใส่ '' เท่านั้น ห้ามเดาเอง",
  "department": "เลือก 1 ค่าที่ตรงส่วนราชการ/ป้ายหน้าแฟ้มที่สุดจาก: ${JSON.stringify(DEPARTMENTS)} (ถ้าเป็นหน่วยงานภายนอกเลือก 'หน่วยงานภายนอก/อื่นๆ')",
  "urgency": "เลือก 1 ค่า: 'normal', 'urgent' (ด่วน), 'very_urgent' (ด่วนมาก), 'most_urgent' (ด่วนที่สุด)",
  "note": "กรณีใบลา: ระบุตำแหน่ง(ถ้ามี)+ช่วงวันที่ลา+จำนวนวัน | กรณีมีใบสั่งซื้อ/ตารางพัสดุ: 1-4 รายการระบุชื่อ+จำนวนครบและยอดรวม, 5 รายการขึ้นไประบุ 3-4 รายการแรก+(รวม X รายการ)และยอดรวมให้ตรงกับคำอ่านในวงเล็บ | กรณีบันทึกทั่วไป: สรุปใจความสำคัญสั้นๆ 1 ประโยคว่าขออะไร/ยอดเท่าไร"
}`;

  const imageParts = pages.map(p => ({
    inlineData: { mimeType: p.mimeType, data: p.base64Data }
  }));

  const discovered = await getAvailableGeminiModels(cleanKey);
  // 🎯 ใช้ gemini-2.5-flash (ตัวเต็ม) เป็นเบอร์ 1 สำหรับงานสแกนรูปภาพเอกสาร เพื่อให้สายตาอ่านฟอนต์เลขไทยแม่นยำสูงสุด!
  const preferredVisionModels = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite'];
  const modelsToTry = [
    ...(cachedWorkingModel && !cachedWorkingModel.includes('lite') && !exhaustedModels.has(cachedWorkingModel) ? [cachedWorkingModel] : []),
    ...preferredVisionModels.filter(m => discovered.length === 0 || discovered.includes(m)),
    ...discovered,
  ].filter((v, i, arr) => v && !exhaustedModels.has(v) && arr.indexOf(v) === i).slice(0, 10);

  let errors = [];
  let allQuotaExceeded = true;

  for (const model of modelsToTry) {
    try {
      // เปิด thinkingBudget เล็กน้อย (128 tokens = ไม่ถึง 1 สตางค์) เฉพาะรุ่น 2.5-flash เพื่อให้ AI เทียบหัว-หางเลขไทยและตรวจยอดเงินกับคำอ่านในวงเล็บก่อนตอบ!
      const genConfig = {
        temperature: 0.05,
        maxOutputTokens: 700,
      };
      if (model.includes('2.5')) {
        genConfig.thinkingConfig = { thinkingBudget: model.includes('lite') ? 0 : 128 };
      }

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                ...imageParts
              ]
            }],
            generationConfig: genConfig
          })
        }
      );

      const data = await response.json();
      if (!response.ok) {
        const errMsg = data?.error?.message || `HTTP ${response.status}`;
        if (response.status === 400 && errMsg.toLowerCase().includes('api key')) {
          throw new Error("API Key ไม่ถูกต้อง กรุณาตรวจสอบรหัสอีกครั้ง");
        }
        if (response.status === 429 || errMsg.toLowerCase().includes('quota')) {
          // ถ้าโมเดลนั้นตั้ง limit: 0 หรือโควตารายวันหมด ให้จำไว้จะได้ไม่เสียเวลาเรียกซ้ำอีก
          if (errMsg.includes('limit: 0') || errMsg.includes('per day')) {
            exhaustedModels.add(model);
            if (cachedWorkingModel === model) cachedWorkingModel = null;
          }
        } else {
          allQuotaExceeded = false;
        }
        errors.push(`${model}: ${errMsg}`);
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const rawText = parts.map(p => p.text || '').join('\n').trim();
      const parsed = extractJsonObject(rawText);
      cachedWorkingModel = model;

      // 💰 คำนวณค่าใช้จ่ายจริงของรอบนี้จากจำนวน Token ที่ Google ส่งกลับมา (จะได้เช็กยอดเงินคงเหลือในแอปได้เลย!)
      const usage = data?.usageMetadata || {};
      const inTok = Number(usage.promptTokenCount) || 1200;
      const outTok = (Number(usage.candidatesTokenCount) || 150) + (Number(usage.thoughtsTokenCount) || 0);
      // ราคาจริง Gemini 2.5 Flash-Lite: Input $0.10/1M, Output $0.40/1M (หากเผลอตกไป Flash ปกติ: $0.30 / $2.50) คิดเรท ~34.5 บาท/USD
      const isLite = model.includes('lite');
      const costUSD = isLite
        ? (inTok * 0.10 + outTok * 0.40) / 1_000_000
        : (inTok * 0.30 + outTok * 2.50) / 1_000_000;
      const costTHB = costUSD * 34.5;

      return { ...parsed, _scanCostTHB: costTHB, _modelUsed: model };
    } catch (err) {
      if (err.message.includes("API Key")) throw err;
      allQuotaExceeded = false;
      errors.push(`${model}: ${err.message}`);
    }
  }

  if (allQuotaExceeded && errors.length > 0) {
    throw new Error("โควตาฟรีของ API Key นี้เต็มชั่วคราวแล้วครับ (สามารถสลับเอา API Key อีกตัวใน Google AI Studio มาวางแทนได้ทันที หรือรอรีเซ็ตโควตา)");
  }

  throw new Error(errors[0] || "ไม่สามารถวิเคราะห์รูปภาพได้ กรุณาลองใหม่อีกครั้ง");
};

// --- Custom Components ---

// 🎄 Christmas Festive Decorations (หิมะโปรยเบาๆ + สายไฟคริสต์มาสระยิบระยับ ไม่บังและไม่กวนการกดปุ่มทำงาน)
const SNOWFLAKES = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: `${(i * 37) % 100}%`,
  size: 10 + (i % 4) * 3,
  duration: `${10 + (i % 7) * 2.5}s`,
  delay: `-${(i * 1.7) % 15}s`,
  opacity: 0.25 + (i % 4) * 0.12,
  char: i % 5 === 0 ? '❅' : i % 3 === 0 ? '❆' : '•',
}));

const FAIRY_BULBS = Array.from({ length: 22 }, (_, i) => {
  const colors = [
    'bg-red-500 shadow-[0_0_10px_#ef4444]',
    'bg-emerald-400 shadow-[0_0_10px_#34d399]',
    'bg-amber-300 shadow-[0_0_10px_#fcd34d]',
    'bg-sky-300 shadow-[0_0_10px_#7dd3fc]',
  ];
  return {
    id: i,
    color: colors[i % colors.length],
    even: i % 2 === 0,
  };
});

const ChristmasOverlay = ({ enabled }) => {
  if (!enabled) return null;
  return (
    <div className="fixed inset-0 pointer-events-none z-[9990] overflow-hidden select-none" aria-hidden="true">
      {/* ❄️ หิมะโปรยลงมาเบาๆ */}
      {SNOWFLAKES.map((f) => (
        <span
          key={f.id}
          className="xmas-snowflake absolute top-[-24px] text-white"
          style={{
            left: f.left,
            fontSize: `${f.size}px`,
            opacity: f.opacity,
            animationDuration: f.duration,
            animationDelay: f.delay,
          }}
        >
          {f.char}
        </span>
      ))}
    </div>
  );
};

const ChristmasGarlandLights = ({ enabled }) => {
  if (!enabled) return null;
  return (
    <div className="pointer-events-none absolute left-0 right-0 -bottom-[7px] z-40 flex justify-around items-start px-2 overflow-hidden h-4 select-none">
      {FAIRY_BULBS.map((b) => (
        <div key={b.id} className="flex flex-col items-center">
          <div className="w-[1.5px] h-1 bg-slate-600/80" />
          <div
            className={`w-2 h-2.5 rounded-full ${b.color} ${
              b.even ? 'xmas-bulb-a' : 'xmas-bulb-b'
            }`}
          />
        </div>
      ))}
    </div>
  );
};

const MourningSash = () => (
  <div className="fixed top-0 right-0 z-[9998] pointer-events-none w-24 h-24 overflow-hidden mix-blend-overlay opacity-50">
    <div className="absolute top-0 right-0 w-[150%] h-8 bg-black transform rotate-45 translate-x-[28%] translate-y-[50%] origin-bottom-right shadow-2xl flex items-center justify-center border-b border-white/5">
       <div className="w-2 h-2 bg-slate-500 rounded-full shadow-inner ring-1 ring-white/10" />
    </div>
  </div>
);

// 🎨 Twilight Glass Inputs (ขนาดตัวอักษรใหญ่ อ่านง่าย)
const GlassInput = (props) => (
  <input 
    {...props}
    className={`w-full px-4 py-3 bg-[#1e293b]/50 border border-white/10 rounded-xl text-base text-slate-100 focus:border-indigo-400/50 focus:ring-1 focus:ring-indigo-400/30 focus:bg-[#1e293b]/70 outline-none transition-all placeholder:text-slate-500 hover:border-white/20 shadow-inner disabled:opacity-50 disabled:cursor-not-allowed ${props.className || ''}`}
  />
);

const GlassTextArea = (props) => (
  <textarea 
    {...props}
    className={`w-full px-4 py-3 bg-[#1e293b]/50 border border-white/10 rounded-xl text-base text-slate-100 leading-relaxed focus:border-indigo-400/50 focus:ring-1 focus:ring-indigo-400/30 focus:bg-[#1e293b]/70 outline-none transition-all placeholder:text-slate-500 hover:border-white/20 resize-none shadow-inner disabled:opacity-50 disabled:cursor-not-allowed ${props.className || ''}`}
  />
);

// 🎨 Twilight Glass Card
const GlassCard = ({ children, className = "" }) => (
  <div className={`bg-[#0f172a]/70 backdrop-blur-xl border border-white/[0.08] shadow-2xl rounded-2xl ${className}`}>
    {children}
  </div>
);

// Custom Select - Larger Font
const CustomSelect = ({ label, value, options, onChange, icon: Icon, placeholder = "เลือกรายการ...", disabled }) => {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [wrapperRef]);

  const getDisplayLabel = () => { 
      const selected = options.find(o => (typeof o === 'string' ? o : o.value) === value); 
      if (!selected) return placeholder;
      return typeof selected === 'string' ? selected : selected.label;
  };

  return (
    <div className={`space-y-1.5 relative ${disabled ? 'opacity-50 pointer-events-none' : ''}`} ref={wrapperRef}>
      {label && <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 block">{label}</label>}
      <div 
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`w-full px-4 py-3 bg-[#1e293b]/50 border rounded-xl text-base flex items-center justify-between transition-all duration-200 cursor-pointer group shadow-sm ${isOpen ? 'border-indigo-400/40 bg-[#1e293b]/70' : 'border-white/10 hover:border-white/20 hover:bg-[#1e293b]/60'}`}
      >
          <div className="flex items-center gap-3 overflow-hidden">
             {Icon && <Icon size={18} className={`shrink-0 transition-colors ${isOpen ? 'text-indigo-300' : 'text-slate-400 group-hover:text-slate-200'}`} />}
             <span className={`truncate font-medium ${value === 'all' || !value ? 'text-slate-400' : 'text-slate-100'}`}>
                {getDisplayLabel()}
             </span>
          </div>
          <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform duration-300 ${isOpen ? 'rotate-180 text-indigo-300' : ''}`} />
      </div>

      {isOpen && (
        <div className="absolute z-[100] w-full mt-2 bg-[#1e293b] border border-white/10 rounded-xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.8)] max-h-64 overflow-auto p-1.5 animate-in fade-in zoom-in-95 duration-200 custom-scrollbar ring-1 ring-white/5">
          {options.map((opt, idx) => {
            const val = typeof opt === 'string' ? opt : opt.value;
            const lab = typeof opt === 'string' ? opt : opt.label;
            return (
              <div 
                key={idx} 
                onClick={(e) => { e.stopPropagation(); onChange(val); setIsOpen(false); }} 
                className={`px-3.5 py-2.5 text-sm rounded-lg cursor-pointer mb-0.5 flex justify-between items-center transition-all ${val === value ? 'bg-indigo-500/25 text-indigo-100 font-semibold border border-indigo-500/20' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}
              >
                <span>{lab}</span>
                {val === value && <Check size={16} className="text-indigo-300" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const DeleteButton = ({ onDelete }) => {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { if(confirming){ const t = setTimeout(() => setConfirming(false), 3000); return () => clearTimeout(t);} }, [confirming]);
  const handleClick = (e) => { e.stopPropagation(); if (confirming) { onDelete(); setConfirming(false); } else { setConfirming(true); } };

  if (confirming) return (
    <button onClick={handleClick} className="bg-red-500/20 text-red-200 border border-red-500/40 px-3 py-1.5 rounded-lg text-xs font-bold transition-all hover:bg-red-500/30 animate-in fade-in zoom-in">
      ยืนยันลบ?
    </button>
  );
  return (
    <button onClick={handleClick} className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors" title="ลบรายการ">
      <Trash2 size={18}/>
    </button>
  );
};

// 💬 ฟังก์ชันสอบถาม AI ผู้ช่วยค้นหา/สรุปข้อมูลหนังสือในโปรแกรม (เช่น "วันนี้มีกี่ฉบับ", "ปวริศ ลาไปกี่ครั้ง")
const askAssistantWithGemini = async (apiKey, question, docsContext, walletInfo) => {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error("กรุณาใส่ Gemini API Key ก่อนใช้งานผู้ช่วยถาม-ตอบครับ");
  }

  const discovered = await getAvailableGeminiModels(cleanKey);
  const preferred = ['gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  const modelsToTry = [
    ...preferred.filter(m => discovered.length === 0 || discovered.includes(m)),
    ...discovered,
  ].filter((v, i, arr) => v && !exhaustedModels.has(v) && arr.indexOf(v) === i).slice(0, 6);

  const nowStr = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  const prompt = `คุณคือผู้ช่วยอัจฉริยะประจำ "ระบบรับหนังสือเสนอ ผอ. ทัณฑสถานวัยหนุ่มกลาง" (วันนี้คือ ${nowStr})
ข้อมูลเครดิต AI ปัจจุบัน: เติมไว้ ${walletInfo.totalTopup.toFixed(2)} บาท | ใช้ไปแล้ว ${walletInfo.totalSpent.toFixed(2)} บาท | คงเหลือประมาณ ${walletInfo.remaining.toFixed(2)} บาท (โหมดคมชัดสูง สแกนได้อีกประมาณ ${Math.floor(walletInfo.remaining / 0.07).toLocaleString()} ฉบับ)

สรุปรายการหนังสือในฐานข้อมูลที่เกี่ยวข้องกับคำถาม (${docsContext.matchedCount} รายการ จากทั้งหมด ${docsContext.totalCount} ฉบับ):
${docsContext.lines}

คำถามของผู้ใช้: "${question}"
ตอบเป็นภาษาไทยสั้นๆ กระชับ ชัดเจน อ่านง่าย (อ้างอิงเลขรับ เช่น 2380/69 และสถานะด้วยถ้ามี):`;

  for (const model of modelsToTry) {
    try {
      const genConfig = { temperature: 0.2, maxOutputTokens: 500 };
      if (model.includes('2.5')) genConfig.thinkingConfig = { thinkingBudget: 0 };

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: genConfig,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) continue;
      const answer = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
      const usage = data?.usageMetadata || {};
      const inTok = Number(usage.promptTokenCount) || 800;
      const outTok = Number(usage.candidatesTokenCount) || 120;
      const isLite = model.includes('lite');
      const costTHB = ((isLite ? (inTok * 0.10 + outTok * 0.40) : (inTok * 0.30 + outTok * 2.50)) / 1_000_000) * 34.5;
      if (answer) return { answer, costTHB };
    } catch (e) {}
  }
  throw new Error("ไม่สามารถเชื่อมต่อ AI ตอบคำถามได้ในขณะนี้");
};

// 💰 & 💬 Wallet + AI Assistant Modal (เช็กยอดเงินคงเหลือในแอปได้เลย + พิมพ์ถามข้อมูลหนังสือได้ทันที!)
const WalletAssistantModal = ({
  isOpen,
  onClose,
  walletData,
  onUpdateWalletBase,
  apiKey,
  allDocs,
  onEnsureFullHistory,
  loadingHistory,
  onRecordCost,
}) => {
  const [activeSection, setActiveSection] = useState('wallet'); // 'wallet' | 'ask'
  const [editingWallet, setEditingWallet] = useState(false);
  const [editTopup, setEditTopup] = useState('');
  const [editSpentNow, setEditSpentNow] = useState('');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);

  if (!isOpen) return null;

  const totalTopup = Number(walletData?.totalTopup ?? 150);
  const baseSpent = Number(walletData?.baseSpent ?? 10.02);
  const trackedSpent = Number(walletData?.trackedSpent ?? 0);
  const scanCount = Number(walletData?.scanCount ?? 0);
  const totalSpent = baseSpent + trackedSpent;
  const remaining = Math.max(0, totalTopup - totalSpent);
  const pctLeft = totalTopup > 0 ? Math.min(100, Math.max(0, (remaining / totalTopup) * 100)) : 0;
  const estScansLeft = Math.floor(remaining / 0.07);

  const openEditWallet = () => {
    setEditTopup(totalTopup.toFixed(2));
    setEditSpentNow(totalSpent.toFixed(2));
    setEditingWallet(true);
  };

  const handleSaveWallet = (e) => {
    e.preventDefault();
    const t = parseFloat(editTopup);
    const s = parseFloat(editSpentNow);
    if (!isNaN(t) && t >= 0 && !isNaN(s) && s >= 0) {
      onUpdateWalletBase(t, s);
      setEditingWallet(false);
    }
  };

  const handleAsk = async (qOverride) => {
    const q = (qOverride ?? question).trim();
    if (!q || asking) return;
    setQuestion('');
    setChatHistory(prev => [...prev, { role: 'user', text: q }]);
    setAsking(true);

    try {
      // โหลดคลังย้อนหลังให้อัตโนมัติถ้ายังไม่ได้โหลด จะได้ตอบคำถามได้ครบทุกฉบับ
      const fullList = (await onEnsureFullHistory()) || allDocs;

      // คัดกรองเฉพาะรายการที่ตรงคำสำคัญ หรือ 60 รายการล่าสุด เพื่อประหยัด Token สุดๆ (ครั้งละไม่ถึง 1 สตางค์)
      const keywords = q
        .replace(/[?？!]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 2 && !['วันนี้', 'กี่ฉบับ', 'มีไหม', 'เท่าไหร่', 'เรื่อง', 'ค้นหา', 'ช่วยดู', 'ทั้งหมด'].includes(w));

      const todayStr = new Date().toLocaleDateString('th-TH');
      const todayDocs = fullList.filter(d => d.receivedAt?.toLocaleDateString('th-TH') === todayStr);
      const pendingCount = fullList.filter(d => !d.status || d.status === 'pending').length;

      let matched = fullList;
      if (keywords.length > 0) {
        const kwMatches = fullList.filter(d => {
          const hay = `${formatDocNumber(d)} ${d.subject || ''} ${d.note || ''} ${d.department || ''} ${d.receiverName || ''} ${d.docDate || ''}`.toLowerCase();
          return keywords.some(k => hay.includes(k.toLowerCase()));
        });
        if (kwMatches.length > 0) matched = kwMatches;
      } else if (q.includes('วันนี้')) {
        matched = todayDocs.length > 0 ? todayDocs : fullList.slice(0, 40);
      }

      const topDocs = matched.slice(0, 50);
      const summaryHeader = `[สถิติภาพรวม: วันนี้ลงรับแล้ว ${todayDocs.length} ฉบับ | ค้างรอเสนอทั้งหมด ${pendingCount} ฉบับ | เลขรับล่าสุด ${formatDocNumber(fullList[0] || {})}]`;
      const lines = [
        summaryHeader,
        ...topDocs.map(d => {
          const dt = d.receivedAt ? d.receivedAt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-';
          const st = STATUS_LEVELS[d.status]?.label || 'รอเสนอ';
          return `- เลขรับ ${formatDocNumber(d)} (รับ ${dt}${d.docDate ? `, ลว.${d.docDate}` : ''}) [${st}] ${d.department}: ${d.subject}${d.note ? ` | หมายเหตุ: ${d.note.slice(0, 90)}` : ''}`;
        }),
      ].join('\n');

      const { answer, costTHB } = await askAssistantWithGemini(
        apiKey,
        q,
        { matchedCount: matched.length, totalCount: fullList.length, lines },
        { totalTopup, totalSpent, remaining }
      );
      if (costTHB > 0) onRecordCost(costTHB, false);
      setChatHistory(prev => [...prev, { role: 'ai', text: answer }]);
    } catch (err) {
      setChatHistory(prev => [...prev, { role: 'ai', text: `⚠️ ${err.message}` }]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95 duration-150">
      <GlassCard className="w-full max-w-lg flex flex-col max-h-[88vh] overflow-hidden bg-[#1e293b]/95 !border-slate-700/50">
        {/* Header + Tabs */}
        <div className="p-4 sm:p-5 border-b border-white/[0.08] bg-slate-900/50">
          <div className="flex items-center justify-between mb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300">
                <Wallet size={20} />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-white leading-tight">เช็กยอดเงิน AI & สอบถามข้อมูล</h3>
                <p className="text-xs text-slate-400">คำนวณเครดิตคงเหลืออัตโนมัติทุกครั้งที่สแกน</p>
              </div>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10">
              <X size={20} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-950/60 border border-white/5">
            <button
              type="button"
              onClick={() => setActiveSection('wallet')}
              className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
                activeSection === 'wallet'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wallet size={15} />
              <span>ยอดเงินคงเหลือ</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('ask')}
              className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
                activeSection === 'ask'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare size={15} />
              <span>ถาม AI ในโปรแกรม</span>
            </button>
          </div>
        </div>

        {activeSection === 'wallet' ? (
          <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
            {/* การ์ดยอดเงินคงเหลือตัวใหญ่ชัดเจน */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-950/70 via-slate-900 to-slate-950 border border-emerald-500/35 shadow-inner text-center space-y-2">
              <span className="text-xs font-bold text-emerald-300/90 uppercase tracking-wider">ยอดเครดิตคงเหลือโดยประมาณ</span>
              <div className="text-4xl sm:text-5xl font-black text-emerald-300 tracking-tight">
                ฿{remaining.toFixed(2)}
              </div>
              <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-white/5 mt-2">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 rounded-full transition-all"
                  style={{ width: `${pctLeft}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-slate-300 pt-1 font-semibold">
                <span>ใช้ไปแล้ว: <b className="text-amber-300">฿{totalSpent.toFixed(2)}</b></span>
                <span>จากที่เติมไว้: <b className="text-slate-100">฿{totalTopup.toFixed(2)}</b></span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-900/70 border border-white/5">
                <span className="text-[11px] text-slate-400 font-bold block">สแกนได้อีกประมาณ</span>
                <span className="text-lg font-extrabold text-indigo-300">~{estScansLeft.toLocaleString()} ฉบับ</span>
                <span className="text-[11px] text-slate-500 block">โหมดคมชัดสูง (~7 สตางค์/ฉบับ)</span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-900/70 border border-white/5">
                <span className="text-[11px] text-slate-400 font-bold block">สแกนเพิ่มจากจุดตั้งต้น</span>
                <span className="text-lg font-extrabold text-sky-300">{scanCount.toLocaleString()} ครั้ง</span>
                <span className="text-[11px] text-slate-500 block">(+฿{trackedSpent.toFixed(2)} บาท)</span>
              </div>
            </div>

            {editingWallet ? (
              <form onSubmit={handleSaveWallet} className="p-4 rounded-xl bg-slate-900/80 border border-indigo-500/35 space-y-3">
                <p className="text-xs font-bold text-indigo-200">ปรับจูนตัวเลขให้ตรงกับหน้าเว็บ Google AI Studio (หรือเวลาเติมเงินเพิ่ม):</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">ยอดเงินที่เติมทั้งหมด (บาท)</label>
                    <GlassInput
                      type="number"
                      step="0.01"
                      value={editTopup}
                      onChange={(e) => setEditTopup(e.target.value)}
                      className="!py-2 !px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">ยอดที่ใช้ไปแล้วล่าสุด (บาท)</label>
                    <GlassInput
                      type="number"
                      step="0.01"
                      value={editSpentNow}
                      onChange={(e) => setEditSpentNow(e.target.value)}
                      className="!py-2 !px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingWallet(false)} className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white">
                    ยกเลิก
                  </button>
                  <button type="submit" className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white">
                    บันทึกยอดใหม่
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={openEditWallet}
                  className="text-xs font-bold text-indigo-300 hover:text-indigo-200 underline flex items-center gap-1"
                >
                  <Edit size={13} /> ปรับยอดตั้งต้น / เติมเงินเพิ่ม
                </button>
                <a
                  href="https://aistudio.google.com/spend"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-bold text-emerald-300 hover:text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5"
                >
                  <span>เปิดดูยอดจริงใน Google</span>
                  <ExternalLink size={13} />
                </a>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-[340px] max-h-[65vh]">
            {/* พื้นที่แชทถาม-ตอบในโปรแกรม */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-slate-950/40">
              {chatHistory.length === 0 ? (
                <div className="space-y-3 py-2">
                  <p className="text-xs sm:text-sm text-slate-300 text-center font-medium">
                    พิมพ์ถามเรื่องหนังสือ สถิติ หรือยอดเงินได้เลยครับ เช่น:
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      'วันนี้ลงรับไปกี่ฉบับ และยังรอเสนออีกกี่ฉบับ?',
                      'ตอนนี้เหลือเครดิต AI กี่บาท?',
                      'มีใบลาของใครบ้างล่าสุด?',
                      'ค้นหาเรื่องก๋วยเตี๋ยวมีเลขรับอะไรบ้าง?',
                    ].map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAsk(sample)}
                        className="text-xs bg-slate-800/80 hover:bg-indigo-600/30 border border-white/10 hover:border-indigo-400/40 text-slate-200 px-3 py-2 rounded-xl transition-all text-left"
                      >
                        💬 {sample}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatHistory.map((msg, i) => (
                  <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[88%] px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white font-semibold rounded-br-sm'
                          : 'bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}

              {(asking || loadingHistory) && (
                <div className="flex justify-start">
                  <div className="px-3.5 py-2.5 rounded-2xl bg-slate-800/80 border border-white/10 text-xs text-indigo-200 flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin text-indigo-400" />
                    <span>{loadingHistory ? 'กำลังดึงคลังหนังสือทั้งหมด...' : 'AI กำลังค้นคำตอบให้...'}</span>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); handleAsk(); }}
              className="p-3 border-t border-white/[0.08] bg-slate-900/60 flex gap-2"
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="พิมพ์คำถาม เช่น วันนี้รับกี่เรื่อง / ค้นชื่อคนลา..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700 focus:border-indigo-500 text-sm text-white outline-none"
              />
              <button
                type="submit"
                disabled={!question.trim() || asking}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm font-bold flex items-center gap-1.5 shrink-0"
              >
                <Send size={15} />
                <span>ถาม</span>
              </button>
            </form>
          </div>
        )}
      </GlassCard>
    </div>
  );
};

// 🔑 API Key Settings Modal
const ApiKeyModal = ({ isOpen, onClose, apiKey, onSaveKey }) => {
  const [tempKey, setTempKey] = useState(apiKey || '');
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    setTempKey(apiKey || '');
  }, [apiKey, isOpen]);

  if (!isOpen) return null;

  const handleSave = (e) => {
    e.preventDefault();
    onSaveKey(tempKey.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95 duration-200">
      <GlassCard className="w-full max-w-md p-6 bg-[#1e293b]/95 !border-slate-700/40">
        <div className="flex justify-between items-start mb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-300">
              <Sparkles size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">ตั้งค่า AI สแกนหนังสือราชการ</h3>
              <p className="text-xs text-slate-400 mt-0.5">ใช้ Gemini API (ฟรี) เพื่ออ่านรูปถ่ายหน้าแรกอัตโนมัติ</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-white/5">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5 ml-1">
              Gemini API Key
            </label>
            <div className="relative">
              <GlassInput
                type={showKey ? "text" : "password"}
                value={tempKey}
                onChange={(e) => setTempKey(e.target.value)}
                placeholder="AIzaSy..."
                className="pr-11 !bg-slate-900/70"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-200"
              >
                {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-white/5 text-xs text-slate-300 space-y-1.5 leading-relaxed">
            <p className="font-bold text-slate-200">วิธีรับ API Key ฟรี (ทำครั้งเดียว):</p>
            <ol className="list-decimal list-inside space-y-1 text-slate-300">
              <li>กดเปิดลิงก์ <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="text-indigo-400 hover:text-indigo-300 underline inline-flex items-center gap-1 font-semibold">Google AI Studio <ExternalLink size={12} /></a></li>
              <li>ล็อกอินบัญชี Google แล้วกดปุ่ม <b className="text-white">Create API Key</b></li>
              <li>คัดลอกรหัสที่ขึ้นต้นด้วย <code className="text-indigo-300">AIza...</code> มาวางในช่องด้านบน</li>
            </ol>
            <p className="text-[11px] text-slate-400 pt-1">* รหัสจะถูกบันทึกไว้ในเบราว์เซอร์ของเครื่องนี้เท่านั้น</p>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-400 hover:text-slate-200 hover:bg-white/5 transition-all"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-all shadow-lg shadow-indigo-900/30"
            >
              บันทึก API Key
            </button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};

// 🏷️ Status Picker Badge (คลิกแล้วเลือกสถานะได้ทันที พร้อมตัวเลือกด่วน เซ็นแล้วโดย ผอ. หรือ รก.ผอ.เบญญาภา)
const StatusBadgeMenu = ({ currentStatus, currentSigner, onSelectStatus, compact = false }) => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const statusConfig = STATUS_LEVELS[currentStatus] || STATUS_LEVELS['pending'];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className={`cursor-pointer transform transition-all hover:scale-[1.03] active:scale-95 rounded-xl font-bold flex items-center gap-1.5 whitespace-nowrap ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-1.5 text-sm'
        } ${statusConfig.color}`}
      >
        {statusConfig.icon && React.createElement(statusConfig.icon, { size: compact ? 14 : 15 })}
        <span>{statusConfig.label}</span>
        <ChevronDown size={13} className={`opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 mt-2 w-56 z-[200] bg-[#1e293b] border border-white/15 rounded-xl shadow-[0_15px_40px_rgba(0,0,0,0.85)] p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-150"
        >
          {/* ตัวเลือก: รอเสนอ */}
          <button
            type="button"
            onClick={() => { setOpen(false); onSelectStatus('pending'); }}
            className={`w-full px-3 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-between transition-all ${
              currentStatus === 'pending' ? STATUS_LEVELS.pending.color : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-2"><Clock size={15} /> รอเสนอ</span>
            {currentStatus === 'pending' && <Check size={14} />}
          </button>

          {/* ตัวเลือก: เซ็นแล้ว (ผอ. ปกติ) */}
          <button
            type="button"
            onClick={() => { setOpen(false); onSelectStatus('signed', DEFAULT_DIRECTOR_SIGNER); }}
            className={`w-full px-3 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-between transition-all ${
              currentStatus === 'signed' && !isActingSigner(currentSigner)
                ? STATUS_LEVELS.signed.color
                : 'text-emerald-200 hover:bg-emerald-500/15'
            }`}
          >
            <span className="flex items-center gap-2"><CheckSquare size={15} /> เซ็นแล้ว (ผอ.สุนันทา)</span>
            {currentStatus === 'signed' && !isActingSigner(currentSigner) && <Check size={14} />}
          </button>

          {/* ตัวเลือกด่วน: เซ็นแล้ว (รักษาราชการแทน - ผอ.เบญญาภา) */}
          <button
            type="button"
            onClick={() => { setOpen(false); onSelectStatus('signed', ACTING_BENYAPHA_FULL); }}
            className={`w-full px-3 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-between transition-all ${
              currentStatus === 'signed' && (currentSigner || '').includes('เบญญาภา')
                ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40'
                : 'text-violet-200 hover:bg-violet-500/15'
            }`}
          >
            <span className="flex items-center gap-2"><UserCheck size={15} /> เซ็นแทน (ผอ.เบญญาภา)</span>
            {currentStatus === 'signed' && (currentSigner || '').includes('เบญญาภา') && <Check size={14} />}
          </button>

          {/* ตัวเลือกด่วน: เซ็นแล้ว (รักษาราชการแทน - ผอ.จิรา) */}
          <button
            type="button"
            onClick={() => { setOpen(false); onSelectStatus('signed', ACTING_JIRA_FULL); }}
            className={`w-full px-3 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-between transition-all ${
              currentStatus === 'signed' && (currentSigner || '').includes('จิรา')
                ? 'bg-fuchsia-500/25 text-fuchsia-200 border border-fuchsia-400/40'
                : 'text-fuchsia-200 hover:bg-fuchsia-500/15'
            }`}
          >
            <span className="flex items-center gap-2"><UserCheck size={15} /> เซ็นแทน (ผอ.จิรา)</span>
            {currentStatus === 'signed' && (currentSigner || '').includes('จิรา') && <Check size={14} />}
          </button>

          <div className="h-px bg-white/10 my-1"></div>

          {/* ตัวเลือก: ส่งกลับแก้ไข / คืนเรื่อง / ยกเลิกเรื่อง */}
          {['revision', 'returned', 'cancelled'].map((key) => {
            const cfg = STATUS_LEVELS[key];
            const IconComp = cfg.icon;
            const active = key === currentStatus;
            return (
              <button
                key={key}
                type="button"
                onClick={() => { setOpen(false); onSelectStatus(key); }}
                className={`w-full px-3 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-between transition-all ${
                  active ? cfg.color : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2">
                  {IconComp && <IconComp size={15} />}
                  {cfg.label}
                </span>
                {active && <Check size={14} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// 💬 Quick Reason Modal (เด้งถามสั้นๆ เมื่อเลือก ส่งกลับแก้ไข / คืนเรื่อง / ยกเลิกเรื่อง กดบันทึกข้ามได้)
const StatusReasonModal = ({ target, onClose, onConfirm }) => {
  const [reason, setReason] = useState(target?.doc?.returnReason || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReason(target?.doc?.returnReason || '');
  }, [target]);

  if (!target) return null;

  const { doc: docItem, newStatus } = target;
  const cfg = STATUS_LEVELS[newStatus] || STATUS_LEVELS['revision'];
  const titleMap = {
    revision: 'ระบุสิ่งที่ต้องส่งกลับแก้ไข',
    returned: 'ระบุเหตุผลการคืนเรื่อง',
    cancelled: 'ระบุสาเหตุการยกเลิกเรื่อง',
  };
  const placeholderMap = {
    revision: 'เช่น แก้คำผิดหน้า 2 / แนบใบเสนอราคาเพิ่ม (เว้นว่างได้)...',
    returned: 'เช่น ข้อมูลไม่ครบถ้วน / ผิดระเบียบ (เว้นว่างได้)...',
    cancelled: 'เช่น หน่วยงานขอถอนเรื่อง / ลงซ้ำ (เว้นว่างได้)...',
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    await onConfirm(docItem.id, newStatus, reason.trim());
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95 duration-150">
      <GlassCard className="w-full max-w-md p-6 bg-[#1e293b]/95 !border-slate-700/40">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className={`px-3 py-1.5 rounded-xl text-sm font-bold flex items-center gap-1.5 ${cfg.color}`}>
              {cfg.icon && React.createElement(cfg.icon, { size: 16 })}
              <span>{cfg.label}</span>
            </div>
            <span className="text-sm font-bold text-slate-400">({formatDocNumber(docItem)})</span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-white/5">
            <X size={20} />
          </button>
        </div>

        <p className="text-sm font-semibold text-slate-200 mb-3 line-clamp-2">{docItem.subject}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5 ml-1">
              {titleMap[newStatus] || 'หมายเหตุเพิ่มเติม'} (ไม่บังคับ)
            </label>
            <GlassTextArea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={placeholderMap[newStatus] || 'ระบุรายละเอียด...'}
              className="h-24 !bg-slate-900/70"
              autoFocus
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-400 hover:text-slate-200 hover:bg-white/5 transition-all"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-all shadow-lg shadow-indigo-900/30"
            >
              {saving ? 'กำลังบันทึก...' : `ยืนยันเปลี่ยนเป็น "${cfg.label}"`}
            </button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};

// 🔥 Document Card (Responsive: ไม่เบียดบนจอมือถือ + รองรับโหมดติ๊กเลือกหลายรายการ)
const DocumentCard = React.memo(({ doc, setDetailDoc, onStatusSelect, handleDelete, selectionMode, isSelected, onToggleSelect }) => {
  const [noteExpanded, setNoteExpanded] = useState(false);
  const statusConfig = STATUS_LEVELS[doc.status] || STATUS_LEVELS['pending'];
  const urgencyStyle = URGENCY_LEVELS.find(u => u.id === doc.urgency);
  const isLongNote = Boolean(doc.note && (doc.note.length > 95 || doc.note.includes('\n')));
  
  const formatDate = (d) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  const formatTime = (d) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  
  const getUrgencyBadge = () => (
    <span className={`text-xs px-2.5 py-1 rounded-lg border font-bold ${urgencyStyle?.color || ''}`}>
      {urgencyStyle?.label || 'ปกติ'}
    </span>
  );

  const docNumText = formatDocNumber(doc);
  const [mainNum, fyPart] = docNumText.includes('/') ? docNumText.split('/') : [docNumText, ''];

  return (
    <div
      onClick={selectionMode ? () => onToggleSelect(doc.id) : undefined}
      className={`group relative rounded-2xl border p-4 sm:p-5 transition-all duration-200 flex flex-col sm:flex-row gap-3.5 sm:gap-4 ${
        selectionMode ? 'cursor-pointer select-none' : ''
      } ${
        isSelected
          ? 'bg-indigo-950/60 border-indigo-400/70 ring-1 ring-indigo-400/40 shadow-[0_0_22px_rgba(99,102,241,0.2)]'
          : 'bg-[#1e293b]/45 hover:bg-[#1e293b]/75 border-white/[0.08] hover:border-indigo-500/30 hover:shadow-lg'
      }`}
    >
      <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${isSelected ? 'bg-indigo-400' : (urgencyStyle?.color.split(' ')[0].replace('/40','').replace('/15','') || 'bg-slate-600')}`}></div>

      {/* ช่องติ๊กเลือกสำหรับจอแท็บเล็ตและคอม (เมื่อเปิดโหมดเลือกหลายรายการ) */}
      {selectionMode && (
        <div className="hidden sm:flex items-center justify-center pl-1 shrink-0">
          <div className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center transition-all ${
            isSelected
              ? 'bg-indigo-500 border-indigo-400 text-white shadow-md shadow-indigo-500/30 scale-105'
              : 'bg-slate-900/70 border-slate-600 text-transparent group-hover:border-indigo-400/60'
          }`}>
            <Check size={17} strokeWidth={3} />
          </div>
        </div>
      )}

      {/* แถวบนเฉพาะจอมือถือ: ช่องติ๊ก (ถ้าเปิดโหมดเลือก) + เลขรับ + ความเร่งด่วน + สถานะ */}
      <div className="flex sm:hidden items-center justify-between gap-2 pl-1">
        <div className="flex items-center gap-2.5">
          {selectionMode && (
            <div className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all ${
              isSelected
                ? 'bg-indigo-500 border-indigo-400 text-white shadow-md shadow-indigo-500/30'
                : 'bg-slate-900/70 border-slate-500 text-transparent'
            }`}>
              <Check size={15} strokeWidth={3} />
            </div>
          )}
          <div className="flex items-baseline gap-0.5 px-3 py-1 bg-slate-900/80 rounded-xl border border-white/10">
            <span className={`text-xl font-extrabold ${statusConfig.titleColor} leading-none`}>{mainNum}</span>
            {fyPart && <span className="text-xs font-bold text-slate-400 leading-none">/{fyPart}</span>}
          </div>
          {getUrgencyBadge()}
        </div>
        <div onClick={(e) => selectionMode && e.stopPropagation()}>
          <StatusBadgeMenu
            currentStatus={doc.status}
            currentSigner={doc.signerName}
            onSelectStatus={(newStatus, signerOverride) => onStatusSelect(doc, newStatus, signerOverride)}
            compact
          />
        </div>
      </div>
      
      {/* กล่องเลขรับ .../70 (สำหรับจอแท็บเล็ตและคอม) */}
      <div className="hidden sm:flex flex-col items-center justify-center min-w-[88px] px-2.5 py-2 bg-slate-900/60 rounded-xl border border-white/5 shrink-0">
          <div className="flex items-baseline gap-0.5">
            <span className={`text-3xl font-extrabold ${statusConfig.titleColor} tracking-tight leading-none`}>
              {mainNum}
            </span>
            {fyPart && (
              <span className="text-base font-bold text-slate-400 leading-none">
                /{fyPart}
              </span>
            )}
          </div>
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-1.5">เลขรับ</span>
      </div>

      {/* รายละเอียดเรื่อง */}
      <div className="flex-1 min-w-0 py-0.5 pl-1 sm:pl-0">
          <div className="hidden sm:flex items-center gap-2.5 mb-2 flex-wrap">
            {getUrgencyBadge()}
            <span className="text-sm font-medium text-slate-400 flex items-center gap-1.5">
              <Clock size={14} className="text-slate-500" /> รับ: {formatDate(doc.receivedAt)} • {formatTime(doc.receivedAt)} น.
            </span>
            {doc.docDate && (
              <span className="text-xs sm:text-sm font-semibold text-sky-200 bg-sky-500/15 border border-sky-400/25 px-2.5 py-0.5 rounded-lg flex items-center gap-1.5">
                <Calendar size={13} className="text-sky-300" /> ลว. {doc.docDate}
              </span>
            )}
          </div>

          <h3
            onClick={(e) => {
              if (selectionMode) return;
              e.stopPropagation();
              setDetailDoc(doc);
            }}
            className={`text-base sm:text-lg font-bold mb-2 leading-snug cursor-pointer hover:text-white transition-colors line-clamp-3 sm:line-clamp-2 ${statusConfig.titleColor}`}
          >
            {doc.subject}
          </h3>

          <div className="flex flex-wrap gap-y-1.5 gap-x-4 text-xs sm:text-sm text-slate-300">
            <span className="flex items-center gap-1.5 font-medium">
              <Building2 size={14} className="text-indigo-400 shrink-0"/> {doc.department}
            </span>
            <span className="flex items-center gap-1.5 text-slate-400">
              <User size={14} className="text-slate-500 shrink-0"/> รับโดย <span className="text-slate-200 font-medium">{doc.receiverName}</span>
            </span>
            {isActingSigner(doc.signerName) && (
              <span
                title={doc.signerName}
                className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-violet-500/15 border border-violet-400/30 text-violet-200 font-semibold"
              >
                <UserCheck size={13} className="text-violet-300 shrink-0" />
                <span className="truncate max-w-[260px]">{formatSignerBadge(doc.signerName)}</span>
              </span>
            )}
            {doc.docDate && (
              <span className="flex sm:hidden items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/25 text-sky-200 font-semibold">
                <Calendar size={12} className="text-sky-300 shrink-0" /> ลว. {doc.docDate}
              </span>
            )}
            <span className="flex sm:hidden items-center gap-1 text-slate-400">
              <Clock size={13} className="text-slate-500 shrink-0" /> รับ: {formatDate(doc.receivedAt)} {formatTime(doc.receivedAt)} น.
            </span>
          </div>

          {(doc.note || doc.returnReason) && (
            <div className="mt-2.5 flex flex-col gap-1.5">
              {doc.note && (
                <div className="text-xs sm:text-sm px-3 py-2 bg-slate-800/80 rounded-xl text-slate-200 border border-slate-700/70 break-words leading-relaxed">
                  <div className={noteExpanded ? 'whitespace-pre-line' : 'line-clamp-2 whitespace-pre-line'}>
                    📌 {doc.note}
                  </div>
                  {isLongNote && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setNoteExpanded(!noteExpanded); }}
                      className="mt-1 text-xs font-bold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1"
                    >
                      <span>{noteExpanded ? 'ย่อลง ▴' : 'ดูรายการทั้งหมด ▾'}</span>
                    </button>
                  )}
                </div>
              )}
              {doc.returnReason && (
                <div className={`text-xs sm:text-sm px-3 py-1.5 rounded-xl border break-words leading-relaxed w-fit max-w-full ${
                  doc.status === 'revision'
                    ? 'bg-orange-950/40 text-orange-200 border-orange-500/30'
                    : doc.status === 'cancelled'
                    ? 'bg-slate-800/70 text-slate-300 border-slate-600/50'
                    : 'bg-red-900/25 text-red-200 border-red-500/30'
                }`}>
                  {doc.status === 'revision' ? '🛠️ ส่งกลับแก้ไข: ' : doc.status === 'cancelled' ? '🚫 ยกเลิก: ' : '⚠️ คืนเรื่อง: '}
                  {doc.returnReason}
                </div>
              )}
            </div>
          )}

          {/* แถวล่างเฉพาะจอมือถือ: ปุ่มแก้ไข & ลบ แยกชัดเจนกดง่าย */}
          {!selectionMode && (
            <div className="flex sm:hidden items-center justify-end gap-2 mt-3 pt-2.5 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setDetailDoc(doc)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-300 bg-slate-800/70 hover:bg-slate-700 rounded-lg border border-white/5"
              >
                <Edit size={14}/> แก้ไข
              </button>
              <DeleteButton onDelete={() => handleDelete(doc.id)}/>
            </div>
          )}
      </div>

      {/* ปุ่มสถานะ & จัดการ (เฉพาะจอแท็บเล็ตและคอม) */}
      <div
        onClick={(e) => selectionMode && e.stopPropagation()}
        className="hidden sm:flex flex-col justify-between items-end pl-4 border-l border-white/[0.06] shrink-0"
      >
          <StatusBadgeMenu
            currentStatus={doc.status}
            currentSigner={doc.signerName}
            onSelectStatus={(newStatus, signerOverride) => onStatusSelect(doc, newStatus, signerOverride)}
          />
          {!selectionMode && (
            <div className="flex gap-1 opacity-80 group-hover:opacity-100 transition-opacity mt-2">
              <button onClick={() => setDetailDoc(doc)} className="p-2 text-slate-400 hover:text-slate-100 hover:bg-white/10 rounded-lg transition-colors" title="แก้ไขรายละเอียด">
                <Edit size={17}/>
              </button>
              <DeleteButton onDelete={() => handleDelete(doc.id)}/>
            </div>
          )}
      </div>
    </div>
  );
});

// 📝 Detail Modal (ขยายตัวอักษรให้อ่านสบายตา + แก้เลขรับและผู้ลงนาม/รักษาราชการแทนได้)
const DetailModal = ({ docItem, onClose, onSave }) => {
  const initialSigner = docItem.signerName || DEFAULT_DIRECTOR_SIGNER;
  const detectPreset = (val) => {
    if (!val || val === DEFAULT_DIRECTOR_SIGNER || val === LEGACY_DIRECTOR_SIGNER || val.includes('สุนันทา')) return 'director';
    if (val === ACTING_BENYAPHA_FULL || val.includes('เบญญาภา')) return 'benyapha';
    if (val === ACTING_JIRA_FULL || val.includes('จิรา')) return 'jira';
    return 'other';
  };

  const [editRunningNumber, setEditRunningNumber] = useState(docItem.runningNumber || '');
  const [editStatus, setEditStatus] = useState(docItem.status || 'pending');
  const [editSignerPreset, setEditSignerPreset] = useState(() => detectPreset(initialSigner));
  const [editCustomSigner, setEditCustomSigner] = useState(() => detectPreset(initialSigner) === 'other' ? initialSigner : '');
  const [editSubject, setEditSubject] = useState(docItem.subject || '');
  const [editDocDate, setEditDocDate] = useState(docItem.docDate || '');
  const [editNote, setEditNote] = useState(docItem.note || '');
  const [returnReason, setReturnReason] = useState(docItem.returnReason || '');
  const [editDepartment, setEditDepartment] = useState(docItem.department || DEPARTMENTS[0]);
  const [saving, setSaving] = useState(false);

  const docFyShort = String(getDocYearBE(docItem)).slice(-2);

  const handleSave = async () => {
    setSaving(true);
    const parsedNum = parseInt(editRunningNumber, 10);
    const resolvedSigner =
      editSignerPreset === 'director'
        ? DEFAULT_DIRECTOR_SIGNER
        : editSignerPreset === 'benyapha'
        ? ACTING_BENYAPHA_FULL
        : editSignerPreset === 'jira'
        ? ACTING_JIRA_FULL
        : (editCustomSigner.trim() || DEFAULT_DIRECTOR_SIGNER);

    const updatedFields = {
      status: editStatus,
      signerName: resolvedSigner,
      subject: editSubject,
      docDate: editDocDate.trim(),
      note: editNote,
      returnReason: returnReason,
      department: editDepartment,
    };
    if (!isNaN(parsedNum) && parsedNum > 0) {
      updatedFields.runningNumber = parsedNum;
      updatedFields.displayNumber = `${parsedNum}/${docFyShort}`;
    }
    await onSave(docItem.id, updatedFields);
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95 duration-200">
      <GlassCard className="w-full max-w-3xl flex flex-col max-h-[88vh] overflow-hidden bg-[#1e293b]/95 !border-slate-700/40">
        <div className="p-6 border-b border-white/[0.08] flex justify-between items-start bg-slate-900/40">
          <div className="flex gap-5 items-center">
             <div className="bg-[#0f172a]/70 px-5 py-3.5 rounded-2xl border border-white/10 shadow-inner min-w-[95px] flex items-baseline justify-center gap-0.5">
                <span className="text-3xl font-black text-slate-100 tracking-tight">{editRunningNumber || '-'}</span>
                <span className="text-lg font-bold text-slate-400">/{docFyShort}</span>
             </div>
             <div>
                <h3 className="text-xl font-bold text-slate-100 leading-tight mb-1">แก้ไขข้อมูลหนังสือ</h3>
                <div className="flex items-center gap-2 text-sm text-slate-400">
                   <Clock size={14}/> {docItem.receivedAt?.toLocaleDateString('th-TH')} เวลา {docItem.receivedAt?.toLocaleTimeString('th-TH', {hour: '2-digit', minute:'2-digit'})} น.
                </div>
             </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100 p-2 rounded-full hover:bg-white/10 transition-all"><X size={22}/></button>
        </div>

        <div className="p-6 sm:p-8 space-y-6 overflow-y-auto custom-scrollbar bg-[#0f172a]/20">
           <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <CustomSelect
                  label="สถานะหนังสือ"
                  value={editStatus}
                  options={Object.entries(STATUS_LEVELS).map(([key, cfg]) => ({ value: key, label: cfg.label }))}
                  onChange={setEditStatus}
                  icon={Filter}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5 ml-1 uppercase tracking-wider flex items-center gap-1.5">
                  <Hash size={14}/> เลขรับ (พ.ศ. 25{docFyShort})
                </label>
                <div className="flex items-center gap-2">
                  <GlassInput
                    type="number"
                    min="1"
                    value={editRunningNumber}
                    onChange={(e) => setEditRunningNumber(e.target.value)}
                    className="font-bold text-lg"
                  />
                  <span className="text-lg font-bold text-slate-400 shrink-0">/{docFyShort}</span>
                </div>
              </div>
           </div>

           <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><FileText size={16}/> เรื่อง</label>
                <GlassTextArea value={editSubject} onChange={(e) => setEditSubject(e.target.value)} className="min-h-[90px]" />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><Calendar size={16} className="text-sky-300"/> ลงวันที่ในหนังสือ</label>
                <GlassInput
                  value={editDocDate}
                  onChange={(e) => setEditDocDate(e.target.value)}
                  placeholder="เว้นว่างหากไม่มีวันที่..."
                />
                <p className="text-xs text-slate-400 mt-1.5 ml-1">เช่น 14 ธ.ค. 2569 (ไม่มีให้เว้นว่าง)</p>
              </div>
           </div>

           <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><Building2 size={16}/> หน่วยงาน</label>
                <CustomSelect value={editDepartment} options={DEPARTMENTS} onChange={setEditDepartment} icon={Building2} />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><UserCheck size={16} className="text-violet-300"/> ผู้ลงนาม / รักษาราชการแทน</label>
                <CustomSelect
                  value={editSignerPreset}
                  options={[
                    { value: 'director', label: 'ผอ. นางสุนันทา คงพากเพียร (ปกติ)' },
                    { value: 'benyapha', label: 'รักษาราชการแทน (นางสาวเบญญาภา ศรีษะเสือ)' },
                    { value: 'jira', label: 'รักษาราชการแทน (นางจิรา สง่าพันธ์)' },
                    { value: 'other', label: 'ผู้ลงนามท่านอื่น (ระบุเอง)' },
                  ]}
                  onChange={setEditSignerPreset}
                  icon={UserCheck}
                />
                {editSignerPreset === 'benyapha' && (
                  <p className="text-xs text-violet-300 mt-1.5 ml-1 leading-relaxed">{ACTING_BENYAPHA_FULL}</p>
                )}
                {editSignerPreset === 'jira' && (
                  <p className="text-xs text-fuchsia-300 mt-1.5 ml-1 leading-relaxed">{ACTING_JIRA_FULL}</p>
                )}
                {editSignerPreset === 'other' && (
                  <GlassInput
                    value={editCustomSigner}
                    onChange={(e) => setEditCustomSigner(e.target.value)}
                    placeholder="ระบุชื่อ-ตำแหน่งผู้รักษาราชการแทน..."
                    className="mt-2"
                  />
                )}
              </div>
           </div>

           <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
               <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><StickyNote size={16}/> หมายเหตุ</label>
                  <GlassTextArea value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="-" className="min-h-[100px]" />
               </div>
               <div>
                  <label className="block text-sm font-bold text-orange-300 mb-2 ml-1 flex items-center gap-2"><AlertTriangle size={16}/> รายละเอียดส่งกลับแก้ไข / คืน / ยกเลิก</label>
                  <GlassTextArea value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="-" className="min-h-[100px] border-orange-500/20 bg-orange-500/5 focus:border-orange-500/40" />
               </div>
           </div>
        </div>

        <div className="p-5 border-t border-white/[0.08] bg-slate-900/40 backdrop-blur-xl flex justify-end gap-3">
           <button onClick={onClose} className="px-6 py-2.5 rounded-xl text-sm font-bold text-slate-400 hover:text-slate-200 hover:bg-white/5 transition-all">ยกเลิก</button>
           <button onClick={handleSave} disabled={saving} className="px-6 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-500 transition-all shadow-lg shadow-indigo-900/20 active:scale-95 flex items-center gap-2">
              {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
           </button>
        </div>
      </GlassCard>
    </div>
  );
};

// 🏠 Main Dashboard
export default function App() {
  const [user, setUser] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState('');
  const [docDate, setDocDate] = useState('');
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [urgency, setUrgency] = useState('normal');
  const [receiverName, setReceiverName] = useState('');
  const [signerPreset, setSignerPreset] = useState(() => localStorage.getItem('director_log_signer_preset') || 'director');
  const [customSigner, setCustomSigner] = useState(() => localStorage.getItem('director_log_custom_signer') || '');
  const [note, setNote] = useState('');
  const [customNextNum, setCustomNextNum] = useState(''); // สำหรับให้ผู้ใช้พิมพ์เปลี่ยนเลขเริ่มต้นเองได้
  const [isEditingNum, setIsEditingNum] = useState(false);
  const [counterLastNum, setCounterLastNum] = useState(0); // ตัวนับคิวกลางจาก Firestore กันเลขซ้ำเวลาใช้พร้อมกันหลายคน
  const [lastAssignedBadge, setLastAssignedBadge] = useState(null); // { displayNum, subject, docDate } แจ้งเลขที่ได้จริงหลังบันทึก
  const [successOverlay, setSuccessOverlay] = useState(null); // { displayNum, nextDisplayNum, subject, docDate } ป๊อปอัปตัวใหญ่ชัดเจนกลางจอ

  const [submitting, setSubmitting] = useState(false);
  const submittingLockRef = useRef(false); // ป้องกันการกดปุ่มซ้ำเบิ้ลในเสี้ยววินาทีเดียวกัน 100%
  const [showSuccess, setShowSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedReceivers, setSavedReceivers] = useState([]);
  const [filterTerm, setFilterTerm] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('all'); 
  const [filterDepartment, setFilterDepartment] = useState('all'); 
  const [displayLimit, setDisplayLimit] = useState(100); // จำนวนที่แสดงบนหน้าจอ (กันกระตุกเวลาค้นเจอหลายร้อยรายการ)
  const [allHistoryDocs, setAllHistoryDocs] = useState(null); // แคชรายการย้อนหลังทั้งหมดเมื่อมีการค้นหา/กรอง
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [detailDoc, setDetailDoc] = useState(null);
  const [statusReasonTarget, setStatusReasonTarget] = useState(null); // { doc, newStatus }

  // ☑️ โหมดเลือกหลายรายการ (Bulk Status Update) สำหรับติ๊ก "เซ็นแล้ว" ทีละหลายๆ ฉบับรวดเดียว
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkToast, setBulkToast] = useState('');

  // 🤖 AI Camera / OCR States (รองรับสแกนหลายหน้าต่อเนื่อง)
  const [geminiKey, setGeminiKey] = useState(() => import.meta.env.VITE_GEMINI_API_KEY || localStorage.getItem('director_log_gemini_key') || '');
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [scannedPages, setScannedPages] = useState([]); // [{ base64Data, mimeType, previewUrl }]
  const [hasAnalyzedCurrentPages, setHasAnalyzedCurrentPages] = useState(false);
  const [scanMode, setScanMode] = useState('replace'); // 'replace' | 'append'
  const [pendingScanTrigger, setPendingScanTrigger] = useState(false);
  const [mobileTab, setMobileTab] = useState('form');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // 🎄 โหมดธีมเทศกาลคริสต์มาส & ปีใหม่ (เปิดเป็นค่าเริ่มต้น และกดเปิด/ปิดที่ปุ่ม 🎄 บนหัวเว็บได้ตลอดเวลา)
  const [xmasMode, setXmasMode] = useState(() => {
    const saved = localStorage.getItem('director_log_xmas_mode');
    return saved === null ? true : saved === 'true';
  });

  const toggleXmasMode = () => {
    setXmasMode(prev => {
      const next = !prev;
      localStorage.setItem('director_log_xmas_mode', String(next));
      return next;
    });
  };

  // 🔄 ปุ่มรีเฟรชดึงเวอร์ชันล่าสุด (สำหรับแอปบนหน้าจอโฮมมือถือ จะได้ไม่ต้องลบไอคอนลงใหม่เวลาอัปเดตเว็บ!)
  const [refreshingApp, setRefreshingApp] = useState(false);
  const handleForceRefreshApp = async () => {
    setRefreshingApp(true);
    try {
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map(name => caches.delete(name)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
    } catch (e) {}
    const url = new URL(window.location.href);
    url.searchParams.set('_v', Date.now().toString());
    window.location.replace(url.toString());
  };

  // 💰 & 💬 ระบบเช็กยอดเงินเครดิต AI คงเหลือ + ถาม AI ในโปรแกรม (ซิงค์เก็บใน Firestore ใช้ร่วมกันได้ทุกเครื่อง)
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletData, setWalletData] = useState({
    totalTopup: 150.00,
    baseSpent: 10.02, // ยอดจริงตาม Google AI Studio ณ 15 ธ.ค. 2569
    trackedSpent: 0,
    scanCount: 0,
  });

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  useEffect(() => {
    signInAnonymously(auth).catch(() => {});
    const unsubAuth = onAuthStateChanged(auth, (u) => setUser(u));

    const saved = localStorage.getItem('director_book_log_receivers');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setSavedReceivers(parsed);
        if (parsed.length > 0) {
          setReceiverName(parsed[parsed.length - 1]);
        }
      } catch (e) {}
    }
    return () => unsubAuth();
  }, []);

  // 🔒 ซิงค์ตัวนับคิวกลาง + กระเป๋าเครดิต AI แบบ Real-time
  useEffect(() => {
    if (!db) return;
    const counterRef = doc(db, 'director_counters', `year_${CURRENT_YEAR_BE}`);
    const unsubCounter = onSnapshot(counterRef, (snap) => {
      if (snap.exists()) {
        setCounterLastNum(Number(snap.data()?.lastNumber) || 0);
      } else {
        setCounterLastNum(0);
      }
    });

    const walletRef = doc(db, 'director_counters', 'ai_wallet');
    const unsubWallet = onSnapshot(
      walletRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setWalletData({
            totalTopup: Number(d?.totalTopup ?? 150),
            baseSpent: Number(d?.baseSpent ?? 10.02),
            trackedSpent: Number(d?.trackedSpent ?? 0),
            scanCount: Number(d?.scanCount ?? 0),
          });
        }
      },
      () => {}
    );

    return () => {
      unsubCounter();
      unsubWallet();
    };
  }, []);

  const recordAiUsageCost = async (costTHB, isDocumentScan = true) => {
    const cleanCost = Number(costTHB) || 0.03;
    setWalletData(prev => ({
      ...prev,
      trackedSpent: (Number(prev.trackedSpent) || 0) + cleanCost,
      scanCount: (Number(prev.scanCount) || 0) + (isDocumentScan ? 1 : 0),
    }));
    try {
      const walletRef = doc(db, 'director_counters', 'ai_wallet');
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(walletRef);
        const cur = snap.exists() ? snap.data() : {};
        tx.set(
          walletRef,
          {
            totalTopup: Number(cur.totalTopup ?? 150),
            baseSpent: Number(cur.baseSpent ?? 10.02),
            trackedSpent: (Number(cur.trackedSpent) || 0) + cleanCost,
            scanCount: (Number(cur.scanCount) || 0) + (isDocumentScan ? 1 : 0),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      });
    } catch (e) {}
  };

  const handleUpdateWalletBase = async (newTopup, newSpentNow) => {
    const nextState = {
      totalTopup: newTopup,
      baseSpent: newSpentNow,
      trackedSpent: 0,
      scanCount: 0,
    };
    setWalletData(nextState);
    try {
      const walletRef = doc(db, 'director_counters', 'ai_wallet');
      await runTransaction(db, async (tx) => {
        tx.set(walletRef, { ...nextState, updatedAt: serverTimestamp() }, { merge: true });
      });
    } catch (e) {}
  };

  // 🔥 โหลดข้อมูลเรียงตามเวลาล่าสุด (receivedAt desc) เพื่อให้เลขปีงบใหม่ 1/70 อยู่บนสุดเสมอ ไม่จมใต้เลข 2121 ของปี 69
  useEffect(() => {
    if (!db) return;
    setLoading(true);

    let q;

    if (filterDate) {
      const dateObj = new Date(filterDate);
      const startOfDay = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 0, 0, 0);
      const endOfDay = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 23, 59, 59);

      q = query(
        collection(db, 'director_submissions'), 
        where('receivedAt', '>=', startOfDay),
        where('receivedAt', '<=', endOfDay),
        orderBy('receivedAt', 'desc')
      );
    } else {
      // โหลดสดเฉพาะ 50 รายการล่าสุดเพื่อให้ซิงค์ไวสุดๆ ไม่หน่วงเครื่อง (ส่วนรายการเก่ามีระบบดึงอัตโนมัติเวลาค้นหา)
      q = query(
        collection(db, 'director_submissions'), 
        orderBy('receivedAt', 'desc'), 
        limit(50)
      );
    }

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), receivedAt: doc.data().receivedAt?.toDate() || new Date() }));
        setDocuments(docs);
        setLoading(false);
      },
      (err) => {
        console.error("Firestore error:", err);
        setErrorMsg("ซิงค์ฐานข้อมูลไม่ได้: " + err.message);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [filterDate]);

  // 🔍 โหลดฐานข้อมูลย้อนหลังทั้งหมดอัตโนมัติ (ครั้งเดียว) ทันทีที่ผู้ใช้พิมพ์ค้นหา เลือกตัวกรอง หรือกดโหลดเพิ่ม
  const loadFullHistory = async () => {
    if (!db) return null;
    if (allHistoryDocs) return allHistoryDocs;
    if (loadingHistory) return null;
    setLoadingHistory(true);
    try {
      const fullQuery = query(
        collection(db, 'director_submissions'),
        orderBy('receivedAt', 'desc')
      );
      const snap = await getDocs(fullQuery);
      const fullDocs = snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        receivedAt: d.data().receivedAt?.toDate() || new Date()
      }));
      setAllHistoryDocs(fullDocs);
      return fullDocs;
    } catch (err) {
      console.error("Load full history error:", err);
      return null;
    } finally {
      setLoadingHistory(false);
    }
  };

  const isFilteringActive = Boolean(
    filterTerm.trim() || filterDepartment !== 'all' || filterStatus !== 'all'
  );

  useEffect(() => {
    if (!filterDate && isFilteringActive && !allHistoryDocs && !loadingHistory) {
      loadFullHistory();
    }
    setDisplayLimit(100);
  }, [filterTerm, filterDepartment, filterStatus, filterDate]);

  // ผสานข้อมูล Real-time 120 รายการล่าสุด เข้ากับคลังข้อมูลย้อนหลังทั้งหมด (เพื่อให้รายการที่แก้ไข/เพิ่มใหม่ซิงค์สดเสมอ)
  const effectiveDocuments = useMemo(() => {
    if (filterDate || !allHistoryDocs) return documents;
    const liveMap = new Map(documents.map(d => [d.id, d]));
    const merged = [...documents];
    for (const oldDoc of allHistoryDocs) {
      if (!liveMap.has(oldDoc.id)) {
        merged.push(oldDoc);
      }
    }
    return merged;
  }, [documents, allHistoryDocs, filterDate]);

  // 🔢 คำนวณเลขรับถัดไปตามปีปฏิทิน (เทียบทั้งตัวนับคิวกลางและรายการล่าสุด)
  const autoNextRunningNumber = useMemo(() => {
    const currentYearDocs = documents.filter(d => getDocYearBE(d) === CURRENT_YEAR_BE);
    const maxInDocs = currentYearDocs.length > 0
      ? Math.max(...currentYearDocs.map(d => Number(d.runningNumber) || 0))
      : 0;
    return Math.max(counterLastNum, maxInDocs) + 1;
  }, [documents, counterLastNum]);

  const activeNextNumber = useMemo(() => {
    const parsed = parseInt(customNextNum, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
    return autoNextRunningNumber;
  }, [customNextNum, autoNextRunningNumber]);

  const handleSaveApiKey = (newKey) => {
    setGeminiKey(newKey);
    localStorage.setItem('director_log_gemini_key', newKey);
    if (newKey && pendingScanTrigger && scannedPages.length > 0) {
      setPendingScanTrigger(false);
      runGeminiOnPages(scannedPages, newKey);
    }
  };

  // วิเคราะห์ชุดหน้าที่ถ่ายเก็บไว้ทั้งหมดในรอบเดียวเมื่อผู้ใช้กดปุ่มสแกน
  const runGeminiOnPages = async (pages, keyOverride) => {
    const targetPages = pages || scannedPages;
    if (targetPages.length === 0) return;

    const activeKey = keyOverride ?? geminiKey;
    if (!activeKey) {
      setPendingScanTrigger(true);
      setIsApiModalOpen(true);
      return;
    }

    setErrorMsg('');
    setScanSuccess(false);
    setScanning(true);

    try {
      const result = await analyzeDocumentWithGemini(activeKey, targetPages);

      if (result.subject) {
        // แปลงเลขไทยในหัวข้อเรื่องเป็นเลขอารบิก (ยกเว้นชื่อแดน เช่น "แดน ๓" คงตามต้นฉบับราชการไว้ให้สวยงาม)
        setSubject(convertThaiDigitsToArabic(result.subject.trim(), true));
      }
      if (typeof result.docDate === 'string') {
        const cleanedDate = normalizeThaiMonthShort(result.docDate);
        // หากในกระดาษมีจุดไข่ปลา ... หรือขีดเว้นว่าง ไม่ต้องนำมาใส่
        setDocDate(cleanedDate.includes('..') || cleanedDate === '-' ? '' : cleanedDate);
      }
      if (result.department && DEPARTMENTS.includes(result.department)) {
        setDepartment(result.department);
      } else if (result.department) {
        const matched = DEPARTMENTS.find(d => result.department.includes(d) || d.includes(result.department));
        setDepartment(matched || "หน่วยงานภายนอก/อื่นๆ");
      }
      if (result.urgency && URGENCY_LEVELS.some(u => u.id === result.urgency)) {
        setUrgency(result.urgency);
      }
      if (typeof result.note === 'string') {
        // แปลงเลขไทยทุกตัวในช่องหมายเหตุ/รายการสั่งซื้อ/ยอดเงิน ให้เป็นเลขอารบิกด้วยโค้ด 100%
        setNote(convertThaiDigitsToArabic(result.note.trim(), false));
      }
      if (result._scanCostTHB) {
        recordAiUsageCost(result._scanCostTHB, true);
      }

      setHasAnalyzedCurrentPages(true);
      setScanSuccess(true);
      setTimeout(() => setScanSuccess(false), 4500);
    } catch (err) {
      console.error(err);
      setErrorMsg("⚠️ สแกนไม่สำเร็จ: " + err.message);
      if (err.message.includes("API Key")) {
        setIsApiModalOpen(true);
      }
    } finally {
      setScanning(false);
    }
  };

  // 📷 เก็บรูปถ่ายเข้าคิวแบบทันที (ไม่เรียก AI ทันที เพื่อให้กดถ่ายหน้า 2, 3 ต่อได้ไวไม่ต้องรอ)
  const addDocumentFiles = async (fileList, append = false) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setErrorMsg('');
    setScanSuccess(false);
    setHasAnalyzedCurrentPages(false);

    try {
      // 🔍 เพิ่มความละเอียดภาพเป็น 1850px คุณภาพสูง 0.86 เพื่อให้หัว-หางเลขไทยฟอนต์ TH Sarabun คมกริบ ไม่เบลอติดกัน!
      const compressedNewPages = await Promise.all(
        files.map(f => compressImageToBase64(f, 1850, 0.86))
      );
      setScannedPages(prev => append ? [...prev, ...compressedNewPages] : compressedNewPages);
    } catch (err) {
      console.error(err);
      setErrorMsg("⚠️ อ่านไฟล์รูปไม่สำเร็จ: " + err.message);
    }
  };

  const handleRemoveScannedPage = (idxToRemove) => {
    setScannedPages(prev => prev.filter((_, idx) => idx !== idxToRemove));
    setHasAnalyzedCurrentPages(false);
    setScanSuccess(false);
  };

  const triggerCamera = (mode = 'replace') => {
    setScanMode(mode);
    cameraInputRef.current?.click();
  };

  const triggerGallery = (mode = 'replace') => {
    setScanMode(mode);
    galleryInputRef.current?.click();
  };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    addDocumentFiles(files, scanMode === 'append');
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (submittingLockRef.current || submitting) return;
    setErrorMsg(''); 
    if (!subject.trim()) { setErrorMsg("⚠️ กรุณาระบุชื่อเรื่อง"); return; }
    if (!receiverName.trim()) { setErrorMsg("⚠️ กรุณาระบุชื่อผู้รับ"); return; }
    
    submittingLockRef.current = true;
    setSubmitting(true);
    try {
      const trimmedName = receiverName.trim();
      const updatedRecs = [...savedReceivers.filter(n => n !== trimmedName), trimmedName].slice(-5);
      setSavedReceivers(updatedRecs);
      localStorage.setItem('director_book_log_receivers', JSON.stringify(updatedRecs));

      const trimmedSubject = subject.trim();
      const trimmedDocDate = docDate.trim();
      const trimmedNote = note.trim();
      const activeSignerName =
        signerPreset === 'director'
          ? DEFAULT_DIRECTOR_SIGNER
          : signerPreset === 'benyapha'
          ? ACTING_BENYAPHA_FULL
          : signerPreset === 'jira'
          ? ACTING_JIRA_FULL
          : (customSigner.trim() || DEFAULT_DIRECTOR_SIGNER);

      localStorage.setItem('director_log_signer_preset', signerPreset);
      if (signerPreset === 'other' && customSigner.trim()) {
        localStorage.setItem('director_log_custom_signer', customSigner.trim());
      }

      const manualNum = parseInt(customNextNum, 10);
      const hasManualOverride = isEditingNum && !isNaN(manualNum) && manualNum > 0;

      // ค่าสูงสุดที่หน้าจอรู้ เอาไว้เป็นฐานขั้นต่ำเผื่อปีใหม่ยังไม่มีตัวนับ
      const currentYearDocs = documents.filter(d => getDocYearBE(d) === CURRENT_YEAR_BE);
      const localMax = currentYearDocs.length > 0
        ? Math.max(...currentYearDocs.map(d => Number(d.runningNumber) || 0))
        : 0;

      // 🔒 ใช้ Firestore Transaction ล็อกคิวแจกเลขทีละคน (กดพร้อมกัน 2-5 คนในเสี้ยววินาทีเดียวกันก็จะไม่ซ้ำกัน 100%)
      const counterRef = doc(db, 'director_counters', `year_${CURRENT_YEAR_BE}`);
      const newDocRef = doc(collection(db, 'director_submissions'));

      const { assignedNum, assignedDisplayNum } = await runTransaction(db, async (transaction) => {
        const counterSnap = await transaction.get(counterRef);
        const dbLast = counterSnap.exists() ? (Number(counterSnap.data()?.lastNumber) || 0) : 0;
        const baseLast = Math.max(dbLast, localMax, counterLastNum);

        // ถ้าผู้ใช้ไม่ได้ตั้งใจพิมพ์เลขเอง ระบบจะหยิบคิวถัดไปจากฐานข้อมูลล่าสุดเสมอ
        const nextNum = hasManualOverride ? manualNum : (baseLast + 1);
        const disp = `${nextNum}/${CURRENT_YEAR_SHORT}`;

        transaction.set(
          counterRef,
          {
            lastNumber: Math.max(baseLast, nextNum),
            calendarYear: CURRENT_YEAR_BE,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        transaction.set(newDocRef, {
          runningNumber: nextNum,
          calendarYear: CURRENT_YEAR_BE,
          displayNumber: disp,
          subject: trimmedSubject,
          docDate: trimmedDocDate,
          department,
          urgency,
          receiverName: trimmedName,
          signerName: activeSignerName,
          note: trimmedNote,
          status: 'pending',
          receivedAt: serverTimestamp(),
          submittedBy: user?.uid || 'staff',
        });

        return { assignedNum: nextNum, assignedDisplayNum: disp };
      });

      // ⚡ อัปเดตเลขรับถัดไป + แสดงรายการใหม่บนหน้าจอทันที (0 วินาที ไม่ต้องรอ Firestore ส่ง Snapshot ย้อนกลับมา)
      const optimisticDoc = {
        id: newDocRef.id,
        runningNumber: assignedNum,
        calendarYear: CURRENT_YEAR_BE,
        displayNumber: assignedDisplayNum,
        subject: trimmedSubject,
        docDate: trimmedDocDate,
        department,
        urgency,
        receiverName: trimmedName,
        signerName: activeSignerName,
        note: trimmedNote,
        status: 'pending',
        receivedAt: new Date(),
        submittedBy: user?.uid || 'staff',
      };

      setCounterLastNum(prev => Math.max(prev, assignedNum));
      setDocuments(prev => prev.some(d => d.id === newDocRef.id) ? prev : [optimisticDoc, ...prev]);
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev && !prev.some(d => d.id === newDocRef.id) ? [optimisticDoc, ...prev] : prev);
      }

      // สั่นเตือนเบาๆ บนมือถือเมื่อออกเลขสำเร็จ (ถ้าระบบรองรับ)
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(40); } catch (e) {}
      }

      setSubject('');
      setDocDate('');
      setUrgency('normal');
      setNote('');
      setScannedPages([]);
      setHasAnalyzedCurrentPages(false);
      setCustomNextNum('');
      setIsEditingNum(false);

      const nextAfterThis = `${Math.max(counterLastNum, localMax, assignedNum) + 1}/${CURRENT_YEAR_SHORT}`;
      setLastAssignedBadge({
        displayNum: assignedDisplayNum,
        subject: trimmedSubject,
        docDate: trimmedDocDate,
      });
      setSuccessOverlay({
        displayNum: assignedDisplayNum,
        nextDisplayNum: nextAfterThis,
        subject: trimmedSubject,
        docDate: trimmedDocDate,
      });
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 6000);
    } catch (err) {
      setErrorMsg("Error: " + err.message);
    } finally {
      submittingLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleStatusSelect = async (docItem, newStatus, signerOverride) => {
    if (['revision', 'returned', 'cancelled'].includes(newStatus)) {
      setStatusReasonTarget({ doc: docItem, newStatus });
      return;
    }
    try {
      const updates = { status: newStatus };
      if (signerOverride) {
        updates.signerName = signerOverride;
      }
      await updateDoc(doc(db, 'director_submissions', docItem.id), updates);
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev ? prev.map(d => d.id === docItem.id ? { ...d, ...updates } : d) : prev);
      }
    } catch (e) {}
  };

  const handleConfirmStatusReason = async (docId, newStatus, reasonText) => {
    try {
      const updates = { status: newStatus, returnReason: reasonText };
      await updateDoc(doc(db, 'director_submissions', docId), updates);
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev ? prev.map(d => d.id === docId ? { ...d, ...updates } : d) : prev);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const handleDelete = async (id) => {
    try {
      await deleteDoc(doc(db, 'director_submissions', id));
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev ? prev.filter(d => d.id !== id) : prev);
      }
    } catch(e){}
  };
  const handleUpdateDoc = async (docId, newData) => {
    try {
      await updateDoc(doc(db, 'director_submissions', docId), newData);
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev ? prev.map(d => d.id === docId ? { ...d, ...newData } : d) : prev);
      }
    } catch (e) { alert(e.message); }
  };
  
  const handleExportExcel = () => { 
    const fmt = (d) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
    const fmtT = (d) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

    let table = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="UTF-8"></head><body><table>
      <thead><tr><th>เลขรับ</th><th>วันที่ลงรับ</th><th>เวลา</th><th>ลงวันที่ (ในหนังสือ)</th><th>ความเร่งด่วน</th><th>เรื่อง</th><th>หน่วยงาน</th><th>ผู้รับ</th><th>ผู้ลงนาม / เสนอต่อ</th><th>หมายเหตุ</th><th>แก้ไข/คืน/ยกเลิก</th><th>สถานะ</th></tr></thead>
      <tbody>${filteredDocs.map(doc => `<tr><td>="${formatDocNumber(doc)}"</td><td>${fmt(doc.receivedAt)}</td><td>${fmtT(doc.receivedAt)}</td><td>${doc.docDate||'-'}</td><td>${URGENCY_LEVELS.find(l=>l.id===doc.urgency)?.label}</td><td>${doc.subject}</td><td>${doc.department}</td><td>${doc.receiverName}</td><td>${doc.signerName || DEFAULT_DIRECTOR_SIGNER}</td><td>${doc.note||''}</td><td>${doc.returnReason||''}</td><td>${STATUS_LEVELS[doc.status]?.label || 'รอเสนอ'}</td></tr>`).join('')}</tbody>
      </table></body></html>`;
    const blob = new Blob([table], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ทะเบียนรับหนังสือเสนอผอ_${new Date().toLocaleDateString('th-TH').replace(/\//g, '-')}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 🔥 ค้นหารองรับครบทุกช่อง: เลขรับ, ชื่อเรื่อง, หมายเหตุ/รายการสั่งซื้อ, หน่วยงาน, ผู้รับ, และผู้ลงนาม
  const filteredDocs = useMemo(() => {
    const term = filterTerm.trim().toLowerCase();
    return effectiveDocuments.filter(d => {
      const matchesDepartment = filterDepartment === 'all' || d.department === filterDepartment;
      const matchesStatus = filterStatus === 'all' || d.status === filterStatus;
      if (!matchesDepartment || !matchesStatus) return false;
      if (!term) return true;

      const numStr = formatDocNumber(d).toLowerCase();
      return (
        numStr.includes(term) ||
        (d.runningNumber + '').includes(term) ||
        (d.subject || '').toLowerCase().includes(term) ||
        (d.docDate || '').toLowerCase().includes(term) ||
        (d.note || '').toLowerCase().includes(term) ||
        (d.returnReason || '').toLowerCase().includes(term) ||
        (d.receiverName || '').toLowerCase().includes(term) ||
        (d.department || '').toLowerCase().includes(term) ||
        (d.signerName || '').toLowerCase().includes(term)
      );
    });
  }, [effectiveDocuments, filterTerm, filterStatus, filterDepartment]);

  const visibleDocs = useMemo(() => {
    return filteredDocs.slice(0, displayLimit);
  }, [filteredDocs, displayLimit]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const pendingVisibleIds = useMemo(
    () => visibleDocs.filter(d => !d.status || d.status === 'pending').map(d => d.id),
    [visibleDocs]
  );

  const handleToggleSelect = (docId) => {
    setSelectedIds(prev =>
      prev.includes(docId) ? prev.filter(id => id !== docId) : [...prev, docId]
    );
  };

  const handleExitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds([]);
  };

  const handleSelectAllPendingVisible = () => {
    const allPendingSelected =
      pendingVisibleIds.length > 0 && pendingVisibleIds.every(id => selectedSet.has(id));
    if (allPendingSelected) {
      setSelectedIds(prev => prev.filter(id => !pendingVisibleIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pendingVisibleIds])));
    }
  };

  const handleSelectAllVisible = () => {
    const visIds = visibleDocs.map(d => d.id);
    const allVisSelected = visIds.length > 0 && visIds.every(id => selectedSet.has(id));
    if (allVisSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visIds);
    }
  };

  const handleBulkStatusUpdate = async (newStatus, signerOverride) => {
    if (selectedIds.length === 0 || bulkUpdating) return;
    setBulkUpdating(true);
    try {
      const updates = { status: newStatus };
      if (signerOverride) {
        updates.signerName = signerOverride;
      }

      // แบ่งบันทึกเป็นชุดละ 400 รายการด้วย Firestore writeBatch (เร็วเสี้ยววินาที)
      const idsToUpdate = [...selectedIds];
      const chunkSize = 400;
      for (let i = 0; i < idsToUpdate.length; i += chunkSize) {
        const chunk = idsToUpdate.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach(id => {
          batch.update(doc(db, 'director_submissions', id), updates);
        });
        await batch.commit();
      }

      const updatedIdSet = new Set(idsToUpdate);
      setDocuments(prev => prev.map(d => updatedIdSet.has(d.id) ? { ...d, ...updates } : d));
      if (allHistoryDocs) {
        setAllHistoryDocs(prev => prev ? prev.map(d => updatedIdSet.has(d.id) ? { ...d, ...updates } : d) : prev);
      }

      const statusLabel =
        newStatus === 'signed' && signerOverride === ACTING_BENYAPHA_FULL
          ? 'เซ็นแทน (รก.ผอ.เบญญาภา)'
          : newStatus === 'signed' && signerOverride === ACTING_JIRA_FULL
          ? 'เซ็นแทน (รก.ผอ.จิรา)'
          : (STATUS_LEVELS[newStatus]?.label || newStatus);

      setBulkToast(`✅ อัปเดต ${idsToUpdate.length} รายการ เป็น "${statusLabel}" เรียบร้อย!`);
      setTimeout(() => setBulkToast(''), 4000);
      setSelectedIds([]);
      setSelectionMode(false);
    } catch (err) {
      alert("อัปเดตหลายรายการไม่สำเร็จ: " + err.message);
    } finally {
      setBulkUpdating(false);
    }
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sarabun:wght@400;500;600;700;800&family=Dancing+Script:wght@700&display=swap');
        body { font-family: 'Sarabun', 'Inter', sans-serif; background-color: #0f172a; color: #e2e8f0; font-size: 16px; }
        ::-webkit-scrollbar { width: 6px; height: 6px; } 
        ::-webkit-scrollbar-track { background: #0f172a; } 
        ::-webkit-scrollbar-thumb { background: #334155; border-radius: 3px; } 
        ::-webkit-scrollbar-thumb:hover { background: #475569; }
        @keyframes xmasSnowFall {
          0% { transform: translate3d(0, -20px, 0) rotate(0deg); }
          50% { transform: translate3d(18px, 50vh, 0) rotate(180deg); }
          100% { transform: translate3d(-12px, 105vh, 0) rotate(360deg); }
        }
        @keyframes xmasTwinkleA {
          0%, 100% { opacity: 0.95; transform: scale(1); }
          50% { opacity: 0.35; transform: scale(0.82); }
        }
        @keyframes xmasTwinkleB {
          0%, 100% { opacity: 0.35; transform: scale(0.82); }
          50% { opacity: 0.95; transform: scale(1); }
        }
        .xmas-snowflake { animation-name: xmasSnowFall; animation-timing-function: linear; animation-iteration-count: infinite; }
        .xmas-bulb-a { animation: xmasTwinkleA 2.2s ease-in-out infinite; }
        .xmas-bulb-b { animation: xmasTwinkleB 2.2s ease-in-out infinite; }
      `}</style>
      
      <ChristmasOverlay enabled={xmasMode} />
      {detailDoc && <DetailModal docItem={detailDoc} onClose={() => setDetailDoc(null)} onSave={handleUpdateDoc} />}
      <StatusReasonModal target={statusReasonTarget} onClose={() => setStatusReasonTarget(null)} onConfirm={handleConfirmStatusReason} />
      <ApiKeyModal isOpen={isApiModalOpen} onClose={() => { setIsApiModalOpen(false); setPendingScanTrigger(false); }} apiKey={geminiKey} onSaveKey={handleSaveApiKey} />
      <WalletAssistantModal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        walletData={walletData}
        onUpdateWalletBase={handleUpdateWalletBase}
        apiKey={geminiKey}
        allDocs={effectiveDocuments}
        onEnsureFullHistory={loadFullHistory}
        loadingHistory={loadingHistory}
        onRecordCost={recordAiUsageCost}
      />

      {/* ⏳ ป๊อปอัปล็อกหน้าจอชั่วคราวขณะกำลังขอเลขรับ (ป้องกันความสับสนหรือเผลอกดซ้ำ) */}
      {submitting && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-[#1e293b] border border-indigo-500/40 rounded-3xl p-6 sm:p-7 max-w-sm w-full text-center shadow-2xl space-y-3">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
              <Loader2 size={30} className="animate-spin text-indigo-400" />
            </div>
            <h3 className="text-lg font-extrabold text-white">กำลังออกเลขรับหนังสือ...</h3>
            <p className="text-xs sm:text-sm text-slate-300">กรุณารอสักครู่ ระบบกำลังล็อกคิวเลขรับให้ไม่ซ้ำกัน</p>
          </div>
        </div>
      )}

      {/* ✅ ป๊อปอัปแจ้งเลขรับตัวใหญ่ชัดเจนทันทีที่บันทึกเสร็จ (จะได้เขียนเลขลงกระดาษไม่ผิดฉบับ 100%) */}
      {successOverlay && (
        <div
          onClick={() => setSuccessOverlay(null)}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95 duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-gradient-to-b from-[#1e293b] to-[#0f172a] border-2 border-emerald-500/50 rounded-3xl p-6 sm:p-7 max-w-sm w-full text-center shadow-[0_0_40px_rgba(16,185,129,0.25)] space-y-4"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs sm:text-sm font-bold">
              <CheckCircle size={16} />
              <span>บันทึกสำเร็จ! เขียนเลขนี้ลงบนหนังสือได้เลย</span>
            </div>

            <div className="py-3 px-4 rounded-2xl bg-slate-950/80 border border-emerald-500/30 shadow-inner">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">เลขรับที่ได้</span>
              <div className="text-5xl sm:text-6xl font-black text-emerald-300 tracking-tight drop-shadow">
                {successOverlay.displayNum}
              </div>
            </div>

            <div className="text-left bg-slate-900/60 border border-white/5 rounded-xl px-3.5 py-2.5 space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-100 line-clamp-2">{successOverlay.subject}</p>
              {successOverlay.docDate && (
                <p className="text-xs text-sky-300 font-semibold">📅 ลงวันที่: {successOverlay.docDate}</p>
              )}
            </div>

            <div className="text-xs text-indigo-300 font-semibold">
              พร้อมรับฉบับถัดไปที่เลข <span className="font-black text-white">{successOverlay.nextDisplayNum}</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSuccessOverlay(null);
                  triggerCamera('replace');
                }}
                className="py-3 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
              >
                <Camera size={16} />
                <span>ถ่ายฉบับต่อไปเลย</span>
              </button>
              <button
                type="button"
                onClick={() => setSuccessOverlay(null)}
                className="py-3 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
              >
                <Check size={16} />
                <span>ตกลง (ปิด)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Inputs for Camera & Multi-Image Upload */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="h-[100dvh] flex flex-col bg-[#0f172a] overflow-hidden relative selection:bg-indigo-500/40 selection:text-white">
        {/* Header (จัดระเบียบใหม่ ไม่เบียดตกบรรทัดบนมือถือ + ตกแต่งธีมคริสต์มาส) */}
        <header className={`relative backdrop-blur-xl border-b py-2.5 sm:py-3.5 flex items-center justify-between px-4 sm:px-6 z-30 shrink-0 shadow-lg transition-all ${
          xmasMode
            ? 'bg-gradient-to-r from-[#1a1423]/95 via-[#132a24]/90 to-[#1e293b]/95 border-red-400/25'
            : 'bg-[#1e293b]/85 border-white/[0.08]'
        }`}>
          <ChristmasGarlandLights enabled={xmasMode} />

          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="relative shrink-0">
              {xmasMode && (
                <span
                  className="absolute -top-2.5 -left-2 text-lg sm:text-xl -rotate-12 drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)] pointer-events-none z-10"
                  title="Merry Christmas!"
                >
                  🎅
                </span>
              )}
              <img
                src="/icon-192.png"
                alt="โลโก้ระบบรับหนังสือเสนอ ผอ."
                onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextSibling.style.display = 'flex'; }}
                className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl shadow-lg object-cover shrink-0 ${
                  xmasMode ? 'border-2 border-amber-300/50 shadow-red-500/20' : 'border border-white/15 shadow-indigo-500/25'
                }`}
              />
              <div style={{ display: 'none' }} className="bg-gradient-to-br from-indigo-600 to-indigo-700 p-2 sm:p-2.5 rounded-xl shadow-lg shadow-indigo-500/20 shrink-0 items-center justify-center">
                <BookOpen size={20} className="text-white sm:w-[22px] sm:h-[22px]" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-xl font-extrabold text-slate-100 leading-tight truncate">
                  ระบบรับหนังสือเสนอ ผอ.
                </h1>
                {xmasMode && (
                  <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-gradient-to-r from-red-500/25 via-emerald-500/25 to-amber-500/25 border border-amber-300/35 text-amber-200 shadow-sm">
                    🎄 Merry Christmas ✨
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-300/90 font-medium tracking-wide truncate">
                ทัณฑสถานวัยหนุ่มกลาง • ประจำปี พ.ศ. {CURRENT_YEAR_BE} {xmasMode ? '❄️' : ''}
              </p>
            </div>
          </div>

          <div className="flex gap-1.5 sm:gap-2 items-center shrink-0">
            {/* 🔄 ปุ่มกดรีเฟรชอัปเดตแอปเวอร์ชันล่าสุดทันที (ใช้สะดวกมากบนแอปหน้าจอมือถือ ไม่ต้องลบลงใหม่) */}
            <button
              type="button"
              onClick={handleForceRefreshApp}
              disabled={refreshingApp}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold border bg-sky-500/15 border-sky-400/35 text-sky-200 hover:bg-sky-500/25 active:scale-95 transition-all"
              title="กดรีเฟรชเพื่อโหลดอัปเดตล่าสุด (ไม่ต้องลบแอปลงใหม่)"
            >
              <RefreshCcw size={15} className={`text-sky-300 shrink-0 ${refreshingApp ? 'animate-spin' : ''}`} />
              <span className="hidden lg:inline">{refreshingApp ? 'กำลังรีเฟรช...' : 'รีเฟรช'}</span>
            </button>

            {/* 🎄 ปุ่มสลับเปิด/ปิดเอฟเฟกต์คริสต์มาสและหิมะ */}
            <button
              type="button"
              onClick={toggleXmasMode}
              className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all ${
                xmasMode
                  ? 'bg-red-500/20 border-red-400/40 text-amber-200 hover:bg-red-500/30 shadow-sm shadow-red-950/50'
                  : 'bg-slate-800/60 border-white/10 text-slate-400 hover:text-slate-200'
              }`}
              title={xmasMode ? 'ปิดเอฟเฟกต์คริสต์มาส/หิมะ' : 'เปิดธีมคริสต์มาส'}
            >
              <span>🎄</span>
              <span className="hidden xl:inline">{xmasMode ? 'คริสต์มาส' : 'โหมดปกติ'}</span>
            </button>
            {/* 💰 ปุ่มดูยอดเงินคงเหลือ & ถาม AI ในโปรแกรมได้เลย */}
            <button
              onClick={() => setIsWalletModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold border bg-emerald-500/15 border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/25 transition-all"
              title="ดูยอดเงินคงเหลือ & สอบถาม AI ในโปรแกรม"
            >
              <Wallet size={16} className="text-emerald-300 shrink-0" />
              <span>฿{Math.max(0, (Number(walletData.totalTopup) || 150) - (Number(walletData.baseSpent) || 10.02) - (Number(walletData.trackedSpent) || 0)).toFixed(2)}</span>
              <span className="hidden md:inline text-emerald-300/80 font-semibold">• ถาม AI</span>
            </button>

            {/* ปุ่มตั้งค่า AI Key */}
            <button
              onClick={() => setIsApiModalOpen(true)}
              className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all ${geminiKey ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200 hover:bg-indigo-500/25' : 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25'}`}
              title="ตั้งค่า Gemini API Key สำหรับสแกนหนังสือ"
            >
              <KeyRound size={16} />
              <span className="hidden sm:inline">{geminiKey ? 'AI พร้อมใช้' : 'ใส่คีย์ AI'}</span>
            </button>

            {/* ปุ่ม Export Excel */}
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 bg-slate-800/70 hover:bg-slate-700/80 rounded-xl border border-white/10 transition-colors text-slate-200 text-xs sm:text-sm font-bold"
              title="ดาวน์โหลดไฟล์ Excel"
            >
              <Download size={16}/>
              <span className="hidden sm:inline">Excel</span>
            </button>
          </div>
        </header>

        <div className="flex-1 flex overflow-hidden min-h-0">
          {/* Left Panel: Form + AI Camera Scanner (เต็มจอบนมือถือ / แถบซ้ายบนจอคอม) */}
          <div className={`${mobileTab === 'form' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[410px] lg:min-w-[410px] bg-[#111827] lg:border-r border-white/[0.08] flex-col z-20 relative shadow-2xl min-h-0`}>
             <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] shrink-0 flex justify-between items-center bg-[#1e293b]/40">
               <h2 className="font-bold text-slate-200 flex items-center gap-2 text-sm sm:text-base">
                 <PenTool size={16} className="text-indigo-400"/> ลงรับหนังสือใหม่
               </h2>
               <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/20">
                 พ.ศ. {CURRENT_YEAR_BE}
               </span>
             </div>

             <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar min-h-0">
                {/* Next Number Card (.../70 + กดแก้ไขเลขเริ่มต้นได้ + ตกแต่งคริสต์มาส) */}
                <div className={`bg-gradient-to-br p-4 rounded-2xl border flex items-center justify-between px-5 relative overflow-hidden group shadow-lg transition-all ${
                  filterDate
                    ? 'from-slate-800 to-slate-900 border-white/5 opacity-50 grayscale'
                    : xmasMode
                    ? 'from-[#143028] via-[#1e293b] to-[#2c1521] border-amber-400/30 shadow-emerald-950/40'
                    : 'from-[#1e293b] to-[#0f172a] border-white/10'
                }`}>
                   {xmasMode && !filterDate && (
                     <span className="pointer-events-none select-none absolute -right-2 -bottom-3 text-6xl opacity-15 rotate-12">
                       🎄
                     </span>
                   )}
                   <div className="z-10">
                     <span className="text-xs text-slate-200 font-bold uppercase tracking-wider flex items-center gap-1.5">
                       {xmasMode && !filterDate && <span>🎁</span>}
                       <span>{filterDate ? 'โหมดค้นหาประวัติ' : 'เลขรับถัดไป'}</span>
                     </span>
                     {!filterDate && (
                       <button
                         type="button"
                         onClick={() => {
                           setIsEditingNum(!isEditingNum);
                           if (!isEditingNum && !customNextNum) setCustomNextNum(String(activeNextNumber));
                         }}
                         className="text-xs text-indigo-400 hover:text-indigo-300 underline mt-0.5 flex items-center gap-1 font-medium"
                       >
                         <Edit size={11} /> {isEditingNum ? 'ใช้เลขอัตโนมัติ' : 'เปลี่ยนเลขเริ่มต้น'}
                       </button>
                     )}
                   </div>

                   {filterDate ? (
                     <span className="text-3xl font-black text-slate-300 z-10">-</span>
                   ) : isEditingNum ? (
                     <div className="flex items-baseline gap-1 z-10">
                       <input
                         type="number"
                         min="1"
                         value={customNextNum}
                         onChange={(e) => setCustomNextNum(e.target.value)}
                         onBlur={() => { if (!customNextNum) setIsEditingNum(false); }}
                         autoFocus
                         className="w-24 px-2.5 py-1 text-right text-2xl font-black bg-slate-900 border border-indigo-500 rounded-xl text-white outline-none"
                       />
                       <span className="text-xl font-bold text-slate-400">/{CURRENT_YEAR_SHORT}</span>
                     </div>
                   ) : (
                     <div
                       onClick={() => { setIsEditingNum(true); setCustomNextNum(String(activeNextNumber)); }}
                       className="flex items-baseline gap-0.5 z-10 cursor-pointer hover:opacity-85 transition-opacity"
                       title="คลิกเพื่อกำหนดเลขรับเอง"
                     >
                       <span className="text-4xl font-black text-white tracking-tight drop-shadow-md">
                         {activeNextNumber}
                       </span>
                       <span className="text-2xl font-bold text-indigo-300">/{CURRENT_YEAR_SHORT}</span>
                     </div>
                   )}
                </div>

                {/* 📸 AI Smart Scan Box (ถ่ายรัวๆ เก็บให้ครบทุกหน้าก่อน แล้วกดให้ AI อ่านทีเดียว) */}
                <div className={`rounded-2xl border p-3.5 sm:p-4 transition-all ${filterDate ? 'opacity-40 pointer-events-none border-white/5 bg-slate-900/30' : 'border-indigo-500/35 bg-gradient-to-br from-indigo-950/50 via-slate-900/70 to-violet-950/40 shadow-lg shadow-indigo-950/20'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-indigo-200">
                      <Sparkles size={16} className="text-indigo-400 shrink-0" />
                      <span>สแกนหนังสือด้วย AI {scannedPages.length > 0 ? `(${scannedPages.length} หน้า)` : ''}</span>
                    </div>
                    {scannedPages.length > 0 && !scanning && (
                      <button
                        type="button"
                        onClick={() => { setScannedPages([]); setHasAnalyzedCurrentPages(false); setScanSuccess(false); }}
                        className="text-xs text-slate-400 hover:text-red-300 font-medium flex items-center gap-1 transition-colors"
                      >
                        <RotateCcw size={12} /> ล้างรูปทั้งหมด
                      </button>
                    )}
                  </div>

                  {scanning ? (
                    <div className="py-5 flex flex-col items-center justify-center gap-2 text-indigo-200 bg-slate-900/60 rounded-xl border border-indigo-500/25">
                      <Loader2 size={24} className="animate-spin text-indigo-400" />
                      <span className="text-sm font-bold">
                        กำลังอ่านเนื้อหาทั้ง {scannedPages.length} หน้า...
                      </span>
                      <span className="text-xs text-slate-400">กรุณารอประมาณ 2-4 วินาที</span>
                    </div>
                  ) : scannedPages.length === 0 ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => triggerCamera('replace')}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-sm font-bold shadow-md shadow-indigo-950/50 active:scale-[0.98] transition-all"
                      >
                        <Camera size={18} className="shrink-0" />
                        <span>ถ่ายรูปหน้า 1</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerGallery('replace')}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-white/15 text-slate-100 text-sm font-bold active:scale-[0.98] transition-all"
                      >
                        <ImagePlus size={18} className="text-indigo-300 shrink-0" />
                        <span>เลือกรูปภาพ</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* แถบแสดงรูปตัวอย่างทุกหน้าที่ถ่ายไว้ + ปุ่มกดถ่ายหน้าถัดไปต่อได้ทันทีไม่ต้องรอ */}
                      <div className="bg-slate-900/70 p-2.5 rounded-xl border border-white/10">
                        <div className="flex items-center gap-2.5 overflow-x-auto pb-1 pt-1 custom-scrollbar">
                          {scannedPages.map((pg, idx) => (
                            <div key={idx} className="relative shrink-0 group">
                              <img
                                src={pg.previewUrl}
                                alt={`หน้า ${idx + 1}`}
                                className="w-14 h-18 object-cover rounded-lg border border-indigo-400/40"
                              />
                              <span className="absolute bottom-0.5 left-0.5 right-0.5 bg-slate-950/85 text-[10px] text-center font-bold text-slate-200 rounded">
                                หน้า {idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveScannedPage(idx)}
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow hover:bg-red-500"
                                title="ลบหน้านี้"
                              >
                                <X size={11} />
                              </button>
                            </div>
                          ))}

                          {/* การ์ดปุ่ม + ถ่ายหน้าถัดไปวางต่อท้ายรูปเลย กดง่ายไวสุดๆ */}
                          <button
                            type="button"
                            onClick={() => triggerCamera('append')}
                            className="w-16 h-18 shrink-0 rounded-lg border-2 border-dashed border-indigo-400/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-200 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all"
                          >
                            <Camera size={16} className="text-indigo-300" />
                            <span className="text-[10px] font-bold leading-tight text-center">+ หน้า {scannedPages.length + 1}</span>
                          </button>
                        </div>
                      </div>

                      {/* ปุ่มเพิ่มรูปเสริม + ปุ่มใหญ่สั่งให้ AI อ่านทีเดียว */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => triggerCamera('append')}
                          className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-100 text-xs sm:text-sm font-bold active:scale-[0.98] transition-all"
                        >
                          <Camera size={16} className="text-indigo-300 shrink-0" />
                          <span>ถ่ายหน้า {scannedPages.length + 1} เพิ่ม</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerGallery('append')}
                          className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-100 text-xs sm:text-sm font-bold active:scale-[0.98] transition-all"
                        >
                          <ImagePlus size={16} className="text-indigo-300 shrink-0" />
                          <span>เพิ่มจากอัลบั้ม</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => runGeminiOnPages(scannedPages)}
                        className={`w-full py-3 px-4 rounded-xl text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-all ${
                          hasAnalyzedCurrentPages
                            ? 'bg-emerald-600/25 hover:bg-emerald-600/35 text-emerald-200 border border-emerald-500/40'
                            : 'bg-gradient-to-r from-indigo-500 via-violet-600 to-fuchsia-600 hover:from-indigo-400 hover:to-fuchsia-500 text-white shadow-indigo-950/60'
                        }`}
                      >
                        <Sparkles size={18} className="shrink-0" />
                        <span>
                          {hasAnalyzedCurrentPages
                            ? `ให้ AI อ่านซ้ำอีกครั้ง (${scannedPages.length} หน้า)`
                            : `✨ ให้ AI อ่านข้อมูล (${scannedPages.length} หน้า)`}
                        </span>
                      </button>
                    </div>
                  )}

                  {scanSuccess && (
                    <div className="mt-3 text-xs sm:text-sm text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded-xl py-2 px-3 flex items-center gap-2 font-semibold">
                      <CheckCircle size={16} className="shrink-0 text-emerald-400" />
                      <span>ดึงข้อมูลจากทั้ง {scannedPages.length} หน้าลงช่องเรียบร้อย!</span>
                    </div>
                  )}
                </div>
                
                {/* Inputs */}
                <div className={`space-y-4 pb-2 ${(filterDate || submitting) ? 'opacity-50 pointer-events-none' : ''}`}>
                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">ความเร่งด่วน</label>
                      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                        {URGENCY_LEVELS.map(l=>(
                          <button
                            key={l.id}
                            type="button"
                            onClick={()=>setUrgency(l.id)}
                            className={`text-xs sm:text-sm py-2.5 rounded-xl font-bold border transition-all ${urgency===l.id?`${l.color} shadow-sm border-white/20 ring-1 ring-white/15`:'bg-[#1e293b]/50 text-slate-400 border-white/5 hover:bg-slate-800 hover:text-slate-200'}`}
                          >
                            {l.label}
                          </button>
                        ))}
                      </div>
                   </div>

                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">เรื่อง</label>
                      <GlassTextArea value={subject} onChange={e=>setSubject(e.target.value)} placeholder="ระบุชื่อเรื่อง หรือกดถ่ายรูปด้านบน..." className="h-20" />
                   </div>

                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">ลงวันที่ในบันทึกข้อความ (ถ้าไม่มีเว้นว่างไว้)</label>
                      <div className="relative group">
                        <GlassInput
                          value={docDate}
                          onChange={e=>setDocDate(e.target.value)}
                          placeholder="เช่น 14 ธ.ค. 2569 (หากในบันทึกไม่มีวันที่ให้เว้นว่าง)"
                          className="pl-10 text-sm sm:text-base"
                        />
                        <Calendar size={18} className="absolute left-3.5 top-3.5 text-sky-400/80 group-focus-within:text-sky-300 transition-colors"/>
                        {docDate && (
                          <button
                            type="button"
                            onClick={() => setDocDate('')}
                            className="absolute right-3 top-3.5 text-slate-500 hover:text-slate-300"
                            title="ล้างวันที่"
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                   </div>

                   <CustomSelect label="หน่วยงานเจ้าของเรื่อง" value={department} options={DEPARTMENTS} onChange={setDepartment} icon={Building2} />

                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">ผู้ลงนาม / เสนอต่อ (ระบบจำค่าค้างไว้ให้ทั้งวัน)</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {SIGNER_PRESETS.map((sp) => {
                          const active = signerPreset === sp.id;
                          return (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => {
                                setSignerPreset(sp.id);
                                localStorage.setItem('director_log_signer_preset', sp.id);
                              }}
                              className={`text-xs py-2.5 px-2.5 rounded-xl font-bold border transition-all leading-tight ${
                                active
                                  ? sp.id === 'director'
                                    ? 'bg-indigo-600/30 text-indigo-100 border-indigo-400/50 ring-1 ring-indigo-400/20'
                                    : sp.id === 'jira'
                                    ? 'bg-fuchsia-600/30 text-fuchsia-100 border-fuchsia-400/50 ring-1 ring-fuchsia-400/20'
                                    : 'bg-violet-600/30 text-violet-100 border-violet-400/50 ring-1 ring-violet-400/20'
                                  : 'bg-[#1e293b]/50 text-slate-400 border-white/5 hover:bg-slate-800 hover:text-slate-200'
                              }`}
                            >
                              {sp.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                      {signerPreset === 'director' && (
                        <div className="mt-2 px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-200 leading-relaxed flex items-start gap-2">
                          <UserCheck size={15} className="text-indigo-300 shrink-0 mt-0.5" />
                          <span>{DEFAULT_DIRECTOR_SIGNER}</span>
                        </div>
                      )}
                      {signerPreset === 'benyapha' && (
                        <div className="mt-2 px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-500/25 text-xs text-violet-200 leading-relaxed flex items-start gap-2">
                          <UserCheck size={15} className="text-violet-300 shrink-0 mt-0.5" />
                          <span>{ACTING_BENYAPHA_FULL}</span>
                        </div>
                      )}
                      {signerPreset === 'jira' && (
                        <div className="mt-2 px-3 py-2 rounded-xl bg-fuchsia-500/10 border border-fuchsia-500/25 text-xs text-fuchsia-200 leading-relaxed flex items-start gap-2">
                          <UserCheck size={15} className="text-fuchsia-300 shrink-0 mt-0.5" />
                          <span>{ACTING_JIRA_FULL}</span>
                        </div>
                      )}
                      {signerPreset === 'other' && (
                        <GlassInput
                          value={customSigner}
                          onChange={(e) => {
                            setCustomSigner(e.target.value);
                            localStorage.setItem('director_log_custom_signer', e.target.value);
                          }}
                          placeholder="พิมพ์ชื่อ-ตำแหน่งผู้รักษาราชการแทน..."
                          className="mt-2 text-sm"
                        />
                      )}
                   </div>

                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">ผู้รับหนังสือ</label>
                      <div className="relative group">
                        <GlassInput value={receiverName} onChange={e=>setReceiverName(e.target.value)} placeholder="ระบุชื่อผู้รับ..." className="pl-10" />
                        <User size={18} className="absolute left-3.5 top-3.5 text-slate-400 group-focus-within:text-slate-200 transition-colors"/>
                      </div>
                      {savedReceivers.length>0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {savedReceivers.map((n,i)=>(
                            <span key={i} onClick={()=>setReceiverName(n)} className="text-xs bg-slate-800/70 border border-slate-700 px-2.5 py-1 rounded-lg cursor-pointer text-slate-300 hover:text-white hover:bg-slate-700 transition-all">
                              {n}
                            </span>
                          ))}
                        </div>
                      )}
                   </div>

                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">หมายเหตุ (สรุปใจความ / รายการสั่งซื้อ)</label>
                      <GlassTextArea value={note} onChange={e=>setNote(e.target.value)} placeholder="AI จะสรุปใจความหรือดึงรายการจากใบสั่งซื้อมาใส่ให้อัตโนมัติ..." className="h-24" />
                   </div>
                </div>
             </div>

             <div className="p-3.5 sm:p-4 border-t border-white/[0.08] bg-[#111827] shrink-0 z-10">
                {/* 🎯 ป้ายแจ้งเลขรับที่ได้จริงของเครื่องนี้ (กันเขียนเลขผิดสลับกับเพื่อนเวลาลงรับพร้อมกันหลายคน) */}
                {lastAssignedBadge && (
                  <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-1">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle size={14} className="shrink-0" />
                        <span>บันทึกสำเร็จ! ได้เลขรับที่</span>
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-0.5">{lastAssignedBadge.subject}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xl font-black text-emerald-200 bg-slate-900/80 px-3 py-1 rounded-lg border border-emerald-500/30">
                        {lastAssignedBadge.displayNum}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLastAssignedBadge(null)}
                        className="text-slate-400 hover:text-slate-200 p-1"
                        title="ปิดป้ายแจ้งเตือน"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                )}

                {filterDate ? (
                  <button onClick={() => setFilterDate('')} className="w-full py-3.5 rounded-xl text-slate-200 text-sm font-bold border border-white/15 hover:bg-white/5 transition-all flex justify-center items-center gap-2">
                    <Eraser size={16}/> เคลียร์การค้นหาเพื่อลงรับใหม่
                  </button>
                ) : (
                  <button onClick={handleSubmit} disabled={submitting || scanning} className={`w-full py-3.5 rounded-xl text-white text-base font-bold shadow-lg flex justify-center items-center gap-2 transition-all ${(submitting || scanning)?'bg-slate-800 text-slate-400 cursor-wait': xmasMode ? 'bg-gradient-to-r from-red-600 via-rose-600 to-emerald-600 hover:from-red-500 hover:to-emerald-500 shadow-red-950/40 active:scale-[0.98]' : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-900/30 active:scale-[0.98]'}`}>
                    {submitting ? <><Loader2 size={18} className="animate-spin text-indigo-400"/> กำลังออกเลขรับ...</> : <>{xmasMode ? <span>🎄</span> : <Save size={18}/>} ยืนยันลงรับ ({activeNextNumber}/{CURRENT_YEAR_SHORT})</>}
                  </button>
                )}
                
                {errorMsg && <div className="mt-2 text-xs sm:text-sm text-center text-red-400 font-bold flex items-center justify-center gap-1.5 animate-in fade-in slide-in-from-bottom-1"><AlertCircle size={16} className="shrink-0"/> <span>{errorMsg}</span></div>}
             </div>
          </div>

          {/* Right Panel: List (เต็มจอบนมือถือเมื่อกดแท็บรายการ / แสดงคู่กันด้านขวาบนจอคอม) */}
          <div className={`${mobileTab === 'list' ? 'flex' : 'hidden'} lg:flex flex-1 flex-col bg-[#0f172a] overflow-hidden relative min-h-0`}>
             {/* แถบค้นหาและตัวกรอง: บนมือถือพับเก็บตัวกรองได้ไม่ให้รกจอ / บนจอคอมเรียงแถวเดียวสวยงาม */}
             <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/[0.08] bg-[#0f172a] shrink-0 space-y-3 md:space-y-0">
                <div className="flex gap-2.5 sm:gap-3 items-center">
                  <div className="relative flex-1 min-w-0 group">
                    <Search size={18} className="absolute left-3.5 top-3.5 text-slate-400 group-focus-within:text-slate-200 transition-colors"/>
                    <input
                      className="w-full pl-10 pr-4 py-3 text-sm sm:text-base bg-slate-900/60 border border-slate-700/70 rounded-xl focus:border-indigo-500/60 focus:bg-slate-900 outline-none transition-all placeholder:text-slate-500 text-slate-100"
                      placeholder="ค้นหาเลขรับ (เช่น 2134/69) หรือชื่อเรื่อง..."
                      value={filterTerm}
                      onChange={e=>setFilterTerm(e.target.value)}
                    />
                  </div>

                  {/* ปุ่มเปิดโหมดติ๊กเลือกหลายรายการ (ทั้งมือถือและคอม) */}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) {
                        handleExitSelectionMode();
                      } else {
                        setSelectionMode(true);
                      }
                    }}
                    className={`flex items-center gap-1.5 px-3.5 py-3 rounded-xl border text-xs sm:text-sm font-bold shrink-0 transition-all ${
                      selectionMode
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-lg shadow-emerald-950/50'
                        : 'bg-slate-900/60 hover:bg-slate-800 border-slate-700/70 text-emerald-300'
                    }`}
                    title="เลือกหลายรายการเพื่อเปลี่ยนสถานะพร้อมกัน"
                  >
                    <ListChecks size={18} />
                    <span>{selectionMode ? `เลือกอยู่ (${selectedIds.length})` : 'เลือกหลายอัน'}</span>
                  </button>

                  {/* ปุ่มเปิด-ปิดตัวกรองบนจอมือถือ */}
                  <button
                    type="button"
                    onClick={() => setShowMobileFilters(!showMobileFilters)}
                    className={`md:hidden flex items-center gap-1.5 px-3 py-3 rounded-xl border text-xs font-bold shrink-0 transition-all ${(filterDate || filterDepartment !== 'all' || filterStatus !== 'all' || showMobileFilters) ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-200' : 'bg-slate-900/60 border-slate-700/70 text-slate-300'}`}
                  >
                    <ListFilter size={17} />
                    <span>ตัวกรอง</span>
                  </button>

                  {/* ตัวกรองสำหรับจอแท็บเล็ตและคอม (แสดงแนวนอนตลอดเวลา) */}
                  <div className="hidden md:flex items-center gap-3 shrink-0">
                    <div className="relative w-40">
                      <input 
                        type="date" 
                        value={filterDate} 
                        onChange={(e) => setFilterDate(e.target.value)} 
                        className={`w-full px-3.5 py-3 text-sm lg:text-base rounded-xl border focus:border-indigo-500/60 outline-none cursor-pointer transition-all [color-scheme:dark] ${filterDate ? 'bg-indigo-900/50 border-indigo-500 text-white' : 'bg-slate-900/60 border-slate-700/70 text-slate-200'}`} 
                      />
                    </div>
                    <div className="w-48">
                      <CustomSelect 
                        value={filterDepartment} 
                        options={[{value:'all',label:'ทุกส่วนงาน'}, ...DEPARTMENTS.map(d => ({value: d, label: d}))]} 
                        onChange={setFilterDepartment} 
                        icon={Building2} 
                        placeholder="ส่วนงาน"
                      />
                    </div>
                    <div className="w-40">
                      <CustomSelect 
                        value={filterStatus} 
                        options={STATUS_OPTIONS} 
                        onChange={setFilterStatus} 
                        icon={Filter} 
                        placeholder="สถานะ"
                      />
                    </div>
                  </div>
                </div>

                {/* ถาดตัวกรองบนจอมือถือ (กางออกเป็นระเบียบ ไม่ซ้อนกัน) */}
                {showMobileFilters && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 md:hidden animate-in fade-in slide-in-from-top-1">
                    <div>
                      <input 
                        type="date" 
                        value={filterDate} 
                        onChange={(e) => setFilterDate(e.target.value)} 
                        className={`w-full px-3.5 py-2.5 text-sm rounded-xl border outline-none [color-scheme:dark] ${filterDate ? 'bg-indigo-900/50 border-indigo-500 text-white' : 'bg-slate-900/60 border-slate-700/70 text-slate-200'}`} 
                      />
                    </div>
                    <CustomSelect 
                      value={filterDepartment} 
                      options={[{value:'all',label:'ทุกส่วนงาน'}, ...DEPARTMENTS.map(d => ({value: d, label: d}))]} 
                      onChange={setFilterDepartment} 
                      icon={Building2} 
                      placeholder="ส่วนงาน"
                    />
                    <CustomSelect 
                      value={filterStatus} 
                      options={STATUS_OPTIONS} 
                      onChange={setFilterStatus} 
                      icon={Filter} 
                      placeholder="สถานะ"
                    />
                    {(filterDate || filterDepartment !== 'all' || filterStatus !== 'all') && (
                      <button
                        type="button"
                        onClick={() => { setFilterDate(''); setFilterDepartment('all'); setFilterStatus('all'); }}
                        className="text-xs font-bold text-indigo-300 underline py-1 text-right"
                      >
                        ล้างตัวกรองทั้งหมด
                      </button>
                    )}
                  </div>
                )}

                {/* ☑️ แถบช่วยเลือกด่วนเมื่อเปิดโหมด "เลือกหลายอัน" */}
                {selectionMode && (
                  <div className="pt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] mt-2.5 animate-in fade-in slide-in-from-top-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-indigo-200">
                        แตะที่รายการเพื่อติ๊กเลือก ({selectedIds.length} รายการ)
                      </span>
                      {pendingVisibleIds.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSelectAllPendingVisible}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-xs font-bold transition-all"
                        >
                          {pendingVisibleIds.every(id => selectedSet.has(id))
                            ? `ยกเลิก "รอเสนอ" (${pendingVisibleIds.length})`
                            : `เลือก "รอเสนอ" ทั้งหมดในหน้านี้ (${pendingVisibleIds.length})`}
                        </button>
                      )}
                      {visibleDocs.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSelectAllVisible}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-bold transition-all"
                        >
                          {visibleDocs.every(d => selectedSet.has(d.id))
                            ? 'ล้างที่เลือกทั้งหมด'
                            : `เลือกทั้งหน้านี้ (${visibleDocs.length})`}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleExitSelectionMode}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-all flex items-center gap-1"
                    >
                      <X size={14} /> ปิดโหมดเลือก
                    </button>
                  </div>
                )}
             </div>

             <div className={`flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-3 sm:space-y-3.5 ${selectionMode ? 'pb-40 lg:pb-36' : 'pb-8 lg:pb-24'} custom-scrollbar min-h-0`}>
                {bulkToast && (
                  <div className="px-4 py-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg animate-in fade-in slide-in-from-top-1">
                    <CheckCircle size={18} className="text-emerald-300 shrink-0" />
                    <span>{bulkToast}</span>
                  </div>
                )}
                {loadingHistory && (
                  <div className="px-4 py-2.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2">
                    <Loader2 size={16} className="animate-spin text-indigo-400" />
                    <span>กำลังดึงข้อมูลหนังสือย้อนหลังทั้งหมดมาค้นหา...</span>
                  </div>
                )}

                {!loading && isFilteringActive && allHistoryDocs && (
                  <div className="px-3.5 py-2 rounded-xl bg-slate-900/70 border border-white/5 text-xs sm:text-sm text-slate-300 flex items-center justify-between">
                    <span>🔍 พบทั้งหมด <b className="text-indigo-300">{filteredDocs.length.toLocaleString()}</b> รายการ (จากคลังข้อมูลทั้งหมด {effectiveDocuments.length.toLocaleString()} ฉบับ)</span>
                    <button
                      type="button"
                      onClick={() => { setFilterTerm(''); setFilterDepartment('all'); setFilterStatus('all'); }}
                      className="text-xs font-bold text-indigo-400 hover:text-indigo-300 underline"
                    >
                      ล้างการค้นหา
                    </button>
                  </div>
                )}

                {loading ? (
                  <div className="flex flex-col items-center justify-center py-32 text-slate-400 gap-4">
                    <div className="w-8 h-8 border-2 border-slate-700 border-t-indigo-500 rounded-full animate-spin"></div>
                    <span className="text-sm">กำลังโหลดรายการหนังสือ...</span>
                  </div>
                ) : filteredDocs.length===0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-slate-400 border-2 border-dashed border-slate-800 rounded-3xl m-2 sm:m-4">
                    <div className="bg-slate-800/60 p-4 rounded-full mb-3"><FileText size={26} className="text-slate-400"/></div>
                    <p className="text-base font-medium">
                      {loadingHistory
                        ? 'กำลังค้นหาในคลังข้อมูลย้อนหลังทั้งหมด...'
                        : filterDate
                        ? `ไม่พบเอกสารของวันที่ ${new Date(filterDate).toLocaleDateString('th-TH')}`
                        : 'ไม่พบเอกสารที่ค้นหา'}
                    </p>
                  </div>
                ) : (
                  <>
                    {visibleDocs.map(doc => (
                      <DocumentCard 
                        key={doc.id} 
                        doc={doc} 
                        setDetailDoc={setDetailDoc} 
                        onStatusSelect={handleStatusSelect} 
                        handleDelete={handleDelete}
                        selectionMode={selectionMode}
                        isSelected={selectedSet.has(doc.id)}
                        onToggleSelect={handleToggleSelect}
                      />
                    ))}

                    {/* ปุ่มดูรายการย้อนหลังเพิ่มเติม */}
                    {filteredDocs.length > displayLimit ? (
                      <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setDisplayLimit(prev => prev + 150)}
                          className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-sm font-bold text-slate-200 transition-all"
                        >
                          แสดงเพิ่มอีก 150 รายการ (แสดงอยู่ {visibleDocs.length} จาก {filteredDocs.length.toLocaleString()})
                        </button>
                      </div>
                    ) : !filterDate && !allHistoryDocs && (
                      <div className="pt-3 flex justify-center">
                        <button
                          type="button"
                          onClick={() => { loadFullHistory(); setDisplayLimit(250); }}
                          disabled={loadingHistory}
                          className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-white/10 text-sm font-bold text-indigo-300 transition-all flex items-center justify-center gap-2"
                        >
                          {loadingHistory ? <Loader2 size={16} className="animate-spin" /> : <Clock size={16} />}
                          <span>โหลดรายการเก่าย้อนหลังทั้งหมด</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
             </div>

             {/* 🚀 แถบเครื่องมือลอยด้านล่างเมื่อเลือกหลายรายการ: กด "เซ็นแล้ว" รวดเดียวจบ! */}
             {selectionMode && (
               <div className="absolute bottom-3 left-3 right-3 sm:left-6 sm:right-6 z-40 bg-[#1e293b]/95 backdrop-blur-xl border-2 border-indigo-500/50 rounded-2xl p-3 sm:p-4 shadow-[0_15px_45px_rgba(0,0,0,0.85)] animate-in fade-in slide-in-from-bottom-2">
                 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                   <div className="flex items-center justify-between sm:justify-start gap-2">
                     <span className="text-xs sm:text-sm font-extrabold text-white flex items-center gap-2">
                       <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white">
                         {selectedIds.length}
                       </span>
                       <span>รายการที่เลือก</span>
                     </span>
                     {selectedIds.length > 0 && (
                       <button
                         type="button"
                         onClick={() => setSelectedIds([])}
                         className="text-xs font-bold text-slate-400 hover:text-slate-200 underline"
                       >
                         ล้างที่เลือก
                       </button>
                     )}
                   </div>

                   <div className="flex flex-wrap items-center gap-2">
                     <button
                       type="button"
                       disabled={selectedIds.length === 0 || bulkUpdating}
                       onClick={() => handleBulkStatusUpdate('signed', DEFAULT_DIRECTOR_SIGNER)}
                       className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-950/50 active:scale-95 transition-all"
                     >
                       {bulkUpdating ? <Loader2 size={16} className="animate-spin" /> : <CheckSquare size={16} />}
                       <span>เซ็นแล้ว (ผอ.สุนันทา)</span>
                     </button>

                     <button
                       type="button"
                       disabled={selectedIds.length === 0 || bulkUpdating}
                       onClick={() => handleBulkStatusUpdate('signed', ACTING_BENYAPHA_FULL)}
                       className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg shadow-violet-950/50 active:scale-95 transition-all"
                     >
                       <UserCheck size={16} />
                       <span>เซ็นแทน (ผอ.เบญญาภา)</span>
                     </button>

                     <button
                       type="button"
                       disabled={selectedIds.length === 0 || bulkUpdating}
                       onClick={() => handleBulkStatusUpdate('signed', ACTING_JIRA_FULL)}
                       className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg shadow-fuchsia-950/50 active:scale-95 transition-all"
                     >
                       <UserCheck size={16} />
                       <span>เซ็นแทน (ผอ.จิรา)</span>
                     </button>

                     <button
                       type="button"
                       disabled={selectedIds.length === 0 || bulkUpdating}
                       onClick={() => handleBulkStatusUpdate('pending')}
                       className="px-3 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 disabled:opacity-40 disabled:pointer-events-none text-amber-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-1 active:scale-95 transition-all"
                     >
                       <Clock size={15} />
                       <span>รอเสนอ</span>
                     </button>

                     <button
                       type="button"
                       onClick={handleExitSelectionMode}
                       className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-300 text-xs sm:text-sm font-bold transition-all"
                     >
                       ยกเลิก
                     </button>
                   </div>
                 </div>
               </div>
             )}
          </div>
        </div>

        {/* 📱 Bottom Navigation Bar สำหรับจอมือถือและแท็บเล็ตแนวตั้ง (กดสลับหน้าด้วยนิ้วโป้งสะดวก ไม่เบียด Header) */}
        <nav className="flex lg:hidden bg-[#111827]/95 backdrop-blur-xl border-t border-white/[0.1] px-4 py-2 gap-3 shrink-0 z-30">
          <button
            type="button"
            onClick={() => setMobileTab('form')}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${mobileTab === 'form' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-900/40' : 'bg-slate-800/50 text-slate-400 hover:text-slate-200'}`}
          >
            <Camera size={17} />
            <span>สแกน / ลงรับใหม่</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('list')}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${mobileTab === 'list' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-900/40' : 'bg-slate-800/50 text-slate-400 hover:text-slate-200'}`}
          >
            <FileText size={17} />
            <span>รายการหนังสือ ({filteredDocs.length})</span>
          </button>
        </nav>

        {/* Footer Credit (Desktop) */}
        <div className="fixed bottom-3 right-6 z-[100] group select-none cursor-default opacity-50 hover:opacity-100 transition-opacity hidden lg:block">
           <div className="flex items-center gap-2">
               <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
               </span>
               <span className="font-dancing text-slate-400 text-xs tracking-widest group-hover:text-indigo-400 transition-colors">Design By Dream APL</span>
           </div>
        </div>
      </div>
    </>
  );
}
