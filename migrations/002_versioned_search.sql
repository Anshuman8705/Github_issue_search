ALTER TABLE issues ADD COLUMN IF NOT EXISTS content_hash text GENERATED ALWAYS AS (
    md5(length(title)::text || ':' || title || body)
) STORED;

CREATE TABLE IF NOT EXISTS issue_embeddings (
    issue_number integer NOT NULL REFERENCES issues(issue_number) ON DELETE CASCADE,
    model_revision text NOT NULL,
    content_hash text NOT NULL,
    embedding real[] NOT NULL CHECK (cardinality(embedding) > 0),
    PRIMARY KEY (issue_number, model_revision)
);

CREATE TABLE IF NOT EXISTS issue_snapshots (
    version text PRIMARY KEY,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS issue_index (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    active_version text NOT NULL REFERENCES issue_snapshots(version),
    previous_version text REFERENCES issue_snapshots(version),
    activated_at timestamptz NOT NULL DEFAULT now()
);
