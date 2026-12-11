import { humanError } from '@/lib/errors';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Loader2, LockKeyhole, Building2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export interface SchoolIdentity {
  id: string;
  name: string;
  name_en: string;
  slug: string;
}

// The school admin's door. The school row is created by the platform owner with
// the school's email; the first sign-in with that email claims it, server-side.
interface SchoolLoginProps {
  onSuccess: (school: SchoolIdentity) => void;
  onBack: () => void;
}

export function SchoolLogin({ onSuccess, onBack }: SchoolLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');

  async function linkAccount(token: string): Promise<SchoolIdentity> {
    const response = await fetch('/api/school-link', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || 'مش قادر أفتح صفحة المدرسة.');
    return payload.school as SchoolIdentity;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');

    try {
      if (mode === 'signup') {
        const check = await fetch('/api/school-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check', email: email.trim() }),
        });
        const checkPayload = await check.json().catch(() => null);
        if (!check.ok || !checkPayload?.registered) {
          setError('الإيميل ده مش مسجل عند الإدارة. كلّم الشركة تتأكد من الإيميل اللي سجّلته للمدرسة.');
          return;
        }

        const { data, error: signUpError } = await supabase.auth.signUp({ email: email.trim(), password });
        if (signUpError) throw signUpError;

        const signUpToken = data.session?.access_token;
        if (!signUpToken) {
          setNotice('بعتنالك رسالة تفعيل على الإيميل. فعّل الحساب وبعدين ادخل من تاب «دخول».');
          return;
        }
        onSuccess(await linkAccount(signUpToken));
        return;
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;

      const token = data.session?.access_token;
      if (!token) throw new Error('مفيش جلسة صالحة، جرّب تاني.');

      try {
        onSuccess(await linkAccount(token));
      } catch (linkError) {
        await supabase.auth.signOut();
        throw linkError;
      }
    } catch (loginError) {
      const raw = loginError instanceof Error ? loginError.message : '';
      if (raw) console.warn('[auth]', raw);
      const arabic =
        /email not confirmed/i.test(raw) ? 'الإيميل لسه مش متفعل. فعّله من الرسالة اللي جتلك وبعدين ادخل.'
        : /invalid login credentials/i.test(raw) ? 'الإيميل أو كلمة المرور غلط. لو أول مرة تدخل، جرّب تاب «أول مرة — إنشاء كلمة المرور».'
        : /password should be at least/i.test(raw) ? 'كلمة المرور قصيرة، ٦ حروف على الأقل.'
        : /user already registered/i.test(raw) ? 'الإيميل ده له حساب بالفعل. ادخل من تاب «دخول».'
        : /rate limit|too many requests/i.test(raw) ? 'محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.'
        : '';
      setError(arabic || humanError(loginError, 'تعذّر تسجيل الدخول.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main dir="rtl" className="flex min-h-screen items-center justify-center bg-[#090909] px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-2xl border border-[#292929] bg-[#141414] p-7 shadow-2xl">
        <button type="button" onClick={onBack} className="mb-7 inline-flex items-center gap-2 text-sm text-neutral-400 transition hover:text-white">
          <ArrowLeft size={16} />
          العودة للموقع
        </button>

        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-blue-500/20 bg-blue-500/10 text-blue-300">
          <Building2 size={27} />
        </div>

        <h1 className="text-2xl font-bold">دخول إدارة المدرسة</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-400">
          ادخل بإيميل المدرسة اللي الشركة سجّلته. أول دخول بيربط حسابك بمدرستك وبيوريك بياناتها بس.
        </p>

        <div className="mt-6 flex gap-2 rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] p-1">
          <button type="button" onClick={() => { setMode('signin'); setError(''); setNotice(''); }} className={`flex-1 rounded-lg px-3 py-2 text-sm transition ${mode === 'signin' ? 'bg-white text-black font-semibold' : 'text-neutral-400 hover:text-white'}`}>دخول</button>
          <button type="button" onClick={() => { setMode('signup'); setError(''); setNotice(''); }} className={`flex-1 rounded-lg px-3 py-2 text-sm transition ${mode === 'signup' ? 'bg-white text-black font-semibold' : 'text-neutral-400 hover:text-white'}`}>أول مرة — إنشاء كلمة المرور</button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block space-y-2">
            <span className="text-sm text-neutral-300">البريد الإلكتروني</span>
            <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="w-full rounded-xl border border-[#333] bg-[#0b0b0b] px-4 py-3 text-left text-sm outline-none transition focus:border-blue-500" placeholder="school@school.com" />
          </label>

          <label className="block space-y-2">
            <span className="text-sm text-neutral-300">كلمة المرور</span>
            <div className="relative">
              <LockKeyhole size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-[#333] bg-[#0b0b0b] px-4 py-3 text-left text-sm outline-none transition focus:border-blue-500" placeholder="••••••••" />
            </div>
          </label>

          {notice && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</p>}
          {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

          <button type="submit" disabled={loading} className="btn-primary w-full justify-center disabled:opacity-60">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Building2 size={16} />}
            {loading ? 'لحظة...' : mode === 'signup' ? 'أنشئ الحساب' : 'دخول'}
          </button>
        </form>

        <p className="mt-6 text-xs leading-6 text-neutral-500">
          لسه مفيش حساب لمدرستك؟ الشركة هي اللي بتضيف المدرسة بإيميلها.
        </p>
      </section>
    </main>
  );
}
