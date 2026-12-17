import { humanError } from '@/lib/errors';
import { useState } from 'react';
import { Users } from 'lucide-react';
import { Card } from '@/components/ui';
import { studentAccountRequest } from '@/lib/studentAuth';

export function ParentCodeCard() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function generate() {
    setBusy(true);
    setError('');
    try {
      const result = await studentAccountRequest('parent_code');
      setCode(String(result?.code ?? ''));
    } catch (e) {
      setError(humanError(e, 'تعذّر إنشاء الكود.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Users size={20} className="text-neutral-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-white">كود ولي الأمر</h3>
            <p className="text-xs text-neutral-500">اعمل كود وادّيه لولي أمرك عشان يتابع تقدمك. الكود يشتغل مرة واحدة لمدة 24 ساعة.</p>
          </div>
        </div>
        <button disabled={busy} onClick={() => void generate()} className="btn-primary text-xs shrink-0">
          {busy ? 'جارٍ الإنشاء...' : code ? 'كود جديد' : 'إنشاء الكود'}
        </button>
      </div>
      {code && (
        <p className="mt-4 rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-center text-2xl font-bold tracking-[0.4em] text-white" dir="ltr">{code}</p>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
