import React from 'react';
import ReactDOM from 'react-dom/client';

import '@/index.css';

// Local-only preview of the billing page. Not part of the app.
//
// The rows below are the app's real recorded calls (api_usage_logs, December
// 2026, pulled from the project database) and the real audio-cache facts, served
// to the page through a stubbed fetch so the page's own loading, arithmetic,
// grouping, CSV and print paths all run exactly as they do in production.
const LOG_LINES = `12-06 17:37|احمد|arabic|tutor_chat|5369|0.00124995
12-06 17:12|شششش|arabic|tutor_chat|6967|0.00249525
12-06 16:37|test|arabic|tutor_chat|5562|0.00112650
12-06 16:33|test|arabic|tutor_chat|5277|0.00092475
12-06 16:32|test|arabic|tutor_chat|5413|0.00104535
12-06 16:31|test|arabic|tutor_chat|5982|0.00146670
12-06 16:28|test|arabic|tutor_chat|6632|0.00195360
12-06 16:27|test|arabic|tutor_chat|6603|0.00198705
12-06 16:10|test|arabic|tutor_chat|5405|0.00127095
12-06 16:09|test|arabic|tutor_chat|5157|0.00107355
12-06 16:01|test|arabic|tutor_chat|6132|0.00187500
12-06 16:00|test|arabic|tutor_chat|5709|0.00157155
12-06 15:50|ahhhh|arabic|tutor_chat|4574|0.00082230
12-06 15:50|ahhhh|arabic|tutor_chat|4512|0.00077580
12-06 15:46|ahhhh|arabic|tutor_chat|4498|0.00076830
12-06 15:45|ahhhh|arabic|tutor_chat|4482|0.00084270
12-06 15:45|ahhhh|arabic|tutor_chat|4583|0.00091845
12-06 15:44|ahhhh|arabic|tutor_chat|4901|0.00113055
12-06 15:43|احمد|arabic|tutor_chat|5940|0.00199140
12-06 15:32|test|arabic|tutor_chat|5391|0.00135405
12-06 15:31|احمد|arabic|tutor_chat|5982|0.00194190
12-06 15:26|test|arabic|tutor_chat|5697|0.00162495
12-06 15:15|test|arabic|tutor_chat|5337|0.00139095
12-06 14:56|احمد|arabic|tutor_chat|5259|0.00152085
12-06 14:49|test|arabic|tutor_chat|5400|0.00159900
12-06 14:39|test|arabic|tutor_chat|5669|0.00182835
12-06 12:07|Ahmed|arabic|tutor_chat|4906|0.00125610
12-06 11:40|test|arabic|tutor_chat|5943|0.00172245
12-06 03:59|test|arabic|tutor_chat|5654|0.00148410
12-06 03:56|test|arabic|tutor_chat|5327|0.00125205
12-06 03:52|test|arabic|tutor_chat|5692|0.00159120
12-06 03:49|test|arabic|tutor_chat|5558|0.00146550
12-06 03:42|test|arabic|tutor_chat|5984|0.00162540
12-06 03:37|test|arabic|tutor_chat|6506|0.00206610
12-06 03:33|test|arabic|tutor_chat|6074|0.00178170
12-06 03:30|test|arabic|tutor_chat|6726|0.00238950
12-06 03:27|test|arabic|tutor_chat|5940|0.00195300
12-06 03:23|test|arabic|tutor_chat|5396|0.00158460
12-06 03:20|test|arabic|tutor_chat|5453|0.00168315
12-06 03:17|test|arabic|tutor_chat|5838|0.00202830
12-02 00:59|test|arabic|tutor_chat|4207|0.00100125
12-01 15:17|ahmed|arabic|tutor_chat|4198|0.00096510
12-01 15:17|ahmed|arabic|tutor_chat|4960|0.00151680
12-01 13:51|TEST|arabic|tutor_chat|4123|0.00085065
12-01 13:50|ahmed|arabic|tutor_chat|3766|0.00067050
12-01 13:49|TEST|arabic|tutor_chat|3921|0.00075555
12-01 13:49|TEST|arabic|tutor_chat|3749|0.00065835`;

const rows = LOG_LINES.split('\n').map((line, index) => {
  const [stamp, student, subject, type, tokens, cost] = line.split('|');

  return {
    id: `log-${index}`,
    student_id: `student-${student}`,
    student_name: student,
    interaction_type: type,
    subject,
    tokens_used: Number(tokens),
    cost_usd: Number(cost),
    model: 'openai/gpt-oss-120b',
    // The dump is Cairo wall-clock (UTC+2 in December).
    created_at: `2026-${stamp.replace(' ', 'T')}:00+02:00`,
  };
});

// The cache table is service-role only, so the browser sees an empty list even
// though the table holds rows. The preview reproduces exactly that.
const cacheRows: unknown[] = [];

const realFetch = window.fetch.bind(window);

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

  if (url.includes('/rest/v1/api_usage_logs')) {
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  if (url.includes('/rest/v1/tts_audio_cache')) {
    return new Response(JSON.stringify(cacheRows), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  return realFetch(input as RequestInfo, init);
};

// The Supabase client captures fetch when it is created, so the page has to be
// imported after the stub is in place.
const { AdminBilling } = await import('@/pages/admin/AdminBilling');

function Preview() {
  // Screenshot helper: ?shift=<px> pulls the page up so the lower sections can
  // be captured without relying on headless scrolling.
  const shift = Number(new URLSearchParams(window.location.search).get('shift') || 0);

  return (
    <div dir="rtl" className="min-h-screen bg-[#0b0b0d] p-6" style={shift ? { marginTop: -shift } : undefined}>
      <div className="mx-auto max-w-5xl">
        <AdminBilling onNavigate={() => undefined} />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Preview />);

// Export check: ?csv=1 clicks the page's own "تنزيل CSV" button and parks the
// file it produces in the DOM, so the exported text can be read back verbatim.
if (new URLSearchParams(window.location.search).get('csv') === '1') {
  URL.createObjectURL = ((original) => (blob: Blob) => {
    blob.arrayBuffer().then((buffer) => {
      const bytes = Array.from(new Uint8Array(buffer).slice(0, 3))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      document.documentElement.dataset.firstBytes = bytes;
    });
    blob.text().then((text) => {
      const pre = document.createElement('pre');
      pre.id = 'csv-out';
      pre.textContent = text;
      pre.dataset.firstCode = String(text.charCodeAt(0));
      document.body.appendChild(pre);
      document.title = 'CSV_READY';
    });
    return original.call(URL, blob);
  })(URL.createObjectURL);

  URL.revokeObjectURL = () => undefined;

  setTimeout(() => {
    const button = Array.from(document.querySelectorAll('button')).find((b) =>
      /تنزيل CSV/.test(b.innerText || '')
    );
    if (button) button.click();
  }, 3500);
}

// Screenshot helper: ?y=<px> scrolls to that offset once the data has loaded.
const targetY = Number(new URLSearchParams(window.location.search).get('y') || 0);
if (targetY > 0) {
  setTimeout(() => window.scrollTo(0, targetY), 2500);
}
