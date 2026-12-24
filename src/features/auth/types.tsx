// The step the sign-in screen is on. The email is carried between steps so
// nobody types it twice.
export type AuthView =
  | { step: "signIn" }
  | { step: "signUp" }
  // After sign-up, or a sign-in to an account that isn't verified yet.
  | { step: "verify"; email: string; from: "signIn" | "signUp" }
  | { step: "reset" };

// What every card needs from the screen.
export interface AuthStepProps {
  // The last email typed on any step.
  email: string;
  // Moves focus to the first field (after a step change, not on page load).
  autoFocus: boolean;
  // The validated post-sign-in destination, read when it's needed.
  destination: () => string;
  onSignedIn: () => void;
  onViewChange: (view: AuthView, email: string) => void;
}
