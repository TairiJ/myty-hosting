-- IS-373 US-2 Provenance & Integrity Verification Queries (Owner: Lukas Presti)
-- Run via psql ($ psql "$DATABASE_URL" -f sql/checks.sql) or automated Node test runner (npm test)

-- Check 1: Provenance Completeness Rate (Target: 100%, missing_provenance = 0) & Vector Dimensions (= 384)
SELECT
    COUNT(*) AS total_chunks,
    COUNT(*) FILTER (
        WHERE s.source_url IS NULL
           OR s.license IS NULL
           OR c.section_title IS NULL
           OR c.section_anchor IS NULL
    ) AS missing_provenance,
    ROUND(
        100.0 * COUNT(*) FILTER (
            WHERE s.source_url IS NOT NULL
              AND s.license IS NOT NULL
              AND c.section_title IS NOT NULL
              AND c.section_anchor IS NOT NULL
        ) / NULLIF(COUNT(*), 0),
        2
    ) AS provenance_completeness_pct,
    MIN(vector_dims(c.embedding)) AS min_dims,
    MAX(vector_dims(c.embedding)) AS max_dims
FROM source_chunks c
JOIN sources s ON s.id = c.source_id;

-- Check 2: Editorial Review State Breakdown (Only 'approved' rows are eligible for reader retrieval)
SELECT
    s.source_code,
    c.review_status,
    COUNT(*) AS chunk_count
FROM source_chunks c
JOIN sources s ON s.id = c.source_id
GROUP BY s.source_code, c.review_status
ORDER BY s.source_code, c.review_status;

