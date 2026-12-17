// Admin view of the semantic answer cache: what is stored for a lesson, and a
// way to delete an answer that should never be served again.
//
// Deleting is a soft delete: the row stays for the record, the lookup stops
// seeing it, and a later identical question regenerates and overwrites it.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  forgetAnswer,
  listAnswers,
  peekAdmin,
  SIMILARITY_THRESHOLD,
} from './_semcache.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let admin;
  try {
    admin = await peekAdmin(req);
  } catch {
    return res.status(503).json({ error: 'الخدمة غير متاحة مؤقتًا. حاول بعد شوية.' });
  }

  if (!admin) {
    return res.status(403).json({ error: 'الصفحة دي للإدارة بس.' });
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : 'list';
  const lessonId = typeof body.lessonId === 'string' ? body.lessonId.trim() : '';

  if (action === 'list') {
    if (!lessonId) {
      return res.status(400).json({ error: 'معرّف الدرس مطلوب.' });
    }

    const rows = await listAnswers(lessonId);
    return res.status(200).json({
      lessonId,
      threshold: SIMILARITY_THRESHOLD,
      count: rows.length,
      answers: rows,
    });
  }

  if (action === 'forget') {
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return res.status(400).json({ error: 'معرّف الإجابة مطلوب.' });
    }

    const done = await forgetAnswer(id);
    if (!done) {
      return res.status(500).json({ error: 'مش قادر أمسح الإجابة. حاول تاني.' });
    }

    return res.status(200).json({ forgotten: id, by: admin.email });
  }

  return res.status(400).json({ error: 'إجراء غير معروف.' });
}
