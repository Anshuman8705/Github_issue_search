CREATE TABLE IF NOT EXISTS search_rate_limits (
    window_start timestamptz NOT NULL,
    client_key bytea NOT NULL,
    requests integer NOT NULL CHECK (requests > 0),
    PRIMARY KEY (window_start, client_key)
);

CREATE TABLE IF NOT EXISTS sync_status (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    started_at timestamptz NOT NULL,
    finished_at timestamptz,
    status text NOT NULL CHECK (status IN ('running', 'success', 'failed')),
    error_type text
);
