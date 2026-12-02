CREATE TABLE IF NOT EXISTS search_requests (
    request_id uuid PRIMARY KEY,
    index_version text NOT NULL,
    ranking_version text NOT NULL,
    method text NOT NULL,
    result_numbers integer[] NOT NULL CHECK (cardinality(result_numbers) > 0),
    searched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS search_feedback (
    request_id uuid NOT NULL REFERENCES search_requests(request_id) ON DELETE CASCADE,
    issue_number integer NOT NULL,
    duplicate boolean NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, issue_number)
);
