/** Error body shared by every `/api/v1` endpoint (and the future Rust backend). */
export type TApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
};
