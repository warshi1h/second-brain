export type UploadPhase =
  | "idle"
  | "validating"
  | "preparing"
  | "uploading"
  | "finalizing"
  | "processing"
  | "success"
  | "error";

export interface UploadState {
  readonly phase: UploadPhase;
  readonly progress: number;
  readonly fileName: string | null;
  readonly message: string | null;
}

export const INITIAL_UPLOAD_STATE: UploadState = {
  phase: "idle",
  progress: 0,
  fileName: null,
  message: null,
};
