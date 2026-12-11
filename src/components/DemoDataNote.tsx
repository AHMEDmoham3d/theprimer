// The teacher, school and parent dashboards still read from the sample data in
// src/data/mockData. Until they are wired to real rows, the screen has to say
// so: a parent looking at invented progress is worse than an empty screen.
export function DemoDataNote({ className = '' }: { className?: string }) {
  return (
    <div
      className={`rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] font-semibold text-amber-300 ${className}`}
      role="note"
    >
      بيانات تجريبية للعرض — مش بيانات طلاب حقيقيين.
    </div>
  );
}
