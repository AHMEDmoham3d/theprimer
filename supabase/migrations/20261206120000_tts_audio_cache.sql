-- Cached lesson narration audio.
--
-- One row per spoken line, keyed by a hash of the exact text plus the voice and
-- model that produced it. The same line is therefore synthesized once and
-- replayed for every student and every replay, which is what keeps the speech
-- request count down.
--
-- The TTS endpoint treats this table as optional: if it is missing, narration
-- still works and simply asks the speech service every time.

create table if not exists public.tts_audio_cache (
  id text primary key,
  model text not null,
  voice text not null,
  text_preview text,
  byte_size integer not null default 0,
  audio_base64 text not null,
  created_at timestamptz not null default now()
);

alter table public.tts_audio_cache enable row level security;

-- No policies on purpose: only the service role used by the API may read or
-- write cached audio. Students never touch this table directly.

create index if not exists tts_audio_cache_created_at_idx
  on public.tts_audio_cache (created_at);
