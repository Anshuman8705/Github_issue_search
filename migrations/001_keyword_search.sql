CREATE TABLE IF NOT EXISTS issues (
    issue_number integer PRIMARY KEY CHECK (issue_number > 0),
    title text NOT NULL,
    body text NOT NULL,
    state text NOT NULL CHECK (state IN ('open', 'closed')),
    created_at timestamptz NOT NULL,
    search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', title), 'A') ||
        setweight(to_tsvector('english', regexp_replace(body, '<!--.*?-->', ' ', 'g')), 'D')
    ) STORED
);

CREATE INDEX IF NOT EXISTS issues_search_idx ON issues USING gin (search_vector);
