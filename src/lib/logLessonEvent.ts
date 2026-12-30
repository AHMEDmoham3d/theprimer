// Recording a stop or a replay.
//
// The student must never wait on this: where they stopped is worth keeping, but
// a lost record must not hold up the lesson in front of them. So it stays
// fire-and-forget — and never silent. A stop that fails to reach the table is a
// bug we have to be able to see, in the console and in the server log, instead
// of a lesson that looks fine while recording nothing.

export type LessonEvent = {
  action: 'pause' | 'replay';
  part: number;
  segment: number;
  elapsedMs: number;
  lessonId?: string;
  entry?: string;
  studentId?: string;
};

export function logLessonEvent(event: LessonEvent): void {
  void fetch('/api/board-lesson', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      action: event.action,
      lesson_id: event.lessonId || undefined,
      entry: event.entry || undefined,
      part: event.part,
      segment: event.segment,
      position_ms: Math.round(event.elapsedMs),
      student_id: event.studentId || undefined,
    }),
  })
    .then(async response => {
      const payload = (await response.json().catch(() => null)) as { logged?: boolean; error?: string } | null;
      if (!response.ok || payload?.logged === false) {
        console.warn(`lesson ${event.action} not recorded`, response.status, payload?.error || '');
      }
    })
    .catch(error => {
      console.warn(`lesson ${event.action} not recorded`, String(error));
    });
}
