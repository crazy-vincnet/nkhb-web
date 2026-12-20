import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { uploadFile, deleteFile, renameExt } from '../lib/storage';
import { FileName } from '../components/FileName';
import { optimizeImage } from '../lib/imageOptimizer';
import { translateText } from '../lib/translation';
import { fitAudioForUpload } from '../lib/audioCompressor';
import TiptapEditor from '../components/TiptapEditor';
import { parseEpisodeName } from '../lib/episodeName';
import { Plus, Trash2, Pencil, Star, Eye, Heart, Headphones, GripVertical, Loader2, X, Languages, ImagePlus, ArrowLeft } from 'lucide-react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Program, Episode } from '../../public/lib/programs';

type ProgramRow = Program & { episode_count: number };

const inputClass =
  'w-full px-3 py-2 bg-gray-50 dark:bg-gray-900 border dark:border-gray-700 rounded-lg text-sm outline-none focus:ring-1 focus:ring-blue-500';
const labelClass = 'block text-xs font-bold text-gray-500 mb-1';
const cardClass = 'bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700';
const btnPrimary = 'bg-gray-900 text-white px-4 py-2 rounded-lg hover:bg-black transition-colors flex items-center justify-center font-bold disabled:opacity-50 text-sm';
const btnGhost = 'px-4 py-2 rounded-lg border dark:border-gray-700 text-sm hover:bg-gray-50 dark:hover:bg-gray-700';

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, local time

const errMsg = (e: { code?: string; message: string }) =>
  e.code === '23505' ? '이미 사용 중인 값입니다 (슬러그 또는 회차 번호 중복).' : e.message;

// Upload a (new) image if one was picked. Returns the url to store.
async function uploadImage(file: File | null, current: string | null, maxWidth: number) {
  if (!file) return current;
  const blob = await optimizeImage(file, { maxWidth, maxHeight: maxWidth, format: 'image/webp' });
  const ext = blob.type === 'image/webp' ? 'webp' : (file.name.split('.').pop() || 'jpg');
  return uploadFile('assets/programs/', blob, ext, renameExt(file.name, ext));
}
const dropFile = (url?: string | null) => { if (url) deleteFile(url).catch(console.error); };

// Translate-from-Korean helper button
const TranslateBtn = ({ from, onDone }: { from: string; onDone: (t: string) => void }) => {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy || !from.trim()}
      onClick={async () => {
        setBusy(true);
        try { onDone(await translateText(from, 'EN')); } catch (e) { alert('번역 실패: ' + (e as Error).message); }
        setBusy(false);
      }}
      className="ml-2 inline-flex items-center text-[11px] text-blue-600 disabled:opacity-40"
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Languages className="w-3 h-3 mr-1" />}번역
    </button>
  );
};

const ImagePicker = ({ label, url, file, onPick, onClear }: {
  label: string; url: string | null; file: File | null; onPick: (f: File) => void; onClear: () => void;
}) => {
  const blobUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);
  const preview = blobUrl ?? url;
  return (
    <div>
      <label className={labelClass}>{label}</label>
      <div className="flex items-center gap-3">
        <div className="w-32 aspect-video rounded-lg bg-gray-100 dark:bg-gray-900 border dark:border-gray-700 overflow-hidden flex items-center justify-center">
          {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : <ImagePlus className="w-5 h-5 text-gray-400" />}
        </div>
        <label className={`${btnGhost} cursor-pointer`}>
          업로드
          <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ''; }} />
        </label>
        {preview && <button type="button" onClick={onClear} className="text-xs text-red-500">제거</button>}
        {file ? <span className="text-xs text-gray-500 truncate max-w-[10rem]" title={file.name}>{file.name}</span>
          : url && <FileName url={url} className="text-xs text-gray-500 max-w-[10rem]" />}
      </div>
    </div>
  );
};

const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
  <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center overflow-y-auto p-4">
    <div className={`${cardClass} w-full max-w-2xl p-6 my-8`}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">{title}</h3>
        <button onClick={onClose} aria-label="닫기"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </div>
  </div>
);

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center gap-2 text-sm cursor-pointer">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /> {label}
  </label>
);

// ---------- Program form ----------
const EMPTY_P = { slug: '', title_ko: '', title_en: '', description_ko: '', description_en: '', category: '', host: '', ended_at: '', is_featured: false, is_active: true };

const ProgramForm = ({ program, categories, nextOrder, onClose, onSaved }: {
  program: Program | null; categories: string[]; nextOrder: number; onClose: () => void; onSaved: () => void;
}) => {
  const [f, setF] = useState(program ? { ...EMPTY_P, ...program, ended_at: program.ended_at ?? '' } : EMPTY_P);
  const [thumb, setThumb] = useState<string | null>(program?.thumbnail_url ?? null);
  const [banner, setBanner] = useState<string | null>(program?.banner_url ?? null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbEn, setThumbEn] = useState<string | null>(program?.thumbnail_url_en ?? null);
  const [thumbEnFile, setThumbEnFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [slugTouched, setSlugTouched] = useState(!!program);
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<typeof EMPTY_P>) => setF(prev => ({ ...prev, ...p }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title_ko.trim()) return alert('한국어 제목을 입력하세요.');
    if (!/^[a-z0-9-]+$/.test(f.slug)) return alert('슬러그는 영문 소문자, 숫자, 하이픈(-)만 사용할 수 있습니다.');
    setSaving(true);
    const fresh: string[] = []; // uploaded in this attempt; removed again if the save fails
    try {
      const thumbUrl = await uploadImage(thumbFile, thumb, 1280);
      if (thumbFile) fresh.push(thumbUrl!);
      const thumbEnUrl = await uploadImage(thumbEnFile, thumbEn, 1280);
      if (thumbEnFile) fresh.push(thumbEnUrl!);
      const bannerUrl = await uploadImage(bannerFile, banner, 1920);
      if (bannerFile) fresh.push(bannerUrl!);
      const payload = {
        slug: f.slug, title_ko: f.title_ko.trim(), title_en: f.title_en.trim(),
        description_ko: f.description_ko, description_en: f.description_en,
        category: f.category.trim(), host: f.host.trim(),
        thumbnail_url: thumbUrl, thumbnail_url_en: thumbEnUrl, banner_url: bannerUrl,
        ended_at: f.ended_at || null, is_featured: f.is_featured, is_active: f.is_active,
      };
      const { error } = program
        ? await supabase.from('programs').update(payload).eq('id', program.id)
        : await supabase.from('programs').insert({ ...payload, order: nextOrder });
      if (error) throw error;
      if (program) {
        if (program.thumbnail_url !== thumbUrl) dropFile(program.thumbnail_url);
        if (program.thumbnail_url_en !== thumbEnUrl) dropFile(program.thumbnail_url_en);
        if (program.banner_url !== bannerUrl) dropFile(program.banner_url);
      }
      onSaved();
    } catch (err) {
      fresh.forEach(dropFile);
      alert('저장 실패: ' + errMsg(err as Error));
      setSaving(false);
    }
  };

  return (
    <Modal title={program ? '프로그램 수정' : '새 프로그램'} onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>제목 (한국어)</label>
          <input className={inputClass} value={f.title_ko} onChange={e => set({ title_ko: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>제목 (English)<TranslateBtn from={f.title_ko} onDone={t => set({ title_en: t, ...(slugTouched ? {} : { slug: slugify(t) }) })} /></label>
          <input className={inputClass} value={f.title_en} onChange={e => set({ title_en: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })} />
        </div>
        <div className="md:col-span-2">
          <label className={labelClass}>슬러그 (URL, 영문 소문자/숫자/-)</label>
          <input className={inputClass} value={f.slug} onChange={e => { setSlugTouched(true); set({ slug: e.target.value.toLowerCase() }); }} placeholder="my-program" />
        </div>
        <div>
          <label className={labelClass}>설명 (한국어)</label>
          <textarea rows={4} className={inputClass} value={f.description_ko} onChange={e => set({ description_ko: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>설명 (English)<TranslateBtn from={f.description_ko} onDone={t => set({ description_en: t })} /></label>
          <textarea rows={4} className={inputClass} value={f.description_en} onChange={e => set({ description_en: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>카테고리</label>
          <input className={inputClass} list="program-categories" value={f.category} onChange={e => set({ category: e.target.value })} />
          <datalist id="program-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label className={labelClass}>진행자</label>
          <input className={inputClass} value={f.host} onChange={e => set({ host: e.target.value })} />
        </div>
        <ImagePicker label="썸네일 (한국어)" url={thumb} file={thumbFile} onPick={setThumbFile} onClear={() => { setThumb(null); setThumbFile(null); }} />
        <ImagePicker label="썸네일 (English, 비우면 한국어 썸네일 사용)" url={thumbEn} file={thumbEnFile} onPick={setThumbEnFile} onClear={() => { setThumbEn(null); setThumbEnFile(null); }} />
        <ImagePicker label="배너 (와이드)" url={banner} file={bannerFile} onPick={setBannerFile} onClear={() => { setBanner(null); setBannerFile(null); }} />
        <div>
          <label className={labelClass}>방송 상태</label>
          <div className="flex items-center gap-3 flex-wrap min-h-[38px]">
            {/* Ended = ended_at is set. Ticking defaults the date to today (local); it can be changed. */}
            <Toggle label="종영" checked={!!f.ended_at} onChange={v => set({ ended_at: v ? new Date().toLocaleDateString('sv-SE') : '' })} />
            {f.ended_at
              ? <input type="date" aria-label="종영일" className={`${inputClass} w-auto`} value={f.ended_at} onChange={e => set({ ended_at: e.target.value })} />
              : <span className="text-xs text-gray-400">방송 중</span>}
          </div>
        </div>
        <div className="md:col-span-2 flex items-center gap-6">
          <Toggle label="추천 (Featured)" checked={f.is_featured} onChange={v => set({ is_featured: v })} />
          <Toggle label="공개 (Active)" checked={f.is_active} onChange={v => set({ is_active: v })} />
        </div>
        <div className="md:col-span-2 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>취소</button>
          <button type="submit" disabled={saving} className={btnPrimary}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}저장
          </button>
        </div>
      </form>
    </Modal>
  );
};

// ---------- Episodes ----------
const EpisodeForm = ({ programId, programTitle, episode, nextNo, onClose, onSaved }: {
  programId: string; programTitle: string; episode: Episode | null; nextNo: number; onClose: () => void; onSaved: () => void;
}) => {
  const [f, setF] = useState({
    episode_no: episode?.episode_no ?? nextNo, title_ko: episode?.title_ko ?? '', title_en: episode?.title_en ?? '',
    description_ko: episode?.description_ko ?? '', description_en: episode?.description_en ?? '',
    aired_at: episode ? (episode.aired_at ?? '') : today(), is_active: episode?.is_active ?? true,
    content_ko: episode?.content_ko ?? '', content_en: episode?.content_en ?? '',
  });
  const [thumb, setThumb] = useState<string | null>(episode?.thumbnail_url ?? null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [audio, setAudio] = useState<string | null>(episode?.audio_url ?? null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [scriptLang, setScriptLang] = useState<'ko' | 'en'>('ko');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<typeof f>) => setF(prev => ({ ...prev, ...p }));
  // New episode: fill the number / title from the file name unless they were already typed.
  const pickAudio = (file: File) => {
    setAudioFile(file);
    if (episode) return;
    const g = parseEpisodeName(file.name, programTitle);
    setF(prev => ({
      ...prev,
      ...(g.no && prev.episode_no === nextNo ? { episode_no: g.no } : {}),
      ...(prev.title_ko.trim() ? {} : { title_ko: g.title }),
    }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title_ko.trim()) return alert('한국어 제목을 입력하세요.');
    if (!Number.isInteger(f.episode_no) || f.episode_no < 0) return alert('회차 번호를 확인하세요.');
    setSaving(true);
    const fresh: string[] = []; // uploaded in this attempt; removed again if the save fails
    try {
      const thumbUrl = await uploadImage(thumbFile, thumb, 1280);
      if (thumbFile) fresh.push(thumbUrl!);
      let audioUrl = audio;
      if (audioFile) {
        const file = await fitAudioForUpload(audioFile, r => setStatus(`오디오 압축 중 ${Math.round(r * 100)}%`));
        setStatus('오디오 업로드 중…');
        audioUrl = await uploadFile('audio/posts/', file, file.name.split('.').pop() || 'mp3', file.name);
        fresh.push(audioUrl);
      }
      setStatus('');
      const payload = {
        episode_no: f.episode_no, title_ko: f.title_ko.trim(), title_en: f.title_en.trim(),
        description_ko: f.description_ko, description_en: f.description_en,
        content_ko: f.content_ko, content_en: f.content_en, audio_url: audioUrl,
        aired_at: f.aired_at || null, is_active: f.is_active, thumbnail_url: thumbUrl,
      };
      const { error } = episode
        ? await supabase.from('program_episodes').update(payload).eq('id', episode.id)
        : await supabase.from('program_episodes').insert({ ...payload, program_id: programId });
      if (error) throw error;
      if (episode && episode.thumbnail_url !== thumbUrl) dropFile(episode.thumbnail_url);
      // ponytail: old audio kept, the source board post (nkhb_posts.audio_url) may still use it
      onSaved();
    } catch (err) {
      setStatus('');
      fresh.forEach(dropFile);
      alert('저장 실패: ' + errMsg(err as Error));
      setSaving(false);
    }
  };

  return (
    <Modal title={episode ? '회차 수정' : '새 회차'} onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>회차 번호</label>
          <input type="number" min={0} className={inputClass} value={f.episode_no} onChange={e => set({ episode_no: parseInt(e.target.value, 10) })} />
        </div>
        <div>
          <label className={labelClass}>방송일</label>
          <input type="date" className={inputClass} value={f.aired_at} onChange={e => set({ aired_at: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>제목 (한국어)</label>
          <input className={inputClass} value={f.title_ko} onChange={e => set({ title_ko: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>제목 (English)<TranslateBtn from={f.title_ko} onDone={t => set({ title_en: t })} /></label>
          <input className={inputClass} value={f.title_en} onChange={e => set({ title_en: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>설명 (한국어)</label>
          <textarea rows={4} className={inputClass} value={f.description_ko} onChange={e => set({ description_ko: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>설명 (English)<TranslateBtn from={f.description_ko} onDone={t => set({ description_en: t })} /></label>
          <textarea rows={4} className={inputClass} value={f.description_en} onChange={e => set({ description_en: e.target.value })} />
        </div>
        <div className="md:col-span-2">
          <label className={labelClass}>오디오 (한/영 공통)</label>
          <div className="flex items-center gap-3 flex-wrap">
            <label className={`${btnGhost} cursor-pointer`}>
              파일 선택
              <input type="file" accept="audio/*" className="hidden" onChange={e => { const x = e.target.files?.[0]; if (x) pickAudio(x); e.target.value = ''; }} />
            </label>
            <span className="text-xs text-gray-500 truncate max-w-[16rem]">
              {audioFile ? audioFile.name : audio ? <FileName url={audio} /> : '없음 · 파일을 끌어놓아도 됩니다 (50MB 초과 시 자동 압축)'}
            </span>
            {(audioFile || audio) && <button type="button" onClick={() => { setAudio(null); setAudioFile(null); }} className="text-xs text-red-500">제거</button>}
          </div>
          {audio && !audioFile && <audio controls preload="none" src={audio} className="mt-2 w-full" />}
        </div>
        <div className="md:col-span-2">
          <div className="flex items-center gap-1 mb-1">
            <span className={`${labelClass} mb-0 mr-2`}>원고</span>
            {(['ko', 'en'] as const).map(l => (
              <button key={l} type="button" onClick={() => setScriptLang(l)}
                className={`text-xs px-3 py-1 rounded-full ${scriptLang === l ? 'bg-gray-900 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600'}`}>
                {l === 'ko' ? '한국어' : 'English'}
              </button>
            ))}
            {scriptLang === 'en' && <TranslateBtn from={f.content_ko} onDone={t => set({ content_en: t })} />}
          </div>
          <div className="border dark:border-gray-700 rounded-lg overflow-hidden">
            {/* key remounts the editor so it loads the other language's content */}
            <TiptapEditor key={scriptLang} content={scriptLang === 'ko' ? f.content_ko : f.content_en}
              onChange={html => set(scriptLang === 'ko' ? { content_ko: html } : { content_en: html })} />
          </div>
          <p className="text-[11px] text-gray-400 mt-1">영문 원고가 비어 있으면 영문 페이지에 한국어 원고가 보입니다.</p>
        </div>
        <ImagePicker label="썸네일 (선택)" url={thumb} file={thumbFile} onPick={setThumbFile} onClear={() => { setThumb(null); setThumbFile(null); }} />
        <div className="flex items-end"><Toggle label="공개 (Active)" checked={f.is_active} onChange={v => set({ is_active: v })} /></div>
        <div className="md:col-span-2 flex justify-end items-center gap-2">
          {status && <span className="text-xs text-gray-500 mr-auto">{status}</span>}
          <button type="button" onClick={onClose} className={btnGhost}>취소</button>
          <button type="submit" disabled={saving} className={btnPrimary}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}저장
          </button>
        </div>
      </form>
    </Modal>
  );
};

// ---------- Bulk upload: one episode per audio file ----------
type BulkRow = { key: string; file: File; episode_no: number; title_ko: string; aired_at: string; state: 'ready' | 'busy' | 'error'; error?: string };

const BulkEpisodeUpload = ({ program, taken, onDone }: { program: Program; taken: number[]; onDone: () => void }) => {
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [running, setRunning] = useState(false);
  const patch = (key: string, p: Partial<BulkRow>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)));

  const add = (files: File[]) => setRows(prev => {
    const used = new Set([...taken, ...prev.map(r => r.episode_no)]);
    let next = Math.max(0, ...used) + 1;
    const added = files
      .sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))
      .map(file => {
        const g = parseEpisodeName(file.name, program.title_ko);
        let no = g.no && !used.has(g.no) ? g.no : 0;
        if (!no) { while (used.has(next)) next++; no = next; }
        used.add(no);
        return { key: crypto.randomUUID(), file, episode_no: no, title_ko: g.title, aired_at: today(), state: 'ready' as const };
      });
    return [...prev, ...added];
  });

  // Sequential: each file is compressed (if > 50MB) and uploaded, then its episode row is inserted.
  const run = async () => {
    setRunning(true);
    let ok = 0;
    for (const r of rows) {
      if (r.state === 'busy') continue;
      if (!r.title_ko.trim() || !Number.isInteger(r.episode_no) || r.episode_no < 0) { patch(r.key, { state: 'error', error: '번호·제목 확인' }); continue; }
      patch(r.key, { state: 'busy', error: undefined });
      let url: string | null = null;
      try {
        const file = await fitAudioForUpload(r.file);
        url = await uploadFile('audio/posts/', file, file.name.split('.').pop() || 'mp3', r.file.name);
        const { error } = await supabase.from('program_episodes').insert({
          program_id: program.id, episode_no: r.episode_no, title_ko: r.title_ko.trim(),
          aired_at: r.aired_at || null, audio_url: url, is_active: true,
        });
        if (error) throw error;
        setRows(rs => rs.filter(x => x.key !== r.key));
        ok++;
      } catch (err) {
        dropFile(url);
        patch(r.key, { state: 'error', error: errMsg(err as Error) });
      }
    }
    setRunning(false);
    if (ok) onDone();
  };

  return (
    <div className={`${cardClass} p-4 space-y-3`}>
      <label className="block border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-5 text-center cursor-pointer hover:border-blue-300 transition-colors">
        <input type="file" accept="audio/*" multiple className="hidden" disabled={running}
          onChange={e => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <p className="text-sm font-semibold">여러 회차 한꺼번에 올리기</p>
        <p className="text-xs text-gray-500 mt-1">오디오 파일들을 끌어놓거나 클릭해서 선택하세요. 파일명에서 회차 번호·제목을 읽어 옵니다 (예: 15편 축복하노라.mp3).</p>
      </label>

      {rows.length > 0 && (
        <>
          <div className="divide-y dark:divide-gray-700">
            {rows.map(r => (
              <div key={r.key} className="py-2 grid grid-cols-[4.5rem_1fr_9.5rem_auto] gap-2 items-center">
                <input type="number" min={0} aria-label="회차 번호" className={inputClass} value={r.episode_no} disabled={r.state === 'busy'}
                  onChange={e => patch(r.key, { episode_no: parseInt(e.target.value, 10), state: 'ready' })} />
                <div className="min-w-0">
                  <input aria-label="제목" className={inputClass} value={r.title_ko} disabled={r.state === 'busy'}
                    onChange={e => patch(r.key, { title_ko: e.target.value, state: 'ready' })} />
                  <p className="text-[11px] text-gray-400 truncate mt-0.5" title={r.file.name}>
                    {r.file.name} · {(r.file.size / 1048576).toFixed(1)}MB
                    {r.state === 'error' && <span className="text-red-500"> · {r.error}</span>}
                  </p>
                </div>
                <input type="date" aria-label="방송일" className={inputClass} value={r.aired_at} disabled={r.state === 'busy'}
                  onChange={e => patch(r.key, { aired_at: e.target.value })} />
                {r.state === 'busy'
                  ? <Loader2 className="w-4 h-4 animate-spin text-gray-400 m-2" />
                  : <button type="button" onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))} aria-label="목록에서 빼기" className="p-2 text-gray-400 hover:text-red-600" disabled={running}><X className="w-4 h-4" /></button>}
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} disabled={running} onClick={() => setRows([])}>모두 취소</button>
            <button type="button" className={btnPrimary} disabled={running} onClick={run}>
              {running && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}{rows.length}개 회차 올리기
            </button>
          </div>
        </>
      )}
    </div>
  );
};

const EpisodeManager = ({ program, onBack, onChanged }: { program: Program; onBack: () => void; onChanged: () => void }) => {
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Episode | 'new' | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('program_episodes').select('*').eq('program_id', program.id).order('episode_no', { ascending: false });
    if (error) console.error('Error fetching episodes:', error);
    setEpisodes(data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [program.id]);

  const remove = async (ep: Episode) => {
    if (!confirm(`${ep.episode_no}회 "${ep.title_ko}"을(를) 삭제하시겠습니까?`)) return;
    const { error } = await supabase.from('program_episodes').delete().eq('id', ep.id);
    if (error) return alert('삭제 실패: ' + error.message);
    dropFile(ep.thumbnail_url);
    load(); onChanged();
  };

  const toggleActive = async (ep: Episode) => {
    const { error } = await supabase.from('program_episodes').update({ is_active: !ep.is_active }).eq('id', ep.id);
    if (error) return alert('변경 실패: ' + error.message);
    setEpisodes(list => list.map(x => (x.id === ep.id ? { ...x, is_active: !x.is_active } : x)));
  };

  const nextNo = episodes.reduce((m, e) => Math.max(m, e.episode_no), 0) + 1;

  return (
    <div className="max-w-6xl mx-auto space-y-6 font-pretendard pb-20">
      <button onClick={onBack} className="flex items-center text-sm text-gray-500 hover:text-gray-900 dark:hover:text-white">
        <ArrowLeft className="w-4 h-4 mr-1" /> 프로그램 목록
      </button>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">{program.title_ko} — 회차 관리</h2>
          <p className="text-sm text-gray-500 mt-1">총 {episodes.length}개 회차</p>
        </div>
        <button onClick={() => setEditing('new')} className={btnPrimary}><Plus className="w-4 h-4 mr-1" /> 회차 추가</button>
      </div>

      <BulkEpisodeUpload program={program} taken={episodes.map(e => e.episode_no)} onDone={() => { load(); onChanged(); }} />

      <div className={`${cardClass} divide-y dark:divide-gray-700`}>
        {loading ? (
          <div className="p-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
        ) : episodes.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">등록된 회차가 없습니다.</p>
        ) : episodes.map(ep => (
          <div key={ep.id} className="p-4 flex items-center gap-4">
            <div className="w-10 text-center font-bold text-gray-400">{ep.episode_no}</div>
            <div className="w-24 aspect-video rounded bg-gray-100 dark:bg-gray-900 overflow-hidden shrink-0">
              {ep.thumbnail_url && <img src={ep.thumbnail_url} alt="" className="w-full h-full object-cover" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">{ep.title_ko}</p>
              <p className="text-xs text-gray-500 truncate">{ep.aired_at || '방송일 없음'} · {ep.title_en}</p>
              {ep.audio_url && <div className="text-xs text-gray-400 min-w-0"><FileName url={ep.audio_url} prefix="🎵" /></div>}
            </div>
            <div className="hidden sm:flex items-center gap-3 text-xs text-gray-500">
              <span className="flex items-center"><Eye className="w-3.5 h-3.5 mr-1" />{ep.view_count}</span>
              <span className="flex items-center"><Heart className="w-3.5 h-3.5 mr-1" />{ep.like_count}</span>
              <span className="flex items-center" title="재생 수 (IP당 하루 1회)"><Headphones className="w-3.5 h-3.5 mr-1" />{ep.play_count ?? 0}</span>
            </div>
            <button onClick={() => toggleActive(ep)} className={`text-xs px-2 py-1 rounded-full font-bold ${ep.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-500'}`}>
              {ep.is_active ? '공개' : '비공개'}
            </button>
            <button onClick={() => setEditing(ep)} aria-label="수정" className="p-2 text-gray-500 hover:text-blue-600"><Pencil className="w-4 h-4" /></button>
            <button onClick={() => remove(ep)} aria-label="삭제" className="p-2 text-gray-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </div>

      {editing && (
        <EpisodeForm
          programId={program.id}
          programTitle={program.title_ko}
          episode={editing === 'new' ? null : editing}
          nextNo={nextNo}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); onChanged(); }}
        />
      )}
    </div>
  );
};

// ---------- Program list ----------
const SortableRow = ({ p, onEdit, onDelete, onToggle, onEpisodes }: {
  p: ProgramRow; onEdit: () => void; onDelete: () => void; onToggle: (k: 'is_active' | 'is_featured') => void; onEpisodes: () => void;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 50 : 0 }}
      className={`bg-white dark:bg-gray-800 p-3 rounded-xl border ${isDragging ? 'border-blue-500 shadow-xl opacity-90' : 'border-gray-200 dark:border-gray-700 shadow-sm'} flex items-center gap-3`}
    >
      <div {...attributes} {...listeners} className="p-1.5 cursor-grab active:cursor-grabbing text-gray-400 touch-none"><GripVertical className="w-4 h-4" /></div>
      <div className="w-24 aspect-video rounded bg-gray-100 dark:bg-gray-900 overflow-hidden shrink-0">
        {p.thumbnail_url && <img src={p.thumbnail_url} alt="" className="w-full h-full object-cover" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-semibold truncate">
          {p.title_ko}
          {p.ended_at && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 align-middle">종영 {p.ended_at.slice(0, 7)}</span>}
        </p>
        <p className="text-xs text-gray-500 truncate">{[p.category, p.host].filter(Boolean).join(' · ') || '—'} · /{p.slug}</p>
      </div>
      <div className="hidden md:flex items-center gap-3 text-xs text-gray-500">
        <span className="flex items-center"><Eye className="w-3.5 h-3.5 mr-1" />{p.view_count}</span>
        <span className="flex items-center"><Heart className="w-3.5 h-3.5 mr-1" />{p.like_count}</span>
      </div>
      <button onClick={onEpisodes} className="text-xs px-3 py-1.5 rounded-lg border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 whitespace-nowrap">
        회차 {p.episode_count}
      </button>
      <button onClick={() => onToggle('is_featured')} aria-label="추천 토글" className={`p-1.5 ${p.is_featured ? 'text-yellow-500' : 'text-gray-300'}`}>
        <Star className="w-4 h-4" fill={p.is_featured ? 'currentColor' : 'none'} />
      </button>
      <button onClick={() => onToggle('is_active')} className={`text-xs px-2 py-1 rounded-full font-bold ${p.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-500'}`}>
        {p.is_active ? '공개' : '비공개'}
      </button>
      <button onClick={onEdit} aria-label="수정" className="p-2 text-gray-500 hover:text-blue-600"><Pencil className="w-4 h-4" /></button>
      <button onClick={onDelete} aria-label="삭제" className="p-2 text-gray-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
    </div>
  );
};

const Programs = () => {
  const [programs, setPrograms] = useState<ProgramRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Program | 'new' | null>(null);
  const [managing, setManaging] = useState<Program | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const load = async () => {
    const { data, error } = await supabase
      .from('programs')
      .select('*, program_episodes(count)')
      .order('order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Error fetching programs:', error);
      alert('프로그램 불러오기 실패: ' + error.message);
    }
    setPrograms((data || []).map((r: Program & { program_episodes?: { count: number }[] }) => {
      const { program_episodes, ...rest } = r;
      return { ...rest, episode_count: program_episodes?.[0]?.count ?? 0 };
    }));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const categories = useMemo(() => [...new Set(programs.map(p => p.category).filter(Boolean))], [programs]);

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = programs.findIndex(p => p.id === active.id);
    const to = programs.findIndex(p => p.id === over.id);
    const next = arrayMove(programs, from, to).map((p, i) => ({ ...p, order: i }));
    setPrograms(next);
    // Only rows whose order changed need a write.
    const changed = next.filter((p, i) => programs.find(o => o.id === p.id)?.order !== i);
    const results = await Promise.all(changed.map(p => supabase.from('programs').update({ order: p.order }).eq('id', p.id)));
    if (results.some(r => r.error)) { alert('순서 저장 실패'); load(); }
  };

  const toggle = async (p: ProgramRow, key: 'is_active' | 'is_featured') => {
    const { error } = await supabase.from('programs').update({ [key]: !p[key] }).eq('id', p.id);
    if (error) return alert('변경 실패: ' + error.message);
    setPrograms(list => list.map(x => (x.id === p.id ? { ...x, [key]: !x[key] } : x)));
  };

  const remove = async (p: ProgramRow) => {
    if (!confirm(`"${p.title_ko}" 프로그램을 삭제하시겠습니까?\n등록된 회차 ${p.episode_count}개도 모두 함께 삭제됩니다.`)) return;
    const { data: eps } = await supabase.from('program_episodes').select('thumbnail_url').eq('program_id', p.id);
    const { error } = await supabase.from('programs').delete().eq('id', p.id);
    if (error) return alert('삭제 실패: ' + error.message);
    [p.thumbnail_url, p.thumbnail_url_en, p.banner_url, ...(eps || []).map(e => e.thumbnail_url)].forEach(dropFile);
    load();
  };

  if (managing) {
    return <EpisodeManager program={managing} onBack={() => setManaging(null)} onChanged={load} />;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 font-pretendard pb-20">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">프로그램 (Programs)</h2>
          <p className="text-sm text-gray-500 mt-1">프로그램과 회차를 관리합니다. 드래그하여 노출 순서를 변경하세요.</p>
        </div>
        <button onClick={() => setEditing('new')} className={btnPrimary}><Plus className="w-4 h-4 mr-1" /> 프로그램 추가</button>
      </div>

      {loading ? (
        <div className="p-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
      ) : programs.length === 0 ? (
        <div className={`${cardClass} p-10 text-center text-sm text-gray-500`}>등록된 프로그램이 없습니다.</div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={programs.map(p => p.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
              {programs.map(p => (
                <SortableRow
                  key={p.id}
                  p={p}
                  onEdit={() => setEditing(p)}
                  onDelete={() => remove(p)}
                  onToggle={k => toggle(p, k)}
                  onEpisodes={() => setManaging(p)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {editing && (
        <ProgramForm
          program={editing === 'new' ? null : editing}
          categories={categories}
          nextOrder={programs.length}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
};

export default Programs;
