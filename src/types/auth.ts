export interface AuthFieldErrors {
  readonly email?: string;
  readonly password?: string;
  readonly confirmPassword?: string;
}

export interface AuthActionState {
  readonly status: "idle" | "error" | "success" | "needs_confirmation";
  readonly message?: string;
  readonly email?: string;
  readonly canResendConfirmation?: boolean;
  readonly fieldErrors?: AuthFieldErrors;
}

export const INITIAL_AUTH_ACTION_STATE: AuthActionState = {
  status: "idle",
};
