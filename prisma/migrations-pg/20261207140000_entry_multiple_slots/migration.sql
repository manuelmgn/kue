-- Multi-slot performances per FestivalEntry and automatic deduplication of duplicate
-- same-form performances within the same festival edition (PostgreSQL)

-- 1. Add JSON slots column to FestivalEntry
ALTER TABLE "FestivalEntry" ADD COLUMN IF NOT EXISTS "slots" TEXT NOT NULL DEFAULT '[]';

-- 2. Backfill slots from existing day/stage/setTime columns
UPDATE "FestivalEntry"
SET "slots" = json_build_array(
  json_build_object(
    'day', NULLIF(BTRIM(COALESCE("day", '')), ''),
    'stage', NULLIF(BTRIM(COALESCE("stage", '')), ''),
    'setTime', NULLIF(BTRIM(COALESCE("setTime", '')), '')
  )
)::text
WHERE "slots" = '[]'
  AND (
    NULLIF(BTRIM(COALESCE("day", '')), '') IS NOT NULL
    OR NULLIF(BTRIM(COALESCE("stage", '')), '') IS NOT NULL
    OR NULLIF(BTRIM(COALESCE("setTime", '')), '') IS NOT NULL
  );

-- 3. Identify duplicate same-form entries (same editionId, exact same artistId set,
--    and same normalized subtitle) and map every duplicate to its canonical keep_id.
CREATE TEMP TABLE "_kue_dup_entry_map" AS
WITH entry_sigs AS (
  SELECT
    e."id" AS entry_id,
    e."editionId" AS edition_id,
    LOWER(BTRIM(COALESCE(e."subtitle", ''))) AS norm_subtitle,
    e."sortOrder" AS sort_order,
    e."createdAt" AS created_at,
    (
      SELECT string_agg(fea."artistId", '|' ORDER BY fea."artistId" ASC)
      FROM "FestivalEntryArtist" fea
      WHERE fea."entryId" = e."id"
    ) AS artist_sig
  FROM "FestivalEntry" e
),
ranked AS (
  SELECT
    entry_id,
    edition_id,
    artist_sig,
    norm_subtitle,
    FIRST_VALUE(entry_id) OVER (
      PARTITION BY edition_id, artist_sig, norm_subtitle
      ORDER BY sort_order ASC, created_at ASC, entry_id ASC
    ) AS keep_id,
    COUNT(*) OVER (
      PARTITION BY edition_id, artist_sig, norm_subtitle
    ) AS group_size
  FROM entry_sigs
  WHERE artist_sig IS NOT NULL AND artist_sig <> ''
)
SELECT entry_id, keep_id
FROM ranked
WHERE group_size > 1;

-- 4. Merge all distinct non-empty schedule slots from each duplicate group onto keep_id
CREATE TEMP TABLE "_kue_merged_slots" AS
WITH raw_slots AS (
  SELECT
    m.keep_id,
    NULLIF(BTRIM(COALESCE(e."day", '')), '') AS day_val,
    NULLIF(BTRIM(COALESCE(e."stage", '')), '') AS stage_val,
    NULLIF(BTRIM(COALESCE(e."setTime", '')), '') AS time_val,
    e."sortOrder" AS sort_order,
    e."createdAt" AS created_at,
    e."id" AS entry_id
  FROM "_kue_dup_entry_map" m
  INNER JOIN "FestivalEntry" e ON e."id" = m.entry_id
  WHERE NULLIF(BTRIM(COALESCE(e."day", '')), '') IS NOT NULL
     OR NULLIF(BTRIM(COALESCE(e."stage", '')), '') IS NOT NULL
     OR NULLIF(BTRIM(COALESCE(e."setTime", '')), '') IS NOT NULL
),
dedup_slots AS (
  SELECT
    keep_id,
    day_val,
    stage_val,
    time_val,
    ROW_NUMBER() OVER (
      PARTITION BY
        keep_id,
        LOWER(COALESCE(day_val, '')),
        LOWER(COALESCE(stage_val, '')),
        LOWER(COALESCE(time_val, ''))
      ORDER BY sort_order ASC, created_at ASC, entry_id ASC
    ) AS slot_dup_rn,
    sort_order,
    created_at,
    entry_id
  FROM raw_slots
),
ordered_slots AS (
  SELECT
    keep_id,
    day_val,
    stage_val,
    time_val,
    ROW_NUMBER() OVER (
      PARTITION BY keep_id
      ORDER BY sort_order ASC, created_at ASC, entry_id ASC
    ) AS pos
  FROM dedup_slots
  WHERE slot_dup_rn = 1
)
SELECT
  keep_id,
  json_agg(
    json_build_object('day', day_val, 'stage', stage_val, 'setTime', time_val)
    ORDER BY pos ASC
  )::text AS merged_slots_json,
  MAX(CASE WHEN pos = 1 THEN day_val END) AS primary_day,
  MAX(CASE WHEN pos = 1 THEN stage_val END) AS primary_stage,
  MAX(CASE WHEN pos = 1 THEN time_val END) AS primary_time
FROM ordered_slots
GROUP BY keep_id;

UPDATE "FestivalEntry"
SET
  "slots" = COALESCE(
    (SELECT ms.merged_slots_json FROM "_kue_merged_slots" ms WHERE ms.keep_id = "FestivalEntry"."id"),
    '[]'
  ),
  "day" = (SELECT ms.primary_day FROM "_kue_merged_slots" ms WHERE ms.keep_id = "FestivalEntry"."id"),
  "stage" = (SELECT ms.primary_stage FROM "_kue_merged_slots" ms WHERE ms.keep_id = "FestivalEntry"."id"),
  "setTime" = (SELECT ms.primary_time FROM "_kue_merged_slots" ms WHERE ms.keep_id = "FestivalEntry"."id")
WHERE "id" IN (SELECT DISTINCT keep_id FROM "_kue_dup_entry_map");

-- 5. Merge UserEntryState rows across duplicates into keep_id (preserving ratings, status, notes)
INSERT INTO "UserEntryState" (
  "userId",
  "entryId",
  "status",
  "preRating",
  "preNotes",
  "preRatedAt",
  "liveRating",
  "liveNotes",
  "liveRatedAt",
  "updatedAt"
)
SELECT
  ues."userId",
  m.keep_id,
  (
    CASE
      WHEN MAX(ues."preRating") IS NOT NULL
        OR MAX(CASE WHEN ues."status" = 'RATED' THEN 1 ELSE 0 END) = 1 THEN 'RATED'
      WHEN MAX(CASE WHEN ues."status" = 'LISTENING' THEN 1 ELSE 0 END) = 1 THEN 'LISTENING'
      ELSE 'PENDING'
    END
  )::"ArtistStatus" AS merged_status,
  MAX(ues."preRating") AS merged_pre_rating,
  COALESCE(
    string_agg(DISTINCT NULLIF(BTRIM(ues."preNotes"), ''), E'\n'),
    ''
  ) AS merged_pre_notes,
  MAX(ues."preRatedAt") AS merged_pre_rated_at,
  MAX(ues."liveRating") AS merged_live_rating,
  COALESCE(
    string_agg(DISTINCT NULLIF(BTRIM(ues."liveNotes"), ''), E'\n'),
    ''
  ) AS merged_live_notes,
  MAX(ues."liveRatedAt") AS merged_live_rated_at,
  MAX(ues."updatedAt") AS merged_updated_at
FROM "UserEntryState" ues
INNER JOIN "_kue_dup_entry_map" m ON m.entry_id = ues."entryId"
GROUP BY ues."userId", m.keep_id
ON CONFLICT ("userId", "entryId") DO UPDATE SET
  "status" = EXCLUDED."status",
  "preRating" = EXCLUDED."preRating",
  "preNotes" = EXCLUDED."preNotes",
  "preRatedAt" = EXCLUDED."preRatedAt",
  "liveRating" = EXCLUDED."liveRating",
  "liveNotes" = EXCLUDED."liveNotes",
  "liveRatedAt" = EXCLUDED."liveRatedAt",
  "updatedAt" = EXCLUDED."updatedAt";

-- 6. Preserve JointAgendaItem memberships by repointing duplicate items to keep_id
INSERT INTO "JointAgendaItem" (
  "agendaId",
  "entryId",
  "addedById",
  "note",
  "createdAt",
  "updatedAt"
)
SELECT DISTINCT ON (jai."agendaId", m.keep_id)
  jai."agendaId",
  m.keep_id,
  jai."addedById",
  jai."note",
  jai."createdAt",
  jai."updatedAt"
FROM "JointAgendaItem" jai
INNER JOIN "_kue_dup_entry_map" m ON m.entry_id = jai."entryId"
WHERE m.entry_id <> m.keep_id
ORDER BY jai."agendaId", m.keep_id, jai."createdAt" ASC
ON CONFLICT ("agendaId", "entryId") DO NOTHING;

-- 7. Delete merged duplicate entries (triggers automatically maintain FestivalEdition.entriesCount)
DELETE FROM "FestivalEntry"
WHERE "id" IN (
  SELECT entry_id FROM "_kue_dup_entry_map" WHERE entry_id <> keep_id
);

DROP TABLE "_kue_merged_slots";
DROP TABLE "_kue_dup_entry_map";
