import { useEffect, useState } from 'react';
import { MessageSquare, Search, Eye } from 'lucide-react';
import { Card, Badge, Avatar, EmptyState, StatCard } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { fetchStudents } from '@/lib/db';
import type { StudentRow } from '@/lib/db';
import type { TutorConversationRow, TutorMessageRow } from '@/lib/tutorConversations';
import type { AdminPageProps } from './types';

export function AdminStudentChats(_props: AdminPageProps) {
  const [search, setSearch] = useState('');
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [convs, setConvs] = useState<TutorConversationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<TutorConversationRow | null>(null);
  const [messages, setMessages] = useState<TutorMessageRow[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchStudents(),
      supabase.from('tutor_conversations').select('*').order('last_message_at', { ascending: false }).limit(200),
    ])
      .then(([st, res]) => {
        if (!alive) return;
        setStudents(st);
        setConvs((res.data as TutorConversationRow[]) || []);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const studentOf = (id: string) => students.find((s) => s.id === id);

  const open = async (c: TutorConversationRow) => {
    setSelected(c);
    setMessages([]);
    const { data } = await supabase.from('tutor_messages').select('*').eq('conversation_id', c.id).order('created_at', { ascending: true });
    setMessages((data as TutorMessageRow[]) || []);
  };

  if (selected) {
    const st = studentOf(selected.student_id);
    return (
      <div className="space-y-6">
        <Card>
          <div className="flex items-center gap-4">
            <Avatar initials={st?.avatar ?? 'ST'} size="lg" />
            <div>
              <h2 className="text-xl font-bold text-white">{st?.name ?? 'طالب'}</h2>
              <p className="text-sm text-neutral-400 mt-1">{selected.subject}{selected.last_lesson_title ? ` — ${selected.last_lesson_title}` : ''}</p>
              <Badge variant="info" className="text-[10px] mt-2">{messages.length} رسالة</Badge>
            </div>
            <button onClick={() => setSelected(null)} className="btn-secondary text-xs mr-auto">رجوع للقائمة</button>
          </div>
        </Card>
        <Card>
          <h3 className="mb-4 font-bold text-white">سجل المحادثة</h3>
          {messages.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-500">لا توجد رسائل.</p>
          ) : (
            <div className="space-y-4 max-h-[60vh] overflow-y-auto p-2">
              {messages.map((m) => {
                const isAI = m.role === 'assistant';
                return (
                  <div key={m.id} className={`flex gap-2 ${isAI ? 'justify-start' : 'justify-end'}`}>
                    <div className="max-w-[75%] space-y-1">
                      <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${isAI ? 'bg-[#1c1c1c] text-neutral-100' : 'bg-white text-black'}`}>
                        {m.content}
                      </div>
                      <span className="block text-[10px] text-neutral-600">{new Date(m.created_at).toLocaleString('ar-EG')}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    );
  }

  const filtered = convs.filter((c) => (studentOf(c.student_id)?.name || '').includes(search) || c.subject.includes(search));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-black">
          <MessageSquare size={22} />
        </div>
        <div>
          <h2 className="text-xl font-bold text-white">محادثات الطلاب</h2>
          <p className="text-sm text-neutral-400">محادثات الطلاب الفعلية مع المدرس الذكي</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="إجمالي المحادثات" value={loading ? '...' : convs.length} icon={<MessageSquare size={20} />} />
        <StatCard label="طلاب لديهم محادثات" value={loading ? '...' : new Set(convs.map((c) => c.student_id)).size} icon={<MessageSquare size={20} />} />
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-[#2a2a2a] bg-[#141414] px-4 py-3">
        <Search size={18} className="text-neutral-500" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث باسم الطالب أو المادة..."
          className="flex-1 bg-transparent text-sm text-white placeholder:text-neutral-600 focus:outline-none"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {filtered.map((c) => {
          const st = studentOf(c.student_id);
          return (
            <Card key={c.id} hover onClick={() => open(c)}>
              <div className="flex items-center gap-3">
                <Avatar initials={st?.avatar ?? 'ST'} size="md" />
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">{st?.name ?? 'طالب'}</h3>
                  <p className="text-xs text-neutral-500 truncate">{c.subject}{c.last_topic ? ` — ${c.last_topic}` : ''}</p>
                </div>
                <span className="flex items-center gap-1 text-xs text-white"><Eye size={12} /> عرض</span>
              </div>
              <p className="mt-3 text-[10px] text-neutral-500">{new Date(c.last_message_at).toLocaleString('ar-EG')}</p>
            </Card>
          );
        })}
      </div>
      {!loading && filtered.length === 0 && (
        <EmptyState icon={<Search size={28} />} title="لا توجد محادثات" description="ستظهر هنا محادثات الطلاب عندما يبدؤون الحديث مع المدرس الذكي." />
      )}
    </div>
  );
}
