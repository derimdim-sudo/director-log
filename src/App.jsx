import React, { useState, useEffect, useRef, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getFirestore, collection, addDoc, query, onSnapshot, serverTimestamp, 
  deleteDoc, doc, updateDoc, limit, orderBy, where 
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
  Camera, ImagePlus, Sparkles, KeyRound, Loader2, Eye, EyeOff, ExternalLink, Hash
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
const db = getFirestore(app);

// --- Constants ---
const DEPARTMENTS = [
  "ฝ่ายบริหาร", "ส่วนทัณฑปฏิบัติ", "ส่วนปกครองผู้ต้องขัง", "ส่วนรักษาการณ์",
  "ส่วนสวัสดิการฯ", "ส่วนสถานพยาบาล", "ส่วนพัฒนาผู้ต้องขัง 1", "ส่วนพัฒนาผู้ต้องขัง 2", "หน่วยงานภายนอก/อื่นๆ"
];

// 📅 คำนวณปีงบประมาณราชการอัตโนมัติ (ตั้งแต่ 1 ต.ค. ขึ้นปีงบประมาณใหม่)
const getFiscalYearBE = (date = new Date()) => {
  const yearCE = date.getFullYear();
  const month = date.getMonth(); // 0 = Jan ... 9 = Oct
  return month >= 9 ? yearCE + 544 : yearCE + 543;
};

const CURRENT_FISCAL_YEAR = getFiscalYearBE(); // เช่น ธ.ค. 2026 -> 2570
const CURRENT_FY_SHORT = String(CURRENT_FISCAL_YEAR).slice(-2); // "70"

// ตรวจสอบปีงบประมาณของรายการเอกสาร (รองรับทั้งเอกสารใหม่และเอกสารเก่าปี 69)
const getDocFiscalYear = (doc) => {
  if (doc.fiscalYear) return Number(doc.fiscalYear);
  const d = doc.receivedAt instanceof Date ? doc.receivedAt : new Date();
  return getFiscalYearBE(d);
};

// แสดงเลขรับในรูปแบบ ".../70" (หรือ ".../69" สำหรับเอกสารปีเก่า)
const formatDocNumber = (doc) => {
  if (doc.displayNumber) return doc.displayNumber;
  if (!doc.runningNumber) return '-';
  const fyShort = String(getDocFiscalYear(doc)).slice(-2);
  return `${doc.runningNumber}/${fyShort}`;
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
  'returned': { label: 'คืนเรื่อง', color: 'bg-red-500/15 text-red-200 border border-red-500/30', icon: RefreshCcw, titleColor: 'text-red-300', borderColor: 'border-red-500/30' },
};

// --- Helper: Compress Image before sending to Gemini Vision API ---
const compressImageToBase64 = (file, maxDim = 1600, quality = 0.82) => {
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

// --- Helper: Auto-discover available Gemini Flash/Vision models & extract fields ---
let cachedWorkingModel = null;

const getAvailableGeminiModels = async (cleanKey) => {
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
      .filter(m =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes('generateContent') &&
        !m.name.includes('tts') &&
        !m.name.includes('imagen') &&
        !m.name.includes('embedding') &&
        !m.name.includes('audio') &&
        !m.name.includes('robotics') &&
        !m.name.includes('computer-use')
      )
      .map(m => m.name.replace(/^models\//, ''));

    // จัดลำดับเลือกโมเดลตระกูล flash ที่เร็วและประหยัดโควตาที่สุดก่อนเสมอ
    supported.sort((a, b) => {
      const score = (name) => {
        if (name.includes('flash') && !name.includes('lite') && !name.includes('8b')) return 1;
        if (name.includes('flash-lite')) return 2;
        if (name.includes('flash')) return 3;
        if (name.includes('pro')) return 4;
        return 5;
      };
      return score(a) - score(b) || b.localeCompare(a);
    });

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

const analyzeDocumentWithGemini = async (apiKey, base64Data, mimeType) => {
  const cleanKey = apiKey.trim();
  const prompt = `คุณคือผู้ช่วยอ่านหนังสือราชการไทย (ของทัณฑสถานวัยหนุ่มกลาง / กรมราชทัณฑ์ หรือหนังสือจากหน่วยงานภายนอก)
จงอ่านรูปภาพหน้าแรกของหนังสือราชการนี้ แล้วตอบกลับเป็น JSON เท่านั้น (ห้ามมีคำอธิบายอื่นปน) ตามโครงสร้างนี้:
{
  "subject": "ข้อความในหัวข้อ 'เรื่อง' ของหนังสือ (เอาเฉพาะเนื้อหาชื่อเรื่องครบถ้วน ไม่ต้องย่อคำว่า ... และไม่ต้องมีคำว่า 'เรื่อง' นำหน้า)",
  "department": "เลือก 1 ชื่อหน่วยงานเจ้าของเรื่องที่ตรงที่สุดจากรายการนี้เท่านั้น: ${JSON.stringify(DEPARTMENTS)} (ดูจากหัวข้อ 'ส่วนราชการ' หรือหน่วยงานที่ออกหนังสือ หากเป็นหน่วยงานนอกทัณฑสถานวัยหนุ่มกลาง ให้เลือก 'หน่วยงานภายนอก/อื่นๆ')",
  "urgency": "ระดับชั้นความเร็วของหนังสือ เลือก 1 ค่าจาก: 'normal' (ปกติ/ไม่ระบุ), 'urgent' (ด่วน), 'very_urgent' (ด่วนมาก), 'most_urgent' (ด่วนที่สุด)",
  "note": "สรุปใจความสำคัญจากเนื้อหาในบันทึกข้อความแบบสั้นกระชับที่สุด (1 ประโยคสั้นๆ ไม่เกิน 80 ตัวอักษร) ว่าขออะไร/ทำอะไร/ยอดเงินเท่าไร/จำนวนเท่าไร หรือเพื่อโปรดพิจารณาอะไร เช่น 'ขออนุมัติซื้อแก๊สหุงต้ม 3 ถัง เป็นเงิน 1,350 บาท เพื่อฝึกวิชาชีพ' (ไม่ต้องใส่เลขที่หนังสือ ไม่ต้องเกริ่นนำยาว)"
}`;

  const discovered = await getAvailableGeminiModels(cleanKey);
  const fallbackModels = ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
  const modelsToTry = [
    ...(cachedWorkingModel ? [cachedWorkingModel] : []),
    ...discovered,
    ...fallbackModels
  ].filter((v, i, arr) => v && arr.indexOf(v) === i).slice(0, 6);

  let errors = [];

  for (const model of modelsToTry) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType, data: base64Data } }
              ]
            }],
            generationConfig: {
              temperature: 0.1
            }
          })
        }
      );

      const data = await response.json();
      if (!response.ok) {
        const errMsg = data?.error?.message || `HTTP ${response.status}`;
        if (response.status === 400 && errMsg.toLowerCase().includes('api key')) {
          throw new Error("API Key ไม่ถูกต้อง กรุณาตรวจสอบรหัสอีกครั้ง");
        }
        errors.push(`${model}: ${errMsg}`);
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const rawText = parts.map(p => p.text || '').join('\n').trim();
      const parsed = extractJsonObject(rawText);
      cachedWorkingModel = model;
      return parsed;
    } catch (err) {
      if (err.message.includes("API Key")) throw err;
      errors.push(`${model}: ${err.message}`);
    }
  }

  throw new Error(errors[0] || "ไม่สามารถวิเคราะห์รูปภาพได้ กรุณาลองใหม่อีกครั้ง");
};

// --- Custom Components ---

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

// 🔥 Document Card (ตัวหนังสือใหญ่ ชัดเจน เลขรับแบบ .../70)
const DocumentCard = React.memo(({ doc, setDetailDoc, handleStatusToggle, handleDelete }) => {
  const statusConfig = STATUS_LEVELS[doc.status] || STATUS_LEVELS['pending'];
  const urgencyStyle = URGENCY_LEVELS.find(u => u.id === doc.urgency);
  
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
    <div className="group relative bg-[#1e293b]/40 hover:bg-[#1e293b]/70 rounded-2xl border border-white/[0.07] p-4 sm:p-5 transition-all duration-200 hover:border-indigo-500/30 hover:shadow-lg flex gap-4 sm:gap-5">
      <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${urgencyStyle?.color.split(' ')[0].replace('/40','').replace('/15','') || 'bg-slate-600'}`}></div>
      
      {/* กล่องเลขรับ .../70 */}
      <div className="flex flex-col items-center justify-center min-w-[74px] sm:min-w-[88px] px-2 py-2 bg-slate-900/60 rounded-xl border border-white/5 shrink-0">
          <div className="flex items-baseline gap-0.5">
            <span className={`text-2xl sm:text-3xl font-extrabold ${statusConfig.titleColor} tracking-tight leading-none`}>
              {mainNum}
            </span>
            {fyPart && (
              <span className="text-sm sm:text-base font-bold text-slate-400 leading-none">
                /{fyPart}
              </span>
            )}
          </div>
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-1.5">เลขรับ</span>
      </div>

      {/* รายละเอียดเรื่อง */}
      <div className="flex-1 min-w-0 py-0.5">
          <div className="flex items-center gap-2.5 mb-2 flex-wrap">
            {getUrgencyBadge()}
            <span className="text-xs sm:text-sm font-medium text-slate-400 flex items-center gap-1.5">
              <Clock size={14} className="text-slate-500" /> {formatDate(doc.receivedAt)} • {formatTime(doc.receivedAt)} น.
            </span>
          </div>

          <h3
            onClick={() => setDetailDoc(doc)}
            className={`text-base sm:text-lg font-bold mb-2 leading-snug cursor-pointer hover:text-white transition-colors line-clamp-2 ${statusConfig.titleColor}`}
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
          </div>

          {(doc.note || doc.returnReason) && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {doc.note && (
                <span className="text-xs sm:text-sm px-2.5 py-1 bg-slate-800/80 rounded-lg text-slate-300 border border-slate-700/70 max-w-full truncate">
                  📌 {doc.note}
                </span>
              )}
              {doc.returnReason && (
                <span className="text-xs sm:text-sm px-2.5 py-1 bg-red-900/25 rounded-lg text-red-200 border border-red-500/30 max-w-full truncate">
                  ⚠️ คืนเรื่อง: {doc.returnReason}
                </span>
              )}
            </div>
          )}
      </div>

      {/* ปุ่มสถานะ & จัดการ */}
      <div className="flex flex-col justify-between items-end pl-3 sm:pl-4 border-l border-white/[0.06] shrink-0">
          <div
            onClick={() => handleStatusToggle(doc.id, doc.status)}
            className={`cursor-pointer transform transition-transform hover:scale-105 active:scale-95 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap ${statusConfig.color}`}
          >
            {statusConfig.icon && React.createElement(statusConfig.icon, { size: 15 })} {statusConfig.label}
          </div>
          <div className="flex gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity mt-2">
            <button onClick={() => setDetailDoc(doc)} className="p-2 text-slate-400 hover:text-slate-100 hover:bg-white/10 rounded-lg transition-colors" title="แก้ไขรายละเอียด">
              <Edit size={17}/>
            </button>
            <DeleteButton onDelete={() => handleDelete(doc.id)}/>
          </div>
      </div>
    </div>
  );
});

// 📝 Detail Modal (ขยายตัวอักษรให้อ่านสบายตา + แก้เลขรับได้ด้วยเผื่อต้องปรับ)
const DetailModal = ({ docItem, onClose, onSave }) => {
  const [editRunningNumber, setEditRunningNumber] = useState(docItem.runningNumber || '');
  const [editSubject, setEditSubject] = useState(docItem.subject || '');
  const [editNote, setEditNote] = useState(docItem.note || '');
  const [returnReason, setReturnReason] = useState(docItem.returnReason || '');
  const [editDepartment, setEditDepartment] = useState(docItem.department || DEPARTMENTS[0]);
  const [saving, setSaving] = useState(false);

  const statusConfig = STATUS_LEVELS[docItem.status] || STATUS_LEVELS['pending'];
  const docFyShort = String(getDocFiscalYear(docItem)).slice(-2);

  const handleSave = async () => {
    setSaving(true);
    const parsedNum = parseInt(editRunningNumber, 10);
    const updatedFields = {
      subject: editSubject,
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
              <div className="flex items-center justify-between p-4 rounded-xl border border-white/[0.08] bg-white/[0.02]">
                <span className="text-sm font-bold text-slate-300">สถานะปัจจุบัน</span>
                <div className={`flex items-center gap-2 font-bold text-sm px-3.5 py-1.5 rounded-xl ${statusConfig.color}`}>
                   {statusConfig.icon && React.createElement(statusConfig.icon, { size: 16 })}
                   {statusConfig.label}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5 ml-1 uppercase tracking-wider flex items-center gap-1.5">
                  <Hash size={14}/> เลขรับ (ปีงบ {docFyShort})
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

           <div>
              <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><FileText size={16}/> เรื่อง</label>
              <GlassTextArea value={editSubject} onChange={(e) => setEditSubject(e.target.value)} className="min-h-[90px]" />
           </div>

           <div>
              <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><Building2 size={16}/> หน่วยงาน</label>
              <CustomSelect value={editDepartment} options={DEPARTMENTS} onChange={setEditDepartment} icon={Building2} />
           </div>

           <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
               <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2 ml-1 flex items-center gap-2"><StickyNote size={16}/> หมายเหตุ</label>
                  <GlassTextArea value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="-" className="min-h-[100px]" />
               </div>
               <div>
                  <label className="block text-sm font-bold text-red-300 mb-2 ml-1 flex items-center gap-2"><AlertTriangle size={16}/> เหตุผลการคืนเรื่อง</label>
                  <GlassTextArea value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="-" className="min-h-[100px] border-red-500/20 bg-red-500/5 focus:border-red-500/40" />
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
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [urgency, setUrgency] = useState('normal');
  const [receiverName, setReceiverName] = useState('');
  const [note, setNote] = useState('');
  const [customNextNum, setCustomNextNum] = useState(''); // สำหรับให้ผู้ใช้พิมพ์เปลี่ยนเลขเริ่มต้นเองได้
  const [isEditingNum, setIsEditingNum] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedReceivers, setSavedReceivers] = useState([]);
  const [filterTerm, setFilterTerm] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('all'); 
  const [filterDepartment, setFilterDepartment] = useState('all'); 
  const [detailDoc, setDetailDoc] = useState(null);

  // 🤖 AI Camera / OCR States
  const [geminiKey, setGeminiKey] = useState(() => import.meta.env.VITE_GEMINI_API_KEY || localStorage.getItem('director_log_gemini_key') || '');
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [scanPreview, setScanPreview] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [mobileTab, setMobileTab] = useState('form');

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
      q = query(
        collection(db, 'director_submissions'), 
        orderBy('receivedAt', 'desc'), 
        limit(80)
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

  // 🔢 คำนวณเลขรับถัดไปเฉพาะในปีงบประมาณปัจจุบัน (เริ่มที่ 1/70 อัตโนมัติ หรือตามเลขที่แก้เอง)
  const autoNextRunningNumber = useMemo(() => {
    const currentFyDocs = documents.filter(d => getDocFiscalYear(d) === CURRENT_FISCAL_YEAR);
    if (currentFyDocs.length === 0) return 1;
    const maxInFy = Math.max(...currentFyDocs.map(d => Number(d.runningNumber) || 0));
    return maxInFy + 1;
  }, [documents]);

  const activeNextNumber = useMemo(() => {
    const parsed = parseInt(customNextNum, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
    return autoNextRunningNumber;
  }, [customNextNum, autoNextRunningNumber]);

  const handleSaveApiKey = (newKey) => {
    setGeminiKey(newKey);
    localStorage.setItem('director_log_gemini_key', newKey);
    if (newKey && pendingFile) {
      const fileToProcess = pendingFile;
      setPendingFile(null);
      processDocumentImage(fileToProcess, newKey);
    }
  };

  // 📷 ประมวลผลรูปถ่ายด้วย Gemini AI
  const processDocumentImage = async (file, keyOverride) => {
    const activeKey = keyOverride ?? geminiKey;
    if (!activeKey) {
      setPendingFile(file);
      setIsApiModalOpen(true);
      return;
    }

    setErrorMsg('');
    setScanSuccess(false);
    setScanning(true);

    try {
      const { base64Data, mimeType, previewUrl } = await compressImageToBase64(file);
      setScanPreview(previewUrl);

      const result = await analyzeDocumentWithGemini(activeKey, base64Data, mimeType);

      if (result.subject) {
        setSubject(result.subject.trim());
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
      if (typeof result.note === 'string' && result.note.trim()) {
        setNote(result.note.trim());
      }

      setScanSuccess(true);
      setTimeout(() => setScanSuccess(false), 4000);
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

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    processDocumentImage(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(''); 
    if (!subject.trim()) { setErrorMsg("⚠️ กรุณาระบุชื่อเรื่อง"); return; }
    if (!receiverName.trim()) { setErrorMsg("⚠️ กรุณาระบุชื่อผู้รับ"); return; }
    
    setSubmitting(true);
    try {
      const trimmedName = receiverName.trim();
      const updatedRecs = [...savedReceivers.filter(n => n !== trimmedName), trimmedName].slice(-5);
      setSavedReceivers(updatedRecs);
      localStorage.setItem('director_book_log_receivers', JSON.stringify(updatedRecs));

      const nextNum = activeNextNumber;
      const displayNum = `${nextNum}/${CURRENT_FY_SHORT}`;

      await addDoc(collection(db, 'director_submissions'), {
          runningNumber: nextNum,
          fiscalYear: CURRENT_FISCAL_YEAR,
          displayNumber: displayNum,
          subject: subject.trim(),
          department,
          urgency,
          receiverName: trimmedName,
          note: note.trim(), 
          status: 'pending',
          receivedAt: serverTimestamp(),
          submittedBy: user?.uid || 'staff'
      });

      setSubject('');
      setUrgency('normal');
      setNote('');
      setScanPreview(null);
      setCustomNextNum('');
      setIsEditingNum(false);
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (err) {
      setErrorMsg("Error: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusToggle = async (docId, status) => {
    const next = status === 'pending' ? 'signed' : status === 'signed' ? 'returned' : 'pending';
    try { await updateDoc(doc(db, 'director_submissions', docId), { status: next }); } catch(e){}
  };
  const handleDelete = async (id) => { try { await deleteDoc(doc(db, 'director_submissions', id)); } catch(e){} };
  const handleUpdateDoc = async (docId, newData) => { try { await updateDoc(doc(db, 'director_submissions', docId), newData); } catch (e) { alert(e.message); }};
  
  const handleExportExcel = () => { 
    const fmt = (d) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
    const fmtT = (d) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

    let table = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="UTF-8"></head><body><table>
      <thead><tr><th>เลขรับ</th><th>วันที่</th><th>เวลา</th><th>ความเร่งด่วน</th><th>เรื่อง</th><th>หน่วยงาน</th><th>ผู้รับ</th><th>หมายเหตุ</th><th>คืนเรื่อง</th><th>สถานะ</th></tr></thead>
      <tbody>${filteredDocs.map(doc => `<tr><td>="${formatDocNumber(doc)}"</td><td>${fmt(doc.receivedAt)}</td><td>${fmtT(doc.receivedAt)}</td><td>${URGENCY_LEVELS.find(l=>l.id===doc.urgency)?.label}</td><td>${doc.subject}</td><td>${doc.department}</td><td>${doc.receiverName}</td><td>${doc.note||''}</td><td>${doc.returnReason||''}</td><td>${STATUS_LEVELS[doc.status]?.label}</td></tr>`).join('')}</tbody>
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

  // 🔥 ค้นหารองรับทั้งชื่อเรื่อง หน่วยงาน และเลขรับแบบ 1/70
  const filteredDocs = useMemo(() => {
    return documents.filter(d => {
      const term = filterTerm.toLowerCase();
      const numStr = formatDocNumber(d).toLowerCase();
      const matchesTerm =
        (d.subject || '').toLowerCase().includes(term) ||
        (d.department || '').toLowerCase().includes(term) ||
        numStr.includes(term) ||
        (d.runningNumber + '').includes(term);
      const matchesDepartment = filterDepartment === 'all' || d.department === filterDepartment;
      return matchesTerm && matchesDepartment && (filterStatus === 'all' || d.status === filterStatus);
    });
  }, [documents, filterTerm, filterStatus, filterDepartment]);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sarabun:wght@400;500;600;700;800&family=Dancing+Script:wght@700&display=swap');
        body { font-family: 'Sarabun', 'Inter', sans-serif; background-color: #0f172a; color: #e2e8f0; font-size: 16px; }
        ::-webkit-scrollbar { width: 6px; height: 6px; } 
        ::-webkit-scrollbar-track { background: #0f172a; } 
        ::-webkit-scrollbar-thumb { background: #334155; border-radius: 3px; } 
        ::-webkit-scrollbar-thumb:hover { background: #475569; }
      `}</style>
      
      <MourningSash />
      {detailDoc && <DetailModal docItem={detailDoc} onClose={() => setDetailDoc(null)} onSave={handleUpdateDoc} />}
      <ApiKeyModal isOpen={isApiModalOpen} onClose={() => { setIsApiModalOpen(false); setPendingFile(null); }} apiKey={geminiKey} onSaveKey={handleSaveApiKey} />

      {/* Hidden File Inputs for Camera & Image Upload */}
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
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="h-screen flex flex-col bg-[#0f172a] overflow-hidden relative selection:bg-indigo-500/40 selection:text-white">
        {/* Header (ขนาดตัวหนังสือใหญ่ ชัดเจน และเอาปุ่มพิมพ์ออกแล้ว) */}
        <header className="bg-[#1e293b]/80 backdrop-blur-xl border-b border-white/[0.08] h-18 py-3 flex items-center justify-between px-4 sm:px-6 z-30 shrink-0 shadow-lg">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <div className="bg-gradient-to-br from-indigo-600 to-indigo-700 p-2.5 rounded-xl shadow-lg shadow-indigo-500/20">
              <BookOpen size={22} className="text-white" />
            </div>
            <div>
              <h1 className="text-base sm:text-xl font-extrabold text-slate-100 leading-tight">ระบบรับหนังสือเสนอ ผอ.</h1>
              <p className="text-xs sm:text-sm text-slate-400 font-medium tracking-wide">ทัณฑสถานวัยหนุ่มกลาง • ปีงบประมาณ {CURRENT_FISCAL_YEAR}</p>
            </div>
          </div>

          <div className="flex gap-2.5 sm:gap-3 items-center">
            {/* Mobile Tab Switcher */}
            <div className="flex lg:hidden bg-slate-900/80 rounded-xl p-1 border border-white/10 text-xs font-bold">
              <button
                onClick={() => setMobileTab('form')}
                className={`px-3.5 py-2 rounded-lg transition-all ${mobileTab === 'form' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400'}`}
              >
                ลงรับ
              </button>
              <button
                onClick={() => setMobileTab('list')}
                className={`px-3.5 py-2 rounded-lg transition-all ${mobileTab === 'list' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400'}`}
              >
                รายการ ({filteredDocs.length})
              </button>
            </div>

            {/* ปุ่มตั้งค่า AI Key */}
            <button
              onClick={() => setIsApiModalOpen(true)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all ${geminiKey ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200 hover:bg-indigo-500/25' : 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25'}`}
              title="ตั้งค่า Gemini API Key สำหรับสแกนหนังสือ"
            >
              <KeyRound size={16} />
              <span className="hidden sm:inline">{geminiKey ? 'ตั้งค่า AI' : 'ใส่คีย์ AI'}</span>
            </button>

            {/* ปุ่ม Export Excel (เอาปุ่มพิมพ์ออกตามที่ขอ) */}
            <button
              onClick={handleExportExcel}
              className="hidden sm:flex items-center gap-2 px-4 py-2 bg-slate-800/70 hover:bg-slate-700/80 rounded-xl border border-white/10 transition-colors text-slate-200 text-sm font-bold"
              title="ดาวน์โหลดไฟล์ Excel"
            >
              <Download size={16}/>
              <span>Excel</span>
            </button>
          </div>
        </header>

        <div className="flex-1 flex overflow-hidden">
          {/* Left Panel: Form + AI Camera Scanner */}
          <div className={`${mobileTab === 'form' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[400px] lg:min-w-[400px] bg-[#111827] border-r border-white/[0.08] flex-col z-20 relative shadow-2xl`}>
             <div className="px-5 py-4 border-b border-white/[0.08] shrink-0 flex justify-between items-center bg-[#1e293b]/40">
               <h2 className="font-bold text-slate-200 flex items-center gap-2 text-sm sm:text-base">
                 <PenTool size={16} className="text-indigo-400"/> ลงรับหนังสือใหม่
               </h2>
               <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/20">
                 ปีงบ {CURRENT_FY_SHORT}
               </span>
             </div>

             <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
                {/* Next Number Card (.../70 + กดแก้ไขเลขเริ่มต้นได้) */}
                <div className={`bg-gradient-to-br p-4 rounded-2xl border flex items-center justify-between px-5 relative overflow-hidden group shadow-lg transition-all ${filterDate ? 'from-slate-800 to-slate-900 border-white/5 opacity-50 grayscale' : 'from-[#1e293b] to-[#0f172a] border-white/10'}`}>
                   <div className="z-10">
                     <span className="text-xs text-slate-300 font-bold uppercase tracking-wider block">
                       {filterDate ? 'โหมดค้นหาประวัติ' : 'เลขรับถัดไป'}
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
                       <span className="text-xl font-bold text-slate-400">/{CURRENT_FY_SHORT}</span>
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
                       <span className="text-2xl font-bold text-indigo-300">/{CURRENT_FY_SHORT}</span>
                     </div>
                   )}
                </div>

                {/* 📸 AI Smart Scan Box */}
                <div className={`rounded-2xl border p-4 transition-all ${filterDate ? 'opacity-40 pointer-events-none border-white/5 bg-slate-900/30' : 'border-indigo-500/35 bg-gradient-to-br from-indigo-950/50 via-slate-900/70 to-violet-950/40 shadow-lg shadow-indigo-950/20'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-indigo-200">
                      <Sparkles size={16} className="text-indigo-400" />
                      <span>สแกนหน้าแรกด้วย AI</span>
                    </div>
                    {scanPreview && !scanning && (
                      <button
                        type="button"
                        onClick={() => setScanPreview(null)}
                        className="text-xs text-slate-400 hover:text-slate-200 font-medium"
                      >
                        ล้างรูป
                      </button>
                    )}
                  </div>

                  {scanning ? (
                    <div className="py-5 flex flex-col items-center justify-center gap-2 text-indigo-200 bg-slate-900/60 rounded-xl border border-indigo-500/25">
                      <Loader2 size={24} className="animate-spin text-indigo-400" />
                      <span className="text-sm font-bold">กำลังอ่านหัวข้อหนังสือ...</span>
                      <span className="text-xs text-slate-400">กรุณารอประมาณ 2-3 วินาที</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-sm font-bold shadow-md shadow-indigo-950/50 active:scale-[0.98] transition-all"
                      >
                        <Camera size={18} />
                        <span>ถ่ายรูปหนังสือ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-white/15 text-slate-100 text-sm font-bold active:scale-[0.98] transition-all"
                      >
                        <ImagePlus size={18} className="text-indigo-300" />
                        <span>เลือกรูปภาพ</span>
                      </button>
                    </div>
                  )}

                  {scanSuccess && (
                    <div className="mt-3 text-xs sm:text-sm text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded-xl py-2 px-3 flex items-center gap-2 font-semibold">
                      <CheckCircle size={16} className="shrink-0 text-emerald-400" />
                      <span>ดึงข้อมูลลงช่องเรียบร้อย! ตรวจสอบแล้วกดยืนยันได้เลย</span>
                    </div>
                  )}

                  {scanPreview && !scanning && (
                    <div className="mt-3 flex items-center gap-3 bg-slate-900/70 p-2.5 rounded-xl border border-white/10">
                      <img src={scanPreview} alt="ตัวอย่างที่สแกน" className="w-11 h-14 object-cover rounded-lg border border-white/15" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-200 truncate">สแกนจากภาพล่าสุดแล้ว</p>
                        <p className="text-xs text-slate-400">กดถ่ายใหม่ได้ทันทีสำหรับฉบับถัดไป</p>
                      </div>
                    </div>
                  )}
                </div>
                
                {/* Inputs */}
                <div className={`space-y-4 ${filterDate ? 'opacity-50 pointer-events-none' : ''}`}>
                   <div>
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">ความเร่งด่วน</label>
                      <div className="grid grid-cols-4 gap-2">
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

                   <CustomSelect label="หน่วยงานเจ้าของเรื่อง" value={department} options={DEPARTMENTS} onChange={setDepartment} icon={Building2} />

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
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider ml-1 mb-1.5 block">หมายเหตุ (สรุปใจความสำคัญ)</label>
                      <GlassTextArea value={note} onChange={e=>setNote(e.target.value)} placeholder="AI จะสรุปใจความสั้นๆ ในบันทึกให้ หรือพิมพ์เพิ่มเติม..." className="h-20" />
                   </div>
                </div>
             </div>

             <div className="p-4 border-t border-white/[0.08] bg-[#111827] shrink-0 z-10">
                {filterDate ? (
                  <button onClick={() => setFilterDate('')} className="w-full py-3.5 rounded-xl text-slate-200 text-sm font-bold border border-white/15 hover:bg-white/5 transition-all flex justify-center items-center gap-2">
                    <Eraser size={16}/> เคลียร์การค้นหาเพื่อลงรับใหม่
                  </button>
                ) : (
                  <button onClick={handleSubmit} disabled={submitting || scanning} className={`w-full py-3.5 rounded-xl text-white text-base font-bold shadow-lg shadow-indigo-900/30 flex justify-center items-center gap-2 transition-all ${(submitting || scanning)?'bg-slate-800 text-slate-500 cursor-wait':'bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98]'}`}>
                    {submitting ? "กำลังบันทึก..." : <><Save size={18}/> ยืนยันลงรับ ({activeNextNumber}/{CURRENT_FY_SHORT})</>}
                  </button>
                )}
                
                {showSuccess && <div className="mt-2.5 text-sm text-center text-emerald-400 font-bold flex items-center justify-center gap-1.5 animate-in fade-in slide-in-from-bottom-1"><CheckCircle size={16}/> บันทึกเรียบร้อยแล้ว</div>}
                {errorMsg && <div className="mt-2.5 text-sm text-center text-red-400 font-bold flex items-center justify-center gap-1.5 animate-in fade-in slide-in-from-bottom-1"><AlertCircle size={16} className="shrink-0"/> <span>{errorMsg}</span></div>}
             </div>
          </div>

          {/* Right Panel: List */}
          <div className={`${mobileTab === 'list' ? 'flex' : 'hidden'} lg:flex flex-1 flex-col bg-[#0f172a] overflow-hidden relative`}>
             <div className="px-4 sm:px-6 py-4 border-b border-white/[0.08] flex gap-3 shrink-0 items-center overflow-x-auto bg-[#0f172a]">
                <div className="relative flex-1 min-w-[180px] group">
                  <Search size={18} className="absolute left-3.5 top-3.5 text-slate-400 group-focus-within:text-slate-200 transition-colors"/>
                  <input
                    className="w-full pl-10 pr-4 py-3 text-base bg-slate-900/60 border border-slate-700/70 rounded-xl focus:border-indigo-500/60 focus:bg-slate-900 outline-none transition-all placeholder:text-slate-500 text-slate-100"
                    placeholder="ค้นหาเลขรับ (เช่น 1/70) หรือชื่อเรื่อง..."
                    value={filterTerm}
                    onChange={e=>setFilterTerm(e.target.value)}
                  />
                </div>
                {/* 📅 Date Picker */}
                <div className="relative min-w-[150px] group">
                   <div className={`absolute inset-0 bg-indigo-500/20 blur-md rounded-xl transition-opacity ${filterDate ? 'opacity-100' : 'opacity-0'}`}></div>
                   <input 
                      type="date" 
                      value={filterDate} 
                      onChange={(e) => setFilterDate(e.target.value)} 
                      className={`relative w-full px-3.5 py-3 text-base rounded-xl border focus:border-indigo-500/60 outline-none cursor-pointer transition-all [color-scheme:dark] ${filterDate ? 'bg-indigo-900/50 border-indigo-500 text-white' : 'bg-slate-900/60 border-slate-700/70 text-slate-200'}`} 
                   />
                </div>
                {/* Department Filter */}
                <div className="w-48 shrink-0">
                  <CustomSelect 
                    value={filterDepartment} 
                    options={[{value:'all',label:'ทุกส่วนงาน'}, ...DEPARTMENTS.map(d => ({value: d, label: d}))]} 
                    onChange={setFilterDepartment} 
                    icon={Building2} 
                    placeholder="ส่วนงาน"
                  />
                </div>
                {/* Status Filter */}
                <div className="w-40 shrink-0">
                  <CustomSelect 
                    value={filterStatus} 
                    options={[{value:'all',label:'ทุกสถานะ'},{value:'pending',label:'รอเสนอ'},{value:'signed',label:'เซ็นแล้ว'},{value:'returned',label:'คืนเรื่อง'}]} 
                    onChange={setFilterStatus} 
                    icon={Filter} 
                    placeholder="สถานะ"
                  />
                </div>
             </div>

             <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5 pb-24 custom-scrollbar">
                {loading ? (
                  <div className="flex flex-col items-center justify-center py-32 text-slate-400 gap-4">
                    <div className="w-8 h-8 border-2 border-slate-700 border-t-indigo-500 rounded-full animate-spin"></div>
                    <span className="text-sm">กำลังโหลดรายการหนังสือ...</span>
                  </div>
                ) : filteredDocs.length===0 ? (
                  <div className="flex flex-col items-center justify-center py-32 text-slate-400 border-2 border-dashed border-slate-800 rounded-3xl m-4">
                    <div className="bg-slate-800/60 p-4 rounded-full mb-3"><FileText size={26} className="text-slate-400"/></div>
                    <p className="text-base font-medium">{filterDate ? `ไม่พบเอกสารของวันที่ ${new Date(filterDate).toLocaleDateString('th-TH')}` : 'ไม่พบเอกสาร'}</p>
                  </div>
                ) : (
                  filteredDocs.map(doc => (
                    <DocumentCard 
                      key={doc.id} 
                      doc={doc} 
                      setDetailDoc={setDetailDoc} 
                      handleStatusToggle={handleStatusToggle} 
                      handleDelete={handleDelete}
                    />
                  ))
                )}
             </div>
          </div>
        </div>

        {/* Footer Credit */}
        <div className="fixed bottom-3 right-6 z-[100] group select-none cursor-default opacity-50 hover:opacity-100 transition-opacity hidden sm:block">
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
