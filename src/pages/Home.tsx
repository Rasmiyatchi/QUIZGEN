import React, { useState, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useMaxUploadMb } from '../lib/upload-limit';
import AddToLibrary from '../components/AddToLibrary';
import { mergeDraft } from '../../shared/draft';
import { 
  UploadCloud, Loader2, FileCheck2, XCircle, ArrowRight, FileText, 
  Layers, BookOpen, ArrowLeft, Info, Sparkles, Cpu, Send, Edit3, 
  PlayCircle, Clock, Flame, Zap, Award, CheckCircle2, ShieldCheck 
} from 'lucide-react';
import { cn } from '../lib/utils';
import { Marked } from '../components/ui/Marked';

type ViewMode = 'menu' | 'upload' | 'guide';

export default function Home() {
  const { user, authFetch } = useAuth();
  const [view, setView] = useState<ViewMode>('menu');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showInvalid, setShowInvalid] = useState(false);
  const [generatedQuizId, setGeneratedQuizId] = useState<string | null>(null);
  const [generatedQuizMeta, setGeneratedQuizMeta] = useState<any>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  // Tahlil qilingan, lekin hali saqlanmagan fayl: qayta urinishda AI limiti ikkinchi marta sarflanmaydi
  const parsedRef = useRef<{ file: File; data: any } | null>(null);
  const maxMb = useMaxUploadMb();
  const navigate = useNavigate();

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleFileSelection = (selectedFile: File) => {
    if (isValidFile(selectedFile)) {
      setFile(selectedFile);
      setError('');
      setShowInvalid(false);
    } else {
      setFile(null);
      setShowInvalid(true);
      setTimeout(() => setShowInvalid(false), 3000);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelection(e.target.files[0]);
    }
  };

  const isValidFile = (file: File) => {
    if (maxMb && file.size > maxMb * 1024 * 1024) {
       setError(`Fayl ${maxMb} MB dan katta. Kichikroq fayl tanlang.`);
       return false;
    }
    const name = file.name.toLowerCase();
    return name.endsWith('.pdf') || name.endsWith('.docx') || name.endsWith('.txt');
  };

  const generateQuiz = async () => {
    if (!file || !user) return;
    setLoading(true);
    setError('');
    setUploadProgress(0);

    const progressInterval = setInterval(() => {
      setUploadProgress(prev => {
        if (prev >= 90) return prev;
        return prev + Math.random() * 20;
      });
    }, 180);

    try {
      let data = parsedRef.current?.file === file ? parsedRef.current.data : null;
      if (!data) {
        const formData = new FormData();
        formData.append('file', file);
        const response = await authFetch('/api/generate-quiz', { method: 'POST', body: formData });
        data = await response.json().catch(() => ({ error: "Faylni o'qib bo'lmadi. Boshqa fayl tanlang." }));
        if (!response.ok) throw new Error(data.error || "Test yaratishda xatolik yuz berdi");
        // Javobi noaniq savollar ham saqlanadi, egasi keyin belgilaydi
        data.questions = mergeDraft(data.questions || [], data.review);
        if (data.questions.length === 0) throw new Error("Hujjatdan test savollari topilmadi.");
        parsedRef.current = { file, data };
      }

      // Test raqamini server beradi. Saqlanmasa, "tayyor" deb ko'rsatilmaydi.
      const saveRes = await authFetch('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title: file.name.replace(/\.[^/.]+$/, ""),
          sourceType: data.source || 'hemis',
          questions: data.questions,
          timeLimitMinutes: 0
        })
      });
      const saved = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok || !saved.quiz?.id) throw new Error(saved.error || "Test saqlanmadi. Qayta urinib ko'ring.");
      parsedRef.current = null;

      clearInterval(progressInterval);
      setUploadProgress(100);
      await new Promise(r => setTimeout(r, 300)); 

      setGeneratedQuizId(saved.quiz.id);
      setGeneratedQuizMeta({ title: saved.quiz.title, source: data.source, total: saved.quiz.total_questions, notice: data.notice, review: saved.quiz.review_count || 0, visibility: saved.quiz.visibility });

    } catch (err: any) {
      clearInterval(progressInterval);
      setUploadProgress(0);
      console.error(err);
      setError(err.message || 'Kutilmagan xatolik yuz berdi');
    } finally {
      setLoading(false);
    }
  };

  // 1. Fayl yuklash oynasi
  if (view === 'upload') {
    return (
      <div className="max-w-2xl mx-auto w-full pt-6 pb-24 px-4">
        <button 
          onClick={() => {
            setView('menu');
            setGeneratedQuizId(null);
            setFile(null);
          }}
          className="flex items-center gap-2 text-ink-3 hover:text-ink mb-6 font-bold text-sm transition-colors group bg-paper border border-line px-4 py-2 rounded-full w-fit min-h-11"
        >
          <ArrowLeft className="w-4 h-4 transition-transform" />
          <span>Orqaga qaytish</span>
        </button>

        {generatedQuizId && generatedQuizMeta ? (
          <div className="bg-paper border border-line rounded-card p-8 md:p-10 text-center relative overflow-hidden">
            <div className="w-20 h-20 bg-green-soft border-2 border-green-line/40 text-green rounded-card flex items-center justify-center mx-auto mb-6">
              <FileCheck2 className="w-10 h-10" />
            </div>

            <span className="text-sm font-bold text-green bg-green-soft px-4 py-1.5 rounded-full border border-green-line/40 mb-4 inline-block">
              {generatedQuizMeta.source === 'hemis' ? "HEMIS fayl" : "AI yordamida"}
            </span>

            <h2 className="text-2xl md:text-3xl font-extrabold text-ink mb-3">{generatedQuizMeta.title}</h2>
            <p className="text-base text-ink-2 font-medium mb-8 max-w-md mx-auto">
              Testda <strong className="text-green font-extrabold">{generatedQuizMeta.total} ta savol</strong> bor.
            </p>
            {generatedQuizMeta.notice && (
              <p className="mb-8 rounded-btn border border-marker bg-marker-soft px-4 py-3 text-base text-ink">{generatedQuizMeta.notice}</p>
            )}
            {generatedQuizMeta.review > 0 && (
              <Link to={`/create?review=${generatedQuizId}`} className="block mb-8 rounded-btn border border-marker bg-marker-soft px-4 py-3 text-base text-ink">
                {generatedQuizMeta.review} ta savolda to'g'ri javob aniqlanmadi, ular testda chiqmaydi. <span className="font-bold underline">Javobini belgilash</span>
              </Link>
            )}

            {generatedQuizMeta.total > 0 && <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <button
                onClick={() => navigate(`/quiz/${generatedQuizId}`)}
                className="py-4 px-5 bg-pen text-on-pen font-bold text-sm rounded-btn flex items-center justify-center gap-2 transition-colors min-h-11"
              >
                <PlayCircle className="w-4 h-4" /> Boshlash
              </button>

              <button
                onClick={() => navigate(`/editor/${generatedQuizId}`)}
                className="py-4 px-5 bg-paper hover:bg-pen-soft text-ink font-bold text-sm rounded-btn border border-line flex items-center justify-center gap-2 transition-colors min-h-11"
              >
                <Edit3 className="w-4 h-4 text-ink" /> Tahrirlash
              </button>

              <button
                onClick={() => navigate(`/flashcards/${generatedQuizId}`)}
                className="py-4 px-5 bg-green-soft hover:bg-green-soft text-green font-bold text-sm rounded-btn border border-green-line/40 flex items-center justify-center gap-2 transition-colors min-h-11"
              >
                <Layers className="w-4 h-4 text-green" /> Kartochkalar
              </button>
            </div>}
            {generatedQuizMeta.total > 0 && (
              <div className="mt-6">
                <AddToLibrary quizId={generatedQuizId} visibility={generatedQuizMeta.visibility} onChange={(v) => setGeneratedQuizMeta((m: any) => ({ ...m, visibility: v }))} />
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="mb-6">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-bold mb-2">
                <Cpu className="w-3.5 h-3.5" /> HEMIS Parser & Gemini AI
              </span>
              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-ink mb-2">
                Test Hujjatini Yuklang
              </h1>
              <p className="text-ink-3 text-sm sm:text-base leading-relaxed">
                Word (.docx), PDF yoki TXT testlaringizni tashlang.
              </p>
            </div>

            <div className="bg-paper border rounded-card p-4 border-line">
              <div 
                className={cn(
                  "border-2 border-dashed rounded-card p-10 sm:p-14 flex flex-col items-center justify-center transition-colors cursor-pointer text-center relative overflow-hidden",
                  dragActive ? "border-pen bg-pen-soft scale-[1.01]" : "border-line bg-paper hover:border-pen hover:bg-pen-soft",
                  file && !showInvalid ? "border-green-line bg-green-soft" : "",
                  showInvalid ? "border-red-line bg-red-soft" : "",
                  loading ? "opacity-75 pointer-events-none" : ""
                )}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => !file && fileInputRef.current?.click()}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" 
                  onChange={handleFileChange}
                />

                {!file ? (
                  <>
                    <div className="w-20 h-20 rounded-card flex items-center justify-center mb-5 bg-pen-soft text-link">
                      {showInvalid ? (
                        <XCircle className="w-9 h-9 text-red" />
                      ) : (
                        <UploadCloud className="w-9 h-9" />
                      )}
                    </div>
                    <p className="text-lg font-extrabold text-ink mb-1.5">
                      {showInvalid ? "Yaroqsiz format" : (dragActive ? "Faylni shu yerga qo'yib yuboring" : "Tanlash uchun bosing yoki tashlang")}
                    </p>
                    <p className="text-sm text-ink-3 font-semibold">
                      Word (.docx), PDF (.pdf) yoki Matn (.txt){maxMb ? `, ${maxMb} MB gacha` : ''}
                    </p>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center w-full relative z-10">
                    <div className="w-20 h-20 bg-green-solid text-on-pen rounded-card flex items-center justify-center mb-5">
                      <FileCheck2 className="w-10 h-10" />
                    </div>
                    <p className="text-base font-extrabold text-ink break-words w-full px-4 mb-1">{file.name}</p>
                    <p className="text-sm text-ink-3 font-bold">{(file.size / 1024).toFixed(1)} KB</p>
                    
                    {loading ? (
                       <div className="w-full max-w-sm mx-auto mt-6">
                         <div className="flex justify-between text-sm font-bold text-ink-2 mb-2">
                           <span className="text-link">
                             {uploadProgress < 40 ? "Yuklanmoqda..." : 
                              uploadProgress < 80 ? "HEMIS / AI Tahlil..." : "Tayyorlanmoqda..."}
                           </span>
                           <span>{Math.round(uploadProgress)}%</span>
                         </div>
                         <div className="h-2.5 w-full bg-line rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-pen transition-[width] rounded-full"
                              style={{ width: `${uploadProgress}%` }}
                            />
                         </div>
                      </div>
                    ) : (
                      <button 
                        onClick={(e) => { e.stopPropagation(); setFile(null); }}
                        className="mt-6 text-sm font-bold text-red hover:bg-red-soft border border-red-line/40 transition-colors px-6 py-2.5 rounded-full min-h-11"
                      >
                        Boshqa fayl tanlash
                      </button>
                    )}
                  </div>
                )}
              </div>

              {error && (
                <div className="mt-4 p-4 rounded-btn bg-red-soft text-red text-sm border border-red-line/40 font-semibold text-center flex items-center justify-center gap-2">
                  <Info className="w-4 h-4 shrink-0" /> {error}
                </div>
              )}

              <div className="mt-4">
                <button
                  onClick={generateQuiz}
                  disabled={loading || !file}
                  className={cn(
                    "w-full py-4 px-6 rounded-btn font-bold text-sm transition-colors flex items-center justify-center gap-3 min-h-11",
                    loading || !file
                      ? "bg-paper text-ink-3 cursor-not-allowed border border-line"
                      : "bg-pen text-on-pen"
                  )}
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Tahlil qilinmoqda...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Test Yaratishni Boshlash
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 2. Qoidalar & Namuna oynasi
  if (view === 'guide') {
    return (
      <div className="max-w-2xl mx-auto w-full pt-6 pb-24 px-4">
        <button 
          onClick={() => setView('menu')}
          className="flex items-center gap-2 text-ink-3 hover:text-ink mb-6 font-bold text-sm transition-colors bg-paper border border-line px-4 py-2 rounded-full w-fit min-h-11"
        >
          <ArrowLeft className="w-4 h-4" /> Orqaga
        </button>

        <div className="mb-6">
          <h1 className="text-3xl font-extrabold text-ink mb-2">HEMIS Test Standartlari</h1>
          <p className="text-ink-3 text-sm sm:text-base">
            Quyidagi formatdagi fayllar AI limitini sarflamasdan testga aylanadi:
          </p>
        </div>

        <div className="bg-paper border border-line rounded-card p-6 sm:p-8 space-y-6">
           <div>
             <div className="flex items-center gap-2 mb-2">
               <span className="w-6 h-6 rounded-full bg-pen text-on-pen text-sm font-bold flex items-center justify-center">1</span>
               <h3 className="font-bold text-ink text-sm">Simvolli Format (++++ va ====)</h3>
             </div>
             <p className="text-sm text-ink-3 mb-3">Har bir savol <code>++++</code> bilan, variantlar <code>====</code> bilan ajratiladi. To'g'ri variant oldiga <code>#</code> qo'yiladi.</p>
             <div className="bg-paper rounded-btn p-4 text-ink-2 font-mono text-sm overflow-x-auto border border-line">
<pre>{`++++
O'zbekiston Davlat bayrog'i qachon qabul qilingan?
====
1990-yil 31-avgust
====
#1991-yil 18-noyabr
====
1992-yil 8-dekabr
====
1993-yil 2-iyul`}</pre>
             </div>
           </div>

           <div>
             <div className="flex items-center gap-2 mb-2">
               <span className="w-6 h-6 rounded-full bg-green-solid text-on-pen text-sm font-bold flex items-center justify-center">2</span>
               <h3 className="font-bold text-ink text-sm">Raqamlangan Format (1. Savol... A) B) C) D))</h3>
             </div>
             <p className="text-sm text-ink-3 mb-3">Word faylda raqam va harflar bilan yozilgan odatiy testlar. To'g'ri javob <code>Javob: A</code> yoki <code>#A)</code> bilan belgilanadi.</p>
             <div className="bg-paper rounded-btn p-4 text-ink-2 font-mono text-sm overflow-x-auto border border-line">
<pre>{`1. Dasturlashda o'zgaruvchi nima?
A) O'zgarmas kattalik
#B) Xotiraning nomlangan sohasi
C) Funksiya nomi
D) Kompilyator buyrug'i
Javob: B`}</pre>
             </div>
           </div>

           <button
             onClick={() => setView('upload')}
             className="w-full py-4 bg-pen hover:opacity-90 text-on-pen rounded-btn font-bold text-sm flex items-center justify-center gap-2 transition-colors"
           >
             Faylni Yuklashga O'tish <ArrowRight className="w-4 h-4" />
           </button>
        </div>
      </div>
    );
  }

  // 3. Asosiy Dashboard (Bento Grid)
  return (
    <div className="max-w-4xl mx-auto w-full pt-4 md:pt-8 pb-20 px-4">
       
       {/* Gamified Welcome Header */}
       <header className="mb-6 md:mb-8">
         <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-pen-soft border border-pen/30 text-link text-sm font-extrabold mb-3">
           <Cpu className="w-3.5 h-3.5" /> HEMIS Avtomatik Modeli Faol
         </div>
         <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-ink leading-tight">
           Bugun qaysi testni <br className="hidden sm:inline" />
           <Marked>yechamiz?</Marked>
         </h1>
         <p className="text-ink-3 mt-2 text-sm sm:text-base font-medium">
           HEMIS faylini test qilib yeching yoki kartochkalar bilan yodlang.
         </p>
       </header>
       
       {/* Bento Grid */}
       <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
         
         {/* Katta Bento: Fayl yuklash (Hero Card) */}
         <button 
           onClick={() => {
             setGeneratedQuizId(null);
             setView('upload');
           }}
           className="md:col-span-2 group relative overflow-hidden rounded-card bg-pen p-8 md:p-10 text-left text-on-pen transition-colors flex flex-col justify-end min-h-[300px]"
         >
            {/* Fon belgisi */}
            <div className="absolute top-0 right-0 p-6 opacity-15 group-hover:opacity-30 transition-colors pointer-events-none">
               <UploadCloud size={160} strokeWidth={1} />
            </div>
            
            <div className="relative z-10">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-marker text-on-marker rounded-full text-sm font-bold mb-4">
                 <Sparkles className="w-3 h-3" />
                 HEMIS fayl bepul
              </span>
              <h2 className="text-3xl md:text-4xl font-extrabold mb-3 tracking-tight">Hujjatdan Test Tuzish</h2>
              <p className="text-on-pen max-w-md font-medium text-sm sm:text-base leading-relaxed mb-6">
                HEMIS formatidagi Word (.docx), PDF yoki TXT faylingizni yuklang va uni test qilib yeching.
              </p>

              <div className="inline-flex items-center gap-2 px-5 py-3 rounded-btn bg-paper text-ink font-extrabold text-sm transition-colors">
                <span>Fayl tanlash</span>
                <ArrowRight className="w-4 h-4 transition-transform" />
              </div>
            </div>
         </button>

         {/* Kichik Bento: Format Qo'llanmasi */}
         <button 
           onClick={() => setView('guide')}
           className="col-span-1 rounded-card bg-paper border hover:border-pen transition-colors p-8 text-left flex flex-col justify-between min-h-[220px] md:min-h-[300px] group border-line"
         >
            <div className="w-12 h-12 bg-pen-soft border border-pen/30 text-link rounded-btn flex items-center justify-center transition-transform">
              <BookOpen className="w-6 h-6" />
            </div>
            <div className="mt-8">
              <span className="text-sm font-bold text-link block mb-1">Standartlar</span>
              <h4 className="font-extrabold text-xl text-ink mb-2">HEMIS Formatlari</h4>
              <p className="text-sm text-ink-3 leading-relaxed font-medium">
                Testlaringiz to'g'ri o'qilishi uchun shablon va qoidalar bilan tanishing.
              </p>
            </div>
         </button>

         {/* 3. Yodlash Kartochkalari (Flashcards Arena) */}
         <Link 
           to="/history"
           className="col-span-1 rounded-card bg-paper border hover:border-pen transition-colors p-6 text-left flex items-start gap-4 group border-green-line/40 hover:border-green-line"
         >
            <div className="w-12 h-12 bg-green-soft border border-green-line/40 text-green rounded-btn flex items-center justify-center shrink-0 transition-transform">
               <Layers className="w-6 h-6" />
            </div>
            <div>
               <h4 className="font-extrabold text-ink text-sm mb-1">Yodlash Kartochkalari</h4>
               <p className="text-sm text-ink-3 font-medium leading-relaxed">
                 Savollarni kartochkalar bilan takrorlab yodlang.
               </p>
            </div>
         </Link>

         {/* 4. Imtihon Tarixi va Baza */}
         <Link 
           to="/history"
           className="col-span-1 rounded-card bg-paper border hover:border-pen transition-colors p-6 text-left flex items-start gap-4 group border-pen/30"
         >
            <div className="w-12 h-12 bg-pen-soft border border-pen/30 text-link rounded-btn flex items-center justify-center shrink-0 transition-transform">
               <Award className="w-6 h-6" />
            </div>
            <div>
               <h4 className="font-extrabold text-ink text-sm mb-1">Mening Testlarim</h4>
               <p className="text-sm text-ink-3 font-medium leading-relaxed">
                 O'tgan imtihonlar ballari va saqlangan testlar.
               </p>
            </div>
         </Link>

         {/* 5. Telegram Bot Integratsiyasi */}
         <a 
           href="https://t.me/quizgenrobot" 
           target="_blank" 
           rel="noreferrer"
           className="col-span-1 rounded-card bg-paper border hover:border-pen transition-colors p-6 text-left flex items-start gap-4 group border-pen/30"
         >
            <div className="w-12 h-12 bg-pen-soft border border-pen/30 text-link rounded-btn flex items-center justify-center shrink-0 transition-transform">
               <Send className="w-6 h-6" />
            </div>
            <div>
               <h4 className="font-extrabold text-ink text-sm mb-1">Telegram Bot</h4>
               <p className="text-sm text-ink-3 font-medium leading-relaxed">
                 @quizgenrobot ga fayl yuborib test oching.
               </p>
            </div>
         </a>

       </div>
    </div>
  );
}
